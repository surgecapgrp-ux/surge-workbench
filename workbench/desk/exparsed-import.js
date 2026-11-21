// Converts an exparsed handoff package into Review Desk sources, transactions and periods.
// Pure: no DOM and no storage. app.js shows the preview and saves the result.
//
// Package shape (written by the exparsed copy's "Send to Review Desk" button):
//   { format:'exparsed-handoff-v1', id, sentAt,
//     ledger: <exparsed ledger-v1 export, unredacted>,
//     originals: [{ name, type, size, bytes:Uint8Array }] }
// Each ledger file is one statement account. Files split from one PDF share an original
// (splitFrom). One desk source is made per original file, so its evidence opens once.
import {mapRows, maskAccount, cents, uid} from './core.js';

export const HANDOFF_FORMAT = 'exparsed-handoff-v1';
const COLS = ['date','section','amount','balance','page','description','account','reference','status'];
const MAP = {date:'0', description:'5', amount:'2', account:'6', reference:'7', status:'8',
             credit:'', debit:'', direction:'', entity:'', bankId:''};

// "2026-01-05|deposits|1250.00|8301.22|2|ACH CREDIT ..." (+ "|type" on printouts)
export function splitRow(line){
  const p = String(line).split('|');
  return { date:p[0]??'', section:p[1]??'', amount:p[2]??'', balance:p[3]??'', page:p[4]??'',
           description:p[5]??'', type:p[6]??'' };
}

