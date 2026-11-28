// PR #24: #2 Table 2 figures map to exactly their engine credits; #1 / 5e the snapshot state; export stays plain.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../desk/core.js';
import {convertHandoff} from '../desk/exparsed-import.js';
import {engineBody, engineHTML} from '../desk/engine-report.js';

const dash='—', sha='a'.repeat(64);
const COLS2=['Month','Days Counted','Gross Credits','Stripped Inflows','True Revenue','Counted?'];
const MONTHS=[{key:'2026-01',month:'Jan-26'},{key:'2026-02',month:'Feb-26'}];
// Two statements on two accounts, both with January credits; one February credit; one debit.
const FILES=[
  ['a.csv',['2026-01-05|credit|1200.49||1|CARD SETTLEMENT','2026-01-06|debit|-250.00||1|ACH DEBIT ACME','2026-01-08|credit|250.00||1|ACH RETURN R01 ACME','2026-02-02|credit|900.00||2|CARD SETTLEMENT'],'1111'],
  ['b.csv',['2026-01-07|credit|5000.00||1|WIRE FROM OWNER','2026-01-09|credit|300.00||1|MOBILE DEPOSIT'],'2222']];
// Engine order (by date). Jan: gross 6,750.49 · stripped 5,250 · true 1,500.49. Feb: 900 · 0 · 900.
const ITEMS=[['a.csv p1 r1','REV_PROCESSOR'],['a.csv p1 r2','MCA_ACME'],['b.csv p1 r1','STRIP_OWNER'],['a.csv p1 r3','STRIP_RECREDIT'],['b.csv p1 r2','REV_DEPOSIT'],['a.csv p2 r4','REV_PROCESSOR']];
const T2=[['Jan-26','31','$6,750','$5,250 (STRIP_OWNER)','$1,500','Yes'],['Feb-26','1','$900','$0','$900','No'],
  ['TOR',dash,dash,dash,'$1,200',dash],['Last-3 Avg',dash,dash,dash,'$1,200',dash],['BASIS',dash,dash,dash,'$1,200',dash]];
function review({files=FILES,items=ITEMS,t2=T2,months=MONTHS}={}){
  const entries=convertHandoff({format:'exparsed-handoff-v1',id:'p1',sentAt:'2026-02-03T00:00:00Z',originals:[],
    ledger:{format:'ledger-v1',files:files.map(([name,rows,last4])=>({name,accountLast4:last4,status:'verified',class:'csv',rows,columns:'date|section|amount|balance|page|description'}))}});
  const r=C.newReview('Synthetic');r.sources=entries.map(e=>e.source);r.transactions=entries.flatMap(e=>e.accepted);
  r.engineReport={ledger:{exportedAt:'2026-02-03T10:15:00.000Z'},tables:[{title:'Table 2 — Monthly Revenue',columns:COLS2,rows:t2}],
    audit:{months,transactions:items.map(([source_ref,tag],n)=>({txn_id:'t'+n,source_ref,tag,tag_source:'rule'}))}};
  return r;
}
const ids=(r,refs)=>refs.map(ref=>r.transactions.find(t=>t.engineSourceRef===ref).id).sort();
const got=(d,key)=>d.cells.get(key)?.ids.slice().sort();

test('each Table 2 month figure maps to exactly its engine credits, across files and accounts', () => {
  const r=review(), d=C.table2Drill(r);
  assert.deepEqual(got(d,'0|Gross Credits'),ids(r,['a.csv p1 r1','a.csv p1 r3','b.csv p1 r1','b.csv p1 r2']));
  assert.deepEqual(got(d,'0|Stripped Inflows'),ids(r,['a.csv p1 r3','b.csv p1 r1']));
  assert.deepEqual(got(d,'0|True Revenue'),ids(r,['a.csv p1 r1','b.csv p1 r2']));
  assert.deepEqual(got(d,'1|Gross Credits'),ids(r,['a.csv p2 r4']));
  assert.deepEqual(got(d,'1|Stripped Inflows'),[]);          // $0: a proven empty set; the Desk shows no button
  assert.equal(new Set(d.cells.get('0|Gross Credits').ids.map(id=>r.transactions.find(t=>t.id===id).account)).size,2);
  // Never the debit, Days Counted, Counted?, or the TOR / Last-3 Avg / BASIS averages.
  assert.ok(![...d.cells.values()].some(c=>c.ids.includes(ids(r,['a.csv p1 r2'])[0])));
  assert.deepEqual([...d.cells.keys()].sort(),['0|Gross Credits','0|Stripped Inflows','0|True Revenue','1|Gross Credits','1|Stripped Inflows','1|True Revenue']);
});

test('rows open only when their cents equal the printed figure: exact cents, or whole dollars rounded half up', () => {
  // The workbench engine prints cents and compares exactly; an older engine prints whole dollars.
  const cents=structuredClone(T2); cents[0][2]='$6,750.49'; cents[0][3]='$5,250.00 (STRIP_OWNER)'; cents[0][4]='$1,500.49'; cents[1][3]='$0.00';
  const exact=C.table2Drill(review({t2:cents}));
  assert.ok(['0|Gross Credits','0|Stripped Inflows','0|True Revenue','1|Stripped Inflows'].every(k=>exact.cells.has(k)));
  assert.deepEqual(exact.cells.get('1|Stripped Inflows').ids,[]);
  const off=structuredClone(cents); off[0][2]='$6,750.48'; off[0][4]='UNAVAILABLE';
  const d=C.table2Drill(review({t2:off}));
  assert.equal(d.cells.has('0|Gross Credits'),false);       // one cent short: no link
  assert.equal(d.cells.has('0|True Revenue'),false);        // a gap label is not a figure
  assert.equal(d.cells.has('0|Stripped Inflows'),true);
  const dollars=structuredClone(T2); dollars[0][2]='$6,751';
  assert.equal(C.table2Drill(review({t2:dollars})).cells.has('0|Gross Credits'),false);
  const files=structuredClone(FILES); files[0][1][0]=files[0][1][0].replace('1200.49','1200.50');
  const up=structuredClone(T2); up[0][2]='$6,751'; up[0][4]='$1,501';
  assert.ok(['0|Gross Credits','0|True Revenue'].every(k=>C.table2Drill(review({files,t2:up})).cells.has(k)));
});

