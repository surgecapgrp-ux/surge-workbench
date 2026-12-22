// ---- layouts met in the December 2026 batch of failing files. Every name, number and amount is invented;
// only the arrangement of the words on the page follows the bank's.
(function(){
// (the other test files reuse these names)
function I(s,x,w){ return { s:s, x:x, w:(w==null?s.length*5:w) }; }
function R(x){ return function(s){ return I(s, x-s.length*5); }; }
var at=I, A=R(500), B=R(560), D=R(420), C=R(480);
function L(items){ return { text:items.map(function(i){ return i.s; }).join(' '), y:0, items:items }; }
function t(name, cond, got){ print((cond?'PASS ':'FAIL ')+'layouts: '+name+(cond?'':'   got '+JSON.stringify(got))); }
function Y(pages){ return pages.map(function(ls){ return { lines:ls.map(function(l,i){ return Object.assign({}, l, { y:750-i*11, size:9 }); }) }; }); }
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
 ['ACCT# n','FREE BUSINESS CHECKING ACCT# 2','SHARE SAVINGS ACCT# 1','share 2,share 1'],
 ['ID nn Beginning Balance','Simple Checking ID 90 Beginning Balance $10.00','Share Savings ID 00 Beginning Balance $5.00','share 90,share 00']].forEach(function(c){
  var got=heads([L([at(c[1],50)]), tx('01/02'), tx('01/03'), L([at(c[2],50)]), tx('01/04')]); t('accounts split on '+c[0], got===c[3], got); });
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
var late=function(){ return row('2026-07-09', -700, null, 'chk', false, '901'); };
is('a check outside the table, nothing printed to count it: it stays, not verified', beside([late()]), 'partial', 7, 6000, 700);
is('a closing balance that holds without it settles it', beside([late()], { summary:{ beginning:10000, ending:16000, sections:{} } }), 'verified', 6, 6000, 0);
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
t('an ordinary table is not read that way', lgParseTallActivity(Y([am]))===null);

// 15. Mac OCR repairs
function fix(lines){ return lgOcrRepair([{ ocr:true, lines:lines }])[0].lines.map(function(l){ return l.text; }); }
t('a figure read twice in one box', fix([L([at('Fee',50),A('25.0025.00')])])[0]==='Fee 25.00');
t('titles boxed together, "Balancers", "Amount(S)", dashes round a heading', fix([L([at('Amount Description',50),at('Balancers',300),at('Amount(S)',400)]), L([at('- OTHER CREDITS -',50)]), L([at('OTHER DEBITS -',50)])]).join('/')==='Amount Description Balance($) Amount($)/OTHER CREDITS/OTHER DEBITS',
  fix([L([at('Amount Description',50),at('Balancers',300),at('Amount(S)',400)]), L([at('- OTHER CREDITS -',50)]), L([at('OTHER DEBITS -',50)])]));
var minus=[]; for(var z=1;z<=6;z++) minus.push(L([at('Item',50),A('1'+z+'.00-')]));
t('a trailing minus read as a dot or a colon', fix(minus.concat([L([at('Item',50),A('30.00•')]), L([at('Item',50),A('40.00:')])])).slice(6).join()==='Item 30.00-,Item 40.00-');
t('but not where minuses do not trail', fix([L([at('Item',50),A('30.00•')])])[0]==='Item 30.00•');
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
var op=tab([row('2026-07-02',-1000,null,'wd',false)]); op.summary.beginning=99900; op.summary.ending=9000; op.daily={ '2026-06-30':{ cents:10000, page:1 }, '2026-07-02':{ cents:9000, page:1 } }; lgFinalize(op);
var O2=is('a misread opening balance is taken from the daily table when only that reconciles', lgOpeningFromDaily(op, true), 'verified', 1, 0, 1000); t('and the note gives both', /\$999\.00.*\$100\.00/.test(O2.note), O2.note);
t('never on a text PDF', lgOpeningFromDaily(op, false)===op);
})();