export function accountLabel(f){
  if(f.accountUnresolved) return maskAccount('Unresolved account · '+f.name);
  if(/^\d{4}#\d+$/.test(f.accountKey)) return '••'+f.accountKey;
  if(f.accountLast4 && /\d{4}/.test(String(f.accountLast4)))
    return '••' + String(f.accountLast4).replace(/\D/g,'').slice(-4);
  return maskAccount('UNVERIFIED');
}

// The original file a ledger file came from: "Statement.pdf" for "Statement.pdf · acct 2".
export function originalFor(f, originals){
  const names = (originals||[]).map(o=>o.name);
  if(names.includes(f.name)) return f.name;
  if(f.splitFrom && names.includes(f.splitFrom)) return f.splitFrom;
  // Split children are named "<original> <label>": take the longest original that prefixes it.
  const hit = names.filter(n=>String(f.name).startsWith(n)).sort((a,b)=>b.length-a.length)[0];
  return hit || f.name;
}

// Check results that are not problems: passed, or nothing printed to test against.
const QUIET = ['pass','info','ok','untestable','skip','skipped','n/a'];
export function fileGaps(f){
  const g = [];
  if(f.status !== 'verified') g.push(`exparsed status: ${String(f.status||'unparsed').toUpperCase()} (rows not reconciled to the statement).`);
  for(const c of f.checks||[]) if(c.result && !QUIET.includes(String(c.result).toLowerCase()))
    g.push(`Check ${String(c.result).toUpperCase()}: ${c.check}${c.section?' ('+c.section+')':''}${c.detail?': '+c.detail:''}`);
  if(f.unclaimedLines?.length) g.push(`${f.unclaimedLines.length} line(s) with a date and amount were not read as rows.`);
  if(f.reviewPages?.length) g.push(`Review page(s): ${f.reviewPages.join(', ')}.`);
  for(const x of f.coverageFlags||[]) g.push('Coverage: '+x);
  for(const x of f.provenance?.flags||[]) g.push('Provenance: '+x);
  if(f.accountUnresolved) g.push('Account number unresolved.');
  if(f.rowsOmitted) g.push('Rows omitted: '+f.rowsOmitted);
  return g;
}

// Readable evidence text for the desk's source inspector.
export function fileText(f){
  const out = [`=== ${f.name}`,
    `class ${f.class||'?'} · source ${f.source||'?'} · status ${String(f.status||'unparsed').toUpperCase()}`,
    `account ${accountLabel(f)}${f.period?` · period ${f.period.start} .. ${f.period.end}`:''}`];
  if(f.summary) out.push(`statement beginning ${f.summary.beginning} · ending ${f.summary.ending}`);
  for(const c of f.checks||[]) out.push(`[${String(c.result).toUpperCase()}] ${c.check}${c.section?' ('+c.section+')':''}: ${c.detail||''}`);
  out.push('', (f.columns||'date|section|amount|balance|page|description'), ...(f.rows||[]));
  if(f.unclaimedLines?.length) out.push('', 'Lines not read as rows (page|why|text):', ...f.unclaimedLines);
  if(f.markdown) out.push('', '--- exparsed text ---', f.markdown);
  return out.join('\n');
}

function periodFor(f, account, sourceName){
  // Only a statement with printed opening and closing balances can be reconciled.
  if(!f.period?.start || !f.period?.end || f.summary?.beginning==null || f.summary?.ending==null) return null;
  const money = v => { if(v===null||v===undefined||v==='') return null; try{ return cents(Number(v).toFixed(2)); }catch{ return null; } };
  return { id:uid(), account, start:f.period.start, end:f.period.end,
           beginning: money(f.summary?.beginning), ending: money(f.summary?.ending),
           complete:false, // coverage needs the analyst's attestation in the desk
           reference:`${f.name===sourceName?sourceName:sourceName+' · '+f.name} statement summary (exparsed)` };
}

// Returns one entry per original file:
//   { source, accepted, rejected, periods, files:[{name, account, status, period, rows, accepted, rejected, gaps}] }
// Cross-file results (period gaps, balance breaks between consecutive statements) that name a file.
export function crossFor(L, fileName){
  return (L.crossFile||[]).filter(c=>c && !QUIET.includes(String(c.result).toLowerCase()) && String(c.result).toLowerCase()!=='overlap-ok'
      && ((c.files||[]).includes(fileName) || String(c.detail||'').includes(fileName+':') || String(c.detail||'').includes(fileName+' ')))
    .map(c=>`Cross-file ${String(c.result).toUpperCase()}: ${c.check||''}${c.files?.length?' ('+c.files.join(' → ')+')':''}${c.detail?': '+c.detail:''}`);
}

// Relabels one exparsed file's rows and period (for printouts with no printed account number).
export function relabel(entry, fileName, account){
  for(const t of entry.accepted) if(t.exparsedFile===fileName) t.account = account;
  for(const p of entry.periods) if(p.exparsedFile===fileName) p.account = account;
  const f = entry.files.find(x=>x.name===fileName); if(f) f.account = account;
  entry.source.account = [...new Set(entry.files.map(x=>x.account))].join(', ');
}

export function convertHandoff(pkg){
  if(!pkg || pkg.format !== HANDOFF_FORMAT) throw Error('This is not an exparsed handoff package.');
  const L = pkg.ledger;
  if(!L || L.format !== 'ledger-v1' || !Array.isArray(L.files)) throw Error('The package has no exparsed ledger.');
  const originals = pkg.originals || [];
  const groups = new Map();
  for(const f of L.files){
    const name = originalFor(f, originals);
    if(!groups.has(name)) groups.set(name, []);
    groups.get(name).push(f);
  }
  const out = [];
  for(const [name, files] of groups){
    const original = originals.find(o=>o.name===name) || null;
    const sourceId = uid();
    const accepted = [], rejected = [], periods = [], summaries = [], gaps = [];
    let row = 0;
    for(const f of files){
      const account = accountLabel(f);
      // The desk shows the source name before each reference, so the reference starts after it.
      const label = files.length>1 ? `${f.name} · ` : '';
      const parsed = { headers:COLS, rows:[] }, pre = [];
      (f.rows||[]).forEach((line, i)=>{
        const r = splitRow(line); row++;
        const ref = `${label}${r.page?`p.${r.page} · `:''}row ${i+1}`;
        const values = [r.date, r.section, r.amount, r.balance, r.page, r.description, account, ref, 'posted'];
        if(r.date==='PENDING' || r.section==='pending'){
          pre.push({ row, reason:'Pending item with no posted date in the statement.', values });
          return;
        }
        parsed.rows.push({ row, values });
      });
      const res = mapRows(parsed, MAP, { dateFormat:'ISO', amountMode:'normal', account, sourceId });
      for(const t of res.accepted){
        t.engineSourceRef = f.name+' p'+t.raw[4]+' r'+t.sourceRef.match(/row (\d+)$/)[1];
        t.balance = t.raw[3]===''?null:t.raw[3]; t.section = t.raw[1]; t.origin = 'exparsed'; t.exparsedFile = f.name; }
      const rej = [...pre, ...res.rejected];
      accepted.push(...res.accepted); rejected.push(...rej);
      const g = [...fileGaps(f), ...crossFor(L, f.name)]; gaps.push(...g.map(x=>files.length>1?`${f.name}: ${x}`:x));
      const p = periodFor(f, account, name); if(p){ p.exparsedFile = f.name; periods.push(p); }
      summaries.push({ name:f.name, account, status:f.status||'unparsed', period:f.period||null,
                       rows:(f.rows||[]).length, accepted:res.accepted.length, rejected:rej.length, gaps:g });
    }
    if(rejected.length) gaps.push(`${rejected.length} unresolved rows excluded from transaction totals.`);
    const isPdf = /\.pdf$/i.test(name) || /pdf/i.test(original?.type||'');
    const accounts = [...new Set(summaries.map(s=>s.account))];
    const source = {
      id:sourceId, name, kind: isPdf ? 'pdf' : (name.split('.').at(-1)||'file').toLowerCase(),
      account: accounts.join(', '),
      raw:null, // filled by the caller from original bytes (base64 for binary, text otherwise)
      text: [`Imported from exparsed ${pkg.sentAt||''}`.trim(), L.coverageStamp?`Coverage: ${L.coverageStamp}`:'', '', ...files.map(fileText)].filter(x=>x!==null).join('\n'),
      isBinary: isPdf, pages: null, hash:null, added:null,
      rejected, gaps: gaps.join(' '), exparsed: { files: summaries }
    };
    out.push({ name, original, source, accepted, rejected, periods, files:summaries });
  }
  return out;
}

export function bytesBase64(bytes){ let b=''; for(let i=0;i<bytes.length;i+=8192) b+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(b); }

// Fills raw and hash. Binary originals are stored as base64 (as the desk stores PDFs);
// text originals as text. Without an original, the exparsed rows are the source content.
export async function finishSource(entry){
  const s = entry.source, o = entry.original;
  if(o?.bytes){
    const bytes = o.bytes instanceof Uint8Array ? o.bytes : new Uint8Array(o.bytes);
    s.raw = s.isBinary ? bytesBase64(bytes) : new TextDecoder().decode(bytes);
  } else s.raw = s.text;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s.raw));
  s.hash = Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
  s.added = new Date().toISOString();
  return entry;
}