test('one engine classification without exactly one Desk row turns every Table 2 link off', () => {
  assert.deepEqual(C.table2Drill(review({items:[...ITEMS,['c.csv p1 r1','REV_DEPOSIT']]})),{reason:'unlinked',unlinked:1});
  const shared=review(); shared.transactions[1].engineSourceRef=shared.transactions[0].engineSourceRef;
  assert.equal(C.table2Drill(shared).reason,'unlinked');
  const stale=review(); stale.needsUnderwriting=true;
  assert.deepEqual(C.table2Drill(stale),{reason:'stale'});
  const old=review(); delete old.engineReport.audit.months;
  assert.deepEqual(C.table2Drill(old),{reason:'shape'});
});

test('Desk rows the engine dropped or scoped out stay out; a row that is not its month gets no links', () => {
  const files=[...FILES,['a-copy.csv',['2026-01-05|credit|1200.49||1|CARD SETTLEMENT'],'1111']];
  assert.equal(C.table2Drill(review({files})).cells.get('0|Gross Credits').ids.length,4);
  const t2=structuredClone(T2); [t2[0],t2[1]]=[t2[1],t2[0]];
  assert.equal(C.table2Drill(review({t2})).cells.size,0);
  // With a primary account the engine sums only its credits; the ledger files say which account each file is.
  const scoped=structuredClone(T2); scoped[0][2]='$1,450.49'; scoped[0][3]='$250.00 (STRIP_RECREDIT)'; scoped[0][4]='$1,200.49';
  const r=review({t2:scoped});
  Object.assign(r.engineReport.ledger,{files:FILES.map(([name,,last4])=>({name,accountLast4:last4}))});
  r.engineReport.audit.primary_account='1111';
  const d=C.table2Drill(r);
  assert.deepEqual(got(d,'0|Gross Credits'),ids(r,['a.csv p1 r1','a.csv p1 r3']));
  assert.deepEqual(got(d,'0|Stripped Inflows'),ids(r,['a.csv p1 r3']));
  assert.deepEqual(got(d,'0|True Revenue'),ids(r,['a.csv p1 r1']));
  const unknown=review({t2:scoped});
  Object.assign(unknown.engineReport.ledger,{files:[{name:'a.csv',accountLast4:'1111'}]});
  unknown.engineReport.audit.primary_account='1111';
  assert.deepEqual(C.table2Drill(unknown),{reason:'scope'});   // b.csv's account is unknown: no guess
});

test('the snapshot stamp follows the Desk report state, discarded first', () => {
  const r=review();
  assert.deepEqual(C.snapshotState(r),{state:'current',exportedAt:'2026-02-03T10:15:00.000Z'});
  r.engineReport.ledger.exportedAt='not a date';
  assert.deepEqual(C.snapshotState(r),{state:'current',exportedAt:null});
  r.needsUnderwriting=true; delete r.engineReport;            // what persist() leaves after a discarding save
  assert.deepEqual(C.snapshotState(r),{state:'discarded'});
  assert.deepEqual(C.snapshotState(C.newReview('V2.7 path')),{state:null});
});

const T=(title,columns,rows)=>({title,columns,rows});
const full=()=>({format:'exparsed-underwriting-report-v1',ledger:{format:'ledger-v1',files:[],exportedAt:'2026-02-03T10:15:00.000Z'},judgments:null,
  questions:{ledger_sha256:sha,questions:[]},
  audit:{report_gate:'PASS',ledger_sha256:sha,policy_version:'p',engine_version:'e',capacity:{status:'YES',binding:'Room'},questions_open:[],transactions:[],months:MONTHS,
    narrative:{core:'c',will:'w',peak:'p',flip:'f',commingling:'m',accounts:'a'}},
  tables:['1 — Coverage & Integrity','2 — Monthly Revenue','3 — Streams','4 — Live Stack','4b — Peak MCA Load','5 — Obligations','6 — Payment Ceiling','7 — RETURN/OD/BOUNCE Log','8 — Conclusion','9 — Liquidity Stress']
    .map(t=>t.startsWith('2 ')?T('Table '+t,COLS2,T2):T('Table '+t,['A'],[['x']]))});

test('the figure hook is Desk only: without it, and in the export, Table 2 stays plain', () => {
  const r=full(), o={anchors:true,provenance:true,typeset:true};
  assert.equal(engineBody(r,{...o,figure:(t,row,col,html)=>html}),engineBody(r,o));
  const seen=[];engineBody(r,{typeset:true,figure:(t,row,col,html)=>{if(t==='2'&&row===0)seen.push(col);return html;}});
  assert.deepEqual(seen,COLS2);
  assert.doesNotMatch(engineHTML(r,{reviewName:'Synthetic',exportedAt:'2026-02-03T11:00:00Z'}),
    /t2-drill|data-drill|drill-chip|<button|snapshot-stamp|Current snapshot|No current snapshot/);
});
