// exparsed → Review Desk conversion. Run: node --test workbench/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {convertHandoff, finishSource, relabel, splitRow, crossFor, HANDOFF_FORMAT} from '../desk/exparsed-import.js';
import {validateLedger, newReview, reconcile, CREDIT_TAGS, DEBIT_TAGS} from '../desk/core.js';

const here = new URL('.', import.meta.url);
const ledger = () => JSON.parse(readFileSync(new URL('fixtures/sample-ledger.json', here), 'utf8'));
const sample = n => new Uint8Array(readFileSync(new URL('../test-samples/'+n, here)));
const pkg = (L=ledger(), originals) => ({ format:HANDOFF_FORMAT, id:'t1', sentAt:'2026-11-19T01:15:50.000Z', ledger:L,
  originals: originals ?? ['chase-style.pdf','cu-combined.pdf','line-printer.pdf','chase-export.csv']
    .map(n=>({ name:n, type:n.endsWith('.pdf')?'application/pdf':'text/csv', bytes:sample(n) })) });

test('every exparsed row becomes one UNVERIFIED posted transaction', ()=>{
  const out = convertHandoff(pkg());
  assert.equal(out.length, 4);
  const tx = out.flatMap(e=>e.accepted);
  assert.equal(tx.length, 13);
  for(const t of tx){
    assert.equal(t.tag, 'UNVERIFIED'); assert.equal(t.cleared, false); assert.equal(t.status, 'posted');
    assert.equal(t.evidenceNote, ''); assert.equal(t.positionId, '');
    assert.ok((t.amount>0?CREDIT_TAGS:DEBIT_TAGS).includes(t.tag));
  }
});

test('dates, signed cents, accounts and page references carry over exactly', ()=>{
  const [chase, cu] = convertHandoff(pkg());
  const t = chase.accepted;
  assert.deepEqual(t.map(x=>[x.date, x.amount, x.description]),
    [['2026-01-05',10000,'Deposit'],['2026-01-12',20000,'ACH Credit Stripe Transfer'],['2026-01-15',-5000,'1001 ^']]);
  assert.ok(t.every(x=>x.account==='••6789' && x.sourceId===chase.source.id));
  assert.equal(t[1].sourceRef, 'p.1 · row 2');
  assert.equal(cu.accepted[3].amount, 81240);
  assert.equal(cu.accepted[3].balance, '2787.40');
  assert.equal(cu.accepted[3].sourceRef, 'p.2 · row 4');
  const r = convertHandoff(pkg()); r[0].periods[0].exparsedFile='chase-style.pdf';
  relabel(r[0], 'chase-style.pdf', 'Main ••6789'); assert.equal(r[0].periods[0].account, 'Main ••6789');
});

test('CSV rows have no page, so the reference is the row only', ()=>{
  const csv = convertHandoff(pkg()).find(e=>e.name==='chase-export.csv');
  assert.equal(csv.accepted[0].sourceRef, 'row 1');
  assert.equal(csv.source.kind, 'csv'); assert.equal(csv.source.isBinary, false);
});

test('statement periods become unattested reconciliation checks that tie out', ()=>{
  const [chase] = convertHandoff(pkg());
  assert.equal(chase.periods.length, 1);
  assert.equal(chase.periods[0].reference, 'chase-style.pdf statement summary (exparsed)');
  const p = chase.periods[0];
  assert.deepEqual([p.account,p.start,p.end,p.beginning,p.ending,p.complete], ['••6789','2026-01-01','2026-01-31',100000,125000,false]);
  const r = newReview('t'); r.transactions = chase.accepted;
  const rec = reconcile(r, p);
  assert.equal(rec.difference, 0);          // the rows tie to the statement to the cent
  assert.equal(rec.result, 'UNVERIFIED');   // but coverage still needs the analyst's attestation
  const cu = convertHandoff(pkg())[1]; r.transactions = cu.accepted;
  assert.equal(reconcile(r, cu.periods[0]).difference, 0);
});

test('untestable checks are not gaps; provenance flags and cross-file breaks are', ()=>{
  const out = convertHandoff(pkg());
  const by = n => out.find(e=>e.name===n);
  assert.match(by('chase-style.pdf').source.gaps, /Provenance: period statement not produced/);
  assert.match(by('chase-style.pdf').source.gaps, /Cross-file BREAK: account last-4 consistent/);
  assert.doesNotMatch(by('cu-combined.pdf').source.gaps, /UNTESTABLE/i);
  assert.equal(by('line-printer.pdf').source.gaps, '');
  assert.equal(by('chase-export.csv').source.gaps, '');
});

test('unverified files import with their status marked as a gap', ()=>{
  const L = ledger(); L.files[0].status = 'partial'; L.files[0].unclaimedLines = ['p1|no amount|01/20 Something'];
  L.files[0].reviewPages = [2];
  const [chase] = convertHandoff(pkg(L));
  assert.equal(chase.accepted.length, 3);
  assert.match(chase.source.gaps, /exparsed status: PARTIAL/);
  assert.match(chase.source.gaps, /1 line\(s\) with a date and amount were not read as rows/);
  assert.match(chase.source.gaps, /Review page\(s\): 2/);
  assert.equal(chase.files[0].status, 'partial');
});

