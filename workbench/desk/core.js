export const CREDIT_TAGS=['UNVERIFIED','REV_PROCESSOR','REV_ACH','REV_WIRE','REV_DEPOSIT','REV_PAYER','STRIP_FUNDING','STRIP_TRANSFER','STRIP_REFUND','STRIP_OWNER','STRIP_RECREDIT','STRIP_UNRESOLVED'];
export const DEBIT_TAGS=['UNVERIFIED','MCA','PAYROLL','OWNER_DRAW','RENT','UTILITIES','INSURANCE','TAX','DEBT_SERVICE','DIRECT_COST','FEE_NSF_OD','TRANSFER_OUT','AMBIGUOUS','OTHER'];
export const O_TAGS=['PAYROLL','RENT','UTILITIES','INSURANCE','TAX','DEBT_SERVICE','DIRECT_COST'];
export const DISCLAIMER='Capacity test with return/OD exception log. Not a fund recommendation.';
export const uid=()=>crypto.randomUUID();
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function cents(value){
  let text=String(value??'').trim();
  if(!text)return null;
  const accounting=text.startsWith('(')&&text.endsWith(')');
  if(accounting)text=text.slice(1,-1).trim();
  const match=/^([+-]?)\s*\$?\s*([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if(!match||(match[1]&&match[2])||(accounting&&(match[1]||match[2])))
    throw Error('Use a monetary amount with valid thousands separators and no more than two decimals.');
  const whole=BigInt(match[3].replaceAll(',',''));
  const fraction=BigInt((match[4]||'').padEnd(2,'0'));
  const result=Number(whole*100n+fraction)*(accounting||match[1]==='-'||match[2]==='-'?-1:1);
  if(!Number.isSafeInteger(result))throw Error('Amount is outside the supported range.');
  return result;
}
export const money=(n)=>n===null||n===undefined?'UNAVAILABLE':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
export function dateISO(v,format='ISO'){const s=String(v??'').trim();let y,m,d;let x;if(x=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)){[,y,m,d]=x;}else if(format!=='ISO'&&(x=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/))){y=x[3];m=x[format==='MDY'?1:2];d=x[format==='MDY'?2:1];}else return null;const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;const test=new Date(iso+'T12:00:00Z');return !isNaN(test)&&test.toISOString().slice(0,10)===iso?iso:null;}
export function shiftDate(date,n){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function businessAfter(date,n){let s=date;while(n){s=shiftDate(s,1);if(![0,6].includes(new Date(s+'T12:00:00Z').getUTCDay()))n--;}return s;}
export function businessDays(start,end){let n=0;for(let d=start;d<=end;d=shiftDate(d,1))if(![0,6].includes(new Date(d+'T12:00:00Z').getUTCDay()))n++;return n;}
export function maskAccount(s){return String(s).replace(/••\d{4} \[ref [0-9a-f]{1,8}\]|\d{5,}/g,n=>{if(n.startsWith('••'))return n;let h=2166136261;for(const c of n)h=Math.imul(h^c.charCodeAt(0),16777619);return '••'+n.slice(-4)+' [ref '+(h>>>0).toString(16)+']';});}
export const normalized=s=>String(s??'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
// Reports are immutable snapshots. Link only references unique on both sides.
const classificationIndexes=new WeakMap();
export function engineLinks(review){
  const engine=review.engineReport;
  if(!Array.isArray(engine?.audit?.transactions)||review.needsUnderwriting)return;
  const cached=classificationIndexes.get(review);
  if(cached?.engine===engine)return cached.links;
  const links=new Map();
  for(const row of review.transactions){
    const ref=row.engineSourceRef;
    if(ref)links.set(ref,links.has(ref)?null:{row});
  }
  for(const item of engine.audit.transactions){
    const link=links.get(item?.source_ref);
    if(!link)continue;
    if(link.item)links.set(item.source_ref,null);
    else link.item=item;
  }
  classificationIndexes.set(review,{engine,links});
  return links;
}
const searchIndexes=new WeakMap();
export function invalidateSearch(review){searchIndexes.delete(review);}
function terms(q){return q.trim()?q.split('|').map(normalized).filter(Boolean):null;}
function searchText(t){return normalized([t.description,t.entity,t.bankId,t.id].join(' '));}
export function matches(t,q){const aliases=terms(q);return !aliases||aliases.some(alias=>searchText(t).includes(alias));}
function searchIndex(review){
  let index=searchIndexes.get(review);
  if(!index || index.rows!==review.transactions || index.entries.length!==review.transactions.length){
    const entries=review.transactions.map(row=>({row,text:searchText(row)}));
    entries.sort((a,b)=>a.row.date.localeCompare(b.row.date)||a.row.sourceRow-b.row.sourceRow);
    index={rows:review.transactions,entries};
    searchIndexes.set(review,index);
  }
  return index.entries;
}
export function parseDelimited(text,delimiter){text=text.replace(/^\uFEFF/,'');delimiter=delimiter||(text.split('\n')[0].includes('\t')?'\t':',');const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else if(quoted||cell==='')quoted=!quoted;else cell+=c;}else if(c===delimiter&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}else cell+=c;}if(quoted)throw Error('A quoted field is not closed.');row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows;}
export function tabular(text){if(/^\s*[\[{]/.test(text)){const j=JSON.parse(text);const a=Array.isArray(j)?j:j.transactions;if(!Array.isArray(a)||!a.length||!a.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))throw Error('JSON must contain a nonempty transaction array.');const headers=[...new Set(a.flatMap(Object.keys))];return {headers,rows:a.map((r,i)=>({row:i+1,values:headers.map(k=>r[k]??'')}))};}const a=parseDelimited(text);if(a.length<2)throw Error('Add a header and at least one data row. Use CSV, tab-separated text, or transaction JSON.');return {headers:a[0],rows:a.slice(1).map((r,i)=>({row:i+2,values:r}))};}
export function mapRows(parsed,map,opts){const accepted=[],rejected=[];for(const r of parsed.rows){const get=k=>map[k]!==''&&map[k]!==undefined?r.values[Number(map[k])]??'':'';try{const date=dateISO(get('date'),opts.dateFormat);if(!date)throw Error('Date is missing or ambiguous. Select the correct date format.');const description=String(get('description')).trim();if(!description)throw Error('Description is missing.');let amount;if((map.credit!==''&&map.credit!==undefined)||(map.debit!==''&&map.debit!==undefined)){const cr=cents(get('credit')),dr=cents(get('debit'));if(cr!==null&&cr!==0&&dr!==null&&dr!==0)throw Error('Both credit and debit contain values.');if((cr??0)<0||(dr??0)<0)throw Error('Credit and debit columns must contain positive values.');amount=(cr??0)-(dr??0);}else{amount=cents(get('amount'));const direction=String(get('direction')).trim().toLowerCase();if(direction){if(!['credit','cr','deposit','debit','dr','withdrawal'].includes(direction))throw Error('Unknown direction. Use credit or debit.');amount=amount===null?null:Math.abs(amount)*(['debit','dr','withdrawal'].includes(direction)?-1:1);}else if(opts.amountMode==='reverse'&&amount!==null)amount=-amount;}
if(!amount)throw Error('Amount is missing or zero.');const account=maskAccount(String(get('account')||opts.account||'UNVERIFIED').trim());const sourceRef=String(get('reference')||`row ${r.row}`);const status=String(get('status')||'posted').toLowerCase();if(!['posted','pending'].includes(status))throw Error('Status must be posted or pending.');accepted.push({id:uid(),sourceId:opts.sourceId,sourceRef,sourceRow:r.row,date,amount,description,entity:String(get('entity')||'').trim(),account,bankId:String(get('bankId')||''),status,cleared:false,tag:'UNVERIFIED',evidenceNote:'',positionId:'',raw:r.values});}catch(e){rejected.push({row:r.row,reason:e.message,values:r.values});}}return {accepted,rejected};}
export function searchRows(review,f={}){const aliases=terms(f.q||'');return searchIndex(review).filter(({row:t,text})=>(!aliases||aliases.some(alias=>text.includes(alias)))&&(!f.account||t.account===f.account)&&(!f.start||t.date>=f.start)&&(!f.end||t.date<=f.end)&&(!f.direction||(f.direction==='credit'?t.amount>0:t.amount<0))&&(!f.tag||t.tag===f.tag)).map(entry=>entry.row);}
export function sevenDayRows(review,f){const selected=searchRows(review,f).filter(t=>t.amount<0&&t.status==='posted');if(!selected.length)return {anchor:null,start:null,rows:[]};const anchor=selected[0];const start=shiftDate(anchor.date,-7);return {anchor,start,rows:review.transactions.filter(t=>t.date>=start&&t.date<anchor.date&&(!f.account||t.account===f.account)).sort((a,b)=>a.date.localeCompare(b.date))};}
export function changedPayments(rows){const groups=new Map();for(const t of rows.filter(t=>t.amount<0&&t.status==='posted')){const key=[t.account,t.positionId||t.entity||t.description].join('|');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);}return [...groups].flatMap(([key,a])=>{a.sort((x,y)=>x.date.localeCompare(y.date));return a.slice(1).flatMap((t,i)=>{const prev=a[i];const delta=Math.abs(t.amount)-Math.abs(prev.amount);if(Math.abs(delta)*10<=Math.abs(prev.amount))return [];const run=a.slice(i+1,i+4);return [{key,previous:prev,current:t,delta,percent:delta/Math.abs(prev.amount)*100,sustained:run.length===3&&run.every(x=>x.cleared&&x.amount===t.amount),txIds:run.map(x=>x.id)}];});});}
export function reconcile(review,p){const rows=review.transactions.filter(t=>t.status==='posted'&&t.account===p.account&&t.date>=p.start&&t.date<=p.end);const credits=rows.filter(t=>t.amount>0).reduce((s,t)=>s+t.amount,0);const debits=-rows.filter(t=>t.amount<0).reduce((s,t)=>s+t.amount,0);const difference=p.beginning===null||p.ending===null?null:p.beginning+credits-debits-p.ending;return {rows,credits,debits,difference,result:difference===null||!p.complete?'UNVERIFIED':Math.abs(difference)<=5?'PASS':'BREAK'};}
export function validateLedger(review){const errors=[],ids=new Set(),sourceIds=new Set(review.sources.map(s=>s.id));for(const t of review.transactions){if(ids.has(t.id))errors.push('Duplicate transaction ID: '+t.id);ids.add(t.id);if(!dateISO(t.date)||!Number.isSafeInteger(t.amount)||t.amount===0)errors.push('Invalid date or amount: '+t.id);if(!sourceIds.has(t.sourceId)||!t.sourceRef)errors.push('Missing source reference: '+t.id);if(!(t.amount>0?CREDIT_TAGS:DEBIT_TAGS).includes(t.tag))errors.push('Category/direction mismatch: '+t.id);if(t.tag!=='UNVERIFIED'&&!t.evidenceNote.trim())errors.push('Classification has no evidence note: '+t.id);if(t.tag==='MCA'&&!t.positionId)errors.push('MCA row has no position ID: '+t.id);if(!['posted','pending'].includes(t.status)||typeof t.cleared!=='boolean'||(t.status==='pending'&&t.cleared))errors.push('Invalid posting or clearance status: '+t.id);}return errors;}
export function chainResult(review,c){const find=id=>review.transactions.find(t=>t.id===id);const ret=find(c.returnId),original=find(c.originalId),retries=c.retryIds.map(find).filter(Boolean);const principal=original?Math.abs(original.amount):null;const deadline=ret?businessAfter(ret.date,2):null;const timely=retries.find(t=>ret&&principal!==null&&t.cleared&&t.status==='posted'&&t.amount<0&&Math.abs(t.amount)>=principal&&t.date>=ret.date&&t.date<=deadline&&t.account===original.account&&ret.account===original.account&&c.linkEvidence.trim());return {original,ret,retries,principal,deadline,cure:!original||!ret||!c.linkEvidence.trim()?'UNKNOWN':timely?'Y':c.windowCovered?'N':'UNKNOWN',cureDate:timely?.date??null};}
export function newReview(name){return {id:uid(),name,created:new Date().toISOString(),updated:new Date().toISOString(),sources:[],transactions:[],periods:[],chains:[],savedViews:[],primaryAccount:'',notes:''};}
export const metric=(n=null,status=n===null?'UNAVAILABLE':'OBSERVED',detail='',evidence_ids=[])=>({cents:n,status,detail,evidence_ids});
export const emptyReason='Coverage, source classification, and independent review are incomplete.';

