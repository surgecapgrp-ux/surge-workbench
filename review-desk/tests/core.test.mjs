import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../dist/core.js';
import {buildReport,validateReport,reportHTML,TABLES} from '../dist/report.js';
function fixture(){const r=C.newReview('Synthetic test');r.sources=[{id:'s1',name:'test.csv',kind:'csv',account:'Operating',pages:null,gaps:'Incomplete period',text:'test',raw:'test',added:'2026-01-01'}];return r;}
function tx(over={}){return {id:C.uid(),sourceId:'s1',sourceRef:'row 2',sourceRow:2,date:'2026-01-05',amount:-25000,description:'Capital payment',entity:'Capital',account:'Operating',bankId:'',status:'posted',cleared:false,tag:'UNVERIFIED',evidenceNote:'',positionId:'',raw:[],...over}}
const mapping={date:'0',description:'1',amount:'2',account:'3',credit:'',debit:'',direction:'',reference:'',entity:'',bankId:'',status:''};
test('exact cents and invalid precision',()=>{assert.equal(C.cents('12,345.67'),1234567);assert.equal(C.cents('(0.01)'),-1);assert.equal(C.cents(''),null);assert.throws(()=>C.cents('1.005'));assert.equal(C.cents('-$1.20'),-120)});
test('date conventions reject ambiguity and impossible dates',()=>{assert.equal(C.dateISO('01/02/2026'),null);assert.equal(C.dateISO('01/02/2026','MDY'),'2026-01-02');assert.equal(C.dateISO('01/02/2026','DMY'),'2026-02-01');assert.equal(C.dateISO('2026-02-30'),null)});
test('CSV escaped quotes, embedded line breaks, and rejection log',()=>{const p=C.tabular('date,description,amount,account\n2026-01-05,"ACME, "+"",-25.12,Operating'.replace('"+"','""'));assert.equal(p.rows.length,1);const parsed=C.tabular('date,description,amount,account\n2026-01-05,"First\nsecond",-25.12,A\nbad,Unknown,4.00,A');const mapped=C.mapRows(parsed,mapping,{sourceId:'s1',dateFormat:'ISO'});assert.equal(mapped.accepted.length,1);assert.equal(mapped.rejected.length,1);assert.equal(mapped.accepted[0].amount,-2512);assert.equal(mapped.accepted[0].sourceRef,'row 2');assert.equal(mapped.accepted[0].tag,'UNVERIFIED')});
test('credit/debit columns cannot mix two nonzero values',()=>{const p=C.tabular('date,description,credit,debit\n2026-01-05,Test,100,50');const result=C.mapRows(p,{...mapping,credit:'2',debit:'3',account:''},{sourceId:'s1'});assert.equal(result.accepted.length,0);assert.match(result.rejected[0].reason,/Both/)});
test('search matches aliases and preserves both directions',()=>{const r=fixture();r.transactions=[tx({description:'NORTH STAR CAPITAL',amount:10000}),tx({description:'North-Star payment'}),tx({description:'Payroll'})];assert.equal(C.searchRows(r,{q:'northstar'}).length,2);assert.equal(C.searchRows(r,{q:'nomatch | payroll'}).length,1)});
test('seven-day window excludes anchor day and includes all relevant surrounding activity',()=>{const r=fixture();r.transactions=[tx({date:'2026-01-10'}),tx({date:'2026-01-03',amount:10000,description:'Customer'}),tx({date:'2026-01-02',amount:10000,description:'Customer'})];const v=C.sevenDayRows(r,{q:'Capital'});assert.equal(v.start,'2026-01-03');assert.equal(v.rows.length,1);assert.equal(v.anchor.date,'2026-01-10')});
test('reconciliation includes reversals and excludes pending',()=>{const r=fixture();r.transactions=[tx({amount:10000}),tx({amount:-2500}),tx({amount:-999999,status:'pending'})];const p={account:'Operating',start:'2026-01-01',end:'2026-01-31',beginning:10000,ending:17500,complete:true};assert.equal(C.reconcile(r,p).result,'PASS');assert.equal(C.reconcile(r,{...p,ending:17506}).result,'BREAK');assert.equal(C.reconcile(r,{...p,complete:false}).result,'UNVERIFIED')});
test('category validator blocks debit revenue and MCA without a position',()=>{const r=fixture();r.transactions=[tx({tag:'REV_ACH',evidenceNote:'note'})];assert.match(C.validateLedger(r).join(),/Category/);r.transactions[0].tag='MCA';assert.match(C.validateLedger(r).join(),/position/)});
test('changed-payment threshold is strictly greater than 10 percent',()=>{const a=[tx({amount:-10000}),tx({amount:-9000,date:'2026-01-06'})];assert.equal(C.changedPayments(a).length,0);a[1].amount=-8999;assert.equal(C.changedPayments(a).length,1)});
test('sustained changes require three cleared payments',()=>{const a=[tx({amount:-10000}),...['06','07','08'].map(d=>tx({amount:-8000,date:'2026-01-'+d,cleared:true}))];assert.equal(C.changedPayments(a)[0].sustained,true);a[3].cleared=false;assert.equal(C.changedPayments(a)[0].sustained,false)});
test('strict cure starts on return date and requires clearance',()=>{const r=fixture();r.transactions=[tx({id:'a',date:'2026-01-08'}),tx({id:'b',date:'2026-01-09',amount:25000}),tx({id:'c',date:'2026-01-13',cleared:true})];const c={originalId:'a',returnId:'b',retryIds:['c'],linkEvidence:'Matched obligation',windowCovered:true};assert.equal(C.chainResult(r,c).deadline,'2026-01-13');assert.equal(C.chainResult(r,c).cure,'Y');r.transactions[2].date='2026-01-14';assert.equal(C.chainResult(r,c).cure,'N');c.windowCovered=false;assert.equal(C.chainResult(r,c).cure,'UNKNOWN')});
test('empty report is complete and never invents zero capacity',()=>{const r=buildReport(fixture());assert.deepEqual(validateReport(r),[]);assert.equal(r.decision.verdict,'INSUFFICIENT DATA');assert.equal(r.capacity.headline_monthly.cents,null);assert.equal(TABLES.length,10);const html=reportHTML(r);for(const t of TABLES)assert.ok(html.includes('id="table-'+t[0]+'"'));assert.ok(html.includes('id="report-data"'))});
test('required fields, types, and fixed narratives cannot be omitted',()=>{const r=buildReport(fixture());delete r.conclusion.commingling;assert.match(validateReport(r).join(),/required field/);assert.throws(()=>reportHTML(r),/Export blocked/)});
test('unknown credits block true revenue and qualifying months',()=>{const f=fixture();f.primaryAccount='Operating';f.transactions=[tx({amount:10000})];f.periods=[{account:'Operating',start:'2026-01-01',end:'2026-01-31',beginning:0,ending:10000,complete:true,reference:'page 1'}];const r=buildReport(f);assert.equal(r.revenue.months[0].true_revenue.cents,null);assert.equal(r.revenue.qualifying_month_count,0);assert.deepEqual(validateReport(r),[])});
test('supported complete-month credit tags yield same-scope revenue',()=>{const f=fixture();f.primaryAccount='Operating';f.transactions=[tx({amount:10000,tag:'REV_ACH',evidenceNote:'Customer receipt'}),tx({amount:2000,tag:'STRIP_REFUND',evidenceNote:'Refund notice'})];f.periods=[{account:'Operating',start:'2026-01-01',end:'2026-01-31',beginning:0,ending:12000,complete:true,reference:'page 1'}];const r=buildReport(f);assert.equal(r.revenue.months[0].true_revenue.cents,10000);assert.equal(r.revenue.qualifying_month_count,1);assert.equal(r.revenue.streams[0].qualifying_month_total.cents,10000);assert.equal(r.decision.verdict,'INSUFFICIENT DATA');assert.deepEqual(validateReport(r),[])});
test('HTML escapes hostile source strings and safe embedded JSON',()=>{const f=fixture();f.name='</script><script>alert(1)</script>';f.transactions=[tx({description:'<img src=x onerror=alert(2)>'})];const html=reportHTML(buildReport(f));assert.ok(!html.includes('<img src=x'));assert.ok(!html.includes('<script>alert'));const data=html.match(/<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/)[1];assert.equal(JSON.parse(data).report_meta.merchant_name,f.name)});