test('pending rows and malformed amounts go to the unresolved log, never dropped', ()=>{
  const L = ledger();
  L.files[0].rows.push('PENDING|pending|-12.00||1|Card hold', '2026-01-20|dep|5.123||1|Bad amount', '2026-01-21|dep|0.00||1|Zero');
  const [chase] = convertHandoff(pkg(L));
  assert.equal(chase.accepted.length, 3);
  assert.equal(chase.rejected.length, 3);
  assert.match(chase.rejected[0].reason, /Pending item/);
  assert.match(chase.rejected[1].reason, /two decimals/);
  assert.match(chase.rejected[2].reason, /missing or zero/);
  assert.match(chase.source.gaps, /3 unresolved rows excluded/);
});

test('accounts split from one PDF share one source with the original file', ()=>{
  const L = ledger();
  const a = {...L.files[0], name:'combo.pdf · account 6789', splitFrom:'combo.pdf'};
  const b = {...L.files[1], name:'combo.pdf · account 3456', splitFrom:'combo.pdf'};
  L.files = [a, b];
  const out = convertHandoff(pkg(L, [{name:'combo.pdf', type:'application/pdf', bytes:sample('cu-combined.pdf')}]));
  assert.equal(out.length, 1);
  assert.equal(out[0].accepted.length, 8);
  assert.equal(out[0].source.account, '••6789, ••3456');
  assert.equal(out[0].periods.length, 2);
  assert.equal(out[0].accepted[0].sourceRef, 'combo.pdf · account 6789 · p.1 · row 1');
  assert.equal(out[0].periods[0].reference, 'combo.pdf · combo.pdf · account 6789 statement summary (exparsed)');
});

test('an analyst label replaces a missing account on rows, period and source', ()=>{
  const e = convertHandoff(pkg()).find(x=>x.name==='line-printer.pdf');
  assert.equal(e.files[0].account, 'UNVERIFIED');
  relabel(e, 'line-printer.pdf', '••4821');
  assert.ok(e.accepted.every(t=>t.account==='••4821'));
  assert.equal(e.periods.length, 0);   // a printout has no opening/closing balance to reconcile
  assert.equal(e.source.account, '••4821');
});

test('finished sources keep original bytes and pass the desk ledger and backup rules', async ()=>{
  const out = convertHandoff(pkg());
  await Promise.all(out.map(finishSource));
  const pdf = out[0].source, csv = out[3].source;
  assert.deepEqual(new Uint8Array(Buffer.from(pdf.raw, 'base64')), sample('chase-style.pdf'));
  assert.equal(csv.raw, Buffer.from(sample('chase-export.csv')).toString('utf8'));
  assert.match(pdf.hash, /^[0-9a-f]{64}$/);
  const again = convertHandoff(pkg()); await finishSource(again[0]);
  assert.equal(again[0].source.hash, pdf.hash);   // same file → same hash → the desk's duplicate check catches a re-send
  const r = newReview('t');
  for(const e of out){ r.sources.push(e.source); r.transactions.push(...e.accepted); r.periods.push(...e.periods); }
  assert.deepEqual(validateLedger(r), []);
  for(const s of r.sources) for(const k of ['id','name','kind','raw','text','account','added','gaps']) assert.equal(typeof s[k], 'string', k);
  for(const t of r.transactions){
    for(const k of ['id','sourceId','sourceRef','date','description','entity','account','bankId','status','tag','evidenceNote','positionId']) assert.equal(typeof t[k], 'string', k);
    assert.ok(Array.isArray(t.raw)); assert.equal(typeof t.sourceRow, 'number');
  }
});

test('row splitting and wrong packages', ()=>{
  assert.deepEqual(splitRow('2026-01-07|debit|-1500.00|1975.00||X|ACH_DEBIT'),
    {date:'2026-01-07',section:'debit',amount:'-1500.00',balance:'1975.00',page:'',description:'X',type:'ACH_DEBIT'});
  assert.throws(()=>convertHandoff({format:'nope'}), /not an exparsed handoff/);
  assert.throws(()=>convertHandoff({format:HANDOFF_FORMAT, ledger:{format:'other'}}), /no exparsed ledger/);
  assert.deepEqual(crossFor({crossFile:[{check:'x',result:'pass',files:['a.pdf']}]}, 'a.pdf'), []);
});

test('PR #29: the additive ledger-v1 file fields change nothing in the conversion', ()=>{
  const rich = ledger();
  rich.files.forEach(f=>Object.assign(f, { reading:'text layer', ocrPagesUsed:[2], accountLink:{ statement:'s.pdf', opening:1500, firstDate:'2026-01-05' },
    opticalRepairs:[{ field:'p1 r2 amount', page:1, read:'206.00', taken:'200.00', source:'vision' }],
    omittedRows:[{ ownedBy:'s.pdf', rows:['2026-01-05|dep|100.00||1|Deposit'] }] }));
  const noIds = out => JSON.parse(JSON.stringify(out, (k, v)=>k==='id'||k==='sourceId' ? undefined : v));   // ids are fresh UUIDs per run
  assert.deepEqual(noIds(convertHandoff(pkg(rich))), noIds(convertHandoff(pkg())));
});