// Figure-to-source tracing. An engine ID cited in a report table resolves only when exactly one engine classification
// carries it and its source reference links one-to-one to a Desk row (engineLinks). Anything else stays unresolved:
// the Desk says so and never points at a nearby row.
const citationIndexes=new WeakMap();
export function engineCitations(review){
  const engine=review.engineReport,links=engineLinks(review);
  if(!links)return;
  const cached=citationIndexes.get(review);
  if(cached?.engine===engine&&cached.links===links)return cached.citations;
  const rows=new Map(),bySuffix=new Map();
  for(const item of engine.audit.transactions){
    const id=item?.txn_id;
    if(typeof id!=='string'||!/-[0-9a-f]{12}$/.test(id))continue;
    if(rows.has(id)){rows.set(id,null);continue;}
    const link=links.get(item.source_ref);
    rows.set(id,link&&link.item===item?link.row:null);
    const suffix=id.slice(-12);
    if(!bySuffix.has(suffix))bySuffix.set(suffix,[]);
    bySuffix.get(suffix).push(id);
  }
  const citations={rows,bySuffix};
  citationIndexes.set(review,{engine,links,citations});
  return citations;
}
// Splits report text into plain text and the engine IDs it cites. Only IDs from this report's classifications count,
// matched whole: engine IDs can contain spaces and dots ("file statement.csv-0123456789ab").
export function citedSegments(text,citations){
  const out=[];let at=0;
  if(citations)for(const m of String(text).matchAll(/[0-9a-f]{12}(?![0-9A-Za-z_])/g)){
    const end=m.index+12;
    const id=(citations.bySuffix.get(m[0])||[]).filter(x=>text.slice(end-x.length,end)===x&&!/[\w.-]/.test(text[end-x.length-1]||'')).sort((a,b)=>b.length-a.length)[0];
    if(!id||end-id.length<at)continue;
    if(end-id.length>at)out.push({text:text.slice(at,end-id.length)});
    out.push({id});at=end;
  }
  if(at<text.length)out.push({text:text.slice(at)});
  return out;
}
// Finds the line in an exparsed source's evidence text that holds a Desk row: the row's file block ("=== <file>"),
// then its column line, then the row's position. The line must parse back to the row's date, amount, page and
// description. Returns {line,lines} or {reason}: 'source' (not exparsed rows), 'file' (block not found exactly once),
// 'row' (no line at that position), 'mismatch' (the line holds something else), 'preview' (past the preview limit).
export function locateSourceLine(text,row,limit=150000){
  const n=Number(String(row?.sourceRef||'').match(/row (\d+)$/)?.[1]);
  if(typeof text!=='string'||!row?.exparsedFile||!n)return {reason:'source'};
  const lines=text.split('\n'),header='=== '+row.exparsedFile;
  const starts=lines.flatMap((l,i)=>l===header?[i]:[]);
  if(starts.length!==1)return {reason:'file'};
  let end=lines.findIndex((l,i)=>i>starts[0]&&l.startsWith('=== '));
  if(end<0)end=lines.length;
  const columns=lines.findIndex((l,i)=>i>starts[0]&&i<end&&l.startsWith('date|'));
  const line=columns<0?-1:columns+n;
  if(line<0||line>=end)return {reason:'row'};
  const p=lines[line].split('|');
  let amount=null;try{amount=cents(p[2]??'');}catch{}
  if(p[0]!==row.date||amount!==row.amount||(p[5]??'').trim()!==row.description||(p[4]??'')!==String(row.raw?.[4]??''))return {reason:'mismatch'};
  const offset=lines.slice(0,line).reduce((s,l)=>s+l.length+1,0);
  if(offset+lines[line].length>limit)return {reason:'preview'};
  return {line,lines};
}