test('Unicode search retains letters and numbers and ignores empty aliases',()=>{
  const r=C.newReview('Search');
  r.transactions=[tx({description:'大阪商店 ১২৩'}),tx({description:'Café deposit'})];
  for(const [q,n] of [['不存在',0],['大阪',1],['১২৩',1],['cafe',1],['!!!',0],['|||',0],['大阪 | !!!',1],[' ',2]]){
    assert.equal(C.searchRows(r,{q}).length,n,q);
    assert.equal(r.transactions.filter(row=>C.matches(row,q)).length,n,q);
  }
});

test('engine classifications require an unambiguous reference in the current report',()=>{
  const r=C.newReview('Judgments');
  r.transactions=['a','b','b','c'].map(engineSourceRef=>tx({engineSourceRef}));
  const judgment=ref=>({source_ref:ref,tag:'REV_DEPOSIT',tag_source:'judgment'});
  r.engineReport={audit:{transactions:['a','b','c','c'].map(judgment)}};
  const links=C.engineLinks(r);
  assert.equal(links.get('a').row,r.transactions[0]);
  assert.equal(links.get('a').item.tag_source,'judgment');
  assert.equal(links.get('b'),null);
  assert.equal(links.get('c'),null);
  delete r.engineReport;
  assert.equal(C.engineLinks(r),undefined);
});
