import test from 'node:test';import assert from 'node:assert/strict';import * as C from '../dist/core.js';import {buildReport,validateReport,reportHTML} from '../dist/report.js';
test('account mask retains distinct identity for equal last-four digits',()=>{const a=C.maskAccount('1111111234'),b=C.maskAccount('2222221234');assert.notEqual(a,b);assert.ok(a.includes('1234'));assert.ok(!a.includes('111111'));});
test('category isolation rejects owner draws in O',()=>{const r=buildReport(C.newReview('test'));r.obligations.rows=[{category:'OWNER_DRAW',monthly_average:C.metric(10000),counterparty_or_basis:'x',account_ids:[],qualifying_months:[],transaction_count:1,ambiguous:false,included_in_o:true,evidence_ids:[],notes:'x'}];assert.match(validateReport(r).join(),/mixed into non-MCA/)});
test('malformed capacity arithmetic fails validation',()=>{const r=buildReport(C.newReview('test'));r.capacity.basis_r=C.metric(100000);r.capacity.live_stack_s=C.metric(25000);r.capacity.room_a=C.metric(76000);assert.match(validateReport(r).join(),/Capacity identity fails/)});
test('broken source evidence and false YES fail validation',()=>{const r=buildReport(C.newReview('test'));r.decision.verdict='YES';r.capacity.headline_monthly.evidence_ids=['missing'];const e=validateReport(r).join();assert.match(e,/broken evidence link/);assert.match(e,/Unsupported YES/);});
test('cure cannot borrow a retry from another account',()=>{const r=C.newReview('test');r.transactions=[{id:'a',date:'2026-01-08',amount:-10000,account:'A'},{id:'b',date:'2026-01-09',amount:10000,account:'A'},{id:'c',date:'2026-01-12',amount:-10000,account:'B',status:'posted',cleared:true}];assert.equal(C.chainResult(r,{originalId:'a',returnId:'b',retryIds:['c'],linkEvidence:'Source note',windowCovered:false}).cure,'UNKNOWN')});

test('manual import rejects ambiguous separators and retains the masked source account',()=>{
  const account=C.maskAccount('12000002');
  const values=value=>['2026-01-02','Synthetic deposit',value];
  const rows=['12,34','$1,234.56','1 23','(1,234.56)'].map((v,i)=>({row:i+1,values:values(v)}));
  const result=C.mapRows({rows},{date:0,description:1,amount:2},{account,sourceId:'source'});
  assert.deepEqual(result.rejected.map(r=>r.row),[1,3]);
  assert.deepEqual(result.accepted.map(r=>r.amount),[123456,-123456]);
  assert.ok(result.accepted.every(r=>r.account===account));
});

test('a positive imported verdict needs distinct supported months and matching capacity',()=>{
  const r=buildReport(C.newReview('Synthetic'));
  const metric=C.metric;
  r.decision.verdict='YES';
  r.coverage.attribution_gate.result='PASS';
  r.mca_stack.material_unresolved_exposure=false;
  r.revenue.qualifying_month_count=2;
  r.capacity.headline_monthly=r.decision.headline_monthly=metric(6000);
  assert.throws(()=>reportHTML(r),/Qualifying month count/);
  for(const [month,days] of [['2026-01',31],['2026-02',28]]){
    const id='E-'+month;
    r.evidence.items.push({evidence_id:id,source_file:'statement',page_or_row:'row 1',tx_id:month,
      account_id:'operating',date:month+'-02',original_descriptor:'Receipt',supported_claim:'Revenue',amount:metric(10000)});
    r.revenue.months.push({month,qualifying:true,covered_calendar_days:days,covered_business_days:20,
      gross_credits:metric(10000),stripped_inflows:metric(0),true_revenue:metric(10000),
      strip_components:[],exclusion_reason:'',evidence_ids:[id]});
  }
  const c=r.capacity;
  c.basis_r=r.revenue.basis_r=metric(10000);
  c.worst_month_w=metric(10000);
  c.live_stack_s=r.mca_stack.live_stack_s=metric(0);
  c.obligations_o=r.obligations.total_non_mca_o=metric(0);
  c.room_a=c.room_c=metric(10000);
  c.room_b=c.room_d=metric(6000);
  for(const [period,value] of [['monthly',6000],['weekly',1385],['daily',277]]){
    c['conservative_'+period]=c['headline_'+period]=r.decision['headline_'+period]=metric(value);
  }
  assert.deepEqual(validateReport(r),[]);
  c.worst_month_w=metric(null);
  assert.match(validateReport(r).join(),/capacity inputs/);
  c.worst_month_w=metric(10000);
  r.revenue.months[1].evidence_ids=[];
  assert.match(validateReport(r).join(),/full-month revenue/);
  r.revenue.months[1].month=r.revenue.months[0].month;
  assert.match(validateReport(r).join(),/distinct monthly records/);
});