// Issue #1 / 5e: which report state the Desk shows. reportView checks needsUnderwriting first, so it wins here too.
// A Desk save that discards the report deletes engineReport and sets needsUnderwriting: no stale report stays on
// screen, and nothing records when it was discarded.
export function snapshotState(review){
  if(review?.needsUnderwriting)return {state:'discarded'};
  const engine=review?.engineReport;
  if(!engine)return {state:null};
  const at=engine.ledger?.exportedAt;
  return {state:'current',exportedAt:typeof at==='string'&&!Number.isNaN(Date.parse(at))?at:null};
}

// Issue #2: the ledger rows behind each Table 2 month figure. Per calendar month the engine sums all credits (Gross
// Credits), the credits it tagged STRIP_* (Stripped Inflows) and the rest (True Revenue), over its primary account when
// it names one (audit.primary_account) and over every account otherwise. Tags are final before revenue(), and
// audit.transactions carries them. A figure gets its rows only when every engine classification links to exactly one
// Desk row (an unlinked item could fall in any month), each credit's account is known, and the rows' cents equal the
// printed figure: exactly when it prints cents ("$24,250.00"), rounded half up when it prints whole dollars ("$24,250").
// Otherwise: a reason, never a guess.
export const T2_COLUMNS=['Gross Credits','Stripped Inflows','True Revenue'];
const T2_FIGURE=/^\$(\d{1,3}(?:,\d{3})*)(?:\.(\d{2}))?(?=$| \()/;
function printedFigure(text){
  const m=T2_FIGURE.exec(String(text??''));
  if(!m)return null;
  const whole=Number(m[1].replaceAll(',',''));
  return m[2]===undefined?{dollars:whole}:{cents:whole*100+Number(m[2])};
}
const matchesPrinted=(printed,total)=>printed!==null&&(printed.cents!==undefined?printed.cents===total:printed.dollars===Math.floor((total+50)/100));
const drillIndexes=new WeakMap();
export function table2Drill(review){
  const engine=review.engineReport,links=engineLinks(review);
  if(!links)return {reason:'stale'};
  const cached=drillIndexes.get(review);
  if(cached?.engine===engine&&cached.links===links)return cached.drill;
  const drill=buildTable2Drill(engine,links);
  drillIndexes.set(review,{engine,links,drill});
  return drill;
}
function buildTable2Drill(engine,links){
  const t2=Array.isArray(engine.tables)?engine.tables.find(t=>typeof t?.title==='string'&&t.title.startsWith('Table 2 ')):null;
  const months=engine.audit.months;
  if(!t2||!Array.isArray(t2.columns)||!Array.isArray(t2.rows)||!Array.isArray(months))return {reason:'shape'};
  const col=Object.fromEntries(['Month',...T2_COLUMNS].map(c=>[c,t2.columns.indexOf(c)]));
  if(Object.values(col).some(i=>i<0))return {reason:'shape'};
  const items=engine.audit.transactions;
  const unlinked=items.filter(item=>links.get(item?.source_ref)?.item!==item).length;
  if(unlinked)return {reason:'unlinked',unlinked};
  // The engine's account per statement file is its adapter's: accountKey, else accountLast4, else "file <name>".
  const primary=engine.audit.primary_account;
  let inScope=()=>true;
  if(primary!==undefined&&primary!==null){
    const accountOf=new Map();
    for(const f of Array.isArray(engine.ledger?.files)?engine.ledger.files:[]){
      const id=String(f?.accountKey||f?.accountLast4||`file ${f?.name}`);
      if(accountOf.has(f?.name)&&accountOf.get(f.name)!==id)return {reason:'scope'};
      accountOf.set(f?.name,id);
    }
    inScope=row=>accountOf.has(row.exparsedFile)?accountOf.get(row.exparsedFile)===String(primary):null;
  }
  const byMonth=new Map();
  for(const item of items){
    const row=links.get(item.source_ref).row;
    if(!(row.amount>0))continue;
    const scoped=inScope(row);
    if(scoped===null)return {reason:'scope'};
    if(!scoped)continue;
    const k=row.date.slice(0,7);
    if(!byMonth.has(k))byMonth.set(k,{'Gross Credits':[],'Stripped Inflows':[],'True Revenue':[]});
    const m=byMonth.get(k);
    m['Gross Credits'].push(row);
    m[String(item.tag).startsWith('STRIP_')?'Stripped Inflows':'True Revenue'].push(row);
  }
  const cells=new Map();
  months.forEach((month,i)=>{
    const cellsRow=t2.rows[i];
    if(!cellsRow||cellsRow[col.Month]!==month?.month||!/^\d{4}-\d{2}$/.test(String(month.key)))return;
    for(const column of T2_COLUMNS){
      const rows=byMonth.get(month.key)?.[column]??[];
      const total=rows.reduce((s,t)=>s+t.amount,0);
      if(!matchesPrinted(printedFigure(cellsRow[col[column]]),total))continue;
      cells.set(i+'|'+column,{row:i,month:month.month,column,ids:rows.map(t=>t.id),text:cellsRow[col[column]]});
    }
  });
  return {cells};
}
