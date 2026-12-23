// ---- layouts met in the December 2026 batch of failing files. Every name, number and amount is invented;
// only the arrangement of the words on the page follows the bank's.
(function(){
// (the other test files reuse these names)
function I(s,x,w){ return { s:s, x:x, w:(w==null?s.length*5:w) }; }
function R(x){ return function(s){ return I(s, x-s.length*5); }; }
var at=I, A=R(500), B=R(560), D=R(420), C=R(480);
function L(items){ return { text:items.map(function(i){ return i.s; }).join(' '), y:0, items:items }; }
function t(name, cond, got){ print((cond?'PASS ':'FAIL ')+'layouts: '+name+(cond?'':'   got '+JSON.stringify(got))); }
function Y(pages){ return pages.map(function(ls){ var y=761; return { lines:ls.map(function(l){ y-=l.gap||11; return Object.assign({}, l, { y:y, size:9 }); }) }; }); }   // (gap: how far under the line before it)
function sum(L, s){ return L.rows.reduce(function(a,r){ return a+(r.signed*s>0?r.signed*s:0); },0); }
function brief(L){ return L && { status:L.status, rows:(L.rows||[]).length, cr:L.rows?sum(L,1):0, dr:L.rows?sum(L,-1):0, note:L.note, checks:(L.checks||[]).filter(function(c){ return c.result!=='untestable'; }).map(function(c){ return c.result+' '+c.check+' '+c.detail; }) }; }
function is(name, L, status, rows, cr, dr){ var b=brief(L); t(name, b && b.status===status && b.rows===rows && b.cr===cr && b.dr===dr, b); return L; }
// the statement reader with the repairs lgBuild puts around it
function build(pages){ return lgWithoutRepeats(lgFinalize(lgParseColumnar(lgNormPages(pages)))); }
function sec(h){ var s=lgSectionOf(h); return s&&s.key; }

// 1. the reading choice: a rival replaces rows already read only when it proves itself
var ran=[], RD=function(name, status, n, opt){ return Object.assign({ name:name, read:function(){ ran.push(name); return { status:status, name:name, rows:new Array(n) }; } }, opt||{}); };
var c1=lgChooseReading([RD('a','breaks',9), RD('b','partial',9,{rival:true}), RD('c','verified',7,{rival:true})]);
t('a rival reading is taken only when verified, and says it has fewer rows', c1.name==='c' && ran.join()==='a,b,c' && /2 more row/.test(c1.note), c1);
t('an unproven rival never replaces rows already read', lgChooseReading([RD('a','breaks',9), RD('b','partial',9,{rival:true})]).name==='a');

// 2. headings
t('headings', ['BANKING/DEBIT CARD WITHDRAWALS AND PURCHASES','ONLINE AND ELECTRONIC BANKING DEDUCTIONS','Deposits To Your Account','SUMMARY BY CHECK NUMBER','Other Deductions There were 2 Other Deductions totaling'].map(sec).join()==='atm,wd,dep,chk,wd',
  ['BANKING/DEBIT CARD WITHDRAWALS AND PURCHASES','ONLINE AND ELECTRONIC BANKING DEDUCTIONS','Deposits To Your Account','SUMMARY BY CHECK NUMBER','Other Deductions There were 2 Other Deductions totaling'].map(sec));

// 3. periods
function per(s){ var p=lgFindPeriod(s); return p && p.start+' '+p.end; }
t('period: last statement / this statement', per('Last statement: August 31, 2026\nThis statement: September 30, 2026')==='2026-09-01 2026-09-30', per('Last statement: August 31, 2026\nThis statement: September 30, 2026'));
t('period: "To" below the first date', per('STATEMENT PERIOD 09/01/2026\nTEST COMPANY LLC\nTo 09/30/2026')==='2026-09-01 2026-09-30');
t('period: the service charge summary covers last month, not this statement', per('TEST COMPANY LLC Jul 1 - Jul 31, 2026\nSERVICE CHARGE SUMMARY FROM JUNE 1, 2026 THRU JUNE 30, 2026')==='2026-07-01 2026-07-31', per('TEST COMPANY LLC Jul 1 - Jul 31, 2026\nSERVICE CHARGE SUMMARY FROM JUNE 1, 2026 THRU JUNE 30, 2026'));

// 4. a table with running balances: wrapped description that starts like a heading, over a page break
var HD=function(){ return L([at('Date',44),at('Description',75),D('Debits'),C('Credits'),B('Balance')]); };
function citi(acct, beg, end){ return [L([at(acct,44),at('Beginning Balance:',150),B('$'+beg)]), L([at('Ending Balance:',150),B('$'+end)])]; }
var head=[L([at('TEST COMPANY LLC',44),at('Jul 1 - Jul 31, 2026',300)]), L([at('SERVICE CHARGE SUMMARY FROM JUNE 1, 2026 THRU JUNE 30, 2026',44)]), L([at('CITIBUSINESS STREAMLINED CHECKING # 9100000001',44)]), L([at('CHECKING ACTIVITY',44)])];
var p1=head.concat(citi('9100000001','1,000.00','1,275.00')).concat([HD(),
  L([at('07/01',44),at('SERVICE CHARGE',75),D('15.00'),B('985.00')]),
  L([at('INCOMING WIRE',75),at('FEE',150),at('F0100000000001 Jul 01',180)]),
  L([at('07/02',44),at('ACH DEBIT',75),D('100.00'),B('885.00')])]);
var p2=[L([at('CHECKING ACTIVITY Continued',44)]), HD(),
  L([at('07/06',44),at('SERVICE CHARGE',75),D('15.00'),B('870.00')]),
  L([at('INCOMING WIRE',75),at('FEE',150),at('F0100000000002 Jul 06',180)]),
  L([at('07/07',44),at('ATM DEPOSIT',75),C('500.00'),B('1,370.00')]),
  L([at('07/08',44),at('CHECK NO: 101',75),D('40.00'),B('1,330.00')]),
  L([at('07/09',44),at('CHECK NO: 102',75),D('55.00'),B('1,275.00')]),
  L([at('Checks Paid',44)]), L([at('Check',44),at('Date',80),at('Amount',130),at('Check',250),at('Date',290),at('Amount',340)]),
  L([at('101',44),at('07/08',80),at('40.00',130),at('102',250),at('07/09',290),at('55.00',340)])];
is('wrapped "INCOMING WIRE | FEE" does not open a deposits section, across a page break; the check list is a recap', build(Y([p1,p2])), 'verified', 6, 50000, 22500);
// the same file with a second account
var p3=[L([at('CHECKING ACTIVITY',44)])].concat(citi('9100000002','500.00','420.00')).concat([HD(), L([at('07/10',44),at('ACH DEBIT',75),D('50.00'),B('450.00')]), L([at('07/11',44),at('ACH DEBIT',75),D('30.00'),B('420.00')])]);
var sp=lgSplitAccounts(Y([p1,p2.slice(0,7),p3]));
t('"9100000002 Beginning Balance:" opens the second account; "CHECKING # n" opens none', sp && sp.map(function(x){ return x.id; }).join()==='9100000001,9100000002', sp&&sp.map(function(x){ return x.id; }));
if(sp) is('the second account on its own', build(sp[1].pages), 'verified', 2, 0, 8000);

// 5. rows outside the running-balance table are not proved by it
function tab(rows){ return { cls:'statement', layout:'x', period:{ start:'2026-07-01', end:'2026-07-31' }, rows:rows, summary:{ sections:{} }, daily:{}, unclaimed:[] }; }
function row(d, s, bal, sect, mixed, desc){ return { date:d, iso:d, mmdd:d.slice(5).replace('-','/'), signed:s, cents:Math.abs(s), kind:s<0?'debit':'credit', section:sect, balance:bal, mixed:mixed, desc:desc||'X', page:1 }; }
var tr=[]; for(var i=1;i<=6;i++) tr.push(row('2026-07-0'+i, 1000, 10000+i*1000, 'dep', true));
is('a chain that holds, and nothing else: verified', lgFinalize(tab(tr)), 'verified', 6, 6000, 0);
is('a check from another list: not proved, so not verified', lgFinalize(tab(tr.concat([row('2026-07-09',-700,null,'chk',false,'901')]))), 'partial', 7, 6000, 700);
// a check list, four of five in the table: the fifth goes with them only when a printed control closes without it
var ck5=[]; for(var c5=1;c5<=6;c5++) ck5.push(row('2026-07-0'+c5, -1000*c5, 90000-500*c5*(c5+1), 'wd', true));
var li5=[1,2,3,4].map(function(k){ return row('2026-07-0'+k, -1000*k, null, 'chk', false, '90'+k); }).concat([row('2026-07-09', -7000, null, 'chk', false, '909')]);
var R5=lgDropRecapChecks(ck5.concat(li5), { sections:{} }).rows;
t('a check the table does not have stays when nothing proves it a repeat', R5.length===7 && R5.some(function(r){ return r.cents===7000; }), R5.length);
is('and the statement is not verified', lgFinalize(tab(R5)), 'partial', 7, 0, 28000);
// (unsigned, as the reader hands them over: signs are settled after this step)
function bare(rs){ return rs.map(function(r){ var o=Object.assign({}, r); delete o.signed; return o; }); }
function left5(S){ return lgDropRecapChecks(bare(ck5.concat(li5)), Object.assign({ sections:{} }, S)).rows.length; }
t('a printed balance that closes without the list takes all of it', left5({ beginning:90000, ending:69000 })===6, left5({ beginning:90000, ending:69000 }));
t('so does a printed total of the debits', left5({ aggregate:{ debit:{ total:21000 } } })===6, left5({ aggregate:{ debit:{ total:21000 } } }));
t('a printed balance or total that does not close leaves the fifth check in', left5({ beginning:90000, ending:62000, aggregate:{ debit:{ total:28000 } } })===7);
var dr=[], li=[]; for(var i2=1;i2<=6;i2++){ dr.push(row('2026-07-0'+i2, -1000*i2, 90000-500*i2*(i2+1), 'wd', true)); li.push(row(i2===6?'2026-07-09':'2026-07-0'+i2, i2===6?-6100:-1000*i2, null, 'chk', false, '90'+i2)); }
var pr=function(n){ var X=tab(dr.concat(li.slice(6-n))); X.summary.beginning=90000; X.summary.ending=69000; return lgFinalize(X); };
is('a long check list, one entry misread, that the printed balances leave out: a repeat of the table', pr(6), 'verified', 6, 0, 21000);
is('a short one is kept: too few entries to call it a repeat', pr(3), 'breaks', 9, 0, 36100);
var few=tab(dr.concat([row('2026-07-01',-1000,null,'chk',false,'901'), row('2026-07-07',-500,null,'chk',false,'Deposit'), row('2026-07-01',-1000,null,'chk',false,'901')]));
few.rows.push(row('2026-07-07',500,69500,'dep',true)); few.summary={ beginning:90000, ending:69500, sections:{}, aggregate:{ credit:{ count:null, total:500 }, debit:{ count:null, total:21000 } } };
is('a few item pictures, one shown twice and one a deposit, that totals and balances both leave out: a repeat', lgFinalize(few), 'verified', 7, 500, 21000);
var zr=tab(tr.concat([row('2026-07-08',0,16000,'wd',true,'Comment Fee Waived'), row('2026-07-09',-700,15300,'wd',true)])); zr.summary.aggregate={ credit:{ count:6, total:6000 }, debit:{ count:1, total:700 } };
is('a $0.00 notice is not in the bank\'s count', lgFinalize(zr), 'verified', 8, 6000, 700);
// a credit union's lists tie to their own totals; its summary leaves a reversed item out of both sides
var net=function(sumC, sumD){ var X=tab([row('2026-07-01',5000,null,'dep',false), row('2026-07-02',700,null,'dep',false), row('2026-07-03',-700,null,'wd',false), row('2026-07-04',-2000,null,'wd',false)]);
  X.summary={ beginning:1000, ending:4000, sections:{ dep:{ label:'Deposits', count:2, total:5700 }, wd:{ label:'Withdrawals', count:2, total:2700 } }, aggregate:{ credit:{ count:1, total:sumC }, debit:{ count:1, total:sumD } } }; return lgFinalize(X); };
is('a summary that leaves one sum out of both sides, under lists that tie: verified', net(5000, 2000), 'verified', 4, 5700, 2700);
var netBal=function(b){ var X=tab([row('2026-07-01',5000,6000,'dep',true), row('2026-07-02',700,6700,'dep',true), row('2026-07-03',-700,b,'wd',true), row('2026-07-04',-2000,4000,'wd',true)]);
  X.summary={ beginning:1000, ending:4000, sections:{}, aggregate:{ credit:{ count:1, total:5000 }, debit:{ count:1, total:2000 } } }; return lgFinalize(X); };
is('the same, proven by a running balance on every row', netBal(6000), 'verified', 4, 5700, 2700);
is('a running balance that does not hold proves nothing', netBal(6100), 'breaks', 4, 5700, 2700);
is('sides that differ by different sums still break', net(5000, 2100), 'breaks', 4, 5700, 2700);

// 6. deposits listed again after the table, dated without a year
var fh=[L([at('Statement Period: 08/01/2026 - 08/31/2026',44)]), L([at('Beginning Balance',44),A('100.00')]), L([at('Ending Balance',44),A('330.00')]), L([at('ACCOUNT ACTIVITY',44)]),
  L([at('Date',44),at('Description',90),D('Debits'),C('Credits'),B('Balance')]),
  L([at('08/03/2026',44),at('DEPOSIT',110),C('200.00'),B('300.00')]), L([at('08/04/2026',44),at('CHECK 11',110),D('20.00'),B('280.00')])];
var fh2=[L([at('08/05/2026',44),at('DEPOSIT',110),C('50.00'),B('330.00')]), L([at('Summary of Deposits',44)]), L([at('Date',44),at('Amount',100)]), L([at('08/03',44),at('200.00',100)]), L([at('08/05',44),at('50.00',100)])];
is('a "Summary of Deposits" after the table is not counted again', build(Y([fh,fh2])), 'verified', 3, 25000, 2000);

// 7. markdown: the table's own "Ending totals" line
var md='Statement Period: May 1, 2026 - May 31, 2026\n\n## Account Activity\n\n| Date | Description | Debit | Credit | Balance |\n|---|---|---|---|---|\n| 05-01 | Deposit | | 300.00 | 400.00 |\n| 05-02 | Check 12 | -50.00 | | 350.00 |\n| 05-03 | Fee | -5.00 | | 345.00 |\n| 05-31 | Ending totals | -55.00 | 300.00 | $345.00 |\n';
var ML=lgFinalize(lgParseOcrTables(md)); t('"Ending totals" gives both totals and the balance', ML.status==='verified' && ML.rows.length===3 && !ML.unclaimed.length && ML.summary.aggregate.debit.total===5500, brief(ML));

// 8. a dated line whose only figure stands right of the AMOUNT title
var am=[L([at('January 1, 2026 through January 31, 2026',50)]), L([at('Beginning Balance',50),A('100.00')]), L([at('Deposits and Additions',50),at('2',300),A('75.00')]), L([at('Ending Balance',50),A('175.00')]),
  L([at('DEPOSITS AND ADDITIONS',50)]), L([at('DATE',50),at('DESCRIPTION',100),R(345)('AMOUNT')]), L([at('01/05',50),at('Deposit',100),R(400)('25.00')]), L([at('01/06',50),at('Deposit',100),R(425)('50.00')])];
is('figures set wider than the AMOUNT title', build(Y([am])), 'verified', 2, 7500, 0);

// 9. summaries that share their lines
var nb=[L([at('Last statement: August 31, 2026',50)]), L([at('This statement: September 30, 2026',50)]), L([at('Account number 7000001Beginning balance',50),A('$1,000.00')]),
  L([at('Enclosures 2',50),at('Total additions',300),A('200.00')]), L([at('Low balance $890.00',50),at('Total subtractions',300),A('120.00')]), L([at('Average balance $950.00',50),at('Ending balance',300),A('$1,080.00')]),
  L([at('DEBITS',50)]), L([at('Date',50),at('Description',100),A('Subtractions')]), L([at('09-02',50),at('ACH Debit',100),A('70.00')])];
var nb2=[L([at('Date',50),at('Description',100),A('Subtractions')]), L([at('09-03',50),at('ACH Debit',100),A('50.00')]), L([at('CREDITS',50)]), L([at('Date',50),at('Description',100),A('Additions')]), L([at('09-04',50),at('Deposit',100),A('200.00')]),
  L([at('DAILY BALANCES',50)]), L([at('Date',50),at('Amount',100),at('Date',200),at('Amount',250)]), L([at('08-31',50),at('1,000.00',100),at('09-02',200),at('930.00',250)]), L([at('09-03',50),at('880.00',100),at('09-04',200),at('1,080.00',250)])];
is('two columns of labels in the summary, debits over a page break', build(Y([nb,nb2])), 'verified', 3, 20000, 12000);
var cat=[L([at('Statement Date 09/30/2026',50)]), L([at('Category',50),at('Number',300),A('Amount')]), L([at('Balance Forward From 08/31/2026',50),A('500.00')]), L([at('Deposits',50),at('1',300),A('80.00+')]), L([at('Debits',50),at('1',300),A('30.00')]),
  L([at('Ending Balance On 09/30/2026',50),A('550.00+')]), L([at('DEPOSITS',50)]), L([at('Date',50),at('Description',100),A('Amount')]), L([at('09/04',50),at('Deposit',100),A('80.00+')]), L([at('WITHDRAWALS',50)]), L([at('Date',50),at('Description',100),A('Amount')]), L([at('09/05',50),at('ACH',100),A('30.00-')])];
is('"Category | Number | Amount" summary, a plus after each credit', build(Y([cat])), 'verified', 2, 8000, 3000);

// 10. the balances of a credit line after the account are not the account's
var loan=am.concat([L([at('Previous Balance',50),A('10,000.00')]), L([at('New Balance',50),A('9,000.00')]), L([at('Credit Limit',50),A('10,000.00')])]);
is('a credit line printed after the account', build(Y([loan])), 'verified', 2, 7500, 0);

// 11. pages: accounts and statements in one file
function heads(lines){ var s=lgSplitAccounts(Y([lines])); return s && s.map(function(x){ return x.id; }).join(); }
var tx=function(d){ return L([at(d,50),at('Deposit',100),A('5.00'),B('10.00')]); };
[['the line "Account number: 1000 0000 0001"', 'Account number: 1000 0000 0001','Account number: 1000 0000 0002','100000000001,100000000002'],
 ['product name and number','TEST BUSINESS CHECKING 1000000000001','Business Checking - 7000000001','1000000000001,7000000001'],
 ['ACCT# n','FREE BUSINESS CHECKING ACCT# 2','SHARE SAVINGS ACCT# 1','02,01'],
 ['ID nn Beginning Balance','Simple Checking ID 90 Beginning Balance $10.00','Share Savings ID 00 Beginning Balance $5.00','90,00']].forEach(function(c){
  var got=heads([L([at(c[1],50)]), tx('01/02'), tx('01/03'), L([at(c[2],50)]), tx('01/04')]); t('accounts split on '+c[0], got===c[3], got); });
// two members' share 2, the same deposit in both: two accounts, and neither one's deposit is the other's repeat
function member(no, name){ function share(h){ return [L([at(h,50)]), L([at('Date',50),at('Description',100),A('Amount'),B('Balance')]), L([at('01/01',50),at('Beginning Balance',100),B('5.00')]), tx('01/02'), L([at('01/03',50),at('Deposit',100),A('2.00'),B('12.00')]), L([at('01/31',50),at('Ending Balance',100),B('12.00')])]; }
  return lgSplitAccounts(Y([[L([at('Statement Period: 01/01/2026 - 01/31/2026',50)]), L([at('Member Number: '+no,50)])].concat(share('FREE BUSINESS CHECKING ACCT# 2'), share('SHARE SAVINGS ACCT# 1'))])).map(function(p){
    return { name:name+' '+p.id, type:'pdf', status:'done', splitAccount:p.id, splitLabel:p.label, splitOf:2, splitFrom:name, pages:p.pages, ocrMarkdown:'' }; }); }
if(typeof derivedKey==='undefined') globalThis.derivedKey=function(){ return '1'; };
['1000000042,1000000043','XXXXXXXX42,XXXXXXXX43'].forEach(function(c){ var MM=member(c.split(',')[0],'a.pdf').concat(member(c.split(',')[1],'b.pdf')), LL=MM.map(lgFileLedger), own=lgOwnership(MM);
  var got=[LL.map(lgAcct4).join(), MM.map(function(f){ return lgOwnRows(f, f._ledger, own).rows.length; }).join()];
  t('two members\' share 2 are two accounts ('+c+')', got.join('|')==='42-0002,42-0001,43-0002,43-0001|2,2,2,2', got); });
t('one account named on every page is not split', heads([L([at('TEST LLC | Account # 1000 0000 0001 | January',50)]), tx('01/02'), tx('01/03')])===null);
var st=lgSplitStatements(Y([[L([at('Page 1',50)]), L([at('Statement Period: 01/01/2026 - 01/31/2026',50)]), tx('01/02')], [tx('01/03')], [L([at('Page 1',50)]), L([at('Statement Period: 02/01/2026 - 02/28/2026',50)]), tx('02/02')]]));
t('statements split on a bare "Page 1"', st && st.length===2 && st[1].id==='2026-02-28', st&&st.map(function(x){ return x.id; }));
var mid=[L([at('Statement Period: 01/01/2026 - 01/31/2026',50)])]; for(var k=1;k<=8;k++) mid.push(tx('01/0'+k)); mid.push(L([at('Page 1',50)]), tx('01/09'), tx('01/10'), tx('01/11'));
t('"Page 1" in the middle of a page splits nothing', lgSplitStatements(Y([mid, mid]))===null);

// 12. text printed twice on one spot, and a dash printed as part of the column
var sh=lgUnshadow([{ lines:[L([at('Deposits',50),at('Deposits',50.4),I('10.00',300,2),I('10.00',300.5,25)])] }])[0].lines[0];
t('shadow print: one copy kept, the wider', sh.text==='Deposits 10.00' && sh.items[1].w===25, sh);
var dl=function(d,a,b){ return L([at(d,50),A(a),at('-',502),B(b),at('-',562)]); };
var dash=lgDropColumnDash(Y([[L([at('Date',50),A('Amount'),at('-',502),B('Balance'),at('-',562)]), dl('01/02','5.00','10.00'), dl('01/03','6.00','16.00')]]))[0].lines;
t('a dash after every figure is the column\'s mark, not a sign', dash[1].text==='01/02 5.00 10.00', dash[1].text);

// 13. a set of rows printed again under another heading
var rp=[L([at('January 1, 2026 through January 31, 2026',50)]), L([at('Beginning Balance',50),A('500.00')]), L([at('Ending Balance',50),A('440.00')]),
  L([at('WITHDRAWALS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('01/05',50),at('Payroll',100),A('25.00')]), L([at('01/06',50),at('Rent',100),A('35.00')])];
var rp2=[L([at('ELECTRONIC WITHDRAWALS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('01/05',50),at('Payroll',100),A('25.00')]), L([at('01/06',50),at('Rent',100),A('35.00')])];
var RP=is('rows repeated under another heading, on the next page', build(Y([rp,rp2])), 'verified', 2, 0, 6000); t('and the note says so', RP && /not counted twice/.test(RP.note), RP&&RP.note);
is('no repeat is dropped when the totals do not then hold', build(Y([rp.slice(0,2).concat([L([at('Ending Balance',50),A('430.00')])],rp.slice(3)),rp2])), 'breaks', 4, 0, 12000);

// a table whose running balance holds proves its own rows, not that a row outside it is a repeat
function blk(r, b){ return Object.assign(r, { blk:b }); }
function beside(extra, more){ return lgWithoutRepeats(lgFinalize(Object.assign(tab([1,2,3,4,5,6].map(function(k){ return blk(row('2026-07-0'+k, 1000, 10000+k*1000, 'dep', true), 1); }).concat(extra.map(function(r){ return blk(r, 2); }))), more||{}))); }
// an index of check images lists the checks again, and the deposit slips with them
var ix=function(slipNo){ var r=function(b, reg, x){ return Object.assign(blk(x, b), reg?{ reg:true }:{}); };
  return lgWithoutRepeats(lgFinalize(Object.assign(tab([r(1, false, row('2026-07-05', 10000, null, 'dep', false, 'Regular Deposit')), r(2, true, row('2026-07-06', -2500, null, 'chk', false, '1001')), r(2, true, row('2026-07-07', -3500, null, 'chk', false, '1002')),
    r(3, true, Object.assign(row('2026-07-05', -10000, null, 'chk', false), { desc:slipNo })), r(3, true, row('2026-07-06', -2500, null, 'chk', false, '1001')), r(3, true, row('2026-07-07', -3500, null, 'chk', false, '1002'))]), { summary:{ beginning:50000, ending:54000, sections:{} } }))); };
is('an image index repeats checks and a deposit slip', ix(''), 'verified', 3, 10000, 6000);
is('a slip numbered "#0000" too', ix('#0000'), 'verified', 3, 10000, 6000);
var late=function(){ return row('2026-07-09', -700, null, 'chk', false, '901'); };
is('a check outside the table, nothing printed to count it: it stays, not verified', beside([late()]), 'partial', 7, 6000, 700);
is('nor does a closing balance that holds without it: nothing repeats it', beside([late()], { summary:{ beginning:10000, ending:16000, sections:{} } }), 'breaks', 7, 6000, 700);
t('a daily balance of an earlier day does not', beside([late()], { summary:{ beginning:10000, sections:{} }, daily:{ '2026-07-05':{ cents:15000, page:1 }, '2026-07-06':{ cents:16000, page:1 } } }).rows.length===7);
is('a row the table has too is a repeat', beside([row('2026-07-03', 1000, null, 'dep', false, 'again')]), 'verified', 6, 6000, 0);
is('two of them where the table has one: not both repeats', beside([row('2026-07-03', 1000, null, 'dep', false, 'a'), row('2026-07-03', 1000, null, 'dep', false, 'b')]), 'partial', 8, 8000, 0);

// 14. online activity whose rows take several lines
var q=[], bal=100000; for(var n=9;n>=4;n--){ q.push(L([at('NOV '+n,40),B('($10.00)')]), L([at('Card purchase shop '+n,120)]), L([at('2026',40),B('$'+(bal/100).toFixed(2).replace(/^(\d)(\d{3})/,'$1,$2'))])); bal+=1000; }
var TA=lgParseTallActivity(Y([q.slice(0,8),q.slice(8)])); TA&&lgFinalize(TA);
t('month and day, description and year on three lines, a row split by the page break', TA && TA.status==='verified' && TA.rows.length===6 && TA.rows[0].date==='2026-11-09', brief(TA));
// (the same with days that do not exist: "FEB 25" to "FEB 30", 2026)
var fq=[]; for(var fd=30;fd>=25;fd--){ fq.push(L([at('FEB '+fd,40),B('$10.00')]), L([at('Deposit '+fd,120)]), L([at('2026',40),B('$1,0'+(fd-20)+'0.00')])); }
var FB=lgParseTallActivity(Y([fq])); FB&&lgFinalize(FB);
t('a day that does not exist is no row, and the ledger is not verified', FB && FB.status==='breaks' && FB.rows.length===4 && FB.rows.every(function(r){ return r.date<='2026-02-28'; }) && /02\/29\/2026|02\/30\/2026/.test(JSON.stringify(FB.checks)), brief(FB));
// (the other platform: date, words, type and figures on one line, the rest of the words above and below it)
function typed(d, w, bal){ return L([at('01/0'+d+'/2026',50),at(w,150),at('Withdrawal',290),A('$10.00'),B(bal)]); }
function wd(s, gap){ var l=L([at(s,150)]); l.gap=gap; return l; }
function gapped(l, gap){ l.gap=gap; return l; }
function broken(top, tail, below){ var R=lgParseTallActivity(Y([[L([at('Posted',50)]), typed(6,'FUEL','$90.00'), gapped(typed(5,'PAPER','$100.00'),40), gapped(typed(4,'ACH','$110.00'),40)].concat(tail), top.concat([gapped(typed(3,'RENT','$120.00'),15), gapped(typed(2,'WATER','$130.00'),40)], below||[], [gapped(typed(1,'POWER','$140.00'),40)])])); lgFinalize(R); return R; }
var T1=broken([wd('MCA REMITTANCE')], []); t('words that open a page are not the next row\'s when they can end the last page\'s', T1.status==='verified' && T1.rows[3].desc==='RENT' && T1.rows[2].desc==='ACH' && /MCA REMITTANCE/.test(T1.note), T1.rows.map(function(r){ return r.desc; }).concat(T1.note));
var T2=broken([L([at('Posted',50)]), wd('MCA REMITTANCE')], []); t('under a heading they are the row\'s own', T2.rows[3].desc==='MCA REMITTANCE RENT' && !T2.note, T2.rows.map(function(r){ return r.desc; }).concat(T2.note));
var T3=broken([wd('ACH PAYMENT')], [], [gapped(typed(1,'A','$140.00'),40), gapped(typed(1,'B','$150.00'),40), gapped(typed(1,'C','$160.00'),40)]); t('and so they are when the last page had room for them', T3.rows[3].desc==='ACH PAYMENT RENT' && !T3.note, T3.rows.map(function(r){ return r.desc; }).concat(T3.note));
var T4=broken([], [wd('ONLINE TRANSFER',20)]); t('a line under a page\'s last row, none above it, is not taken as that row\'s', T4.rows[2].desc==='ACH' && /ONLINE TRANSFER/.test(T4.note), T4.rows.map(function(r){ return r.desc; }).concat(T4.note));
// "Pending" and "Posted" part the words too: a pending row's second line is not the first posted row's
function halves(lines){ return lgFinalize(lgParseTallActivity(Y([lines]))); }
var older=[gapped(typed(5,'PAPER','$100.00'),40), gapped(typed(4,'FUEL','$110.00'),40), gapped(typed(3,'WATER','$120.00'),40), gapped(typed(2,'POWER','$130.00'),40)];
var H1=halves([L([at('Pending',50)]), typed(7,'ACH',''), wd('MCA REMITTANCE',25), gapped(L([at('Posted',50)]),5), gapped(typed(6,'RENT','$90.00'),10)].concat(older));
t('a pending row keeps its words when a posted row stands nearer', H1.status==='verified' && H1.rows[0].desc==='ACH MCA REMITTANCE' && H1.rows[1].desc==='RENT', H1.rows.map(function(r){ return r.desc; }));
var H2=lgFinalize(lgParseTallActivity(Y([[L([at('Pending',50)]), typed(7,'ACH','')], [wd('MCA REMITTANCE'), gapped(L([at('Posted',50)]),5), gapped(typed(6,'RENT','$90.00'),10)].concat(older)])));
t('words over the heading that opens a page are not the row\'s under it', H2.rows[1].desc==='RENT' && /MCA REMITTANCE/.test(H2.note), H2.rows.map(function(r){ return r.desc; }).concat(H2.note));
// the account is the one named above the table, never one in a row's words
function named(top, w){ return lgParseTallActivity(Y([top.concat([L([at('Posted',50)]), typed(6,w,'$90.00')], older)])).account; }
t('a printed account number, not the card in a row', named([L([at('Account Number: 1000000001',50)])], 'CARD ****4321')==='1000000001', named([L([at('Account Number: 1000000001',50)])], 'CARD ****4321'));
t('a masked one above the table', named([L([at('x1234',50),at('TEST LLC',90)])], 'CARD ****4321')==='****1234');
t('and one that starts the account\'s line', named([L([at('x1234 | TEST LLC',50)])], 'CARD ****4321')==='****1234');
t('none named: a transfer\'s other account is not it', named([], 'TRANSFER TO DEP XXXXXX4321')===null && named([], 'CARD ****4321')===null);
t('the number beside the name, over "Last Updated"', named([L([at('TEST CHECKING',50),at('1234',200)]), L([at('Last Updated',50),at('January 6, 2026',120)])], 'CARD ****4321')==='****1234');
t('a card above the table is not the account, nor is either of two', named([L([at('Card ****4321',50)])], 'RENT')===null && named([L([at('****1234',50)]), L([at('****4321',50)])], 'RENT')===null);
// a view that shows one side only says so, and does not own the other side's days
function shown(top, type){ return lgFinalize(lgParseTallActivity(Y([top.concat([L([at('Posted',50)])], [6,5,4,3,2].map(function(d,i){ return gapped(L([at('01/0'+d+'/2026',50),at('SALES',150),at(type,290),A('$10.00'),B('$'+(type==='Deposit'?150-i*10:90+i*10)+'.00')]),i?40:11); }))]))); }
var acLine=L([at('Account Number: 1000000001',50)]);
[['Show Me: All Credit Transactions','Deposit','credits-only'],['Show Me: All Debit Transactions','Withdrawal','debits-only'],['Displaying: Transaction Type: Deposits; Date Range: Last 30 Days','Deposit','credits-only'],['Displaying: Transaction Type: Checks; Date Range: Last 30 Days','Draft','debits-only'],
 ['Show Me: All Transactions','Deposit',null],['Displaying: Transaction Type: All Transaction Types; Date Range: Last 30 Days','Deposit',null]].forEach(function(c){ var X=shown([acLine, L([at(c[0],50)])], c[1]); t('"'+c[0]+'": '+(c[2]||'the whole account'), X.filter===c[2] && (X.coverageFlags.length>0)===!!c[2], [X.filter, X.coverageFlags]); });
var credOnly={ name:'credits.pdf', _ledger:shown([acLine, L([at('Show Me: All Credit Transactions',50)])], 'Deposit') };
var fullView={ name:'full.pdf', _ledger:shown([acLine], 'Withdrawal') }, OW=lgOwnership([credOnly, fullView]);
t('the full printout speaks for the days both cover', OW.own['0001|2026-01-05']==='full.pdf' && OW.own['0001|2026-01-06']==='full.pdf', OW.own);
t('an ordinary table is not read that way', lgParseTallActivity(Y([am]))===null);

// 15. Mac OCR repairs
function fix(lines){ return lgOcrRepair([{ ocr:true, lines:lines }])[0].lines.map(function(l){ return l.text; }); }
t('a figure read twice in one box', fix([L([at('Fee',50),A('25.0025.00')])])[0]==='Fee 25.00');
t('titles boxed together, "Balancers", "Amount(S)", dashes round a heading', fix([L([at('Amount Description',50),at('Balancers',300),at('Amount(S)',400)]), L([at('- OTHER CREDITS -',50)]), L([at('OTHER DEBITS -',50)])]).join('/')==='Amount Description Balance($) Amount($)/OTHER CREDITS/OTHER DEBITS',
  fix([L([at('Amount Description',50),at('Balancers',300),at('Amount(S)',400)]), L([at('- OTHER CREDITS -',50)]), L([at('OTHER DEBITS -',50)])]));
var minus=[]; for(var z=1;z<=6;z++) minus.push(L([at('Item',50),A('1'+z+'.00-')]));
t('a trailing minus read as a dot or a colon', fix(minus.concat([L([at('Item',50),A('30.00•')]), L([at('Item',50),A('40.00:')])])).slice(6).join()==='Item 30.00-,Item 40.00-');
t('but not where minuses do not trail', fix([L([at('Item',50),A('30.00•')])])[0]==='Item 30.00•');
(function(){ function dt(rows){ return { lines:rows.map(function(r){ return L([at(r[0],r[1]||50)]); }) }; }
  function rd(pages, k){ return lgOcrRepair(pages)[k].lines.map(function(l){ return l.items[0].s; }).join(); }
  t('two dates that lost it, one under the other', rd([dt([['11/09/2026'],['.1/10/2026',53],['.1/13/2026',53],['11/09/2026']])], 0)==='11/09/2026,11/10/2026,11/13/2026,11/09/2026');
  t('not in a January statement bound with a November one', rd([dt([['1/05/2026'],['.1/10/2026']]), dt([['11/09/2026']])], 0)==='1/05/2026,.1/10/2026');
  t('nor on a page without dates of its own', rd([dt([['.1/10/2026']]), dt([['11/09/2026']])], 0)==='.1/10/2026');
  t('nor beside a date of the month as read', rd([dt([['01/01/2026 - 01/31/2026',300],['11/09/2026'],['.1/10/2026']])], 0).slice(-10)==='.1/10/2026');
  t('nor by a date outside its column', rd([dt([['11/09/2026',400],['.1/10/2026']])], 0).slice(-10)==='.1/10/2026'); })();
t('a first digit lost from a month', fix([L([at('11/09/2026',50)]), L([at('.1/10/2026',50)])])[1]==='11/10/2026');
// a leading minus among trailing ones: kept, unless only without it does the statement reconcile
function lead(end){ var ls=[L([at('January 1, 2026 through January 31, 2026',50)]), L([at('Beginning Balance',50),A('0.00')]), L([at('Ending Balance',50),A(end)]), L([at('WITHDRAWALS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')])];
  for(var k=1;k<=20;k++) ls.push(L([at('01/'+(k<10?'0':'')+k,50),at('Fee '+k,100),A('1.00-')])); return lgBuild({ name:'s.pdf', type:'pdf', pages:[{ hasText:false, lines:[] }], ocrPages:Y([ls]).map(function(p){ p.ocr=true; p.hasText=true; return p; }), ocrMarkdown:'' }); }
var LS=lead('-20.00'); t('a balance signed in front among figures signed behind keeps its sign', LS.status==='verified' && LS.summary.ending===-2000, { s:LS.status, e:LS.summary&&LS.summary.ending });
t('a page with nothing to repair comes back untouched', (function(){ var p=[{ ocr:true, lines:am }]; return lgOcrRepair(p)===p; })());
t('a thousands comma read as a point', lgCleanLine(L([at('04-01',50),A('10.600.00')])).items[1].s==='10,600.00', lgCleanLine(L([at('04-01',50),A('10.600.00')])).items);
var cp=[]; for(var pg=0;pg<3;pg++){ var ls=[]; for(var u=0;u<4;u++) ls.push(L([at('ABC-1D2E3-F4G5H',200)])); cp.push(ls); }
cp[0].push(L([at('09-04',50),at('Payment',100),A('A1250.00')]));
var cr=lgOcrRepair(cp.map(function(x){ return { ocr:true, lines:x }; }));
t('a portal\'s tracking code is taken off the page', cr[1].lines.length===0, cr[1].lines);
var alt=tab([row('2026-07-02',-125000,null,'wd',false), row('2026-07-03',-1000,null,'wd',false)]); alt.rows[0].alts=[125000,25000,5000]; alt.summary.beginning=100000; alt.summary.ending=74000;
alt.daily={ '2026-07-02':{ cents:75000, page:1 }, '2026-07-03':{ cents:74000, page:1 } }; lgFinalize(alt);
is('a figure under the code is settled by the printed day-end', lgSettleAlts(alt), 'verified', 2, 0, 26000);
// a row and the day's printed balance both damaged: a balance or an amount can each make up the difference
function both(rowAlts, balAlts){ var X=tab([row('2026-07-02',-130000,null,'wd',false)]); if(rowAlts) X.rows[0].alts=rowAlts; X.summary.beginning=200000; X.daily={ '2026-07-02':{ cents:170000, page:1 } }; if(balAlts) X.daily['2026-07-02'].alts=balAlts; lgFinalize(X); return lgSettleAlts(X); }
is('either the amount or the balance could be the damaged one: neither is changed', both([30000],[70000]), 'breaks', 1, 0, 130000);
is('only the balance has a second reading that fits', both([40000],[70000]), 'verified', 1, 0, 130000);
is('only the amount has', both([30000],[80000]), 'verified', 1, 0, 30000);
var op=tab([row('2026-07-02',-1000,null,'wd',false)]); op.summary.beginning=99900; op.summary.ending=9000; op.daily={ '2026-06-30':{ cents:10000, page:1 }, '2026-07-02':{ cents:9000, page:1 } }; lgFinalize(op);
var O2=is('a misread opening balance is taken from the daily table when only that reconciles', lgOpeningFromDaily(op, true), 'verified', 1, 0, 1000); t('and the note gives both', /\$999\.00.*\$100\.00/.test(O2.note), O2.note);
t('never on a text PDF', lgOpeningFromDaily(op, false)===op);

// 16. rows the readers used to lose, double or misplace without saying so (each case: the whole reading, as the page builds it)
function whole(lines, step){ return [{ hasText:true, lines:lines.map(function(l,i){ return Object.assign({}, l, { y:750-i*(step||12), size:9 }); }) }]; }
function built(pages){ return lgBuild({ name:'a.pdf', type:'pdf', pages:pages, ocrMarkdown:'' }); }
function split(pages){ return (lgSplitAccounts(pages)||[{ id:'-', pages:pages }]).map(function(k){ var X=built(k.pages); return k.id+' '+X.status+' '+X.rows.length; }).join(); }
function one(s){ return L([at(s,50)]); }
function bigHead(beg, end){ return [one('Statement Period: 01/01/2026 - 01/31/2026'), one('Account Number: 1000000001'), L([at('Beginning Balance',50),A(beg)]), L([at('Ending Balance',50),A(end)])]; }
var AMT=L([at('Date',50),at('Description',100),A('Amount')]); function amt(d, s, a){ return L([at(d,50),at(s,100),A(a)]); }
function days(X){ return X.rows.map(function(r){ return r.date.slice(5)+' '+r.signed/100+' '+r.desc; }); }
// a description that ends in an account's name and number is not the heading of another account
function wrapped(words, x){ var bal=1000, r=function(d,s,a){ bal+=a; return L([at(d,44),at(s,90),(a<0?D:C)(Math.abs(a).toFixed(2)),B(bal.toFixed(2))]); };
  return whole([one('Statement Period: 01/01/2026 - 01/31/2026'), one('Account Number: 1000000001'), L([at('Date',44),at('Description',90),D('Withdrawals'),C('Deposits'),B('Balance')]),
    r('01/02','DEPOSIT',500), r('01/03','RENT',-200), r('01/05','INTERNET TRANSFER',-100), L([at(words,x||90)]), r('01/06','DEPOSIT',200), r('01/07','LOAN PMT',-900), r('01/08','DEPOSIT',100)]); }
t('"TRANSFER TO CHECKING 2000000002" under a row ends its description', split(wrapped('TRANSFER TO CHECKING 2000000002'))==='- verified 6', split(wrapped('TRANSFER TO CHECKING 2000000002')));
t('so does "TRANSFER TO ACCT# 1234"', split(wrapped('TRANSFER TO ACCT# 1234'))==='- verified 6', split(wrapped('TRANSFER TO ACCT# 1234')));
t('and a line indented short of the description column', split(wrapped('TRANSFER TO CHECKING 2000000002',70))==='- verified 6', split(wrapped('TRANSFER TO CHECKING 2000000002',70)));
function shares(words, no){ no=no||'07'; var bal=0, hd=L([at('Date',44),at('Description',90),A('Amount'),B('Balance')]), b0=function(w,b){ bal=b; return L([at(w==='Beginning'?'01/01':'01/31',44),at(w+' Balance',90),B(b.toFixed(2))]); },
    r=function(d,s,a){ bal+=a; return L([at(d,44),at(s,90),A(a.toFixed(2)),B(bal.toFixed(2))]); };
  return whole([one('Statement Period: 01/01/2026 - 01/31/2026'), one('Member Number: 1000000042'), one('Description Share ID Balance Balance Dividends'), one('BUSINESS CHECKING 80 1,000.00 1,250.00 0.00'), one('BUSINESS SAVINGS 00 100.00 110.00 0.00'),
    one('Description Loan ID Balance Balance'), one('BUSINESS LOAN '+no+' 5,000.00 4,900.00'), one('BUSINESS SAVINGS - 00'), hd, b0('Beginning',100), r('01/02','Deposit',5), r('01/20','Deposit',5), b0('Ending',110),
    one('BUSINESS CHECKING - 80'), hd, b0('Beginning',1000), r('01/02','Deposit',500), r('01/03','Withdrawal POS',-50), L([at(words,90)]), r('01/05','Withdrawal ACH',-300), r('01/09','Deposit',100), b0('Ending',1250),
    one('BUSINESS LOAN - '+no), hd, r('01/10','Payment',-100)]); }
['SHELL OIL STATION - 45','TRANSFER TO SHARE - 00','PAYMENT TO LOAN - 07'].forEach(function(w){ t('"'+w+'" under a row leaves the share as it is, and the loan stays out', split(shares(w))==='00 verified 2,80 verified 4', split(shares(w))); });
var ln=lgSplitAccounts(shares('SHELL OIL STATION - 45','00')); t('a loan with the number of a share is still a loan', ln.map(function(x){ return x.id+' '+x.rows; }).join()===lgSplitAccounts(shares('SHELL OIL STATION - 45')).map(function(x){ return x.id+' '+x.rows; }).join() && !/LOAN - 00/.test(JSON.stringify(ln)), ln.map(function(x){ return [x.id, x.rows]; }));
// a date boxed with the words after it, in every form a date alone is read in
['Dec 11 Check # 118','12/11 Check # 118','Dec 11, 2026 Check # 118','12-11-2026 Check # 118'].forEach(function(w){ var word=/^D/.test(w), u=function(d,s,b){ return L([at(d,50)].concat(s?[at(s,130)]:[], [at('-$10.00',360), at(b,480)])); }, day=function(n){ return word?'Dec '+n:'12/'+n; };
  var X=built(whole([one('Business Checking (...4242)'), one('Statement Period: 12/01/2026 - 12/31/2026'), L([at('Date',50),at('Description',130),at('Credit | Debit',360),at('Balance',480)]), u(day(13),'A','$90.00'), u(w,'','$100.00'), u(day(10),'C','$110.00'), u(day(9),'D','$120.00')], 30));
  t('"'+w+'" in the date column', X.status==='verified' && days(X)[1]==='12-11 -10 Check # 118', days(X)); });
t('a time or a second date after the date is not words, and "Market 24" is no date', lgDateThenWords('12/11/2026 12/12/2026').words==='' && lgDateThenWords('12/11/2026 10:').date==='12/11/2026' && lgDateThenWords('12/11/2026 10:').words==='' && lgDateThenWords('Market 24 Main')===null && lgDateThenWords('12/11/2026')===null && lgDateThenWords('02/30/2026 Check').date==='02/30/2026');
// repeats: a returned payment is no repeat of the payment, and two ways to reconcile decide nothing
var back=built(whole(bigHead('1,000.00','4,500.00').concat([one('DEPOSITS'), AMT, amt('01/05','Deposit','5,000.00'), one('ELECTRONIC DEPOSITS'), AMT, amt('01/07','RETURNED ACH LENDER','500.00'), one('ELECTRONIC WITHDRAWALS'), AMT,
  amt('01/06','ACH LENDER','500.00'), amt('01/07','ACH LENDER','500.00'), amt('01/08','ACH LENDER','5OO.O0'), amt('01/09','ACH LENDER','500.00')]), 16));
t('a deposit is not a repeat of a withdrawal of its day and amount', back.status!=='verified' && back.rows.length===5, days(back));
var either=built(whole(bigHead('5,000.00','3,500.00').concat([one('WITHDRAWALS'), AMT, amt('01/05','RENT','500.00'), amt('01/09','LENDER','500.00'), one('ELECTRONIC WITHDRAWALS'), AMT, amt('01/05','ONLINE PMT','500.00'), one('ATM AND DEBIT CARD WITHDRAWALS'), AMT, amt('01/09','ATM CASH','500.00')]), 16));
t('either of two rows could be the repeat: both stay, not verified', either.status!=='verified' && either.rows.length===4, days(either));
function two(a, b, more){ return built(whole(bigHead('1,000.00', more?'480.00':'500.00').concat([one('WITHDRAWALS'), AMT, amt('01/05',a,'500.00')], more||[], [one('ELECTRONIC WITHDRAWALS'), AMT, amt('01/05',b,'500.00')], more||[]), 16)); }
[['RENT','MCA PAYMENT'],['MCA PAYMENT','RENT'],['ACH DEBIT RENT','ACH DEBIT LENDER'],['CHECK 101','CHECK 102'],['ACME FUNDING','DELTA FUNDING'],['ZELLE 01/05 REF 111','ZELLE 01/05 REF 222']].forEach(function(c){ [null, [amt('01/06','WATER','20.00')]].forEach(function(m){ var X=two(c[0], c[1], m); t('"'+c.join('" and "')+'" are two items'+(m?', in lists that share another':'')+': both stay, not verified', X.status!=='verified' && X.rows.length===(m?4:2), days(X)); }); });
[['RENT','RENT'],['ACH DEBIT ACME SUPPLY','ACME SUPPLY CO'],['ACH DEBIT','ACME SUPPLY'],['CHECK 101','CHECK 0101'],['CHECK','CHECK 101']].forEach(function(c){ var X=two(c[0], c[1], [amt('01/06','WATER','20.00')]); t('"'+c.join('" and "')+'" can be one item printed twice', X.status==='verified' && X.rows.length===2, days(X)); });
t('a check number fits a check, not a payment that names something else', lgSameItem({desc:'1001'},{desc:'CHECK 1001'}) && lgSameItem({desc:'1001'},{desc:'ELECTRONIFIED CHECK ACME'}) && !lgSameItem({desc:'1001'},{desc:'RENT'}) && !lgSameItem({desc:'1001'},{desc:'1002'}) && lgSameItem({desc:''},{desc:'RENT'}));
[['ACH DEBIT','MCA PAYMENT'],['MCA PAYMENT','ACH DEBIT']].forEach(function(c){ var X=two(c[0], c[1], [amt('01/06','WATER','20.00')]); t('"'+c.join('" and "')+'": the row that stays keeps the name', X.status==='verified' && days(X).sort()[0]==='01-05 -500 MCA PAYMENT', days(X)); });
t('one payment in two lists, and only the closing balance to say so: both stay, not verified', two('LENDER','LENDER').status!=='verified' && two('LENDER','LENDER').rows.length===2);
t('unless they carry one number', two('CHECK 101','CHECK 101').status==='verified');
// a rejected deposit: its other side is left out with it only where it is clear which row that is
function rejected(dep, outs){ var X=built(whole(bigHead('1,000.00','900.00').concat([one('DEPOSITS'), AMT, amt('01/05',dep,'100.00'), one('WITHDRAWALS'), AMT], outs.map(function(o){ return amt('01/05',o,'100.00'); })), 16)); X.summary.aggregate={ credit:{ count:null, total:0 }, debit:{ count:null, total:10000 } }; delete X.checks; lgFinalize(X); return lgWithoutRepeats(X); }
[['DEPOSIT (Rejected)','MCA PAYMENT','DEPOSIT RETURN'],['DEPOSIT (Rejected)','DEPOSIT RETURN','MCA PAYMENT'],['ACME (Rejected)','RENT','LENDER']].forEach(function(c){ var X=rejected(c[0], c.slice(1)); t('"'+c.join('", "')+'": which one was rejected is not settled', X.status!=='verified' && X.rows.length===3, days(X)); });
[['ACME (Rejected)','MCA PAYMENT','ACME'],['DEPOSIT (Rejected)','MCA PAYMENT','DEPOSIT (Rejected)']].forEach(function(c){ var X=rejected(c[0], c.slice(1)); t('"'+c.join('", "')+'": the pair is left out and the payment stays', X.status==='verified' && days(X).join()==='01-05 -100 MCA PAYMENT', days(X)); });
// a payment in two lists while a credit of its amount went unread; and a list that belongs to another account
var lost=built(whole(bigHead('1,000.00','1,000.00').concat([one('DEPOSITS'), AMT, amt('01/05','Deposit','500.00'), amt('01/07','RETURNED ACH','5OO.O0'), one('ELECTRONIC WITHDRAWALS'), AMT, amt('01/07','ACH LENDER','500.00'), one('OTHER WITHDRAWALS'), AMT, amt('01/07','ACH LENDER','500.00')]), 16));
t('a second payment stays when only the closing balance speaks against it', lost.status!=='verified' && lost.rows.filter(function(r){ return r.kind==='debit'; }).length===2, days(lost));
var RUN=L([at('Date',50),at('Description',100),I('Debits',390),I('Credits',445),B('Balance')]), run=function(d,s,db,cr,b){ return L([at(d,50),at(s,100)].concat(db?[I(db,390)]:[], cr?[I(cr,445)]:[], [B(b)])); };
var other=built(whole(bigHead('1,000.00','1,300.00').concat([one('CHECKING ACTIVITY'), RUN, run('01/02','DEPOSIT',null,'500.00','1,500.00'), run('01/03','RENT','200.00',null,'1,300.00'), one('ELECTRONIC WITHDRAWALS'), AMT, amt('01/05','MCA PAYMENT','500.00'), amt('01/06','MCA PAYMENT','500.00')]), 16));
t('rows that nothing repeats are not left out as repeats', other.status!=='verified' && other.rows.length===4, days(other));
// a deposit listed again under the table, on the day and for the amount of one of its credits: that one, or a second
function relisted(name, words, end){ return built(whole((end?bigHead('1,000.00',end):[one('Statement Period: 01/01/2026 - 01/31/2026'), L([at('Beginning Balance',50),A('1,000.00')])]).concat([one('CHECKING ACTIVITY'), RUN, run('01/05',name,null,'100.00','1,100.00'), run('01/06','RENT','50.00',null,'1,050.00'), one('DEPOSITS'), AMT, amt('01/05',words,'100.00')]), 16)); }
[['ACME FUNDING','CUSTOMER PAYMENT'],['ACME FUNDING','DEPOSIT'],['DEPOSIT 21','DEPOSIT 22']].forEach(function(c){ var X=relisted(c[0], c[1]); t('"'+c[1]+'" listed under a table with "'+c[0]+'", no closing balance: it stays, not verified', X.status!=='verified' && X.rows.length===3, days(X).concat(X.status)); });
var rl=relisted('ACME FUNDING','ACME FUNDING'); t('the same name: one deposit', rl.rows.length===2 && /deposit-list entry repeats/.test(rl.note), days(rl).concat(rl.note));
rl=relisted('ACME FUNDING','DEPOSIT','1,050.00'); t('a closing balance without it settles it', rl.status==='verified' && rl.rows.length===2, days(rl));
rl=relisted('ACME FUNDING','ACME FUNDING','1,150.00'); t('and one with it keeps it', rl.rows.length===3, days(rl));
// long lists of equal rows are paired off without trying every order
function rents(n, last){ var a=[], b=[]; for(var i=0;i<n;i++){ a.push(amt('01/05','RENT','100.00')); b.push(amt('01/05',i===n-1?last:'RENT','100.00')); }
  return built(whole(bigHead('5,000.00',(5000-n*100-20).toLocaleString('en-US')+'.00').concat([one('WITHDRAWALS'), AMT], a, [amt('01/06','WATER','20.00'), one('ELECTRONIC WITHDRAWALS'), AMT], b, [amt('01/06','WATER','20.00')]), 16)); }
var t0=Date.now(), rr=rents(10,'MCA PAYMENT'), took=Date.now()-t0; t('ten equal rows and one of another name are told apart at once', took<2500 && rr.status!=='verified' && rr.rows.length===22, [took, rr.status, rr.rows.length]);
rr=rents(15,'RENT'); t('fifteen of them printed twice are one list', rr.status==='verified' && rr.rows.length===16, [rr.status, rr.rows.length]);
// a list of fees at the end: a reversed fee is a charge there and a credit in the activity
var fees=built(whole(bigHead('1,000.00','465.00').concat([one('CHECKING ACTIVITY'), RUN, run('01/05','Rent','500.00',null,'500.00'), run('01/06','Overdraft Fee','35.00',null,'465.00'), run('01/08','Overdraft Fee','35.00',null,'430.00'), run('01/09','Reversed Paid Insufficient Fee',null,'35.00','465.00'), one('SERVICE FEES'), AMT, amt('01/06','Overdraft Fee','35.00'), amt('01/08','Overdraft Fee','35.00'), amt('01/09','Reversed Paid Insufficient Fee','35.00')]), 16));
t('a reversed fee listed again among the fees is the credit it was', fees.status==='verified' && fees.rows.length===4, days(fees));
// a credit union's shares: one listed without dividends, one not listed at all
function three(chk){ var bal=0, hd=L([at('Date',44),at('Description',90),A('Amount'),B('Balance')]), b0=function(w,b){ bal=b; return L([at(w==='Beginning'?'01/01':'01/31',44),at(w+' Balance',90),B(b.toFixed(2))]); }, r=function(d,s,a){ bal+=a; return L([at(d,44),at(s,90),A(a.toFixed(2)),B(bal.toFixed(2))]); };
  return whole([one('Statement Period: 01/01/2026 - 01/31/2026'), one('Member Number: 1000000042'), one('Description Share ID Balance Balance Dividends'), one(chk), one('BUSINESS SAVINGS 00 100.00 110.00 0.00'), one('MONEY MARKET 05 100.00 110.00 0.10'),
    one('BUSINESS SAVINGS - 00'), hd, b0('Beginning',100), r('01/02','Deposit',5), r('01/20','Deposit',5), b0('Ending',110), one('MONEY MARKET - 05'), hd, b0('Beginning',100), r('01/02','Deposit',5), r('01/20','Deposit',5), b0('Ending',110),
    one('BUSINESS CHECKING - 80'), hd, b0('Beginning',1000), r('01/02','Deposit',500), r('01/03','MCA PAYMENT',-50), r('01/05','Withdrawal ACH',-300), r('01/09','Deposit',100), b0('Ending',1250)]); }
['BUSINESS CHECKING 80 1,000.00 1,250.00','BUSINESS CHECKING 80 1,000.00 1,250.00 N/A','BUSINESS CHECKING'].forEach(function(c){ t('a share listed as "'+c+'" keeps its own rows', split(three(c))==='00 verified 2,05 verified 2,80 verified 4', split(three(c))); });
// an account's heading set at the description's x, right under the account before it
[false,true].forEach(function(again){ var hd=L([at('Date',44),at('Description',90),A('Amount'),B('Balance')]), bal=0, b0=function(w,b){ bal=b; return L([at(w==='Beginning'?'01/01':'01/31',44),at(w+' Balance',90),B(b.toFixed(2))]); }, r=function(d,s,a){ bal+=a; return L([at(d,44),at(s,90),A(a.toFixed(2)),B(bal.toFixed(2))]); };
  var pg=whole([one('Statement Period: 01/01/2026 - 01/31/2026'), one('Member Number: 1000000042'), hd, L([at('SHARE SAVINGS - 0000',90)])].concat(again?[hd]:[], [b0('Beginning',100), r('01/02','Deposit',5), r('01/20','Deposit',5), b0('Ending',110), L([at('BUSINESS CHECKING - 0070',90)])], again?[hd]:[], [b0('Beginning',1000), r('01/02','Deposit',500), r('01/03','MCA PAYMENT',-50), b0('Ending',1450)]));
  t('an account heading at the description\'s x opens its account'+(again?', with a column header under it':''), split(pg)==='0000 verified 2,0070 verified 2', split(pg)); });
// an activity print's own years
var yr=built(whole([one('Business Checking (...4242)'), one('Statement Date: Jan 10, 2026'), L([at('Date',50),at('Description',150),at('Amount',360),at('Balance',480)])].concat([['Jan 9, 2026','ACH LENDER','-$10.00','$90.00'],['Dec 20, 2025','DEPOSIT','$10.00','$100.00'],['Jun 12, 2025','ACH LENDER','-$10.00','$90.00'],['May 8, 2025','DEPOSIT','$50.00','$100.00']].map(function(r){ return L([at(r[0],50),at(r[1],150),at(r[2],360),at(r[3],480)]); })), 20));
t('a date printed with its year keeps it', yr.rows.map(function(r){ return r.date; }).sort().join()==='2025-05-08,2025-06-12,2025-12-20,2026-01-09', yr.rows.map(function(r){ return r.date; }));
// totals printed under an activity table
var under=lgParsePrintout(whole([one('Business Checking (...4242)'), one('Statement Date: Jan 10, 2026'), L([at('Date',50),at('Description',150),at('Amount',360),at('Balance',480)])].concat([['01/02/2026','DEPOSIT','$50.00','$150.00'],['01/03/2026','ACH LENDER','-$10.00','$140.00'],['01/05/2026','DEPOSIT','$20.00','$160.00']].map(function(r){ return L([at(r[0],50),at(r[1],150),at(r[2],360),at(r[3],480)]); }), [L([at('Check Total',224),at('$10.00',360)]), L([at('Deposits',64),at('2',300),at('$70.00',360)]), L([at('Withdrawals',64),at('1',300),at('-$10.00',360)])]), 20));
t('the totals under an activity table are no rows of it', under.rows.length===3, days(under));
var plainDep=lgParsePrintout(whole([one('Business Checking (...4242)'), one('Statement Date: Jan 10, 2026'), L([at('Date',50),at('Description',150),at('Amount',360),at('Balance',480)]), L([at('01/02/2026',50),at('ACH LENDER',150),at('-$10.00',360),at('$140.00',480)]), L([at('Deposit',150),at('$50.00',360),at('$190.00',480)]), L([at('Deposit 1234',150),at('$20.00',360),at('$210.00',480)])], 20));
t('a deposit printed without its date under the day\'s first row is a row', plainDep.rows.length===3, days(plainDep));
// a heading right under a row at its description's x, no column header after it
var hd8=built(whole(bigHead('1,000.00','1,300.00').concat([one('Deposits and Additions'), AMT, amt('01/05','Payroll','500.00'), L([at('Electronic Withdrawals',100)]), amt('01/06','MCA PAYMENT','200.00')])));
t('words that are a heading when only that adds up', hd8.status==='verified' && days(hd8).join()==='01-05 500 Payroll,01-06 -200 MCA PAYMENT', days(hd8));
// signs: a balance read without its sign cannot prove the rows read without theirs
function signs(open, close, lead){ var ls=[L([at('Statement Period: 01/01/2026 - 01/31/2026',50)]), L([at('Account Number: 1000000001',50)]), L([at('Beginning Balance',50),A(open)]), L([at('Ending Balance',50),A(close)]), one('ACCOUNT ACTIVITY'), AMT, amt('01/02','ACH PAYMENT',lead)];
  for(var i=0;i<40;i++) ls.push(amt('01/'+('0'+(3+i%25)).slice(-2),'FEE '+(100+i),'1.00-')); return lgBuild({ name:'scan.pdf', type:'pdf', pages:[], ocrPages:whole(ls, 12), ocrMarkdown:'' }); }
var sg=signs('-100.00','160.00','-100.00'), sg2=signs('100.00','160.00','-100.00');
t('an opening balance and a payment both turned positive prove nothing', sg.status!=='verified', brief(sg));
t('a deposit read with a stray sign is settled by balances that did not change', sg2.status==='verified' && sg2.rows[0].signed===10000, brief(sg2));
// online activity over several lines: a row of another type, a row cut off, a day that does not exist
function act(d, s, ty, a, b){ return L([at('01/'+d+'/2026',50),at(s,150),at(ty,290),A(a),B(b)]); }
var mid=[12,11,10,'09','08'].map(function(d,i){ return act(d,'P'+d,'Withdrawal','$10.00','$'+(90+i*10)+'.00'); });
var ty1=built(whole([act('14','WIRE OUT','Transfer','$20.00','$75.00'), act('13','INTEREST PAID','Interest','$5.00','$95.00')].concat(mid), 40));
t('a type not known takes its direction from the balances', ty1.status==='verified' && days(ty1).slice(0,2).join()==='01-14 -20 WIRE OUT,01-13 5 INTEREST PAID', days(ty1));
var ty2=built(whole(mid.concat([act('07','CHECK 101','Check','$900.00','$140.00')]), 40));
t('where they cannot give it the row is named and the ledger breaks', ty2.status==='breaks' && ty2.rows.length===5 && /01\/07\/2026 \(type "Check"/.test(JSON.stringify(ty2.checks).replace(/\\/g,'')), brief(ty2));
var ty3=built(whole(mid.concat([act('32','RENT','Withdrawal','$900.00','$140.00')]), 40)); t('nor does a day that does not exist vanish', ty3.status==='breaks' && /01\/32\/2026/.test(JSON.stringify(ty3.checks)), brief(ty3));
function q2(d, a, w, b){ return [L([at('NOV '+d,40)].concat(a?[B(a)]:[])), L([at(w,120)])].concat(b?[L([at('2026',40),B(b)])]:[]); }
var five=[].concat.apply([], [9,8,7,6,5].map(function(d,i){ return q2(d,'($10.00)','P'+d,'$'+(90+i*10)+'.00'); }));
var cutA=built(whole(five.concat(q2(4,'($700.00)','LENDER PMT')))), cutB=built(whole(q2(10,null,'LENDER PMT','$80.00').concat(five)));
t('a last row cut off before its balance is named, not dropped', cutA.status==='breaks' && cutA.rows.length===5 && /11\/04 \(cut off/.test(JSON.stringify(cutA.checks)), brief(cutA));
t('and a first row without its amount', cutB.status==='breaks' && cutB.rows.length===5 && /11\/10\/2026 \(no amount/.test(JSON.stringify(cutB.checks)), brief(cutB));
// the break outlives the Ledger JSON
var fj={ name:'a.pdf', type:'pdf', status:'done', ocrMarkdown:'', pages:whole(five.concat(q2(4,'($700.00)','LENDER PMT'))) }; fj._ledger=lgBuild(fj);
var rj=lgBuild({ name:'a', parsedLedger:lgFromLedgerExportFile(JSON.parse(JSON.stringify(lgLedgerExport([fj],{}).files[0]))) });
t('rows not read are still a break after export and re-import', rj.status==='breaks' && rj.rows.length===5, brief(rj));
// headings set at the description's x, and a fee that reads like a total
var cent=built(whole(bigHead('1,000.00','1,300.00').concat([L([at('DEPOSITS',100)]), AMT, amt('01/05','Payroll','500.00'), L([at('WITHDRAWALS',100)]), AMT, amt('01/06','Rent','200.00')])));
t('a heading right under a row, at the description\'s x, still opens its table', cent.status==='verified' && days(cent).join()==='01-05 500 Payroll,01-06 -200 Rent', days(cent));
// (a day's three totals, on lines whose text comes without spaces between the runs)
var glued=function(l){ return Object.assign(l, { text:l.items.map(function(i){ return i.s; }).join('') }); };
var tot=built(whole(bigHead('1,000.00','1,285.00').concat([one('ACCOUNT ACTIVITY'), L([at('Date',50),at('Description',100),D('Debits'),C('Credits'),B('Balance')]), glued(L([at('Jan 31',50),at('Total Deposits',100),C('500.00')])), glued(L([at('Jan 31',50),at('Total Withdrawals',100),D('200.00')])), glued(L([at('Jan 31',50),at('Total Fees',100),D('15.00')])),
  L([at('01/05',50),at('Deposit',100),C('500.00')]), L([at('01/06',50),at('Rent',100),D('200.00')]), L([at('01/31',50),at('Monthly charge',100),D('15.00')])])));
t('a day that prints both totals gives totals, not rows', tot.status==='verified' && tot.rows.length===3, brief(tot));
var f1=built(whole(bigHead('1,000.00','1,285.00').concat([one('ACCOUNT ACTIVITY'), L([at('Date',50),at('Description',100),D('Debits'),C('Credits'),B('Balance')]), L([at('01/05',50),at('Deposit',100),C('500.00')]), L([at('01/06',50),at('Rent',100),D('200.00')]), L([at('01/31',50),at('TOTAL SERVICE CHARGES',100),D('15.00')])])));
 t('"01/31 TOTAL SERVICE CHARGES 15.00" by itself is a fee', f1.status==='verified' && f1.rows.length===3, brief(f1));
})();
// ---- summaries and rows that a check compared with the wrong thing, or lost. Every name, number and amount is invented.
(function(){
function I(s,x,w){ return { s:s, x:x, w:(w==null?s.length*5:w) }; }
function R(x){ return function(s){ return I(s, x-s.length*5); }; }
var at=I, A=R(500), B=R(560), D=R(460), C=R(540);
function L(items){ return { text:items.map(function(i){ return i.s; }).join(' '), y:0, items:items }; }
function t(name, cond, got){ print((cond?'PASS ':'FAIL ')+'layouts: '+name+(cond?'':'   got '+JSON.stringify(got))); }
function Y(pages, ocr){ return pages.map(function(ls){ var y=761; var p={ lines:ls.map(function(l){ y-=11; return Object.assign({}, l, { y:y, size:9 }); }) }; if(ocr) p.ocr=true; return p; }); }
function build(pages){ return lgWithoutRepeats(lgFinalize(lgParseColumnar(lgNormPages(pages)))); }
function brief(L){ return { status:L.status, rows:L.rows.map(function(r){ return r.date.slice(5)+' '+r.signed+' '+r.desc; }), checks:L.checks.map(function(c){ return c.result+' '+c.check+' '+(c.section||'')+' '+(c.detail||''); }), unclaimed:(L.unclaimed||[]).length }; }
function res(L, check, section){ var c=L.checks.filter(function(c){ return c.check===check && (!section || c.section===section); })[0]; return c && c.result; }

// PNC: a two-sided summary with one line per kind of addition; the activity lists them under one credit direction
function pnc(ach){ return build(Y([[
  L([at('For the Period 01/01/2026 to 01/31/2026',32)]), L([at('Balance Summary',32)]),
  L([at('Beginning',190),at('Deposits and',270),at('Checks and other',346),at('Ending',456)]), L([at('balance',196),at('other additions',265),at('deductions',367),at('balance',453)]),
  L([at('1,000.00',186),at('1,004.00',271),at('100.00',371),at('1,904.00',438)]),
  L([at('Deposits and Other Additions',32),at('Checks and Other Deductions',302)]),
  L([at('Description',32),at('Items',189),at('Amount',258),at('Description',302),at('Items',459),at('Amount',528)]),
  L([at('Deposits',32),at('1',205),at('500.00',258),at('Checks',302),at('0',475),at('.00',535)]),
  L([at('ATM Deposits and Additions',32),at('1',205),at('200.00',258),at('Debit Card Purchases',302),at('0',470),at('.00',535)]),
  L([at('ACH Additions',32),at('1',205),at(ach,258)]), L([at('Fee Refunds',32),at('1',205),at('4.00',268)]), L([at('Other Additions',32),at('1',205),at('50.00',263)]),
  L([at('ACH Deductions',302),at('1',475),at('100.00',528)]),
  L([at('Total',32),at('5',205),at('1,004.00',248),at('Total',302),at('1',475),at('100.00',528)])],[
  L([at('Activity Detail',32)]), L([at('Deposits and Other Additions',32)]), L([at('Deposits',32)]), L([at('Date',32),at('Transaction',120),at('Reference',400)]), L([at('posted',32),at('Amount',80),at('description',120),at('number',400)]),
  L([at('01/05',32),at('500.00',80),at('Mobile Deposit',120),at('000000001',400)]),
  L([at('ATM Deposits and Additions',32)]), L([at('01/06',32),at('200.00',80),at('ATM Deposit 1 Test St',120),at('000000002',400)]),
  L([at('ACH Additions',32)]), L([at('01/07',32),at('250.00',80),at('Corporate ACH Test Payor',120),at('000000003',400)]),
  L([at('Fee Refunds',32)]), L([at('01/08',32),at('4.00',80),at('ATM Fee Refund',120),at('000000004',400)]),
  L([at('Other Additions',32)]), L([at('01/09',32),at('50.00',80),at('Online Transfer From Test',120),at('000000005',400)]),
  L([at('ACH Deductions',32)]), L([at('01/10',32),at('100.00',80),at('Corporate ACH Test Lender',120),at('000000006',400)])]])); }
var pn=pnc('250.00');
t('every kind of addition in the summary counts toward the deposits', pn.rows.length===6 && pn.status==='verified' && res(pn,'section total vs summary','dep')==='pass', brief(pn));
var pn2=pnc('275.00');
t('and an addition the rows do not add up to is still a break', res(pn2,'section total vs summary','dep')==='break', brief(pn2));

// a mail barcode set in a font with no character map, on the same line as a row; the summary's labels end in colons
var bar=Array.from('\uf041\uf042\uf043\uf044\uf041\uf042\uf043\uf044\uf041\uf042\uf043\uf044\uf041\uf042').map(function(g,i){ return I(g, 14.4+i*1.2, 4.1); });
function ozk(o){ o=o||{}; return build(Y([[
  L([at('Statement Date: 01/31/2026',400)]), L([at('PREVIOUS STATEMENT BALANCE AS OF 12/31/25:',54),A('1,000.00')]), L([at('PLUS 2 DEPOSITS AND OTHER CREDITS:',54),A('800.00')]),
  L([at('LESS 2 CHECKS AND OTHER DEBITS:',54),A('300.00')]), L([at('CURRENT STATEMENT BALANCE AS OF 01/31/26:',54),A('1,500.00')]),
  L([at('OTHER TRANSACTIONS',43)]), L([at('DATE',43),at('DESCRIPTION',94),D('DEBITS'),C('CREDITS')]),
  L([at('01/05',43),at('DEPOSIT',94),C('500.00')]), L([at('01/06',43),at('TEST LENDER',94),D('200.00')])].concat(o.noDeposit?[]:[L(bar.concat([at('01/07',43),at('CARD DEPOSIT',94),C('300.00')]))],
  [L(bar.concat([at('01/08',43),at('WITHDRAWAL',94),D('100.00')])), L(bar)])])); }
var oz=ozk();
t('a row that shares its line with a mail barcode is read', brief(oz).rows.join()==='01-05 50000 DEPOSIT,01-06 -20000 TEST LENDER,01-07 30000 CARD DEPOSIT,01-08 -10000 WITHDRAWAL', brief(oz));
t('a summary whose labels end in colons gives both balances and both totals', oz.status==='verified' && res(oz,'total credits vs summary')==='pass' && res(oz,'total debits vs summary')==='pass'
  && res(oz,'beginning + credits - debits = ending')==='pass' && oz.summary.beginning===100000 && oz.summary.ending===150000, brief(oz));
var oz2=ozk({ noDeposit:true });
t('a deposit missing from the rows is reported', res(oz2,'total credits vs summary')==='break' && res(oz2,'total debits vs summary')==='pass', brief(oz2));
var ic=lgCleanLine(L([I('\uf054',14,5),at('01/07',43),at('CARD DEPOSIT',94)]));
t('one icon at the start of a row is left alone', ic.items.length===3, ic);
var ic4=lgCleanLine(L([0,1,2,3].map(function(i){ return I('\uf054\uf055',14+i*0.2,8); }).concat([at('01/07',43),at('CARD DEPOSIT',94)])));
t('nor an icon drawn four times over to look bold', ic4.items.length===3, ic4);
var wide=lgCleanLine(L([I('\uf041\uf042\uf043\uf044\uf045\uf046\uf047\uf048\uf049\uf04a',32,180),at('01/07',230),at('10.00',400)]));
t('nor a description in an unmapped font that starts near the margin', wide.items.length===3, wide);

// balances and totals with colons in a later box belong to that box, not to the account
var per=L([at('Statement Period: 01/01/2026 - 01/31/2026',50)]), hd=L([at('Date',50),at('Description',100),A('Amount')]);
function rw(d,s,a){ return L([at(d,50),at(s,100),A(a)]); }
function boxed(dep, b, e){ return build(Y([[per, L([at('Account Summary',50)]), L([at('Beginning Balance',50),A('1,000.00')]), L([at('Ending Balance',50),A('1,500.00')]),
  L([at('Deposits',50)]), hd, rw('01/05','Payroll',dep), L([at('Withdrawals',50)]), hd, rw('01/06','Rent','100.00')],
  [L([at('CARD SUMMARY',50)]), L([at('Your Previous Balance:',50),A(b)]), L([at('Your Current Balance:',50),A(e)])]])); }
var bx=boxed('100.00','$0.00','$0.00'), bx2=boxed('600.00','$200.00','$350.00');
t('a card box of zeros does not prove a ledger with a deposit missing', bx.status==='breaks' && bx.summary.beginning===100000 && bx.summary.ending===150000, brief(bx));
t('and a card box does not break a ledger that is right', bx2.status==='verified', brief(bx2));
// (also when the account prints no balances of its own, and the box has a heading the reader does not know)
var nb=build(Y([[per, L([at('Deposits',50)]), hd, rw('01/05','Payroll','500.00'), L([at('Withdrawals',50)]), hd, rw('01/06','Rent','500.00'), L([at('Total Withdrawals',50),A('500.00')])],
  [L([at('BUSINESS CREDIT CARD',50)]), L([at('Your Previous Balance:',50),A('$0.00')]), L([at('Your Current Balance:',50),A('$0.00')]),
   L([at('PLUS 0 DEPOSITS AND OTHER CREDITS:',50),A('0.00')]), L([at('LESS 0 CHECKS AND OTHER DEBITS:',50),A('0.00')])]]));
t('a box after the rows never gives the account its balances or totals', nb.rows.length===2 && nb.status!=='verified' && nb.summary.beginning==null && nb.summary.ending==null && !nb.summary.aggregate, brief(nb));

// PNC's lines are added to the deposits only in a summary laid out as PNC's is
function deps(lines, end, rws){ return build(Y([[per, L([at('Account Summary',50)]), L([at('Beginning Balance',50),A('1,000.00')])].concat(lines, [L([at('Ending Balance',50),A(end)]), L([at('Deposits',50)]), hd], rws)])); }
var fr=deps([L([at('Deposits',50),at('2',300),A('500.00')]), L([at('Fee Refunds',50),A('0.00')])], '1,500.00', [rw('01/05','Payroll','500.00')]);
t('a refund line without a count leaves the deposit count checked', fr.status==='breaks' && fr.summary.sections.dep.count===2, brief(fr));
// (the same lines printed with a sign or a bracketed count, as other banks do, are not PNC's)
['Fee Refunds +','+ Fee Refunds','Fee Refunds =','(+) Fee Refunds'].forEach(function(lb){
  var fs=deps([L([at('Deposits',50),at('2',300),A('500.00')]), L([at(lb,50),A('0.00')])], '1,500.00', [rw('01/05','Payroll','500.00')]);
  t('nor does "'+lb+'"', fs.status==='breaks' && fs.summary.sections.dep.count===2, brief(fs)); });
var kids=[rw('01/05','Payroll','250.00'),rw('01/06','Refund','4.00'),rw('01/07','Transfer','50.00')];
[['',''],['3','1']].forEach(function(n){ var cn=function(c){ return c?[at(c,300)]:[]; };
  var pa=deps([L([at('Deposits and Other Additions',50)].concat(cn(n[0]),[A('304.00')])), L([at('ACH Additions',60)].concat(cn(n[1]),[A('250.00')])), L([at('Fee Refunds',60)].concat(cn(n[1]),[A('4.00')])), L([at('Other Additions',60)].concat(cn(n[1]),[A('50.00')]))], '1,304.00', kids);
  t('a deposit total is not added to its own breakdown'+(n[0]?', with counts':''), pa.status==='verified', brief(pa)); });
var fb=build(Y([[per, L([at('Beginning Balance',50),A('1,000.00')]), L([at('Deposits and Credits',50),A('500.00')]), L([at('Ending Balance',50),A('1,500.00')]), L([at('Fee Summary',50)]), L([at('Fee Refunds',50),A('35.00')]),
  L([at('Deposits',50)]), hd, rw('01/05','Payroll','465.00'), rw('01/06','Refund','35.00')]]));
t('nor a refund in a fee box to the deposits', fb.status==='verified', brief(fb));
['+ Fee Refunds','Fee Refunds (1)'].forEach(function(lb){
  var fc=build(Y([[per, L([at('Beginning Balance',50),A('1,000.00')]), L([at('Deposits and Credits',50),A('500.00')]), L([at('Ending Balance',50),A('1,500.00')]), L([at('Fee Summary',50)]), L([at(lb,50),A('35.00')]),
    L([at('Deposits',50)]), hd, rw('01/05','Payroll','465.00'), rw('01/06','Refund','35.00')]]));
  t('nor "'+lb+'" in one', fc.status==='verified', brief(fc)); });
var ps=deps([L([at('Deposits and Other Additions +',50),A('304.00')]), L([at('ACH Additions +',60),A('250.00')]), L([at('Fee Refunds +',60),A('4.00')]), L([at('Other Additions +',60),A('50.00')])], '1,304.00', kids);
t('nor a breakdown with signs to its total', ps.status==='verified', brief(ps));
// (a counted refund in a fee box after a counted "Deposits" is already in it; so is a counted breakdown right under it)
var f1=[rw('01/05','Payroll','465.00'),rw('01/06','Refund','35.00')], d2=L([at('Deposits',50),at('2',300),A('500.00')]), r1=L([at('Fee Refunds',50),at('1',300),A('35.00')]);
var fe=build(Y([[per, L([at('Account Summary',50)]), L([at('Beginning Balance',50),A('1,000.00')]), d2, L([at('Ending Balance',50),A('1,500.00')]), L([at('Fee Summary',50)]), r1, L([at('Deposits',50)]), hd].concat(f1)]));
t('nor a counted refund in a fee box after the summary', fe.status==='verified' && fe.summary.sections.dep.count===2, brief(fe));
var fu=deps([d2, r1], '1,500.00', f1);
t('nor one printed right under the deposits by another bank', fu.status==='verified', brief(fu));
var dia=L([at('Description',50),at('Items',300),at('Amount',400)]);
var f2=deps([dia, d2, L([at('Fee Refunds',302),at('1',459),at('35.00',528)])], '1,500.00', f1);
t('nor one in a box beside the deposits', f2.status==='verified' && f2.summary.sections.dep.count===2, brief(f2));
var f3=deps([dia, d2, L([at('Fee Refunds',60),at('1',300),A('35.00')])], '1,500.00', f1);
t('nor one set in under the deposits, as part of them', f3.status==='verified' && f3.summary.sections.dep.count===2, brief(f3));

// U.S. Bank, scanned: the card section closes with a subtotal line of its own that prints no date
function usb(){ return build(Y([[
  L([at('Statement Period: Jan 1, 2026 through Jan 31, 2026',50)]), L([at('Account Summary',50)]), L([at('Beginning Balance on Jan 1',50),A('$1,000.00')]), L([at('Card Withdrawals',50),at('2',300),A('300.00-')]), L([at('Ending Balance on Jan 31, 2026',50),A('$700.00')]),
  L([at('Card Withdrawals',50)]), L([at('Card Number: xxxx-xxxx-xxxx-0000',50)]), L([at('Date',50),at('Description of Transaction',90),at('Ref Number',330),at('Amount',470)]),
  L([at('Jan 5',50),at('Debit Purchase - VISA Test Shop',90),at('0000000001',330),at('$',430),A('100.00-')]), L([at('Jan 6',50),at('Debit Purchase - VISA Test Fuel',90),at('0000000002',330),A('200.00-')]),
  L([at('Card 0000 Withdrawals Subtotal',250),at('$',430),A('300.00-')]), L([at('Total Card Withdrawals',250),at('$',430),A('300.00-')])]], true)); }
var us=usb();
t('a card subtotal is a total, not a withdrawal without its date', us.rows.length===2 && us.status==='verified', brief(us));
var cw=L([at('Date',50),at('Description of Transaction',90),at('Ref Number',330),at('Amount',470)]);
var us2=build(Y([[per, L([at('Card Withdrawals',50)]), cw, L([at('Jan 5',50),at('VISA Test Shop',90),A('100.00-')]), L([at('Jan 6',50),at('VISA Test Fuel',90),A('200.00-')]), L([at('Card 0000 Withdrawals Subtotal',250),at('$',430),A('300.00-')])],
  [L([at('Card Withdrawals',50),at('(continued)',140)]), L([at('Card Number: xxxx-xxxx-xxxx-1111',50)]), cw, L([at('Jan 7',50),at('VISA Test Food',90),A('50.00-')])]], true));
var us3=build(Y([[per, L([at('Account Summary',50)]), L([at('Beginning Balance',50),A('1,000.00')]), L([at('Ending Balance',50),A('700.00')]), L([at('Card Withdrawals',50)]), cw, L([at('Jan 5',50),at('VISA Test Shop',90),A('100.00-')]), L([at('VISA SUBTOTAL TEST SHOP',90),A('200.00-')])]], true));
t('a merchant named Subtotal whose date was lost is still a row', us3.rows.length===2 && us3.status==='verified', brief(us3));
t('the next card starts clean after a subtotal and a page break', us2.rows.map(function(r){ return r.signed+' '+r.desc; }).join()==='-10000 VISA Test Shop,-20000 VISA Test Fuel,-5000 VISA Test Food', brief(us2));
})();
