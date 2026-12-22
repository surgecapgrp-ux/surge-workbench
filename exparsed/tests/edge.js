// syntax of the whole inline script
try{ new Function(readFile(TESTS+"/.build/all.js")); print('PASS whole-page script parses'); }catch(e){ print('FAIL syntax: '+e); }
// E1: section closed by Total on page 1 must not swallow date+amount lines on page 2
var e1=[{ lines:[ L([at('January 1, 2026 through January 31, 2026',300)]), L([at('CHECKING SUMMARY',50)]), L([at('Beginning Balance',50),A('1,000.00')]), L([at('Deposits',50),at('1',300),A('100.00')]), L([at('Ending Balance',50),A('1,100.00')]),
  L([at('DEPOSITS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('01/05',50),at('Deposit',100),A('100.00')]), L([at('Total Deposits',50),A('100.00')]) ]},
 { lines:[ L([at('01/31',50),at('Interest rate this period',100),A('0.05')]) ]}];
ok('E1 closed section does not carry over a page', fin(lgParseColumnar(e1)), { status:'verified', rows:1, unclaimed:1 });
// E2: a Title Case footer inside a table does not end it
var e2=[{ lines:[ L([at('January 1, 2026 through January 31, 2026',300)]), L([at('CHECKING SUMMARY',50)]), L([at('Beginning Balance',50),A('1,000.00')]), L([at('Deposits',50),at('2',300),A('300.00')]), L([at('Ending Balance',50),A('1,300.00')]),
  L([at('DEPOSITS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('01/05',50),at('Deposit',100),A('100.00')]), L([at('Call Customer Service',200)]), L([at('01/12',50),at('Deposit',100),A('200.00')]) ]}];
ok('E2 Title Case footer keeps the section', fin(lgParseColumnar(e2)), { status:'verified', rows:2 });
// E3: a real error is still caught (a row with the wrong amount) and points at the page
var e3=[{ lines:[ L([at('Statement Period 01/01/2026 to 01/31/2026',300)]), L([at('Beginning Balance',50),B('1,000.00')]), L([at('Account Activity',50)]),
  L([at('Date',50),at('Description',110),D('Debits'),C('Credits'),B('Balance')]),
  L([at('01/05',50),at('Deposit',110),C('100.00'),B('1,100.00')]),
  L([at('01/06',50),at('POS',110),D('52.00'),B('1,075.00')]), L([at('Ending Balance',50),B('1,075.00')]) ]}];
var E3=fin(lgParseColumnar(e3)); ok('E3 wrong amount still breaks', E3, { status:'breaks', rows:2 });
// E4: two equal unsigned amounts on one balance segment cannot be settled -> flagged for review, not guessed
var e4='Statement Period 01/01/2026 to 01/31/2026\n\n## Transactions\n\n| Date | Description | Amount | Balance |\n|---|---|---|---|\n| 01/01 | Beginning Balance | | 1,000.00 |\n| 01/05 | Transfer in | 25.00 | |\n| 01/05 | Transfer out | 25.00 | 1,000.00 |\n';
var E4=fin(lgParseOcrTables(e4)); print((E4.checks.some(function(c){ return c.check==='row direction' && c.result==='review'; })?'PASS ':'FAIL ')+'E4 ambiguous directions flagged for review  status='+E4.status);
// E5: daily balances printed with full dates
var e5=[{ lines:[ L([at('January 1, 2026 through January 31, 2026',300)]), L([at('CHECKING SUMMARY',50)]), L([at('Beginning Balance',50),A('1,000.00')]), L([at('Ending Balance',50),A('1,100.00')]),
  L([at('DEPOSITS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('01/05/2026',50),at('Deposit',100),A('100.00')]),
  L([at('DAILY BALANCES',50)]), L([at('01/05/2026',50),at('1,100.00',120)]) ]}];
var E5=fin(lgParseColumnar(e5)); print((E5.checks.some(function(c){ return /daily/.test(c.check) && c.result==='pass'; })?'PASS ':'FAIL ')+'E5 daily balances with full dates  status='+E5.status);
// E6: JSON transactions and camt still verify through the shared chain
var J=lgFromJsonTransactions({ transactions:[ {date:'2026-01-07',amount:50,balance:1125}, {date:'2026-01-06',amount:-25,balance:1075}, {date:'2026-01-05',amount:100,balance:1100} ] });
ok('E6 JSON transactions', fin(J), { status:'verified', rows:3 });
// E7: export -> re-import of a combined-table statement keeps its checks
var X=fin(lgParseOcrTables(m9));
var exp={ name:'m9', class:'statement', layout:X.layout, period:X.period, status:X.status, combinedTable:true, columns:'date|section|amount|balance|page|description',
  summary:{ beginning:X.summary.beginning/100, ending:X.summary.ending/100, sections:Object.keys(X.summary.sections).reduce(function(o,k){ var q=X.summary.sections[k]; o[k]={label:q.label,count:q.count,total:q.total/100}; return o; },{}) },
  rows:X.rows.map(function(r){ return [r.date,r.section,(r.signed/100).toFixed(2),r.balance==null?'':(r.balance/100).toFixed(2),r.page,r.desc].join('|'); }) };
ok('E7 re-imported combined table', fin(lgFromLedgerExportFile(exp)), { status:'verified', rows:3 });
// E8: one statement, two accounts (credit union: "BUSINESS INTEREST CHECKING - 0011" then
// "BUSINESS NON-INTEREST CHECKING - 0012"): split into one ledger per account, each reconciles
var e8=[{ lines:[ L([at('Statement Period: Jul 01 - Jul 31, 2026',300)]), L([at('BUSINESS INTEREST',300),A('$14,879.13'),B('$3,644.70')]),
  L([at('BUSINESS INTEREST CHECKING - 0011',50)]),
  L([at('Date',50),at('Transaction Description',110),D('Withdrawal'),C('Deposit'),B('Balance')]),
  L([at('Jul 01',50),at('Previous Balance',110),B('$1,000.00')]),
  L([at('Jul 02',50),at('Deposit ACH',110),C('500.00'),B('1,500.00')]),
  L([at('Jul 03',50),at('Withdrawal POS',110),D('-200.00'),B('1,300.00')]),
  L([at('Jul 31',50),at('Ending Balance',110),B('$1,300.00')]) ]},
 { lines:[ L([at('BUSINESS NON-INTEREST CHECKING - 0012',50)]),
  L([at('Date',50),at('Transaction Description',110),D('Withdrawal'),C('Deposit'),B('Balance')]),
  L([at('Jul 01',50),at('Previous Balance',110),B('$-50.00')]),
  L([at('Jul 02',50),at('Deposit Transfer From Share 0011',110),C('300.00'),B('250.00')]),
  L([at('Jul 31',50),at('Ending Balance',110),B('$250.00')]) ]}];
var S8=lgSplitAccounts(e8);
print((S8 && S8.length===2 && S8[0].id==='0011' && S8[1].id==='0012' ? 'PASS ' : 'FAIL ')+'E8 two account headings split the statement  '+(S8?S8.map(function(p){ return p.id; }).join(','):'null'));
if(S8 && S8.length===2){ ok('E8a account 0011 on its own', fin(lgParseColumnar(S8[0].pages)), { status:'verified', rows:2 }); ok('E8b account 0012 on its own', fin(lgParseColumnar(S8[1].pages)), { status:'verified', rows:1 }); }
print((lgSplitAccounts([e8[0]])===null ? 'PASS ' : 'FAIL ')+'E8c one account with rows is not split');
// E9: the reading choice: a later reading replaces an earlier one only when it ranks higher;
// verified ends the search; ifNone readings run only when nothing was read; final ends it when taken
(function(){
  var ran=[], R=function(name, status, opt){ return Object.assign({ name:name, read:function(){ ran.push(name); return status?{ status:status, name:name }:null; } }, opt||{}); };
  var t1=lgChooseReading([R('a','breaks'), R('b','breaks'), R('c','partial'), R('d','ok',{ifNone:true})]);
  print((t1.name==='c' && ran.join()==='a,b,c' ? 'PASS ' : 'FAIL ')+'E9a tie keeps the earlier reading, higher rank replaces it, ifNone skipped  '+t1.name+' ran '+ran.join());
  ran=[]; var t2=lgChooseReading([R('a','verified'), R('b','verified')]);
  print((t2.name==='a' && ran.join()==='a' ? 'PASS ' : 'FAIL ')+'E9b a verified reading ends the search  ran '+ran.join());
  ran=[]; var t3=lgChooseReading([R('a',null), R('b','breaks',{final:true}), R('c','partial')]);
  print((t3.name==='b' && ran.join()==='a,b' ? 'PASS ' : 'FAIL ')+'E9c a final reading ends the search when taken  ran '+ran.join());
  ran=[]; var errs=[]; var t4=lgChooseReading([{ name:'x', read:function(){ throw new Error('boom'); } }, R('y',null), R('z','breaks',{ifNone:true})], function(e){ errs.push(e.message); });
  print((t4.name==='z' && errs.join()==='boom' ? 'PASS ' : 'FAIL ')+'E9d a reading that throws counts as none and is reported');
})();
// E10: one check-register line, three checks across, the number after or before the amount
var r10=lgChkLineRows([at('1056',50),at('09-09',90),A('2,638.87'),at('1058',300),at('09-17',340),at('14.95',400)], true);
print((r10.length===2 && r10[0].cents===263887 && r10[0].desc==='1056' && r10[1].mmdd==='09/17' && r10[0].register===true ? 'PASS ' : 'FAIL ')+'E10 check-register line read on its own  '+JSON.stringify(r10.map(function(r){ return [r.mmdd,r.cents,r.desc]; })));
// E11: check results carry numbers. The chain check reports tested and breakCount; the reading
// choice adds them up and applies the "mostly holds" rule from the numbers, whatever the detail says.
(function(){
  var ch=lgChainCheck({ tested:20, untested:0, order:'oldest first', breaks:[{ date:'01/02', page:1, diff:500 }, { date:'01/09', page:2, diff:-500 }] }, '30 rows');
  print((ch.tested===20 && ch.breakCount===2 && ch.result==='break' && /20 printed balances tested.*2 breaks/.test(ch.detail) ? 'PASS ' : 'FAIL ')+'E11a chain check carries tested and breakCount  '+JSON.stringify([ch.tested, ch.breakCount]));
  var L={ checks:[ch, { check:'totals', result:'break', detail:'off by $5.00' }, { check:'x', result:'pass', detail:'99 breaks' }] };
  print((lgBreakTotal(L)===3 ? 'PASS ' : 'FAIL ')+'E11b break total: 2 chain breaks + 1 failed check, pass text ignored  '+lgBreakTotal(L));
  ch.detail='reworded entirely'; print((lgBreakTotal(L)===3 && lgChainMostlyHolds(L) ? 'PASS ' : 'FAIL ')+'E11c rewording the detail changes nothing');
  var few=lgChainCheck({ tested:9, untested:0, order:'oldest first', breaks:[] }, 'x'), many=lgChainCheck({ tested:20, untested:0, order:'oldest first', breaks:[1,2,3].map(function(i){ return { date:'01/0'+i, page:1, diff:1 }; }) }, 'x');
  print((!lgChainMostlyHolds({ checks:[few] }) && !lgChainMostlyHolds({ checks:[many] }) && !lgChainMostlyHolds({ checks:[] }) ? 'PASS ' : 'FAIL ')+'E11d under 10 tested, or over 1 in 10 broken, does not mostly hold');
  print((lgRowsRank({ status:'verified', rows:[] })===0 && lgRowsRank({ status:'breaks', rows:[1] })===1 && lgRowsRank({ status:'verified', rows:[1] })===3 ? 'PASS ' : 'FAIL ')+'E11e a reading with no rows ranks below any with rows');
})();
// E12: Valley Strong CU: accounts listed with "ID nnnn" on page 1, each section opened by
// "<NAME> BEGINNING BALANCE", counted credit and debit totals, debit and credit sections; margin
// marks before a date ("13/76 06/17 ...") and glued to a header ("1DATE CREDIT ...")
(function(){
  var T=function(s){ return L([at(s,36)]); };
  var e12=[{ lines:[ T('STATEMENT FOR 06/01/2026 - 06/30/2026'),
    T('BUSINESS SHARE SAVINGS ID 0001 $4.08-'), T('BUS PLUS CHECKING ID 0002 $2,777.58-'), T('ACCOUNT BALANCE TOTAL $2,781.66-'),
    T('BUSINESS SHARE SAVINGS BEGINNING BALANCE $25.50-'), T('1 TOTAL CREDITS $0.02-'), T('1 TOTAL DEBITS $21.44-'), T('ENDING BALANCE $4.08-'),
    T('DATE DEBIT TRANSACTION DESCRIPTION $0.00 1 1 - AMOUNT-'), T('06/04 WITHDRAWAL $21.44-'),
    T('DATE CREDIT TRANSACTION DESCRIPTION $0.00 1 1 - AMOUNT-'), T('06/30 DEPOSIT DIVIDEND $0.02') ]},
   { lines:[ T('BUS PLUS CHECKING BEGINNING BALANCE $1,000.00-'), T('1 TOTAL CREDITS $2,000.00-'), T('2 TOTAL DEBITS $222.42-'), T('ENDING BALANCE $2,777.58-'),
    T('DATE DEBIT TRANSACTION DESCRIPTION $14.00 2 1 - AMOUNT-'), T('06/01 DRAFT 1269 TRACER 000000000000000 $208.42-'), T('13/76 06/17 WITHDRAWAL NSF RETURN FEE IN THE AMOUNT $315.13. $14.00-'),
    T('1DATE CREDIT TRANSACTION DESCRIPTION $14.00 2 1 - AMOUNT-'), T('06/05 DEPOSIT HOME BANKING TRANSFER FROM SHARE 0001 $2,000.00'),
    T('SUMMARY BY CHECK NUMBER 1 CHECKS CLEARED FOR $208.42-'), T('1269 06/01 $208.42') ]}];
  var S12=lgSplitAccounts(e12);
  print((S12 && S12.length===2 && S12[0].id==='0001' && S12[1].id==='0002' ? 'PASS ' : 'FAIL ')+'E12a sections named by the ID list are split  '+(S12?S12.map(function(p){ return p.id; }).join(','):'null'));
  if(S12 && S12.length===2){
    var a=lgParseCuSections(S12[0].pages), b=lgParseCuSections(S12[1].pages);
    ok('E12b savings 0001 reconciles', a&&lgFinalize(a), { status:'verified', rows:2 });
    ok('E12c checking 0002 reconciles, check summary not read as a row', b&&lgFinalize(b), { status:'verified', rows:3 });
    print((b && b.rows[1].date==='2026-06-17' && b.rows[2].kind==='credit' ? 'PASS ' : 'FAIL ')+'E12d margin marks before a date and on a header are skipped  '+(b?JSON.stringify(b.rows.map(function(r){ return [r.date, r.kind, r.cents]; })):''));
  }
})();
// E13: the same statement with Numerica's headings ("FREE BUSINESS CHECKING-E WENAT ID: 10", a masked
// member number on every page) and with Chase / Wells Fargo's ("... Account Number: 000000536608521",
// "Statement period activity summaryAccount number: 2910038443 (primary account)"): one ledger per account
(function(){
  function swap(h1, h2, pageHead){ return e8.map(function(pg, i){ var ls=pg.lines.map(function(l){ var t=l.text;
      if(t==='BUSINESS INTEREST CHECKING - 0011') return L([at(h1,50)]);
      if(t==='BUSINESS NON-INTEREST CHECKING - 0012') return L([at(h2,50)]);
      return l; });
    return { lines:(pageHead?[L([at(pageHead,300)])]:[]).concat(ls) }; }); }
  var n=lgSplitAccounts(swap('FREE BUSINESS CHECKING-E WENAT ID: 10', 'FREE BUSINESS CHECKING-QUINCY ID: 11', 'Account Number: xxxxxx9901'));
  print((n && n.length===2 && n[0].id==='10' && n[1].id==='11' ? 'PASS ' : 'FAIL ')+'E13a "CHECKING-E WENAT ID: 10" shares split, a masked number opens nothing  '+(n?n.map(function(p){ return p.id; }).join(','):'null'));
  if(n && n.length===2){ ok('E13b share 10 on its own', fin(lgParseColumnar(n[0].pages)), { status:'verified', rows:2 }); ok('E13c share 11 on its own', fin(lgParseColumnar(n[1].pages)), { status:'verified', rows:1 }); }
  var c=lgSplitAccounts(swap('Statement period activity summaryAccount number: 2910038443 (primary account)', 'L & E PALLETS AND LUMBER, INC. Account Number: 000003799680815'));
  print((c && c.length===2 && c[0].id==='2910038443' && c[1].id==='3799680815' ? 'PASS ' : 'FAIL ')+'E13d a second full account number splits the statement  '+(c?c.map(function(p){ return p.id; }).join(','):'null'));
})();
// E14: the remaining Desktop breaks, one check each
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  // wrapped cents (DecisionLogic): "$1,386,500." | "$1,601,323." over "00" | "12"
  var wp=lgJoinWrappedCents([{ lines:[ { text:'x', items:[{ s:'8/4/2026', x:26, w:40 }, { s:'$1,386,500.', x:492, w:45 }, { s:'$1,601,323.', x:543, w:45 }] },
    { text:'00 12', items:[{ s:'00', x:525, w:8 }, { s:'12', x:577, w:8 }] } ] }]);
  eq('E14a cents wrapped onto the next line go back on their figures', wp[0].lines.map(function(l){ return l.items.map(function(it){ return it.s; }); }), [['8/4/2026','$1,386,500.00','$1,601,323.12']]);
  eq('E14b two unlabelled dates on lines of their own give the period', lgFindPeriod('Statement of Account\nAugust 3,2026\nAugust 31,2026\n1001811833'), { start:'2026-08-03', end:'2026-08-31' });
  eq('E14c headings: returned checks are credits, a fee explanation and Comerica fees', [lgSectionOf('RETURNED CHECKS').key, lgSectionOf('Explanation of Service Fees').kind, lgSectionOf('Fees and service charges this statement period').key, lgSectionOf('Checks 73 checks totaling $479,663.79').key], ['ret','other','fee','chk']);
  eq('E14d pending amounts and "(EFT)" in summary labels', [lgSummaryKey('Pending withdrawals/debits'), lgSummaryKey('Electronic (EFT) withdrawals'), lgSummaryKey('Paper deposits')], [null,'elec','dep']);
  eq('E14e a month and day run together ("Apr06")', lgDateTok('Apr06'), { mmdd:'04/06', iso:null });
})();
// E15: the Mac OCR scans in the Desktop set: months scanned into one file, a phone app's three-line rows
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  function P(ls){ return { hasText:true, lines:ls.map(function(t){ return { text:t, items:[{ s:t, x:50, w:200 }] }; }) }; }
  var ks=lgSplitStatements([P(['July 31, 2026','page 1 of 2','07/02 DEPOSIT 100.00']), P(['page 2 of 2']), P(['August 31, 2026','page 1 of 1','08/03 DEPOSIT 50.00'])]);
  eq('E15a a second "page 1 of N" opens the next statement', ks && ks.map(function(k){ return [k.statement, k.pages.map(function(p){ return p.lines.length; })]; }), [[true,[3,1,0]],[true,[0,0,3]]]);
  eq('E15b one "page 1 of N" is one statement', lgSplitStatements([P(['page 1 of 2','07/02 DEPOSIT 100.00']), P(['page 2 of 2','07/03 DEPOSIT 5.00'])]), null);
  var st=lgParseStackedRows([P(['Silver Business Checking ...3272','Pending','10/20/2026 Fast $271.25','Posted',
    '$36.00','10/13/2026 Overdraft Fee','-$306.95', '$271.25','10/09/2026 Fast','-$270.95', '+$500.00','10/08/2026 Deposit','$0.30',
    'Transfer To 7055','10/08/2026 $-499.70', '$1,000.00$1,000.00','10/07/2026 Zelle To Kalamata $500.30', '$2.18','Ncr Ps $1,500.30','10/06/2026'])]);
  eq('E15c phone-app rows: amount, date and payee, balance (and the orders OCR mixes up)', st && st.rows.map(function(r){ return [r.date, r.kind, r.cents, r.balance]; }),
    [['PENDING','debit',27125,null],['2026-10-13','debit',3600,-30695],['2026-10-09','debit',27125,-27095],['2026-10-08','credit',50000,30],['2026-10-07','debit',100000,50030],['2026-10-06','debit',218,150030]]);
})();
// E16: impossible dates read as null; underwriting exports the printed description whatever the toggles say
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  eq('E16a lgUSDate rejects impossible months and days', ['13/40/26','00/10/26','2/30/2026','4/31/26','2/29/2027'].map(lgUSDate), [null,null,null,null,null]);
  eq('E16b lgUSDate keeps real dates, leap day included', ['9/3/26','2/29/2028','12/31/2026'].map(lgUSDate), ['2026-09-03','2028-02-29','2026-12-31']);
  eq('E16c a day without a year allows Feb 29, not Feb 30', [lgDateTok('02/29'), lgDateTok('02/30'), lgDateTok('Apr 31')], [{ mmdd:'02/29', iso:null }, null, null]);
  var r={ date:'2026-09-01', section:'wd', signed:-52500, balance:null, page:1, desc:'KAPITUS SERVICIN ORIG ID:1234567890 IND ID:ACME' };
  eq('E16d raw export keeps ORIG ID', lgRowStr(r, { redact:false, compact:false }), '2026-09-01|wd|-525.00||1|KAPITUS SERVICIN ORIG ID:1234567890 IND ID:ACME');
  eq('E16e compact export strips reference ids', lgRowStr(r, { redact:false, compact:true }).split('|')[5], 'KAPITUS SERVICIN ACME');
})();
// E17: lgReadingBetter, the reading choice's comparator. A higher rank wins; between two readings of
// rank 1 with checks, fewer breaks win only when passed checks and tested balances do not drop, and
// a chain that mostly holds beats a reading nothing could test. Any other tie keeps the earlier one.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  function chain(tested, breaks){ return lgChainCheck({ tested:tested, untested:0, order:'oldest first', breaks:Array.from({ length:breaks }, function(_, i){ return { date:'01/0'+(i+1), page:1, diff:100 }; }) }, 'x'); }
  var pass={ check:'totals', result:'pass', detail:'' }, fail={ check:'totals', result:'break', detail:'' };
  var b3={ status:'breaks', checks:[chain(20, 3), pass] }, b1={ status:'breaks', checks:[chain(20, 1), pass] };
  eq('E17a fewer breaks, same passes and balances tested, wins', [lgReadingBetter(b1, b3), lgReadingBetter(b3, b1)], [true, false]);
  eq('E17b fewer breaks but fewer passed checks does not win', lgReadingBetter({ status:'breaks', checks:[chain(20, 1)] }, b3), false);
  eq('E17c fewer breaks but fewer balances tested does not win', lgReadingBetter({ status:'breaks', checks:[chain(12, 1), pass] }, b3), false);
  eq('E17d a chain that mostly holds beats untestable; one that does not, does not', [lgReadingBetter({ status:'breaks', checks:[chain(20, 1)] }, { status:'untestable', checks:[] }), lgReadingBetter({ status:'breaks', checks:[chain(20, 5)] }, { status:'untestable', checks:[] })], [true, false]);
  eq('E17e bare statuses tie and keep the earlier reading', [lgReadingBetter({ status:'breaks' }, { status:'breaks' }), lgReadingBetter({ status:'breaks', checks:[fail] }, { status:'breaks', checks:[fail, fail] })], [false, true]);
  eq('E17f rank decides first; nothing beats nothing', [lgReadingBetter({ status:'partial' }, b1), lgReadingBetter(b1, { status:'partial' }), lgReadingBetter(b1, null), lgReadingBetter(null, b1), lgReadingBetter({ status:'verified' }, { status:'verified' })], [true, false, true, false, false]);
  // Slice 5a: the daily roll-forward counts the printed day-ends it tested, so a reading that loses the daily block
  // (its daily check untestable) cannot win on fewer breaks: it tests fewer printed balances.
  var daily=lgFinalize(lgParseColumnar(chase)).checks.filter(function(c){ return /^daily roll-forward/.test(c.check); })[0];
  var dBreak={ check:daily.check, full:true, result:'break', tested:daily.tested, detail:'' }, dNone={ check:daily.check, result:'untestable', detail:'' };
  var withDaily={ status:'breaks', checks:[dBreak, chain(20, 2), pass] }, lostDaily={ status:'breaks', checks:[dNone, chain(20, 1), pass] };
  eq('E17g the daily check counts its day-ends; losing the daily block does not win', [daily.tested>0, daily.breakCount===undefined, lgTestedBalances({ checks:[daily] })===daily.tested,
    lgReadingBetter(lostDaily, withDaily), lgReadingBetter(withDaily, lostDaily)], [true, true, true, false, false]);
  // lgChainMostlyHolds reads the running-balance chain only, whatever the order of the checks
  eq('E17h a daily check never stands in for the running-balance chain', [lgChainMostlyHolds({ checks:[dBreak, chain(20, 1)] }), lgChainMostlyHolds({ checks:[{ check:daily.check, result:'pass', tested:30, breakCount:0 }] }),
    lgReadingBetter({ status:'breaks', checks:[dBreak] }, { status:'untestable', checks:[] })], [true, false, false]);
})();
// E18: the fixed layouts and the general reader run after a reading with rows that does not reconcile
// (one stray dated line the columnar reader took), on the text layer and on Mac OCR's pages
(function(){
  var T=function(s){ return L([at(s,36)]); };
  function cu(beg){ return [ T('STATEMENT FOR 06/01/2026 - 06/30/2026'), T('BUSINESS SHARE SAVINGS ID 0001 $4.08-'), T('ACCOUNT BALANCE TOTAL $4.08-'),
    T('BUSINESS SHARE SAVINGS BEGINNING BALANCE $'+beg+'-'), T('1 TOTAL CREDITS $0.02-'), T('1 TOTAL DEBITS $21.44-'), T('ENDING BALANCE $4.08-'),
    T('DATE DEBIT TRANSACTION DESCRIPTION $0.00 1 1 - AMOUNT-'), T('06/04 WITHDRAWAL $21.44-'),
    T('DATE CREDIT TRANSACTION DESCRIPTION $0.00 1 1 - AMOUNT-'), T('06/30 DEPOSIT DIVIDEND $0.02') ]; }
  var stray=function(d){ return [L([at('Date',50),at('Description',110),A('Amount')]), L([at(d,50),at('Courtesy pay notice',110),A('1.00')])]; };
  var text=[{ hasText:true, lines:cu('25.50').concat(stray('06/12')) }];
  var colL=lgFinalize(lgParseColumnar(text));
  ok('E18a the columnar reader takes the stray line, untestable', colL, { status:'untestable', rows:1 });
  var a=lgBuild({ type:'pdf', pages:text });
  ok('E18b fixed layouts replace it on the text layer', a, { status:'verified', rows:2 });
  print((a.layout==='cu-sections' ? 'PASS ' : 'FAIL ')+'E18c read as credit-union sections  '+a.layout);
  var b=lgBuild({ type:'pdf', pages:[{ hasText:true, lines:cu('26.50').concat(stray('06/12')) }], ocrPages:[{ hasText:true, ocr:true, lines:cu('25.50') }] });
  ok('E18d fixed layouts on Mac OCR pages when the text layer breaks', b, { status:'verified', rows:2 });
  function P(ls, extra){ return { hasText:true, lines:ls.map(function(t){ return { text:t, items:[{ s:t, x:50, w:200 }] }; }).concat(extra||[]) }; }
  var app=['Silver Business Checking ...3272','Posted','$36.00','10/13/2026 Overdraft Fee','-$306.95','$271.25','10/09/2026 Fast','-$270.95','+$500.00','10/08/2026 Deposit','$0.30'];
  var g=lgBuild({ type:'pdf', pages:[P(app, stray('10/12'))] });
  ok('E18e the general reader replaces it on the text layer', g, { status:'verified', rows:3 });
  var go=lgBuild({ type:'pdf', pages:[P(app.slice(0, 5), stray('10/12'))], ocrPages:[P(app)] });
  ok('E18f the general reader on Mac OCR pages', go, { status:'verified', rows:3 });
  print((go.layout==='dated-records' && go.rows.some(function(r){ return r.date==='2026-10-08'; }) ? 'PASS ' : 'FAIL ')+'E18g its rows are the OCR pages\' rows  '+go.layout);
  // a fallback that only breaks too never replaces the columnar reading that has rows
  var keep=lgBuild({ type:'pdf', pages:[{ hasText:true, lines:cu('26.50').concat(stray('06/12')) }] });
  print((keep.layout!=='cu-sections' ? 'PASS ' : 'FAIL ')+'E18h a fallback that breaks does not replace a reading with rows  '+keep.layout+' '+keep.status);
})();
// E19: lgHybridPages. Text layer and Mac OCR each misread one digit, on different pages; neither
// reconciles alone. Text page 1 with OCR page 2 reconciles, and the note names the OCR page.
(function(){
  function swapAmt(pages, pi, from, to){ return pages.map(function(pg, i){ return { hasText:true, lines:pg.lines.map(function(l){
      if(i!==pi) return l; var it=l.items.map(function(x){ return x.s===from ? { s:to, x:x.x, w:x.w } : x; });
      return { text:it.map(function(x){ return x.s; }).join(' '), y:l.y, items:it }; }) }; }); }
  var text=swapAmt(chase, 1, '25.00', '26.00'), ocr=swapAmt(chase, 0, '100.00', '106.00');
  ocr.forEach(function(p){ p.ocr=true; });
  var t=lgFinalize(lgParseColumnar(text)), o=lgFinalize(lgParseColumnar(ocr));
  print((t.status==='breaks' && o.status==='breaks' ? 'PASS ' : 'FAIL ')+'E19a each reading alone breaks  '+t.status+' '+o.status);
  var H=lgBuild({ type:'pdf', pages:text, ocrPages:ocr });
  ok('E19b text p1 + OCR p2 reconciles', H, { status:'verified', rows:4 });
  print((/OCR used on p\. 2$/.test(H.note||'') && JSON.stringify(H.hybridPages)==='[2]' ? 'PASS ' : 'FAIL ')+'E19c the note names the OCR page  '+H.note);
  print((H.rows.every(function(r){ return r.page===1 || r.page===2; }) && H.rows.filter(function(r){ return r.page===2; }).length===1 ? 'PASS ' : 'FAIL ')+'E19d rows keep their page numbers');
  print((lgHybridPages(text.slice(0,1), ocr.slice(0,1), function(){ return null; })===null && lgHybridPages(text, ocr.slice(0,1), function(){ return null; })===null ? 'PASS ' : 'FAIL ')+'E19e one page, or page counts that differ: no splice');
  var calls=0; lgHybridPages(text, ocr, function(p){ calls++; return lgFinalize(lgParseColumnar(p)); }, t, o);
  print((calls<=2 ? 'PASS ' : 'FAIL ')+'E19f the search stops at the first splice that reconciles  '+calls+' read(s)');
  // Slice 5a: a text layer that does not read as words (a broken font map) is never spliced in
  var read=function(p){ return lgFinalize(lgParseColumnar(p)); };
  var S=lgBuild({ type:'pdf', pages:text, ocrPages:ocr, suspectText:true });
  print((lgHybridPages(text, ocr, read, t, o, true)===null && !S.hybridPages && !/OCR used on p\./.test(S.note||'') && S.status!=='verified' ? 'PASS ' : 'FAIL ')
    +'E19g suspectText: no splice from the text layer  '+S.status+' '+(S.note||''));
  // a page whose text does not read as words always comes from OCR: with p2 suspect the splice is still text p1 + OCR p2;
  // with p1 suspect, OCR p1 is forced and no splice reconciles
  var H2=lgHybridPages(text, ocr, read, t, o, [2]), H1=lgHybridPages(text, ocr, read, t, o, [1]), B1=lgBuild({ type:'pdf', pages:text, ocrPages:ocr, suspectPages:[1] });
  print((H2 && H2.status==='verified' && JSON.stringify(H2.hybridPages)==='[2]' && H1 && H1.status!=='verified' && H1.hybridPages.indexOf(1)>=0
    && B1.status!=='verified' && !(B1.hybridPages && B1.hybridPages.indexOf(1)<0)
    && JSON.stringify([lgTextPageTrusted({}, 0), lgTextPageTrusted({ suspectPages:[2] }, 1), lgTextPageTrusted({ suspectPages:[2] }, 0), lgTextPageTrusted({ suspectText:true }, 0)])==='[true,false,true,false]' ? 'PASS ' : 'FAIL ')
    +'E19h suspectPages are spliced from OCR only, and their text is never offered as alternatives  '+(H1&&H1.status)+' '+B1.status);
})();
// E20: lgResolveOpticalBreaks. A Mac OCR page misread a figure that Vision (or a second reading) also
// read another way: the other reading is tried against the failed checks and taken only when it alone
// reconciles the statement, any control figure it changes is confirmed by another check, and the pages
// read again with it give the same rows.
(function(){
  // pages with item `from` (the nth one, or every one) read as `to`, the real figure kept as its alternative
  function alt(pages, pi, from, to, nth, text){ var n=0; return pages.map(function(pg, i){ return { hasText:true, ocr:true, lines:pg.lines.map(function(l){
    if(i!==pi || !l.items.some(function(x){ return x.s===from; })) return l;
    var it=l.items.map(function(x){ if(x.s===from && (nth==null || n++===nth)) return { s:to, x:x.x, w:x.w, alts:[{ s:from, src:'vision' }] }; return x; });
    return { text:text||it.map(function(x){ return x.s; }).join(' '), y:l.y, items:it }; }) }; }); }
  // an alternative `to` on item ii of line li of page pi
  function addAlt(pages, pi, li, ii, to){ return pages.map(function(pg, i){ return { hasText:true, ocr:true, lines:pg.lines.map(function(l, j){ if(i!==pi || j!==li) return l;
    return { text:l.text, y:l.y, items:l.items.map(function(x, k){ return k===ii ? { s:x.s, x:x.x, w:x.w, alts:(x.alts||[]).concat([{ s:to, src:'vision' }]) } : x; }) }; }) }; }); }
  function bare(pages){ return pages.map(function(pg){ return { hasText:true, ocr:true, lines:pg.lines.map(function(l){ return { text:l.text, y:l.y, items:l.items.map(function(x){ return { s:x.s, x:x.x, w:x.w }; }) }; }) }; }); }
  function rd(p){ return lgFinalize(lgParseColumnar(p)); }
  function solve(p){ var L=rd(p); return { L:L, R:lgResolveOpticalBreaks(L, p, rd) }; }
  function t(name, cond, info){ print((cond?'PASS ':'FAIL ')+'E20'+name+(info!=null?'  '+info:'')); }
  function info(x){ return JSON.stringify({ base:x.L.status, tried:x.R&&x.R.tried, note:x.R&&x.R.note, got:x.R&&x.R.ledger&&x.R.ledger.status, taken:x.R&&x.R.ledger&&x.R.ledger.note }); }
  var M=m1.map(function(p){ return { hasText:true, lines:p.lines }; });

  // one row's alternative closes the summary, section and daily checks; rows and order unchanged
  var a=solve(alt(chase, 0, '200.00', '206.00')), A2=a.R.ledger;
  t('a one row\'s alternative reconciles the statement', a.L.status==='breaks' && A2 && A2.status==='verified' && a.R.confirmed===1, info(a));
  t('b rows, order and pages unchanged', A2 && A2.rows.length===4 && A2.rows.every(function(r, k){ var q=a.L.rows[k]; return r.date===q.date && r.desc===q.desc && r.page===q.page; }) && A2.rows[1].cents===20000);
  t('c the note cites the row and both readings', A2 && A2.note==='Mac OCR alternative reading taken: p1 r2 amount $200.00 (first reading $206.00, from Vision\'s other candidates)', A2 && A2.note);
  t('d a review check carries the same text; status unchanged', A2 && A2.checks.filter(function(c){ return c.check==='Mac OCR alternative reading taken' && c.result==='review' && c.detail===A2.note; }).length===1 && A2.status==='verified');
  t('e the reading it ran on is left as it was', a.L.status==='breaks' && a.L.rows[1].cents===20600 && !a.L.note);
  // an interior daily balance and an interior running balance clear their paired +/- breaks
  var d=solve(alt(chase, 1, '1,300.00', '1,306.00'));
  t('f an interior daily balance is taken', d.R.ledger && d.R.ledger.status==='verified' && /daily balance 2026-01-12 \(p2\) \$1,300\.00/.test(d.R.ledger.note), info(d));
  var rb=solve(alt(M, 0, '1,075.00', '1,079.00'));
  t('g an interior running balance is taken', rb.R.ledger && rb.R.ledger.status==='verified' && /p1 r2 balance \$1,075\.00/.test(rb.R.ledger.note), info(rb));
  // the last running balance, with no ending balance or daily table to confirm it, is refused
  var noEnd=M.map(function(p){ return { hasText:true, lines:p.lines.filter(function(l){ return !/Ending Balance/.test(l.text); }) }; });
  var lb=solve(alt(noEnd, 0, '-425.00', '-429.00'));
  t('h the last running balance alone is refused', !lb.R.ledger && /^Mac OCR alternative reading for the p1 r3 balance not taken: no other check confirms it$/.test(lb.R.note||''), info(lb));
  // two same-day rows with the same +$10 alternative: two ways to reconcile, none taken
  var sd=[{ lines:[ L([at('January 01, 2026 through January 31, 2026',300)]), L([at('CHECKING SUMMARY',50)]), L([at('Beginning Balance',50),A('$1,000.00')]),
    L([at('Deposits and Additions',50),at('3',300),A('310.00')]), L([at('Ending Balance',50),A('$1,310.00')]),
    L([at('DEPOSITS AND ADDITIONS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]),
    L([at('01/05',50),at('Deposit',100),A('100.00')]), L([at('01/12',50),at('Mobile Deposit',100),A('100.00')]), L([at('01/12',50),at('Branch Deposit',100),A('100.00')]),
    L([at('Total Deposits and Additions',50),A('$310.00')]),
    L([at('DAILY ENDING BALANCE',50)]), L([at('DATE',50),at('AMOUNT',120),at('DATE',250),at('AMOUNT',320)]), L([at('01/05',50),at('1,100.00',120),at('01/12',250),at('1,310.00',320)]) ]}];
  var amb=solve(addAlt(addAlt(sd, 0, 8, 2, '110.00'), 0, 9, 2, '110.00'));
  t('i two same-day rows with the same alternative stay breaks', amb.L.status==='breaks' && !amb.R.ledger && amb.R.note==='Mac OCR alternative readings reconcile this statement more than one way (p1 r2 amount, p1 r3 amount); none taken', info(amb));
  var B=lgBuild({ type:'pdf', ocrPages:addAlt(addAlt(sd, 0, 8, 2, '110.00'), 0, 9, 2, '110.00') });
  t('j the "none taken" note goes on the reading returned', B.status==='breaks' && /more than one way .*; none taken$/.test(B.note||''), B.status+' '+B.note);
  // an alternative for the ending balance alone (no daily table, no chain, no direction totals) is refused
  var nod=chase.map(function(p, i){ return { lines: i===1 ? p.lines.filter(function(l){ return !/DAILY|AMOUNT|1,100|1,250/.test(l.text); }) : p.lines }; });
  var en=solve(alt(nod, 0, '$1,225.00', '$1,229.00'));
  t('k the ending balance alone is refused', en.L.status==='breaks' && !en.R.ledger && en.R.note==='Mac OCR alternative reading for the ending balance not taken: no other check confirms it', info(en));
  // an alternative for a section total is taken when the roll-forward passes
  var se=solve(alt(chase, 0, '50.00', '56.00', 0));
  t('l a section total is taken when the roll-forward passes', se.R.ledger && se.R.ledger.status==='verified' && /Checks Paid total \$50\.00 \(first reading \$56\.00/.test(se.R.ledger.note), info(se));
  // the exact difference with no alternative: breaks, no note, nothing tried
  var no=solve(bare(alt(chase, 0, '200.00', '206.00')));
  t('m an exact difference with no alternative stays breaks', no.L.status==='breaks' && !no.R.ledger && no.R.note===null && no.R.tried===0, info(no));
  // an alternative whose difference matches no break is never tried
  var miss=solve(addAlt(bare(alt(chase, 0, '200.00', '206.00')), 0, 11, 2, '201.00'));
  t('n an alternative matching no difference is never tried', !miss.R.ledger && miss.R.tried===0, info(miss));
  // two independent misreads: the pair is taken (only after no single reading reconciled)
  var pr=solve(alt(alt(chase, 0, '200.00', '206.00'), 1, '25.00', '27.00', 0));
  t('o an independent pair is taken', pr.R.ledger && pr.R.ledger.status==='verified' && pr.R.tried===3
    && pr.R.ledger.note==='Mac OCR alternative reading taken: p1 r2 amount $200.00 (first reading $206.00, from Vision\'s other candidates); p2 r4 amount $25.00 (first reading $27.00, from Vision\'s other candidates)', info(pr));
  var two=solve(alt(alt(chase, 0, '300.00', '306.00', 0), 0, '50.00', '56.00', 0));
  t('p a pair of two control figures is refused', two.L.status==='breaks' && !two.R.ledger && two.R.tried===2, info(two));
  // more candidates than the budget: refused, the count said, nothing tested past the budget
  var lines=[ L([at('January 01, 2026 through January 31, 2026',300)]), L([at('CHECKING SUMMARY',50)]), L([at('Beginning Balance',50),A('$1,000.00')]),
    L([at('Deposits and Additions',50),at('30',300),A('3,000.00')]), L([at('Ending Balance',50),A('$4,000.00')]),
    L([at('DEPOSITS AND ADDITIONS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')])];
  for(var dd=1; dd<=30; dd++) lines.push(L([at('01/'+(dd<10?'0':'')+dd,50),at('Deposit '+dd,100),A(dd===7?'106.00':'100.00')]));
  lines.push(L([at('Total Deposits and Additions',50),A('$3,000.00')]));
  var ob=solve([{ hasText:true, ocr:true, lines:lines.map(function(l){ return { text:l.text, y:l.y, items:l.items.map(function(x){
    return x.s==='100.00' ? { s:x.s, x:x.x, w:x.w, alts:[{ s:'106.00', src:'vision' }] } : x.s==='106.00' ? { s:x.s, x:x.x, w:x.w, alts:[{ s:'100.00', src:'vision' }] } : x; }) }; }) }]);
  t('q over the budget: refused', !ob.R.ledger && ob.R.tried===0 && /^Mac OCR alternative readings: \d+ match the differences, more than 27 can be tested; none taken$/.test(ob.R.note||''), info(ob));
  // the line's text holds the misread figure twice: it cannot be rewritten, nothing is taken
  var tw=solve(alt(chase, 0, '200.00', '206.00', null, '01/12 ACH Credit Stripe Transfer 206.00 (206.00)'));
  t('r an ambiguous line text is refused', tw.L.status==='breaks' && !tw.R.ledger && tw.R.tried===1, info(tw));
  // the one candidate reconciles when patched but the pages read again do not: nothing taken
  var cf=chase.map(function(p, i){ return { hasText:true, lines: i===0 ? p.lines.slice(0,17).concat([L([at('Fees waived this period',50),A('206.00')])]).concat(p.lines.slice(17)) : p.lines }; });
  cf=bare(alt(cf, 0, '200.00', '206.00', 0));
  var fails=solve(addAlt(cf, 0, 17, 1, '200.00'));
  t('s the single candidate fails confirmation: stays breaks, nothing taken', fails.L.status==='breaks' && !fails.R.ledger && fails.R.tried===1 && fails.R.confirmed===0, info(fails));
  // two reconciling substitutions, one of which would fail confirmation: refused as ambiguous before any re-read
  var reads=0, both=addAlt(addAlt(cf, 0, 11, 2, '200.00'), 0, 17, 1, '200.00'), LB=rd(both);
  var RB=lgResolveOpticalBreaks(LB, both, function(p){ reads++; return rd(p); });
  t('t two reconciling readings, one unconfirmable: ambiguous, no re-read', !RB.ledger && reads===0 && /more than one way \(p1 r2 amount, 2 readings\); none taken$/.test(RB.note||''), JSON.stringify(RB)+' reads '+reads);
  // anything that throws inside: null, no note, no partial patch
  t('u an exception inside returns null', lgResolveOpticalBreaks(a.L, alt(chase, 0, '200.00', '206.00'), function(){ throw new Error('boom'); })===null && a.L.rows[1].cents===20600);
  // end to end through lgBuild: the 'optical alternatives' reading wins
  var E=lgBuild({ type:'pdf', ocrPages:alt(chase, 0, '200.00', '206.00') });
  t('v through lgBuild the optical reading wins', E.status==='verified' && /^Mac OCR alternative reading taken: p1 r2 amount \$200\.00/.test(E.note||'') && E.checks.some(function(c){ return c.check==='Mac OCR alternative reading taken'; }), E.status+' '+E.note);
  // a text PDF that reconciles never reaches it; pages without alternatives cost nothing
  t('w text pages without alternatives: nothing tried', lgResolveOpticalBreaks(rd(bare(chase)), bare(chase), rd).tried===0);
  // the text layer's figure is an alternative on the OCR page that misread it (each layer misread one
  // figure on page 1, so neither reading nor the page splice reconciles); lines placed down the page
  function placed(pages){ return pages.map(function(p){ return { hasText:true, lines:p.lines.map(function(l, j){ return { text:l.text, y:700-j*12, size:10, items:l.items }; }) }; }); }
  var tl=lgBuild({ type:'pdf', pages:placed(bare(alt(chase, 0, '100.00', '106.00'))), ocrPages:placed(bare(alt(chase, 0, '200.00', '206.00'))) });
  t('x a text-layer figure as the alternative', tl.status==='verified' && /p1 r2 amount \$200\.00 \(first reading \$206\.00, from the PDF text layer\)/.test(tl.note||''), tl.status+' '+tl.note);
})();
// E21: a statement whose words the columnar reader does not know, read by position (lgGeometryRead):
// the account summary paired with its figures by where they sit (lgSummary2D), and a table whose column
// titles are not recognised read by its figures' right edges (lgInferColumns). A reading is taken only
// when the bank's own figures reconcile it, and a column assignment only when no other one does.
(function(){
  function t(name, cond, info){ print((cond?'PASS ':'FAIL ')+'E21'+name+(info!=null?'  '+info:'')); }
  // a page with its lines placed down the page, 14 pt apart
  function pg(lines, o){ var p={ hasText:true, lines:lines.map(function(l, j){ return { text:l.text, y:740-j*14, size:9, items:l.items }; }) }; for(var k in (o||{})) p[k]=o[k]; return p; }
  var DB=R(420), CR=R(480), BL=R(560);
  function brief(X){ return JSON.stringify({ status:X && X.status, rows:X && X.rows && X.rows.length, un:X && (X.unclaimed||[]).length, note:X && X.note }); }
  function pos(X){ return (X.rows||[]).filter(function(r){ return r.signSource==='position'; }).length; }
  function check(X, name){ return (X.checks||[]).filter(function(c){ return c.check===name; }); }
  function vec(X){ return (X.rows||[]).map(function(r){ return r.date+' '+r.signed; }).join(','); }
  var PERIOD=L([at('Statement Period April 1, 2026 through April 30, 2026',300)]);
  // a table under the titles "Post | Narrative | Outflows | Inflows | Ending Bal"; flip: the two figure columns swapped
  function table(rows, flip, hdr){ var o=flip?CR:DB, i=flip?DB:CR, out=[L(hdr||[at('Post',50),at('Narrative',100),o('Outflows'),i('Inflows'),BL('Ending Bal')])];
    rows.forEach(function(r){ var it=[at(r[0],50),at(r[1],100)]; if(r[2]) it.push(o(r[2])); if(r[3]) it.push(i(r[3])); if(r[4]) it.push(BL(r[4])); out.push(L(it)); }); return out; }
  var ROWS=[['04/02','Mobile Deposit',null,'500.00','1,500.00'], ['04/03','ACH Credit Stripe',null,'250.00','1,750.00'], ['04/09','Card Purchase Office Depot','100.00',null,'1,650.00'],
    ['04/12','#1045','250.00',null,'1,400.00'], ['04/15','ACH Debit Utility Co','50.00',null,'1,350.00'], ['04/28','Wire Transfer Out','25.00',null,'1,325.00']];
  var SUMV=[PERIOD, L([at('Beginning Balance',50),BL('$1,000.00')]), L([at('Ending Balance',50),BL('$1,325.00')])];
  var FOOT=L([at('Thank you for banking with us.',50)]);
  var hdrless=[pg(SUMV.concat(table(ROWS), [FOOT]))], flipped=[pg(SUMV.concat(table(ROWS, true), [FOOT]))];

  // e/f: the titles are not recognised; the running balance decides which column is which
  var p0=lgFinalize(lgParseColumnar(hdrless));
  t('e0 the columnar reader alone reads no rows', !p0.rows.length && p0.unclaimed.length===6, brief(p0));
  var E=lgBuild({ type:'pdf', pages:hdrless }), F=lgBuild({ type:'pdf', pages:flipped });
  t('e unrecognised column titles: verified by position', E.status==='verified' && E.rows.length===6 && !E.unclaimed.length && pos(E)===6, brief(E));
  t('e1 a row-direction review check says how the rows were placed', check(E, 'row direction').some(function(c){ return c.result==='review' && /by column position/.test(c.detail); }));
  t('e2 the note names the columns and that no other assignment reconciles', /columns read by position \(debits x≈420, credits x≈480, balance x≈560; p1\); only this assignment \(debits \| credits \| balance\) reconciles/.test(E.note||''), E.note);
  t('e3 the check row "#1045" (no letters) is kept and reconciled', E.rows.some(function(r){ return r.desc==='#1045' && r.signed===-25000 && r.date==='2026-04-12'; }));
  t('f the columns swapped: verified with the other assignment, the same rows', F.status==='verified' && vec(F)===vec(E) && /credits \| debits \| balance\) reconciles/.test(F.note||''), brief(F));
  var cites=E.rows.map(function(r, k){ return 'p'+r.page+' r'+(k+1); }).join(' ');
  t('e4 rows keep their page; citations p1 r1..r6', cites==='p1 r1 p1 r2 p1 r3 p1 r4 p1 r5 p1 r6', cites);

  // a: a summary printed as tiles, each label over two lines, its figure under it
  var tiles=[L([at('Opening',50),at('Deposits &',160),at('Checks &',270),at('Closing',380)]),
    L([at('Statement Balance',50),at('Additions',160),at('Withdrawals',270),at('Statement Balance',380)]),
    L([at('$1,000.00',50),at('$750.00',160),at('$425.00',270),at('$1,325.00',380)])];
  var sections=[L([at('DEPOSITS AND ADDITIONS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('04/02',50),at('Deposit',100),A('500.00')]), L([at('04/03',50),at('Deposit',100),A('250.00')]),
    L([at('Total Deposits and Additions',50),A('$750.00')]), L([at('ELECTRONIC WITHDRAWALS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]),
    L([at('04/09',50),at('ACH Debit Acme',100),A('100.00')]), L([at('04/15',50),at('ACH Debit Utility',100),A('325.00')]), L([at('Total Electronic Withdrawals',50),A('$425.00')])];
  var tileP=[pg([PERIOD].concat(tiles, sections))];
  var a0=lgFinalize(lgParseColumnar(tileP)), a=lgBuild({ type:'pdf', pages:tileP }), apd=(a.summary||{}).paired||[];
  t('a0 the columnar reader alone has rows but no summary', a0.status==='untestable' && a0.rows.length===4 && a0.summary.beginning==null, brief(a0));
  t('a tile summary paired by position: verified', a.status==='verified' && a.rows.length===4 && a.summary.beginning===100000 && a.summary.ending===132500 && a.summary.sections.dep.total===75000 && a.summary.sections.wd.total===42500, brief(a));
  t('a1 four figures paired, each with its stacked label', apd.map(function(p){ return p.field+'='+p.value+'/'+p.how; }).join()==='beginning=100000/stacked,sections.dep=75000/stacked,sections.wd=42500/stacked,ending=132500/stacked'
    && apd[0].label==='Opening Statement Balance' && apd[1].label==='Deposits & Additions', JSON.stringify(apd));
  t('a2 an info check lists the pairs; no review', check(a, 'summary figures paired by position').some(function(c){ return c.result==='info' && /beginning p1 "Opening Statement Balance" \$1,000\.00 \(stacked\)/.test(c.detail); }) && !a.checks.some(function(c){ return c.result==='review'; }));

  // b: two summary columns side by side, the balances dated: the period comes from their dates
  var side=[L([at('Previous Balance as of 03/31/2026',50),R(300)('$1,000.00'),at('Deposits & Credits',320),BL('$750.00')]),
    L([at('Withdrawals & Debits',50),R(300)('$425.00'),at('Ending Balance as of 04/30/2026',320),BL('$1,325.00')])];
  var sideP=[pg(side.concat(sections))], b=lgBuild({ type:'pdf', pages:sideP }), b0=lgParseColumnar(sideP);
  t('b0 the columnar reader alone finds no period and no beginning balance', !b0.period && b0.summary.beginning==null && b0.summary.ending==null, JSON.stringify(b0.summary));
  t('b side-by-side summary: verified; "previous ... as of 03/31" starts the period on 04/01', b.status==='verified' && b.period && b.period.start==='2026-04-01' && b.period.end==='2026-04-30' && b.rows[0].date==='2026-04-02', brief(b)+' '+JSON.stringify(b.period));
  t('b1 each label takes the figure beside it, not the other column\'s', (b.summary.paired||[]).filter(function(p){ return p.how==='row'; }).map(function(p){ return p.field+'='+p.value; }).sort().join()==='beginning=100000,ending=132500,sections.dep=75000'
    && b.summary.sections.wd.total===42500, JSON.stringify(b.summary.paired));
  var tr=[]; lgParseColumnar(sideP, { trace:tr }); var bA=lgSummary2D(tr);
  t('b2 "Beginning Balance as of 04/01" is the first day; "Previous" the day after', lgSummary2D([{ pi:0, li:0, text:'x', items:[at('Beginning Balance as of 04/01/2026',50),R(300)('$1.00')] }, { pi:0, li:1, text:'y', items:[at('Ending Balance as of 04/30/2026',50),R(300)('$1.00')] }]).period.start==='2026-04-01' && bA.period.start==='2026-04-01');

  // c: labels that are not period totals claim their figures and never reach the summary
  var tilesC=[L([at('Beginning',50),at('Deposits &',150),at('Checks &',250),at('Ending',350),at('Average Daily',450)]),
    L([at('Statement Balance',50),at('Additions',150),at('Withdrawals',250),at('Statement Balance',350),at('Balance',450)]),
    L([at('$1,000.00',50),at('$750.00',150),at('$425.00',250),at('$1,325.00',350),at('$1,200.00',450)]),
    L([at('Available Balance',50),at('$1,325.00',140),at('Overdraft Fee',220),at('$35.00',300),at('YTD Fees',380),at('$70.00',450)])];
  var cP=[pg([PERIOD].concat(tilesC, table(ROWS), [FOOT]))], c=lgBuild({ type:'pdf', pages:cP }), cs=c.summary||{};
  t('c averages, available balance, overdraft and YTD fees are not summary figures', c.status==='verified' && cs.beginning===100000 && cs.ending===132500 && cs.serviceCharge==null && !cs.aggregate
    && Object.keys(cs.sections).sort().join()==='dep,wd' && cs.sections.dep.total===75000 && cs.sections.wd.total===42500 && !(cs.paired||[]).some(function(p){ return [3500, 7000, 120000].indexOf(p.value)>=0; }), brief(c)+' '+JSON.stringify(cs));
  t('c1 the summary figures pass 1 read agree; only the two it lacked are added', (cs.paired||[]).map(function(p){ return p.field; }).join()==='sections.dep,sections.wd', JSON.stringify(cs.paired));
  var trc=[]; lgParseColumnar(cP, { trace:trc }); var cA=lgSummary2D(trc);
  t('c2 the summary pairing on its own never pairs a figure with an excluded label', cA && cA.serviceCharge==null && cA.paired.length===4 && !cA.paired.some(function(p){ return [3500, 7000, 120000].indexOf(p.value)>=0; }), JSON.stringify(cA && cA.paired));

  // d: a figure read differently by the columnar reader: nothing of the pairing is used
  t('d a disagreeing figure discards the pairing', lgMergeSummary2D({ summary:{ beginning:100000, sections:{} }, rows:[] }, { beginning:110000, ending:132500, sections:{}, aggregate:null, paired:[{ field:'ending', value:132500 }] })===null
    && lgMergeSummary2D({ summary:{ beginning:100000, sections:{ dep:{ total:75000 } } }, rows:[] }, { beginning:null, ending:132500, sections:{ dep:{ total:76000 } }, paired:[] })===null);
  // (the opening balance read by the columnar reader from a box the pairing leaves alone: "Balance 04/01/26" over its figure)
  var dP=[pg([PERIOD, L([at('Balance 04/01/26',50)]), L([at('$1,000.00',50)])].concat(tiles.map(function(l){ return L(l.items.map(function(x){ return at(x.s==='$1,000.00'?'$1,100.00':x.s, x.x); })); }), sections))];
  var trd=[], dP1=lgParseColumnar(dP, { trace:trd }), dA=lgSummary2D(trd), d=lgBuild({ type:'pdf', pages:dP });
  t('d1 the tile\'s $1,100.00 against the $1,000.00 already read: not merged, not verified', dP1.summary.beginning===100000 && dA && dA.beginning===110000 && lgMergeSummary2D(dP1, dA)===null && d.status!=='verified' && !(d.summary||{}).paired, brief(d));

  // g: balances printed only at day end, 13 rows on one day (more than the sign search settles), under a heading
  var gRows=[]; for(var gi=0; gi<13; gi++) gRows.push(['04/10', gi<7?'Card Purchase '+gi:'Mobile Deposit '+gi, gi<7?'10.00':null, gi<7?null:'20.00', gi===12?'1,050.00':null]);
  gRows.push(['04/20','ACH Debit Rent','100.00',null,'950.00']);
  var gP=[pg([PERIOD, L([at('Beginning Balance',50),BL('$1,000.00')]), L([at('Ending Balance',50),BL('$950.00')]), L([at('TRANSACTIONS',50)])].concat(table(gRows)))];
  var g0=lgFinalize(lgParseColumnar(gP)), g=lgBuild({ type:'pdf', pages:gP });
  t('g0 under a heading the columnar reader reads the rows but cannot settle their signs', g0.status==='breaks' && g0.rows.length===14 && g0.rows.some(function(r){ return r.signSource==='assumed'; }), brief(g0));
  t('g balances at day end only: verified by position', g.status==='verified' && g.rows.length===14 && pos(g)===14 && g.rows.filter(function(r){ return r.kind==='credit'; }).length===6, brief(g));

  // h: two figure columns and no balance, settled by the summary's totals by direction
  var hP=[pg([PERIOD, L([at('Beginning Balance',50),BL('$1,000.00')]), L([at('Deposits and Additions',50),BL('750.00')]), L([at('Checks and Withdrawals',50),BL('375.00')]),
    L([at('Ending Balance',50),BL('$1,375.00')]), L([at('TRANSACTIONS',50)])].concat(table([['04/02','Mobile Deposit',null,'500.00'], ['04/03','ACH Credit Stripe',null,'250.00'],
    ['04/09','Card Purchase','100.00'], ['04/12','Check 1046','250.00'], ['04/28','Wire Out','25.00']], false, [at('Post',50),at('Narrative',100),DB('Outflows'),CR('Inflows')])))];
  var h=lgBuild({ type:'pdf', pages:hP });
  t('h two columns, no balance: the totals by direction decide; the assumed reading is replaced', h.status==='verified' && h.rows.length===5 && pos(h)===5 && !h.rows.some(function(r){ return r.signSource==='assumed'; }), brief(h));

  // i: symmetric: deposits and withdrawals both total $300.00, beginning = ending; either assignment reconciles
  var iRows=[['04/02','Mobile Deposit',null,'100.00'], ['04/03','Branch Deposit',null,'200.00'], ['04/09','Card Purchase','150.00'], ['04/12','ACH Debit','150.00']];
  var iHdr=[at('Post',50),at('Narrative',100),DB('Outflows'),CR('Inflows')];
  var iSum=[PERIOD, L([at('Beginning Balance',50),BL('$1,000.00')]), L([at('Deposits and Additions',50),BL('300.00')]), L([at('Checks and Withdrawals',50),BL('300.00')]), L([at('Ending Balance',50),BL('$1,000.00')])];
  var iP=[pg(iSum.concat(table(iRows, false, iHdr)))], iG=lgGeometryRead(iP, null), I=lgBuild({ type:'pdf', pages:iP });
  t('i net-zero symmetry: refused, both assignments named', iG && !iG.ledger && iG.refused==='column roles not decided: 2 assignments reconcile (debits | credits; credits | debits); none taken', JSON.stringify(iG && iG.refused));
  t('i1 nothing is read by position; the note says why', I.status!=='verified' && !pos(I) && /column roles not decided: 2 assignments reconcile/.test(I.note||''), brief(I));
  // j: two columns and nothing printed to test them against
  var jG=lgGeometryRead([pg([PERIOD].concat(table(iRows, false, iHdr)))], null);
  t('j two columns with no control figures: refused', jG && !jG.ledger && /none taken$/.test(jG.refused||''), JSON.stringify(jG && jG.refused));
  // k: a funding contract's payment schedule chains like a running balance; it is not a statement
  var kP=[pg([L([at('MERCHANT CASH ADVANCE AGREEMENT',50)]), L([at('Purchase and sale of future receivables between the parties named below.',50)]), L([at('Payment schedule',50)])]
    .concat([['04/01','10,000.00'], ['04/02','9,500.00'], ['04/03','9,000.00'], ['04/06','8,500.00'], ['04/07','8,000.00']].map(function(r){ return L([at(r[0],50),at('Daily Payment',100),DB('500.00'),BL(r[1])]); })))];
  var kG=lgGeometryRead(kP, null), K=lgBuild({ type:'pdf', pages:kP });
  t('k a payment schedule would chain, but a contract is never read by position', kG && kG.ledger && kG.ledger.status==='verified' && K.status==='not-statement' && !(K.rows||[]).length, (kG && kG.ledger && kG.ledger.status)+' '+brief(K));

  // l: Mac OCR pages with the unrecognised titles and one misread figure that Vision also read correctly
  function ocrOf(pages, from, to){ return pages.map(function(p){ return { hasText:true, ocr:true, lines:p.lines.map(function(l){
    if(!l.items.some(function(x){ return x.s===from; })) return l;
    var it=l.items.map(function(x){ return x.s===from ? { s:to, x:x.x, w:x.w, alts:[{ s:from, src:'vision' }] } : x; });
    return { text:it.map(function(x){ return x.s; }).join(' '), y:l.y, size:l.size, items:it }; }) }; }); }
  var lo=ocrOf(hdrless, '100.00', '180.00'), reads=0, lP=lgBuild({ type:'pdf', ocrPages:lo });
  t('l the OCR reading by position breaks; Vision\'s other reading confirmed by reading again', lP.status==='verified' && lP.rows.length===6 && pos(lP)===6
    && /Mac OCR alternative reading taken: p1 r3 amount \$100\.00 \(first reading \$180\.00, from Vision's other candidates\)/.test(lP.note||''), brief(lP));
  var lsym=lgBuild({ type:'pdf', ocrPages:ocrOf(iP, '150.00', '156.00') });
  t('l1 the symmetric statement misread: no reading taken', lsym.status!=='verified' && !pos(lsym), brief(lsym));

  // m: a verified text layer is read once; nothing by position
  var calls=0, orig=lgParseColumnar;
  lgParseColumnar=function(p, o){ calls++; return orig(p, o); };
  try{ var mv=lgBuild({ type:'pdf', pages:chase.map(function(p){ return { hasText:true, lines:p.lines }; }) }); var mc=calls; calls=0; lgBuild({ type:'pdf', pages:hdrless }); var mh=calls; }
  finally{ lgParseColumnar=orig; }
  t('m a verified reading costs one columnar read; an unrecognised one three at most', mv.status==='verified' && mc===1 && mh>=2 && mh<=3, mc+' '+mh);
  // n: with a trace, or a period it does not need, the columnar reader reads the same
  var same=[chase, m1, hdrless, tileP, sideP, cP, gP, hP, iP].every(function(p){ return JSON.stringify(lgParseColumnar(p))===JSON.stringify(lgParseColumnar(p, { trace:[] })); })
    && JSON.stringify(lgParseColumnar(chase))===JSON.stringify(lgParseColumnar(chase, { period:{ start:'2026-03-01', end:'2026-03-31' } }));
  t('n the trace changes nothing the columnar reader returns', same);

  // o: rows read by position sit with the rows of the sections the columnar reader knows, in page order
  var oP=[pg([PERIOD, L([at('Beginning Balance',50),BL('$1,000.00')]), L([at('Deposits and Additions',50),BL('500.00')]), L([at('Checks and Withdrawals',50),BL('150.00')]), L([at('Ending Balance',50),BL('$1,350.00')]),
      L([at('Post',50),at('Narrative',100),DB('Value'),BL('Running')]), L([at('04/05',50),at('Card Purchase Staples',100),DB('100.00'),BL('900.00')]), L([at('04/08',50),at('ACH Debit Gas Co',100),DB('50.00'),BL('850.00')])]),
    pg([L([at('DEPOSITS AND ADDITIONS',50)]), L([at('DATE',50),at('DESCRIPTION',100),A('AMOUNT')]), L([at('04/20',50),at('Mobile Deposit',100),A('300.00')]), L([at('04/25',50),at('Branch Deposit',100),A('200.00')]),
      L([at('Total Deposits and Additions',50),A('$500.00')])])];
  var O=lgBuild({ type:'pdf', pages:oP });
  t('o kept section rows and rows read by position in page and line order', O.status==='verified' && O.rows.map(function(r){ return r.page+':'+r.date+':'+r.signed; }).join()==='1:2026-04-05:-10000,1:2026-04-08:-5000,2:2026-04-20:30000,2:2026-04-25:20000'
    && O.rows[0].signSource==='balance', brief(O));

  // A4: the balance lines in their own column are the opening and closing figures, not a second column
  var a4P=[pg([PERIOD, L([at('Post',50),at('Narrative',100),CR('Value')]), L([at('04/01',50),at('Beginning Balance',100),BL('1,000.00')]),
    L([at('04/02',50),at('Mobile Deposit',100),CR('+500.00')]), L([at('04/09',50),at('Card Purchase',100),CR('-100.00')]), L([at('04/15',50),at('ACH Debit',100),CR('-50.00')]),
    L([at('04/20',50),at('Branch Deposit',100),CR('+250.00')]), L([at('04/30',50),at('Ending Balance',100),BL('1,600.00')])])];
  var a4=lgBuild({ type:'pdf', pages:a4P });
  t('A4 one signed column with balance lines beside it: one column, the balances opening and closing', a4.status==='verified' && a4.rows.length===4 && !pos(a4) && a4.rows.every(function(r){ return r.signSource==='printed'; })
    && a4.summary.beginning===100000 && a4.summary.ending===160000, brief(a4));

  // p: 400 rows over 10 pages, by position
  var big=[], bal=100000;
  for(var pi=0; pi<10; pi++){ var ls=pi ? [] : [PERIOD, L([at('Beginning Balance',50),BL('$1,000.00')])];
    var rr=[]; for(var ri=0; ri<40; ri++){ var cr=(pi*40+ri)%3===0, amt=(ri%9+1)*1000; bal+=cr?amt:-amt;
      rr.push(['04/'+(10+Math.floor(ri/4)), (cr?'Mobile Deposit ':'Card Purchase ')+(pi*40+ri), cr?null:lgFmt(amt).slice(1), cr?lgFmt(amt).slice(1):null, lgFmt(bal).replace('$','')]); }
    ls=ls.concat(table(rr)); if(pi===9) ls.push(L([at('Ending Balance',50),BL(lgFmt(bal))])); big.push(pg(ls)); }
  var t0=Date.now(), BIG=lgBuild({ type:'pdf', pages:big }), ms=Date.now()-t0;
  t('p 400 rows on 10 pages by position: verified', BIG.status==='verified' && BIG.rows.length===400, ms+' ms '+brief(BIG).slice(0, 80));
})();
// E22: two structural fixes in the columnar reader. (1) A combined table whose Amount title ends 41-60pt
// off its figures: the rightmost figure within 60pt of Amount, nearer it than Balance and with no words
// after it, is the amount (lgPickMixed), as single-direction sections already allow; Debit and Credit
// columns stay at 40pt. (2) A checks list that repeats activity debits under the dates the checks were
// written is left out when the bank's own figures reconcile the activity without it
// (lgDropRecapChecksByBalance), in both the columnar reader and the reading by position.
(function(){
  function t(name, cond, info){ print((cond?'PASS ':'FAIL ')+'E22'+name+(info!=null?'  '+info:'')); }
  var AM=R(446), BL=R(559);
  function brief(X){ return JSON.stringify({ status:X && X.status, rows:X && X.rows && X.rows.length, un:X && (X.unclaimed||[]).map(function(u){ return u.text+' -- '+u.why; }), note:X && X.note }); }
  function rowsOf(X){ return JSON.stringify((X.rows||[]).map(function(r){ return [r.date, r.signed, r.signSource, r.section, r.desc]; })); }
  var PERIOD=L([at('Statement Period 04/01/2026 to 04/30/2026',300)]);
  // an "Account Activity" table titled Date | Description | Amount | Balance; sum: the summary lines (Beginning, Ending, ...)
  function stmt(rows, sum, hdr){ return [{ lines:[PERIOD].concat(sum.map(function(s){ return L(s); }), [L([at('Account Activity',50)]), L(hdr||[at('Date',50),at('Description',110),AM('Amount'),BL('Balance')])], rows) }]; }
  function BE(b, e){ return [[at('Beginning Balance',50),BL(b)]].concat(e ? [[at('Ending Balance',50),BL(e)]] : []); }
  function row(d, desc, amt, bal){ var it=[at(d,50),at(desc,110)]; if(amt) it.push(amt); if(bal) it.push(BL(bal)); return L(it); }
  var DEP=row('04/02','Mobile Deposit',AM('500.00'),'1,500.00');
  function rd(p){ return fin(lgParseColumnar(p)); }
  function sel(X, c){ return (X.rows||[]).filter(function(r){ return r.cents===c; }); }

  // a: a withdrawal printed 44pt and 55pt left of the Amount title (Balance 157pt away): placed and reconciled
  var a=rd(stmt([DEP, row('04/09','Card Purchase',R(402)('-50.00'),'1,450.00')], BE('$1,000.00','$1,450.00')));
  t('a a figure 44pt off the Amount title is the amount', a.status==='verified' && a.rows.length===2 && !a.unclaimed.length && sel(a, 5000)[0].signed===-5000 && sel(a, 5000)[0].desc==='Card Purchase', brief(a)+' '+rowsOf(a));
  var a1=rd(stmt([DEP, row('04/09','Card Purchase',R(391)('-50.00'),'1,450.00')], BE('$1,000.00','$1,450.00')));
  t('a1 55pt off: the same', a1.status==='verified' && a1.rows.length===2 && !a1.unclaimed.length, brief(a1));
  // (unsigned: the running balance says which way it went, not where it sits)
  var a2=rd(stmt([DEP, row('04/09','Card Purchase',R(400)('50.00'),'1,450.00')], BE('$1,000.00','$1,450.00')));
  t('a2 an unsigned figure taken this way is settled by the running balance', a2.status==='verified' && sel(a2, 5000)[0].signed===-5000 && sel(a2, 5000)[0].signSource==='balance', brief(a2)+' '+rowsOf(a2));
  // (a "$" printed apart before the balance figure is not words after the amount)
  var a3=rd(stmt([L([at('04/09',50),at('Card Purchase',110),R(402)('-50.00'),at('$',512),BL('950.00')])], BE('$1,000.00','$950.00')));
  t('a3 a "$" set apart in the Balance column does not stop it', a3.status==='verified' && a3.rows.length===1 && a3.rows[0].signed===-5000 && !a3.unclaimed.length, brief(a3)+' '+rowsOf(a3));

  // b: guards. A figure inside a description on a line whose balance did not move is a $0.00 item's text
  var b=rd(stmt([DEP, L([at('04/05',50),at('AUTO DEBIT REF',110),R(400)('36.00'),at('PAID',405),BL('1,500.00')])], BE('$1,000.00','$1,500.00')));
  t('b a description figure with words after it: a $0.00 item', b.status==='verified' && b.rows.length===2 && sel(b, 0).length===1 && sel(b, 0)[0].signSource==='balance' && /36\.00 PAID/.test(sel(b, 0)[0].desc), brief(b)+' '+rowsOf(b));
  var b1=rd(stmt([DEP, L([at('04/05',50),at('AUTO DEBIT REF',110),R(400)('36.00'),BL('1,500.00')])], BE('$1,000.00','$1,500.00')));
  t('b1 no words after it, the balance unchanged: still a $0.00 item', b1.status==='verified' && b1.rows.length===2 && sel(b1, 0).length===1 && sel(b1, 0)[0].desc==='AUTO DEBIT REF 36.00', brief(b1)+' '+rowsOf(b1));
  // (on the platform that titles its Balance column "Balance-", the balance token stays out of the description)
  var bd=rd(stmt([row('04/02','Card Purchase',AM('50.00-'),'950.00-'), L([at('04/05',50),at('AUTO DEBIT REF',110),R(400)('36.00'),BL('950.00-')])], BE('$1,000.00-','$950.00-'),
    [at('Date',50),at('Description',110),AM('Amount'),BL('Balance-')]));
  t('b1d the same under a "Balance-" title: the balance figure is not in the description', bd.status==='verified' && sel(bd, 0).length===1 && sel(bd, 0)[0].desc==='AUTO DEBIT REF 36.00' && sel(bd, 0)[0].balance===95000, brief(bd)+' '+rowsOf(bd));
  var b2=rd(stmt([DEP, row('04/09','Card Purchase',R(381)('-50.00'),'1,450.00')], BE('$1,000.00','$1,450.00')));
  t('b2 65pt off: not taken', b2.status!=='verified' && b2.rows.length===1 && b2.unclaimed.some(function(u){ return u.why==='only a balance figure on this line'; }), brief(b2));
  // (Debit and Credit columns: the column is the direction, so 40pt still)
  var b3=rd(stmt([row('04/02','Mobile Deposit',R(480)('500.00'),'1,500.00'), row('04/09','Card Purchase',R(375)('50.00'),'1,450.00')], BE('$1,000.00','$1,450.00'),
    [at('Date',50),at('Description',110),R(420)('Debits'),R(480)('Credits'),BL('Balance')]));
  t('b3 a figure 45pt off a Debits title is not placed', b3.status!=='verified' && b3.rows.length===1 && b3.unclaimed.some(function(u){ return /Card Purchase/.test(u.text); }), brief(b3));
  // c: a "Checks Cleared" list after the activity, each check under the date it was written (1-20 days
  // before it posted): every entry is an activity debit by amount and the activity reconciles without it
  function CL(list){ return [L([at('Checks Cleared',50)])].concat(list.map(function(c){ return L([at(c[0],80),at(c[1],140),R(260)(c[2])]); })); }
  var ACT=[DEP, row('04/10','CHECK 1001',AM('-300.00'),'1,200.00'), row('04/15','CHECK 1002',AM('-100.00'),'1,100.00')];
  var LIST=[['1001','03/28/2026','$300.00'], ['1002','04/05/2026','$100.00']];
  var RE=/^2 check-list entries repeat debits of the account activity by amount \(\$400\.00, dates differ\) and the activity reconciles without them; not counted twice$/;
  var c=rd(stmt(ACT.concat(CL(LIST)), BE('$1,000.00','$1,100.00')));
  t('c a list dated when the checks were written: not counted again, verified', c.status==='verified' && c.rows.length===3 && !c.rows.some(function(r){ return r.section==='chk' && !r.mixed; }) && RE.test(c.note||''), brief(c));
  var c1=rd(stmt(ACT.concat(CL(LIST)), [[at('Beginning Balance',50),BL('$1,000.00')], [at('2',100),at('Debit(s) This Period',140),BL('$400.00')]]));
  t('c1 no ending balance: the summary\'s debit count and total decide', c1.status==='verified' && c1.rows.length===3 && RE.test(c1.note||''), brief(c1));
  t('c2 a list with the activity\'s own dates keeps the existing rule and note', /items already in the account activity; not counted twice/.test(FN.note||'') && !/dates differ/.test(FN.note||''), FN.note);

  // d: lists that stay
  var d1=rd(stmt(ACT.concat(CL([['1001','03/28/2026','$300.00'], ['1002','04/05/2026','$100.00'], ['1003','04/06/2026','$100.00']])), BE('$1,000.00','$1,100.00')));
  t('d1 two $100.00 entries against one $100.00 debit: kept', d1.status==='breaks' && d1.rows.length===6 && !/dates differ/.test(d1.note||''), brief(d1));
  var d2=rd(stmt([DEP, row('04/10','ACH Debit Acme',AM('-300.00'),'1,200.00'), row('04/15','ACH Debit Gas',AM('-100.00'),'1,100.00')].concat(CL(LIST)), BE('$1,000.00','$700.00')));
  t('d2 checks the ending balance counts: kept', d2.status==='verified' && d2.rows.length===5 && !/dates differ/.test(d2.note||''), brief(d2));
  var d3=rd(stmt([DEP, row('04/10','CHECK 1001',AM('-300.00'),'1,250.00'), row('04/15','CHECK 1002',AM('-100.00'),'1,100.00')].concat(CL(LIST)), BE('$1,000.00','$1,100.00')));
  t('d3 the activity\'s running balance breaks: kept', d3.status==='breaks' && d3.rows.length===5 && !/dates differ/.test(d3.note||''), brief(d3));
  var d4=rd(stmt(ACT.slice(0, 2).concat([L([at('04/12',50),at('SERVICE NOTICE',110),BL('1,200.00')])], ACT.slice(2), CL(LIST.concat([['1003','04/06/2026','$0.00']]))), BE('$1,000.00','$1,100.00')));
  t('d4 a $0.00 entry: kept', d4.rows.filter(function(r){ return r.section==='chk' && !r.mixed; }).length===3 && sel(d4, 0).length===2 && !/dates differ/.test(d4.note||''), brief(d4)+' '+rowsOf(d4));
  // (thirteen unsigned figures before one balance: more than the sign search settles, so read as credits)
  var many=[]; for(var mi=0; mi<13; mi++) many.push(row('04/03','Mobile Deposit '+mi,AM('20.00'),mi===12?'1,260.00':null));
  var d5=rd(stmt(many.concat([row('04/10','CHECK 1001',AM('-300.00'),'960.00')], CL([['1001','03/28/2026','$300.00']])), BE('$1,000.00','$960.00')));
  t('d5 an activity row whose direction is not settled: kept', d5.rows.some(function(r){ return r.signSource==='assumed'; }) && d5.rows.some(function(r){ return r.section==='chk' && !r.mixed; }) && !/dates differ/.test(d5.note||''), brief(d5));
  // (activity rows "CHECK nnnn" that lgDropRecapChecks files under the summary's Checks line are not a list)
  var d6=rd(stmt(ACT, [[at('Beginning Balance',50),BL('$1,000.00')], [at('Checks Paid',50),at('2',300),BL('400.00')], [at('Ending Balance',50),BL('$1,100.00')]]));
  t('d6 activity rows filed under Checks are not a list', d6.status==='verified' && d6.rows.length===3 && d6.rows.filter(function(r){ return r.section==='chk' && r.mixed; }).length===2 && !/dates differ/.test(d6.note||''), brief(d6)+' '+rowsOf(d6));

  // e: both fixes on one statement
  var e=rd(stmt([DEP, row('04/09','Card Purchase',R(401)('-50.00'),'1,450.00'), row('04/10','CHECK 1001',AM('-300.00'),'1,150.00')].concat(CL([['1001','04/03/2026','$300.00']])), BE('$1,000.00','$1,150.00')));
  t('e a figure off its title and a list under other dates: verified', e.status==='verified' && e.rows.length===3 && sel(e, 5000)[0].signed===-5000
    && /^1 check-list entry repeats a debit of the account activity by amount \(\$300\.00, dates differ\) and the activity reconciles without it; not counted twice$/.test(e.note||''), brief(e));

  // f: the reading by position (lgInferColumns) does the same: column titles it does not know and a list after them
  function pg(lines){ return { hasText:true, lines:lines.map(function(l, j){ return { text:l.text, y:740-j*14, size:9, items:l.items }; }) }; }
  var DB=R(420), CR=R(480), EB=R(560);
  var fR=[['04/02','Mobile Deposit',null,'500.00','1,500.00'], ['04/03','ACH Credit Stripe',null,'250.00','1,750.00'], ['04/09','Card Purchase Office Depot','100.00',null,'1,650.00'],
    ['04/12','#1045','250.00',null,'1,400.00'], ['04/15','ACH Debit Utility Co','50.00',null,'1,350.00'], ['04/28','Wire Transfer Out','25.00',null,'1,325.00']];
  var fL=[PERIOD, L([at('Beginning Balance',50),EB('$1,000.00')]), L([at('Ending Balance',50),EB('$1,325.00')]), L([at('Post',50),at('Narrative',100),DB('Outflows'),CR('Inflows'),EB('Ending Bal')])]
    .concat(fR.map(function(r){ var it=[at(r[0],50),at(r[1],100)]; if(r[2]) it.push(DB(r[2])); if(r[3]) it.push(CR(r[3])); it.push(EB(r[4])); return L(it); }), CL([['1045','04/05/2026','$250.00']]));
  var f=lgBuild({ type:'pdf', pages:[pg(fL)] });
  t('f read by position with a list under other dates: verified, both notes', f.status==='verified' && f.rows.length===6 && f.rows.every(function(r){ return r.signSource==='position'; })
    && /columns read by position/.test(f.note||'') && /1 check-list entry repeats a debit of the account activity by amount \(\$250\.00, dates differ\)/.test(f.note||''), brief(f));
})();
// E23: check registers read as one run, and deposit slips in a recap list. (1) A register line whose
// text layer or Vision line holds two or three checks single-spaced is split into its cells before the
// checks are read (lgChkCells); a run with words in it stays a description. (2) A checks list that
// repeats the activity under the dates the checks were written may list deposit slips on their own
// date: each slip ("#0000" or no number) may take a credit of that date and amount, each numbered
// check a debit by amount; the printed credit totals are a control too (lgDropRecapChecksByBalance).
(function(){
  function t(name, cond, info){ print((cond?'PASS ':'FAIL ')+'E23'+name+(info!=null?'  '+info:'')); }
  function cl(s){ return lgCleanLine(L([at(s,80)])).items; }
  function ck(rs){ return JSON.stringify(rs.map(function(r){ return [r.mmdd, r.cents, r.desc]; })); }
  function rowsOf(X){ return JSON.stringify((X.rows||[]).map(function(r){ return [r.date, r.signed, r.section, r.desc]; })); }
  function brief(X){ return JSON.stringify({ status:X && X.status, rows:X && X.rows && X.rows.length, un:X && (X.unclaimed||[]).map(function(u){ return u.text+' -- '+u.why; }), note:X && X.note }); }

  // a: one run, three checks across, in each order banks print them
  var a=lgChkLineRows(cl('04/02 10001* 123.45 04/05 10002 1,234.56 04/09 10003 567.89'), true);
  t('a date, number, amount three across in one run: three checks', ck(a)==='[["04/02",12345,"10001*"],["04/05",123456,"10002"],["04/09",56789,"10003"]]', ck(a));
  var a1=lgChkLineRows(cl('10001 04/02 $123.45 10002 04/05 $456.78'), true);
  t('a1 number, date, amount: two checks', ck(a1)==='[["04/02",12345,"10001"],["04/05",45678,"10002"]]', ck(a1));
  var a2=lgChkLineRows(cl('1665 $2,000.00 08-19 1668 $2,000.00 08-20'), true);
  t('a2 number, amount, date: two checks', ck(a2)==='[["08/19",200000,"1665"],["08/20",200000,"1668"]]', ck(a2));
  var a3=lgChkLineRows(cl('08/03 351.43 3277 08/17 354.79 3309'), true);
  t('a3 the number after its amount: each number with its own check', ck(a3)==='[["08/03",35143,"3277"],["08/17",35479,"3309"]]', ck(a3));
  var a4=lgChkLineRows(cl('07-16 73 500.00 665240159275 07-20 74 25.00 665240159276'), true);
  t('a4 a long reference number after the amount stays with its check', ck(a4)==='[["07/16",50000,"73 665240159275"],["07/20",2500,"74 665240159276"]]', ck(a4));
  var a5=lgChkLineRows(cl('Aug 03 1045 500.00 Aug 05 1046 300.00 Sep 14, 2026 1047 25.00'), true);
  t('a5 month-name dates inside the run, with and without a year', ck(a5)==='[["08/03",50000,"1045"],["08/05",30000,"1046"],["09/14",2500,"1047"]]' && a5[2].iso==='2026-09-14', ck(a5));
  var a6=lgChkLineRows(cl('04/02 1001 $ 1,234.56 04/05 1002 1,000.00 CR 04/09 #0000 $ 50.00'), true);
  t('a6 "$ 1,234.56", "1,000.00 CR" and a "#0000" slip tag are one cell each', ck(a6)==='[["04/02",123456,"1001"],["04/05",100000,"1002"],["04/09",5000,"#0000"]]', ck(a6));

  var a7=lgChkLineRows(cl('04/02 *1001 123.45 04/05 1002R 50.00 04/09 1003* 25.00'), true);
  t('a7 a sequence-break "*" before the number and a substitute check\'s "R" after it', ck(a7)==='[["04/02",12345,"*1001"],["04/05",5000,"1002R"],["04/09",2500,"1003*"]]', ck(a7));

  // b: what stays as it was
  var b=lgChkLineRows(cl('08/05 CHECK 1045 ACME PLUMBING 500.00'), true);
  t('b a run with a payee: one check, the words its description', ck(b)==='[["08/05",50000,"CHECK 1045 ACME PLUMBING"]]', ck(b));
  var b1=lgChkLineRows([at('7/02 9999931124*',68),R(280)('5.00'),at('1405* 08/03/2026',300),R(400)('20.00')], true);
  t('b1 a date and number, and a number and date, in one cell: the pairs as before', ck(b1)==='[["07/02",500,"9999931124*"],["08/03",2000,"1405*"]]', ck(b1));
  // (no amount in the cell, so not split: its number is not taken for the number after the check before it)
  var b1n=lgChkLineRows([at('07/01',50),R(150)('5.00'),at('1405* 08/03/2026',300),R(400)('20.00')], true);
  t('b1n a number and date in one cell after a check printed with no number: the number is the next check\'s', ck(b1n)==='[["07/01",500,""],["08/03",2000,"1405*"]]', ck(b1n));
  var b2=lgChkLineRows([at('08/03',50),R(150)('351.43'),at('3277',170),at('08/17',300),R(400)('354.79'),at('3309',420)], true);
  t('b2 cells printed apart (Huntington): unchanged', ck(b2)==='[["08/03",35143,"3277"],["08/17",35479,"3309"]]', ck(b2));
  var b3=lgChkLineRows(cl('#0000 06/15/2026 $200.00'), true);
  t('b3 a slip tag and its date in one cell, the amount after: one entry', ck(b3)==='[["06/15",20000,"#0000"]]', ck(b3));
  var b4=lgChkLineRows(cl('08/05 CHECK 1045 INV 12.00 ACME 500.00'), true);
  t('b4 a payee with a figure in it: one check, not two', ck(b4)==='[["08/05",50000,"CHECK 1045 INV 12.00 ACME"]]', ck(b4));

  // c: a statement whose register line is one run, by the text layer and by Mac OCR
  var PERIOD=L([at('Statement Period 04/01/2026 to 04/30/2026',300)]), A3=R(560);
  var cP=[{ hasText:true, lines:[PERIOD, L([at('CHECKING SUMMARY',50)]), L([at('Beginning Balance',50),A3('3,000.00')]), L([at('Checks Paid',50),at('3',300),A3('1,925.90')]),
    L([at('Ending Balance',50),A3('1,074.10')]), L([at('CHECKS PAID',50)]), L([at('Date Check No Amount Date Check No Amount Date Check No Amount',50)]),
    L([at('04/02 10001* 123.45 04/05 10002 1,234.56 04/09 10003 567.89',50)]), L([at('Total Checks Paid',50),A3('$1,925.90')])].map(function(l, j){ return { text:l.text, y:740-j*14, size:9, items:l.items }; }) }];
  var c=fin(lgParseColumnar(cP));
  t('c a register line in one run: three checks, verified', c.status==='verified' && c.rows.length===3 && c.rows.every(function(r){ return r.section==='chk'; }) && !c.unclaimed.length, brief(c)+' '+rowsOf(c));
  var cO=lgBuild({ type:'pdf', ocrPages:cP.map(function(p){ return { hasText:true, ocr:true, lines:p.lines }; }) });
  t('c1 the same line as one Vision observation: verified', cO.status==='verified' && cO.rows.length===3, brief(cO));

  // d: a recap list with deposit slips (E22's Account Activity: Date | Description | Amount | Balance)
  var AM=R(446), BL=R(559);
  function stmt(rows, sum){ return [{ lines:[PERIOD].concat(sum.map(function(s){ return L(s); }), [L([at('Account Activity',50)]), L([at('Date',50),at('Description',110),AM('Amount'),BL('Balance')])], rows) }]; }
  function BE(b, e){ return [[at('Beginning Balance',50),BL(b)], [at('Ending Balance',50),BL(e)]]; }
  function row(d, desc, amt, bal){ return L([at(d,50),at(desc,110),AM(amt),BL(bal)]); }
  function CL(list){ return [L([at('Checks Cleared',50)])].concat(list.map(function(c){ return L((c[0]?[at(c[0],80)]:[]).concat([at(c[1],140),R(260)(c[2])])); })); }
  function rd(p){ return fin(lgParseColumnar(p)); }
  function kept(X){ return X.rows.filter(function(r){ return r.section==='chk' && !r.mixed; }).length; }
  var ACT=[row('04/02','Mobile Deposit','500.00','1,500.00'), row('04/10','CHECK 1001','-300.00','1,200.00'), row('04/15','CHECK 1002','-100.00','1,100.00')];
  var LIST=[['1001','03/28/2026','$300.00'], ['1002','04/05/2026','$100.00']];
  var d=rd(stmt(ACT.concat(CL(LIST.concat([['#0000','04/02/2026','$500.00']]))), BE('$1,000.00','$1,100.00')));
  t('d checks under the dates written and a "#0000" slip on its deposit date: not counted again', d.status==='verified' && d.rows.length===3 && !kept(d)
    && /^3 check-list entries repeat items of the account activity \(2 as debits by amount, dates differ; 1 deposit slip as a credit on its date; \$900\.00\) and the activity reconciles without them; not counted twice$/.test(d.note||''), brief(d));
  var d1=rd(stmt(ACT.concat(CL(LIST.concat([['','04/02/2026','$500.00']]))), BE('$1,000.00','$1,100.00')));
  t('d1 a slip printed with no number: the same', d1.status==='verified' && d1.rows.length===3 && /1 deposit slip as a credit on its date/.test(d1.note||''), brief(d1));
  // (a slip and a check of the same amount, the slip listed first: the slip takes the credit, the check the debit)
  var ACT2=[row('04/02','Mobile Deposit','500.00','1,500.00'), row('04/20','CHECK 1003','-500.00','1,000.00')];
  var d2=rd(stmt(ACT2.concat(CL([['#0000','04/02/2026','$500.00'], ['1003','04/12/2026','$500.00']])), BE('$1,000.00','$1,000.00')));
  t('d2 a $500.00 slip listed before a $500.00 check: both matched, not counted again', d2.status==='verified' && d2.rows.length===2 && !kept(d2)
    && /\(1 as a debit by amount, dates differ; 1 deposit slip as a credit on its date; \$1,000\.00\)/.test(d2.note||''), brief(d2));
  var d3=rd(stmt(ACT.concat(CL(LIST)), [[at('Beginning Balance',50),BL('$1,000.00')], [at('1',100),at('Credit(s) This Period',140),BL('$500.00')], [at('2',100),at('Debit(s) This Period',140),BL('$400.00')], [at('Ending Balance',50),BL('$1,100.00')]]));
  t('d3 the printed credit total agrees: E22\'s note, word for word', d3.status==='verified' && d3.rows.length===3
    && /^2 check-list entries repeat debits of the account activity by amount \(\$400\.00, dates differ\) and the activity reconciles without them; not counted twice$/.test(d3.note||''), brief(d3));

  // (a deposit dated the day before the period, and its slip: both moved onto the period's first day)
  var ACT3=[row('03/31/2026','Mobile Deposit','500.00','1,500.00')].concat(ACT.slice(1));
  var d4=rd(stmt(ACT3.concat(CL(LIST.concat([['#0000','03/31/2026','$500.00']]))), BE('$1,000.00','$1,100.00')));
  t('d4 a slip and its deposit dated before the period: matched by the printed date, not counted again', d4.status==='verified' && d4.rows.length===3 && !kept(d4)
    && d4.rows[0].itemDate==='2026-03-31' && /1 deposit slip as a credit on its date; \$900\.00\)/.test(d4.note||''), brief(d4)+' '+rowsOf(d4));

  // e: lists that stay
  var e=rd(stmt(ACT.concat(CL(LIST.concat([['#0000','04/03/2026','$500.00']]))), BE('$1,000.00','$1,100.00')));
  t('e a slip whose date is not the credit\'s (no debit of its amount): kept', kept(e)===3 && !/check-list entr/.test(e.note||''), brief(e));
  var e1=rd(stmt(ACT.concat(CL(LIST.concat([['1004','04/02/2026','$500.00']]))), BE('$1,000.00','$1,100.00')));
  t('e1 a numbered check that only a credit matches: kept', kept(e1)===3 && !/check-list entr/.test(e1.note||''), brief(e1));
  var e2=rd(stmt(ACT2.concat(CL([['#0000','04/09/2026','$500.00'], ['1003','04/12/2026','$500.00']])), BE('$1,000.00','$1,000.00')));
  t('e2 a slip off its date and a check of the same amount, one $500.00 debit: kept', kept(e2)===2 && !/check-list entr/.test(e2.note||''), brief(e2));
  var e3=rd(stmt(ACT.concat(CL(LIST.concat([['#0000','04/02/2026','$500.00'], ['#0000','04/02/2026','$500.00']]))), BE('$1,000.00','$1,100.00')));
  t('e3 two slips against one credit of their date and amount: kept', kept(e3)===4 && !/check-list entr/.test(e3.note||''), brief(e3));
  var e4=rd(stmt(ACT.concat(CL(LIST)), [[at('Beginning Balance',50),BL('$1,000.00')], [at('1',100),at('Credit(s) This Period',140),BL('$450.00')], [at('Ending Balance',50),BL('$1,100.00')]]));
  t('e4 a printed credit total the activity does not make: kept', kept(e4)===2 && !/check-list entr/.test(e4.note||''), brief(e4));
  var e5=rd(stmt(ACT.concat(CL(LIST)), [[at('Beginning Balance',50),BL('$1,000.00')], [at('2',100),at('Credit(s) This Period',140),BL('$500.00')], [at('Ending Balance',50),BL('$1,100.00')]]));
  t('e5 a printed credit count the activity does not make: kept', kept(e5)===2 && !/check-list entr/.test(e5.note||''), brief(e5));

  // f: the reading by position, with a slip in the list
  function pg(lines){ return { hasText:true, lines:lines.map(function(l, j){ return { text:l.text, y:740-j*14, size:9, items:l.items }; }) }; }
  var DB=R(420), CR=R(480), EB=R(560);
  var fR=[['04/02','Mobile Deposit',null,'500.00','1,500.00'], ['04/03','ACH Credit Stripe',null,'250.00','1,750.00'], ['04/09','Card Purchase Office Depot','100.00',null,'1,650.00'],
    ['04/12','#1045','250.00',null,'1,400.00'], ['04/15','ACH Debit Utility Co','50.00',null,'1,350.00'], ['04/28','Wire Transfer Out','25.00',null,'1,325.00']];
  var fL=[PERIOD, L([at('Beginning Balance',50),EB('$1,000.00')]), L([at('Ending Balance',50),EB('$1,325.00')]), L([at('Post',50),at('Narrative',100),DB('Outflows'),CR('Inflows'),EB('Ending Bal')])]
    .concat(fR.map(function(r){ var it=[at(r[0],50),at(r[1],100)]; if(r[2]) it.push(DB(r[2])); if(r[3]) it.push(CR(r[3])); it.push(EB(r[4])); return L(it); }), CL([['1045','04/05/2026','$250.00'], ['#0000','04/02/2026','$500.00']]));
  var f=lgBuild({ type:'pdf', pages:[pg(fL)] });
  t('f read by position, a check and a slip in the list: verified, both notes', f.status==='verified' && f.rows.length===6 && /columns read by position/.test(f.note||'')
    && /2 check-list entries repeat items of the account activity \(1 as a debit by amount, dates differ; 1 deposit slip as a credit on its date; \$750\.00\)/.test(f.note||''), brief(f));
})();
// E24-E28 (Slice 5a): Pattern C OCR lines and lgSplitRun. Every line is synthetic.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  var texts=function(ln){ return ln.items.map(function(it){ return it.s; }); };
  // E24: a heading framed on both sides by a decorative rule reads as that heading; a rule on one side only does not
  eq('E24a framed headings, both sides stripped', [lgSectionOf('_..... MISC DEBITS ------'), lgSectionOf('====== DEPOSITS ======'), lgSectionOf('•••• OTHER CREDITS ~~~~')],
    [lgSectionOf('MISC DEBITS'), lgSectionOf('DEPOSITS'), lgSectionOf('OTHER CREDITS')]);
  eq('E24b a one-sided or empty frame is left alone', [lgSectionOf('MISC DEBITS ......'), lgSectionOf('______ 01/05 100.00 ______'), lgSectionOf('------ ------')], [null, null, null]);
  // E25: a row date read with a space beside its slash, on a line that prints an amount
  eq('E25a spaced row dates are closed up when the line has an amount', [
    lgCleanLine({ text:'', items:[{ s:'09/ 14 DEPOSIT', x:50, w:80 }, { s:'100.00', x:400, w:30 }] }).text,
    lgCleanLine({ text:'', items:[{ s:'9 /14 ACH CREDIT', x:50, w:80 }, { s:'1,250.00', x:400, w:40 }] }).text,
    texts(lgCleanLine({ text:'', items:[{ s:'09/', x:50, w:15 }, { s:'14 DEPOSIT', x:68, w:60 }, { s:'100.00', x:400, w:30 }] }))],
    ['09/14 DEPOSIT 100.00', '9/14 ACH CREDIT 1,250.00', ['09/14', 'DEPOSIT', '100.00']]);
  eq('E25b without an amount, or when no date results, the line is left alone', [
    lgCleanLine({ text:'09/ 14 DEPOSIT', items:[{ s:'09/ 14 DEPOSIT', x:50, w:80 }] }).text,
    lgCleanLine({ text:'13/ 45 REF 100.00', items:[{ s:'13/ 45 REF', x:50, w:80 }, { s:'100.00', x:400, w:30 }] }).text],
    ['09/ 14 DEPOSIT', '13/ 45 REF 100.00']);
  // E26: the same date read twice over itself (a copy 1pt wide, or spaced differently): the wider run is kept
  eq('E26 overlapping duplicate date runs keep the wider run', [
    lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:1 }, { s:'09/14', x:50.5, w:30 }, { s:'DEPOSIT', x:90, w:40 }, { s:'100.00', x:400, w:30 }] }).items[0],
    lgCleanLine({ text:'', items:[{ s:'09/ 14', x:50, w:1 }, { s:'09/14', x:49, w:30 }, { s:'DEPOSIT', x:90, w:40 }, { s:'100.00', x:400, w:30 }] }).items[0],
    lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:30 }, { s:'09/14', x:50.5, w:1 }, { s:'DEPOSIT', x:90, w:40 }, { s:'100.00', x:400, w:30 }] }).items.length],
    [{ s:'09/14', x:50.5, w:30 }, { s:'09/14', x:49, w:30 }, 3]);
  // E27: lgSplitRun keeps a comma year with its date
  eq('E27a "Sep 14, 2026" keeps its year', lgSplitRun('Sep 14, 2026 DEPOSIT 100.00').map(function(p){ return p.s; }), ['Sep 14, 2026', 'DEPOSIT', '100.00']);
  eq('E27b without the comma the year is not taken', lgSplitRun('Sep 14 2026 DEPOSIT 100.00').map(function(p){ return p.s; }), ['Sep 14', '2026 DEPOSIT', '100.00']);
  // E28: lgSplitRun gives a lone "$" or "-$" to the amount after it
  eq('E28a a stray $ joins the amount', lgSplitRun('09/14 DEPOSIT $ 100.00'), [{ s:'09/14', at:0 }, { s:'DEPOSIT', at:6 }, { s:'$100.00', at:14 }]);
  eq('E28b a stray -$ joins the amount; a $ before words stays', [lgSplitRun('09/14 FEE -$ 12.00').map(function(p){ return p.s; }), lgSplitRun('09/14 PAID $ TO VENDOR 12.00').map(function(p){ return p.s; })],
    [['09/14', 'FEE', '-$12.00'], ['09/14', 'PAID $ TO VENDOR', '12.00']]);
})();
// E29-E32 (Slice 5b): a lone leading sign, the horizontal Opening / Closing / Deposits / Withdrawals summary, and
// tables that print the date second ("Description | Date | Status | Amount | Balance"). Every line is synthetic.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  var texts=function(ln){ return ln.items.map(function(it){ return it.s; }); };
  var AM=R(450), BL=R(530), P=L([at('Statement Period 09/01/2026 to 09/30/2026',300)]);
  // E29: a "-" run a few points before an unsigned amount is its sign
  eq('E29a a lone leading sign within 1.5 characters joins the amount', [
    texts(lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:25 }, { s:'Fee', x:100, w:15 }, { s:'-', x:400, w:5 }, { s:'$100.00', x:410, w:35 }] })),
    texts(lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:25 }, { s:'Refund', x:100, w:30 }, { s:'+', x:400, w:5 }, { s:'12.50', x:407, w:25 }] })),
    texts(lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:25 }, { s:'Fee', x:100, w:15 }, { s:'−', x:400, w:5 }, { s:'1,000.00', x:411, w:40 }] }))],
    [['09/14', 'Fee', '-$100.00'], ['09/14', 'Refund', '+12.50'], ['09/14', 'Fee', '−1,000.00']]);
  eq('E29b a wide gap, words, or an amount already signed are left alone', [
    texts(lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:25 }, { s:'Fee', x:100, w:15 }, { s:'-', x:400, w:5 }, { s:'$100.00', x:420, w:35 }] })),
    texts(lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:25 }, { s:'-', x:100, w:5 }, { s:'ACH', x:107, w:15 }, { s:'100.00', x:400, w:30 }] })),
    texts(lgCleanLine({ text:'', items:[{ s:'09/14', x:50, w:25 }, { s:'Fee', x:100, w:15 }, { s:'-', x:400, w:5 }, { s:'-100.00', x:407, w:35 }] }))],
    [['09/14', 'Fee', '-', '$100.00'], ['09/14', '-', 'ACH', '100.00'], ['09/14', 'Fee', '-', '-100.00']]);
  // E30: "Opening Balance | Closing Balance | Deposits | Withdrawals" over its figures
  var sum=function(labs){ var S=lgParseColumnar([{ lines:[P, L(labs.map(function(l, i){ return at(l, 50+i*120); })), L(['$1,000.00','$1,295.00','$500.00','$205.00'].map(function(f, i){ return at(f, 50+i*120); }))] }]).summary;
    return [S.beginning, S.ending, S.aggregate||null]; };
  eq('E30a the horizontal Opening / Closing / Deposits / Withdrawals summary is read', [sum(['OPENING BALANCE','CLOSING BALANCE','DEPOSITS','WITHDRAWALS']), sum(['Opening Balance','Closing Balance','Deposits','Withdrawals'])],
    [[100000, 129500, { credit:{ count:null, total:50000 }, debit:{ count:null, total:20500 } }], [100000, 129500, { credit:{ count:null, total:50000 }, debit:{ count:null, total:20500 } }]]);
  eq('E30b labels that name no opening and closing balance are not read', [sum(['Opening Date','Closing Date','Deposits','Withdrawals']), sum(['Deposits','Withdrawals','Fees','Interest'])],
    [[undefined, undefined, null], [undefined, undefined, null]].map(function(x){ return JSON.parse(JSON.stringify(x)); }));
  // E31: "Description | Date | Status | Amount | Balance", newest first
  function hdr(){ return L([at('Description',50), at('Date',250), at('Status',320), AM('Amount'), BL('Balance')]); }
  function row(d, dt, st, a, b, sep){ var it=[at(d,50), at(dt,250), at(st,320)]; if(sep){ it.push(I('-', 400, 5)); it.push(I(a, 410, 40)); } else it.push(AM(a)); if(b) it.push(BL(b)); return L(it); }
  var BE=[L([at('Beginning Balance',50), BL('$1,000.00')]), L([at('Ending Balance',50), BL('$1,295.00')])];
  function rd(lines){ var r=lgFinalize(lgParseColumnar([{ lines:lines }])), ch=r.checks.filter(function(c){ return /running-balance chain/.test(c.check); })[0];
    return { status:r.status, chain:ch?ch.result+' '+ch.detail:null, rows:r.rows.map(function(x){ return [x.date, x.desc, x.signed, x.balance]; }), unclaimed:r.unclaimed.map(function(u){ return u.text+' ('+u.why+')'; }) }; }
  var CHAIN='pass 3 rows, 3 printed balances tested (listed newest first), 0 breaks';
  eq('E31a single-line date-second rows, newest first: verified', rd([P].concat(BE, [hdr(),
    row('Wire Transfer Out','09/20/2026','Posted','-$100.00','$1,295.00'), row('Mobile Deposit','09/14/2026','Posted','$500.00','$1,395.00'), row('Coffee Shop','09/02/2026','Posted','-$105.00','$895.00')])),
    { status:'verified', chain:CHAIN, rows:[['2026-09-20','Wire Transfer Out',-10000,129500], ['2026-09-14','Mobile Deposit',50000,139500], ['2026-09-02','Coffee Shop',-10500,89500]], unclaimed:[] });
  eq('E31b wrapped and single-line date-second rows together: verified', rd([P].concat(BE, [hdr(),
    row('Online Transfer to','09/20/2026','Posted','-$100.00','$1,295.00'), L([at('Savings Ref 4471',50)]), row('Mobile Deposit','09/14/2026','Completed','$500.00','$1,395.00'),
    row('ACH Debit Utility','09/02/2026','Cleared','-$105.00','$895.00'), L([at('Co Ref 99812',50)])])),
    { status:'verified', chain:CHAIN, rows:[['2026-09-20','Online Transfer to Savings Ref 4471',-10000,129500], ['2026-09-14','Mobile Deposit',50000,139500], ['2026-09-02','ACH Debit Utility Co Ref 99812',-10500,89500]], unclaimed:[] });
  var c31=rd([P, L([at('Opening Balance',50), at('Closing Balance',170), at('Deposits',290), at('Withdrawals',410)]), L([at('$1,000.00',50), at('$1,295.00',170), at('$500.00',290), at('$205.00',410)]), hdr(),
    row('Gas Station Hold','09/29/2026','Pending','-$40.00',null), row('Wire Transfer Out','09/20/2026','Posted','$100.00','$1,295.00',true),
    row('Mobile Deposit','09/14/2026','Completed','$500.00','$1,395.00'), row('Coffee Shop','09/02/2026','Cleared','$105.00','$895.00',true)]);
  eq('E31c a sign run apart, status words dropped, the pending row left unclaimed: verified', c31,
    { status:'verified', chain:CHAIN, rows:[['2026-09-20','Wire Transfer Out',-10000,129500], ['2026-09-14','Mobile Deposit',50000,139500], ['2026-09-02','Coffee Shop',-10500,89500]],
      unclaimed:['Gas Station Hold 09/29/2026 Pending -$40.00 (pending, not posted)'] });
  // E31d: (a) a wrapped line under a pending row is not added to the posted row above it; (b) a row that opens with
  // its date (its description wrapped onto the lines around it) still loses its status word, and a pending one is unclaimed
  var ROWS=[['2026-09-20','Wire Transfer Out',-10000,129500], ['2026-09-14','Mobile Deposit',50000,139500], ['2026-09-02','Coffee Shop',-10500,89500]];
  eq('E31d a pending row ends the row above it; a row opening with its date drops Posted and leaves Pending unclaimed', [
    rd([P].concat(BE, [hdr(), row('Wire Transfer Out','09/20/2026','Posted','-$100.00','$1,295.00'), row('Gas Station','09/19/2026','Pending','-$40.00',null), L([at('Hold Ref 555',50)]),
      row('Mobile Deposit','09/14/2026','Completed','$500.00','$1,395.00'), row('Coffee Shop','09/02/2026','Cleared','-$105.00','$895.00')])),
    rd([P].concat(BE, [hdr(), L([at('Online Transfer to',50)]), L([at('09/20/2026',250), at('Posted',320), AM('-$100.00'), BL('$1,295.00')]), L([at('Savings Ref 4471',50)]),
      L([at('09/19/2026',250), at('Pending',320), AM('-$40.00')]), row('Mobile Deposit','09/14/2026','Completed','$500.00','$1,395.00'), row('Coffee Shop','09/02/2026','Cleared','-$105.00','$895.00')]))],
    [{ status:'verified', chain:CHAIN, rows:ROWS, unclaimed:['Gas Station 09/19/2026 Pending -$40.00 (pending, not posted)'] },
     { status:'verified', chain:CHAIN, rows:[['2026-09-20','Online Transfer to Savings Ref 4471',-10000,129500]].concat(ROWS.slice(1)), unclaimed:['09/19/2026 Pending -$40.00 (pending, not posted)'] }]);
  // E32: a date-first table is read as before, a Status column and all (its words stay in the description)
  eq('E32 date-first tables are unchanged', rd([P].concat(BE, [L([at('Date',50), at('Description',110), at('Status',320), AM('Amount'), BL('Balance')]),
    L([at('09/02/2026',50), at('Coffee Shop',110), at('Posted',320), AM('-105.00'), BL('895.00')]), L([at('09/14/2026',50), at('Mobile Deposit',110), at('Posted',320), AM('500.00'), BL('1,395.00')]),
    L([at('09/20/2026',50), at('Wire Transfer Out',110), at('Posted',320), AM('-100.00'), BL('1,295.00')])])),
    { status:'verified', chain:'pass 3 rows, 3 printed balances tested (listed oldest first), 0 breaks', rows:[['2026-09-02','Coffee Shop Posted',-10500,89500], ['2026-09-14','Mobile Deposit Posted',50000,139500], ['2026-09-20','Wire Transfer Out Posted',-10000,129500]], unclaimed:[] });
})();
// E42 (Slice 5c-A): computed months fail closed. A month any non-verified file covers keeps its day counts, but its
// ADB, gross inflows, deposit count and gross outflows are withheld (null), never estimated (D3); a credits-only or
// otherwise non-verified printout counts as non-verified (D4). Every figure is synthetic.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  function row(date, signed, desc, balance){ return { date:date, signed:signed, cents:Math.abs(signed), section:signed<0?'elec':'dep', desc:desc, page:1, balance:balance==null?null:balance }; }
  function stmt(name, status, start, end, beginning, rows){ var e=beginning; rows.forEach(function(r){ e+=r.signed; });
    var dep=rows.filter(function(r){ return r.signed>0; });
    return { name:name, _ledger:{ cls:'statement', status:status, fileName:name, account:'****4242', period:{ start:start, end:end }, rows:rows, daily:{},
      summary:{ beginning:beginning, ending:e, sections:{ dep:{ label:'Deposits', count:dep.length, total:dep.reduce(function(s, r){ return s+r.cents; }, 0) } } } } }; }
  var head=function(m){ return m && { month:m.month, verified:m.verified, adb:m.adb, grossInflows:m.grossInflows, depositCount:m.depositCount, grossOutflows:m.grossOutflows, withheldBecause:m.withheldBecause }; };
  var jan=stmt('jan.pdf', 'verified', '2026-01-01', '2026-01-31', 100000, [row('2026-01-05', 50000, 'ACH CREDIT ACME'), row('2026-01-20', -20000, 'RENT')]);
  var feb=stmt('feb.pdf', 'breaks', '2026-02-01', '2026-02-28', 130000, [row('2026-02-04', 40000, 'ACH CREDIT ACME'), row('2026-02-18', -10000, 'UTILITY')]);
  var C=lgComputed([jan, feb]), A=C[0], mo=function(m){ return A.months.filter(function(x){ return x.month===m; })[0]; };
  eq('E42a an unverified statement month is withheld; its verified sibling keeps real sums', [head(mo('2026-01')), head(mo('2026-02'))],
    [{ month:'2026-01', verified:true, adb:135806, grossInflows:50000, depositCount:1, grossOutflows:20000 },
     { month:'2026-02', verified:false, adb:null, grossInflows:null, depositCount:null, grossOutflows:null, withheldBecause:['feb.pdf'] }]);
  // D4: a credits-only printout that cannot be tested (untestable) withholds the month it covers, strictly
  var cr={ name:'credits.csv', _ledger:{ cls:'printout', status:'untestable', filter:'credits-only', fileName:'credits.csv', account:'****4242', oldestDayComplete:true, summary:null, daily:null,
    rows:[row('2026-02-12', 25000, 'ACH CREDIT ACME'), row('2026-02-03', 15000, 'MOBILE DEPOSIT')] } };
  var B=lgComputed([jan, cr])[0], bm=B.months.filter(function(x){ return x.month==='2026-02'; })[0];
  eq('E42b a credits-only printout that is not verified withholds its month', [head(B.months[0]).verified, head(bm)],
    [true, { month:'2026-02', verified:false, adb:null, grossInflows:null, depositCount:null, grossOutflows:null, withheldBecause:['credits.csv'] }]);
  // E42c: the report prints "withheld" (never $0.00 or n/a) and names the months withheld; no self-check on a withheld month
  var rep=lgComputedReport(C), febLine=rep.split('\n').filter(function(l){ return /^ {3}2026-02/.test(l); })[0]||'';
  eq('E42c the report shows withheld cells and the warning; the deposits self-check skips the withheld month', [
    (febLine.match(/withheld/g)||[]).length, /\$0\.00|n\/a/.test(febLine.replace(/^.*?\|.*?\|/, '')), rep.indexOf('⚠ months withheld (unverified source): 2026-02 (feb.pdf)')>=0,
    A.checks.filter(function(c){ return /gross inflows = statement deposits/.test(c.check); }).map(function(c){ return c.month+' '+c.result; })],
    [4, false, true, ['2026-01 pass']]);
  // E42d: the export note says so, and the dollars conversion keeps null as null
  var note=lgLedgerExport([], { redact:false, compact:false }).note, out=lgComputedOut(C, { redact:false, compact:false })[0];
  var om=out.months.filter(function(x){ return x.month==='2026-02'; })[0];
  eq('E42d the export note documents withheld months; lgComputedOut keeps null', [
    /computed = arithmetic derived in code from the rows/.test(note) && /verified:false/.test(note) && /adb, grossInflows, depositCount and grossOutflows are null \(withheld, never estimated\)/.test(note) && !/from verified rows/.test(note),
    [om.adb, om.grossInflows, om.depositCount, om.grossOutflows], out.months[0].grossInflows],
    [true, [null, null, null, null], 500]);
})();
// E33-E40 (Slice 5c-B): credit-union shares whose heading line carries the opening balance, member-scoped share keys,
// a bare TRANSACTION column, descriptions printed right of the figures, Period Ending, and trailing-minus figures. Synthetic.
(function(){
  // each check builds its result in a thunk, so one that throws (on a page without the reader) reports FAIL, not a crash
  function eq(name, got, want){ if(typeof got==='function'){ try{ got=got(); }catch(e){ print('FAIL '+name+'  threw '+e.message); return; } }
    var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g+(g===w?'':'   want '+w)); }
  function Y(l, y){ l.y=y; return l; }
  function txt(ps){ return ps.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }); }); }
  function own(ps){ return [].concat.apply([], txt(ps)); }
  var HD=L([at('Date',50),at('Description',110),D('Withdrawal'),C('Deposit'),B('Balance')]);
  // two shares on one page, each heading carrying its beginning balance, then the all-accounts footer table
  function cu(acctLine){ return [{ hasText:true, lines:[ L([at('Statement Period 06/01/2026 - 06/30/2026',300)]), L([at(acctLine,300)]),
    L([at('BUSINESS CHECKING ID 0001 BEGINNING BALANCE $1,000.00',50)]), HD,
    L([at('06/02',50),at('Deposit ACH Stripe',110),C('500.00'),B('1,500.00')]),
    L([at('06/05',50),at('Withdrawal POS Fuel',110),D('200.00'),B('1,300.00')]),
    L([at('1 Total Deposits for: BUSINESS CHECKING $500.00',50)]), L([at('1 Total Withdrawals for: BUSINESS CHECKING $200.00',50)]),
    L([at('06/30',50),at('Ending Balance',110),B('1,300.00')]),
    L([at('SHARE ID 76 REGULAR SAVINGS BEGINNING BALANCE $25.00',50)]), HD,
    L([at('06/10',50),at('Deposit Transfer From Share 0001',110),C('100.00'),B('125.00')]),
    L([at('06/30',50),at('Ending Balance',110),B('125.00')]),
    L([at('Your Account Balances as of 06/30/2026',50)]), L([at('BUSINESS CHECKING',50),B('$1,300.00')]), L([at('REGULAR SAVINGS',50),B('$125.00')]),
    L([at('06/30',50),at('Total',110),B('1,425.00')]) ]}]; }
  var masked=cu('Account Number: xxxxxxxx42'), full=cu('Member Number 12345617');
  var S=lgSplitAccounts(masked)||[];
  eq('E33a a share heading that carries its beginning balance splits the statement', S.map(function(p){ return [p.id, p.label]; }),
    [['0001','BUSINESS CHECKING ID 0001'], ['76','SHARE REGULAR SAVINGS ID 76']]);
  eq('E33b the "Your Account Balances as of" table goes to no share and not to the lines every share gets',
    S.map(function(p){ return own(p.pages).filter(function(t){ return /Your Account Balances|^REGULAR SAVINGS|^BUSINESS CHECKING \$|Total 1,425/.test(t); }).length; }), [0, 0]);
  var P0=function(){ return lgParseColumnar(S[0].pages); }, P1=function(){ return lgParseColumnar(S[1].pages); };
  eq('E33c each share opens on its heading line\'s beginning balance and reconciles', function(){ var P0_=P0(), P1_=P1(); return [P0_.summary.beginning, P0_.summary.ending, fin(P0_).status, P0_.rows.length, P1_.summary.beginning, P1_.summary.ending, fin(P1_).status, P1_.rows.length, P1_.unclaimed.length]; },
    [100000, 130000, 'verified', 2, 2500, 12500, 'verified', 1, 0]);
  // a share with no rows gives up its balances AND its totals to the share after it (read as one ledger, unsplit)
  var lead=[{ lines:[ L([at('Statement Period 06/01/2026 - 06/30/2026',300)]), L([at('PRIME SHARE ID 0000 BEGINNING BALANCE $5.00',50)]),
    L([at('0 Total Deposits for: PRIME SHARE $0.00',50)]), L([at('06/30',50),at('Ending Balance',110),B('5.00')])].concat(masked[0].lines.slice(2, 9)) }];
  eq('E33d a share before the ledger with no rows: its beginning balance and totals are reset', function(){ var PL=lgParseColumnar(lead); return [PL.summary.beginning, PL.summary.ending, PL.summary.aggregate && PL.summary.aggregate.credit, fin(PL).status]; },
    [100000, 130000, { count:1, total:50000 }, 'verified']);
  // (lgFileLedger keys its cache on derivedKey, a page function formats.js stubs; it loads after this file)
  if(typeof derivedKey==='undefined') globalThis.derivedKey=function(){ return '1'; };
  function kids(ps, name){ var parts=lgSplitAccounts(ps)||[];
    return parts.map(function(p){ return { name:name+' · '+p.id, status:'done', type:'pdf', scanned:0, pages:p.pages, splitAccount:p.id, splitLabel:p.label, splitOf:parts.length, splitFrom:name }; }); }
  var KA=kids(masked, 'member-a.pdf'), KB=kids(full, 'member-b.pdf'), key=function(f){ var L0=lgFileLedger(f); return [L0.shareKey, lgAcct4(L0), L0.account]; };
  eq('E33e share keys are the member number\'s last two digits and the share ID, from a full number or a 2-digit masked one',
    function(){ return KA.concat(KB).map(key); }, [['42-0001','42-0001','0001'], ['42-0076','42-0076','76'], ['17-0001','17-0001','0001'], ['17-0076','17-0076','76']]);
  eq('E33f two members\' 0001 shares stay apart; a 2-digit masked number alone is still no account number',
    function(){ return [KA[0] && KB[0] && lgAcct4(lgFileLedger(KA[0]))!==lgAcct4(lgFileLedger(KB[0])), lgFindAccount('Statement Period 06/01/2026 - 06/30/2026\nAccount Number: xxxxxxxx42'),
     lgShareKey('9000123456', '3799680815', ''), lgShareKey(null, '10', 'Account Number: xxxxxx9901')]; }, [true, null, null, '01-0010']);

  // E34: a bare TRANSACTION column holds the amounts when the header has a Balance column and no other figure column
  var hx=function(ws){ return lgColumnHeader(ws.map(function(w, i){ return at(w, 50+i*90); }), ws.join(' '), true); };
  var h1=hx(['Date','Transaction','Balance','Description']), h2=hx(['Transaction Date','Description','Balance']), h3=hx(['Date','Transaction Description','Balance']), h4=hx(['Date','Transaction','Amount','Balance']);
  var TX=R(260), TB=R(340);
  var tpg=[{ lines:[ L([at('Statement Period 06/01/2026 - 06/30/2026',300)]), L([at('Beginning Balance',50),TB('$1,000.00')]), L([at('Ending Balance',50),TB('$1,300.00')]),
    L([at('Date',50),at('Description',110),TX('Transaction'),TB('Balance')]),
    L([at('06/02',50),at('Deposit ACH Stripe',110),TX('500.00'),TB('1,500.00')]), L([at('06/05',50),at('POS Fuel',110),TX('-200.00'),TB('1,300.00')]) ]}];
  eq('E34a lgColumnHeader reads a bare TRANSACTION column as the amount', function(){ var t1=fin(lgParseColumnar(tpg)); return [h1 && h1.amt && h1.amt.x, t1.status, t1.rows.map(function(r){ return r.signed; })]; }, [140, 'verified', [50000, -20000]]);
  var c1=lgCellHeader(['Date','Transaction','Balance','Description']);
  var tmd='Statement Period 06/01/2026 - 06/30/2026\n\nBeginning Balance $1,000.00\nEnding Balance $1,300.00\n\n| Date | Transaction | Balance | Description |\n|---|---|---|---|\n| 06/02 | 500.00 | 1,500.00 | Deposit ACH Stripe |\n| 06/05 | -200.00 | 1,300.00 | POS Fuel |\n';
  eq('E34b lgCellHeader reads it too', function(){ var t2=fin(lgParseOcrTables(tmd)); return [c1.amt, t2.status, t2.rows.map(function(r){ return [r.signed, r.desc]; })]; }, [1, 'verified', [[50000,'Deposit ACH Stripe'], [-20000,'POS Fuel']]]);
  eq('E34c TRANSACTION DATE / TRANSACTION DESCRIPTION are not amounts, and an Amount column keeps the amounts',
    [h2 && h2.amt, h3 && h3.amt, h4 && h4.amt && h4.amt.x, lgCellHeader(['Transaction Date','Description','Balance']).amt, lgCellHeader(['Date','Transaction Description','Balance']).amt, lgCellHeader(['Date','Transaction','Amount','Balance']).amt],
    [null, null, 230, null, null, 2]);

  // E35: a description column printed right of the figures; its wrapped line joins the row above when it follows closely
  var AM=R(200), BL=R(280);
  var rpg=[{ lines:[ L([at('Statement Period 06/01/2026 - 06/30/2026',300)]), L([at('Beginning Balance',50),BL('$1,000.00')]), L([at('Ending Balance',50),BL('$1,300.00')]),
    Y(L([at('Date',50),AM('Amount'),BL('Balance'),at('Description',320)]), 620),
    Y(L([at('06/02',50),AM('500.00'),BL('1,500.00'),at('Stripe payout',320)]), 600), Y(L([at('ref 7781 batch',320)]), 588),
    Y(L([at('06/05',50),AM('-200.00'),BL('1,300.00'),at('Fuel stop',320)]), 570), Y(L([at('Thank you for banking',50)]), 558),
    Y(L([at('Member insured to 250,000 dollars',320)]), 200) ]}];
  eq('E35 a right-side description wraps onto the row above; left-column text and a far footer do not', function(){ var r1=fin(lgParseColumnar(rpg)); return [r1.status, r1.rows.map(function(r){ return r.desc; })]; },
    ['verified', ['Stripe payout ref 7781 batch', 'Fuel stop']]);

  // E36: OCR plain lines "Date Amount Balance Description" keep the description after the balance
  var pmd='Statement Period 06/01/2026 - 06/30/2026\n\nBeginning Balance $1,000.00\nEnding Balance $1,300.00\n\n## Transactions\n\n06/02 500.00 1,500.00 Stripe payout\n06/05 -200.00 1,300.00 Fuel stop\n';
  eq('E36 a plain line with its description after the balance keeps it', function(){ var p1=fin(lgParseOcrTables(pmd)); return [p1.status, p1.rows.map(function(r){ return [r.signed, r.desc]; })]; }, ['verified', [[50000,'Stripe payout'], [-20000,'Fuel stop']]]);

  // E37: "1 Total Deposits for: ... $500.00" / "1 Total Withdrawals for: ... $200.00" are the share's own totals
  eq('E37 per-share "N Total Deposits/Withdrawals for:" lines are read as the share\'s totals', function(){ var P0_=P0(), agg=P0_.summary.aggregate, ag=fin(P0_); return [agg,
    (ag.checks||[]).filter(function(c){ return /count|total/i.test(c.check) && c.result!=='pass'; }).length]; }, [{ credit:{ count:1, total:50000 }, debit:{ count:1, total:20000 } }, 0]);

  // E38 (D5): a "Cap Reached" notice with no dollar figure is passed over silently; one with a dollar figure is not a row
  var cpg=function(extra){ return [{ lines:[ L([at('Statement Period 06/01/2026 - 06/30/2026',300)]), L([at('Beginning Balance',50),B('$1,000.00')]), L([at('Ending Balance',50),B('$1,300.00')]), HD,
    L([at('06/02',50),at('Deposit ACH Stripe',110),C('500.00'),B('1,500.00')])].concat(extra, [L([at('06/20',50),at('Withdrawal POS Fuel',110),D('200.00'),B('1,300.00')])]) }]; };
  var k1=function(){ return fin(lgParseColumnar(cpg([L([at('06/15',50),at('Courtesy Pay Cap Reached (5 of 5 items, rate 1.25%)',110)]), L([at('Courtesy Pay Cap Reached',110)])]))); };
  var k2=function(){ return fin(lgParseColumnar(cpg([L([at('06/16',50),at('Courtesy Pay Cap Reached',110),D('$35.00')])]))); };
  eq('E38 cap-reached notices: without a dollar figure skipped silently, with one left unclaimed and not read as a row',
    function(){ var a=k1(), c=k2(); return [a.status, a.rows.map(function(r){ return r.desc; }), a.unclaimed.length, c.rows.length, c.unclaimed.map(function(u){ return u.text; })]; },
    ['verified', ['Deposit ACH Stripe', 'Withdrawal POS Fuel'], 0, 2, ['06/16 Courtesy Pay Cap Reached $35.00']]);

  // E39 (D2): "Period Ending" dates a month only when it is the month's last day; otherwise no period, but MM/DD rows still get their year
  eq('E39a Period Ending on a month end is that month', [lgFindPeriod('Period Ending June 30, 2026'), lgFindPeriod('Statement Period Ending 02/28/2027'), lgFindPeriod('Period Ending 06/15/2026')],
    [{ start:'2026-06-01', end:'2026-06-30' }, { start:'2027-02-01', end:'2027-02-28' }, null]);
  var ypg=[{ lines:[ L([at('Period Ending 01/15/2027',300)]), L([at('Beginning Balance',50),B('$1,000.00')]), L([at('Ending Balance',50),B('$1,300.00')]), HD,
    L([at('12/20',50),at('Deposit ACH Stripe',110),C('500.00'),B('1,500.00')]), L([at('01/05',50),at('Withdrawal POS Fuel',110),D('200.00'),B('1,300.00')]) ]}];
  var y1=function(){ return lgParseColumnar(ypg); }, y2=function(){ return lgParseOcrTables('Period Ending 01/15/2027\n\n## Transactions\n\n12/20 Deposit ACH Stripe 500.00 1,500.00\n01/05 Withdrawal POS Fuel -200.00 1,300.00\n'); };
  eq('E39b a mid-month Period Ending leaves the period unset and still dates MM/DD rows across the year end',
    function(){ var a=y1(), c=y2(); return [a.period, a.rows.map(function(r){ return r.date; }), c.period, c.rows.map(function(r){ return r.date; })]; },
    [null, ['2026-12-20','2027-01-05'], null, ['2026-12-20','2027-01-05']]);

  // E40: a trailing minus stays on its own figure and never moves onto the next one; a leading one stays where it is
  var mcase=['12.34 - 100.00', '12.34- 100.00', '12.34− 100.00', '12.34 -100.00', '12.34 -$100.00', '12.34 - DESC', '12.34 -'];
  eq('E40 LG_LINE_MONEY_RE keeps each sign on its own figure', mcase.map(function(s){ var out=[], m; LG_LINE_MONEY_RE.lastIndex=0; while((m=LG_LINE_MONEY_RE.exec(s))) out.push([m[0], lgCents(m[0])]); return out; }),
    [[['12.34 -',-1234],['100.00',10000]], [['12.34-',-1234],['100.00',10000]], [['12.34−',-1234],['100.00',10000]], [['12.34',1234],['-100.00',-10000]],
     [['12.34',1234],['-$100.00',-10000]], [['12.34 -',-1234]], [['12.34 -',-1234]]]);
})();

// E41 (Slice 5c-C): a spreadsheet printed to PDF ("Transaction Number | Date | Description | Memo | Amount Debit | Amount Credit |
// Balance"), its figures as the sheet held them, and a member+share account number with a letter between. Synthetic.
(function(){
  function eq(name, got, want){ if(typeof got==='function'){ try{ got=got(); }catch(e){ print('FAIL '+name+'  threw '+e.message); return; } }
    var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g+(g===w?'':'   want '+w)); }
  var SD=R(430), SC=R(510), SB=R(590);
  function hdr(t){ return L([at(t[0],10),at('Date',110),at('Description',170),at('Memo',280),SD(t[1]),SC(t[2]),SB('Balance')]); }
  var FULL=['Transaction Number','Amount Debit','Amount Credit'], CLIP=['Transaction Nu','Amount De','Amount Cr'];
  // n: transaction number, d: date, desc, memo runs, debit, credit, balance
  function row(n, d, desc, memo, deb, cred, bal){ return L([at(n,10),at(d,110),at(desc,170)].concat(memo, deb?[SD(deb)]:[], cred?[SC(cred)]:[], bal?[SB(bal)]:[])); }
  function sheet(h, rows, head){ return [{ hasText:true, lines:(head||[]).concat([hdr(h)], rows) }]; }
  var body=[ row('1001','11/02/2026','Opening deposit',[],null,'1000','1000'),
    row('1002','11/03/2026','Stripe payout',[at('Lot',280),at('150',300)],null,'150','1150'),
    row('1003','11/05/2026','Fuel',[at('Pump',280),at('7',305)],'-45',null,'1105'),
    row('1004','11/09/2026','Refund',[],null,'123.4','1228.4') ];
  var hcols=function(h){ var hl=hdr(h); return lgColumnHeader(hl.items, hl.text, true); };
  var rd=function(L0){ var F=fin(L0); return [F.status, F.rows.map(function(r){ return [r.signed, r.balance, r.desc]; }), F.unclaimed.length]; };
  var want=['verified', [[100000,100000,'Opening deposit'], [15000,115000,'Stripe payout Lot 150'], [-4500,110500,'Fuel Pump 7'], [12340,122840,'Refund']], 0];
  eq('E41a an unclipped sheet header marks a sheet; the transaction number goes, 0-/1-decimal figures read, the balance chain verifies',
    function(){ var H=hcols(FULL); return [H.sheet, H.txnNumX, H.dateX, H.deb && H.deb.right, H.cred && H.cred.right].concat(rd(lgParseColumnar(sheet(FULL, body)))); },
    [true, 10, 110, 430, 510].concat(want));
  // negative control: the same rows under an ordinary statement header (no sheet) -- whole numbers are no figures
  var plainHd=L([at('Date',110),at('Description',170),SD('Withdrawal'),SC('Deposit'),SB('Balance')]);
  eq('E41b a clipped header ("Transaction Nu | Amount De | Amount Cr") reads the same; without a sheet header whole numbers are not money',
    function(){ var H=hcols(CLIP), H2=lgColumnHeader(plainHd.items, plainHd.text, true), hn=L([at('Date',110),at('Description',170),SD('Amount De'),SC('Amount Cr')]);
      var neg=lgParseColumnar([{ hasText:true, lines:[plainHd].concat(body) }]);
      return [H.sheet, H.txnNumX, !!(H2 && H2.sheet), lgColumnHeader(hn.items, hn.text, true)].concat(rd(lgParseColumnar(sheet(CLIP, body))), [neg.rows.length]); },
    [true, 10, false, null].concat(want, [0]));
  var glued=[ row('2001','11/02/2026','Opening',[],null,'1000','1000'),
    row('2002','11/04/2026','Check',[],'#123456-45.00',null,'955'),
    row('2003','11/06/2026','ACH',[],'9876543-125',null,'830'),
    row('2004','11/07/2026','ACH',[],'9876543-12.5',null,'817.5') ];
  eq('E41c a memo run into the debit splits: the memo to the description, the amount to the debit column',
    function(){ return rd(lgParseColumnar(sheet(FULL, glued))); },
    ['verified', [[100000,100000,'Opening'], [-4500,95500,'Check #123456'], [-12500,83000,'ACH 9876543'], [-1250,81750,'ACH 9876543']], 0]);
  var cmt=[ row('3001','11/02/2026','Opening',[],null,'1000','1000'),
    row('3002','11/03/2026','COMMENT',[at('Called member',280)],'0',null,'1000'),
    row('3003','11/04/2026','COMMENT',[],null,'0.00',null),
    row('3004','11/05/2026','Fee per comment',[],'-5',null,'995'),
    row('3005','11/06/2026','Comment card refund',[],null,'5','1000') ];
  eq('E41d (D5) a zero COMMENT row is passed over silently; a row with money that mentions a comment is read',
    function(){ return rd(lgParseColumnar(sheet(FULL, cmt))); },
    ['verified', [[100000,100000,'Opening'], [-500,99500,'Fee per comment'], [500,100000,'Comment card refund']], 0]);
  // (D6) the sheet names "Account Number : 123456789S0001"; the member's October statement splits into its shares
  if(typeof derivedKey==='undefined') globalThis.derivedKey=function(){ return '1'; };
  var HD=L([at('Date',50),at('Description',110),D('Withdrawal'),C('Deposit'),B('Balance')]);
  var cu=[{ hasText:true, lines:[ L([at('Statement Period 10/01/2026 - 10/31/2026',300)]), L([at('Member Number 123456789',300)]),
    L([at('BUSINESS CHECKING ID 0001 BEGINNING BALANCE $500.00',50)]), HD,
    L([at('10/02',50),at('Deposit ACH Stripe',110),C('500.00'),B('1,000.00')]),
    L([at('10/31',50),at('Ending Balance',110),B('1,000.00')]),
    L([at('SHARE ID 76 REGULAR SAVINGS BEGINNING BALANCE $25.00',50)]), HD,
    L([at('10/10',50),at('Deposit Transfer',110),C('100.00'),B('125.00')]),
    L([at('10/31',50),at('Ending Balance',110),B('125.00')]) ]}];
  var parts=function(){ var ps=lgSplitAccounts(cu)||[]; return ps.map(function(p){ return { name:'member-oct.pdf · '+p.id, status:'done', type:'pdf', scanned:0, pages:p.pages, splitAccount:p.id, splitLabel:p.label, splitOf:ps.length, splitFrom:'member-oct.pdf' }; }); };
  var nov=[ row('4001','11/01/2026','Deposit',[],null,'200','1200'), row('4002','11/30/2026','Fuel',[],'-50',null,'1150') ];
  var sf={ name:'member-nov-sheet.pdf', status:'done', type:'pdf', scanned:0, pages:sheet(FULL, nov, [L([at('Account Number : 123456789S0001',10)])]) };
  eq('E41e (D6) "Account Number : 123456789S0001" drops its letter and keys the sheet with the member\'s split share 0001',
    function(){ var K=parts(), Ls=lgFileLedger(sf), Lk=K.map(lgFileLedger), list=K.concat([sf]);
      var cov=lgCrossFile(list).filter(function(c){ return c.check==='period coverage'; }).map(function(c){ return [c.files, c.result]; });
      var comp=lgComputed(list).map(function(A){ return A.account; }).sort();
      return [lgFindAccount('Account Number : 123456789S0001'), Ls.account, Ls.shareKey, lgAcct4(Ls), Ls.status, Lk.map(lgAcct4), cov, comp]; },
    ['1234567890001', '1234567890001', '89-0001', '89-0001', 'verified', ['89-0001','89-0076'], [[['member-oct.pdf · 0001','member-nov-sheet.pdf'],'pass']], ['89-0001','89-0076']]);
  eq('E41f the share sheet (89-0001) and the statement split into 89-0001+89-0076 pass "account last-4 consistent"; another member\'s share breaks it',
    function(){ var c=function(list){ list.forEach(lgFileLedger); return lgCrossFile(list).filter(function(x){ return x.check==='account last-4 consistent across files'; }).map(function(x){ return x.result; }); };
      var other={ name:'other-sheet.pdf', status:'done', type:'pdf', scanned:0, pages:sheet(FULL, nov, [L([at('Account Number : 987654321S0001',10)])]) };
      return [c(parts().concat([sf])), c(parts().concat([other]))]; },
    [['pass'], ['break']]);
  // regression (Slice 5b): "Description | Date | Status | Amount | Balance" keeps its description left of the date
  var DA=R(400), DBL=R(480);
  var dpg=[{ hasText:true, lines:[ L([at('Statement Period 11/01/2026 - 11/30/2026',300)]), L([at('Beginning Balance',50),DBL('$1,000.00')]), L([at('Ending Balance',50),DBL('$1,300.00')]),
    L([at('Description',50),at('Date',200),at('Status',270),DA('Amount'),DBL('Balance')]),
    L([at('Stripe payout 7781',50),at('11/02/2026',200),at('Posted',270),DA('500.00'),DBL('1,500.00')]),
    L([at('POS Fuel',50),at('11/05/2026',200),at('Posted',270),DA('-200.00'),DBL('1,300.00')]) ]}];
  eq('E41f a description printed left of the date stays the description (Slice 5b)', function(){ var F=fin(lgParseColumnar(dpg)), H=lgColumnHeader(dpg[0].lines[3].items, dpg[0].lines[3].text, true);
      return [!!H.sheet, H.txnNumX==null, F.status, F.rows.map(function(r){ return [r.date, r.signed, r.desc]; })]; },
    [false, true, 'verified', [['2026-11-02',50000,'Stripe payout 7781'], ['2026-11-05',-20000,'POS Fuel']]]);
})();
// E43 (PR #29): additive ledger-v1 file fields. omittedRows (printout rows another file owns, formatted
// like rows[]), accountLink (balance-chain link), opticalRepairs (Mac OCR alternatives taken), reading
// (which reader produced the rows) and ocrPagesUsed (hybrid OCR pages). Absent when empty. Synthetic data only.
(function(){
  function eq(name, got, want){ if(typeof got==='function'){ try{ got=got(); }catch(e){ print('FAIL '+name+'  threw '+e.message); return; } }
    var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  if(typeof derivedKey==='undefined') globalThis.derivedKey=function(){ return '1'; };
  globalThis.fileMarkdownFinal=function(f){ return f.md||''; };   // these records carry their text in md, not as pages
  var PINS=["b832d5d4","2a400003","aed95d8a","2d91c090","e4571769","faa59c90","2d0dd38a","2c7ac95f","500f275f"];
  var NEW=['omittedRows','accountLink','opticalRepairs','reading','ocrPagesUsed'], RAW={ redact:false, compact:false };
  function R(date, signed, balance, desc){ return { date:date, signed:signed, cents:Math.abs(signed), section:signed<0?'elec':'dep', desc:desc||'SYNTHETIC '+date, page:1, balance:balance==null?null:balance }; }
  function pre(name, L){ L.fileName=name; return { name:name, type:'csv', _ledger:L, _ledgerKey:derivedKey({})+':0' }; }
  function stmt(name, acct){ return pre(name, { cls:'statement', status:'verified', account:acct, period:{ start:'2026-03-01', end:'2026-03-31' },
    summary:{ beginning:100000, ending:150000, sections:{} }, rows:[R('2026-03-10',50000)], daily:{}, checks:[], provenance:null }); }
  function prt(name, acct, rows){ return pre(name, { cls:'printout', status:'verified', account:acct, rows:rows, summary:null, daily:null, checks:[], provenance:null }); }
  function file(x, name){ return x.files.filter(function(f){ return f.name===name; })[0]; }
  function keys(F){ return NEW.filter(function(k){ return k in F; }); }
  function build(name, f){ f.name=name; f.status='done'; return f; }

  // E43a omittedRows: two printout rows fall on the statement's dates and are owned by it; one row is the printout's own
  var S=stmt('s.pdf','900001234'), P=prt('p.csv','****1234', [R('2026-04-02',-2000,151000,'POS FUEL'), R('2026-03-20',1000,153000,'TRANSFER FROM ACCT 123456789012'), R('2026-03-12',-500,152000,'FEE')]);
  var xa=lgLedgerExport([S,P], RAW), Fa=file(xa,'p.csv');
  eq('E43a omittedRows names the owner and holds the dropped rows exactly as lgRowStr prints them; rows[]/rowsOmitted unchanged',
    [Fa.omittedRows, Fa.rows, Fa.rowsOmitted],
    [[{ ownedBy:'s.pdf', rows:[lgRowStr(P._ledger.rows[1], RAW), lgRowStr(P._ledger.rows[2], RAW)] }], ['2026-04-02|elec|-20.00|1510.00|1|POS FUEL'], '2 rows on dates covered by s.pdf (same transactions; omitted)']);
  var keep=globalThis.redactStructuredPII;
  globalThis.redactStructuredPII=function(t){ return { text:String(t).replace(/\d{6,}/g,'[ACCOUNT]'), hits:{} }; };   // stub: the page's redactor is outside the tested regions
  var red=file(lgLedgerExport([S,P], { redact:true, compact:false }),'p.csv').omittedRows, red=red ? red[0].rows : [];
  globalThis.redactStructuredPII=keep;
  eq('E43a redact:true masks account digits in omitted descriptions, as in rows[]', [red.some(function(r){ return /123456789012/.test(r); }), red.some(function(r){ return /\[ACCOUNT\]/.test(r); })], [false, true]);
  var Pother=prt('q.csv','800001234', [R('2026-03-20',1000,153000)]);
  eq('E43a nothing dropped: no omittedRows (and dropped is null)', function(){ var x=lgLedgerExport([stmt('s.pdf','900001234'), Pother], RAW);
      return [keys(file(x,'q.csv')), lgOwnRows(Pother, Pother._ledger, lgOwnership([Pother])).dropped]; }, [[], null]);

  // E43b accountLink: an unnumbered printout whose opening balance is the statement's ending balance
  var S2=stmt('s.pdf','900001234'), U=prt('u.csv', null, [R('2026-04-06',-1000,154000), R('2026-04-02',5000,155000)]);
  var xb=lgLedgerExport([S2,U], RAW), Fb=file(xb,'u.csv');
  eq('E43b accountLink carries the statement, opening (dollars) and first date; accountSource unchanged',
    [Fb.accountLink, Fb.accountSource], [{ statement:'s.pdf', opening:1500, firstDate:'2026-04-02' }, 'balance chain to s.pdf']);
  eq('E43b a printed account number: no accountLink', [keys(file(xb,'s.pdf')), file(xb,'s.pdf').accountSource], [[], 'printed']);

  // E43c opticalRepairs: a Mac OCR misread fixed by Vision's other candidate
  function alt(pages, pi, from, to, nth){ var n=0; return pages.map(function(pg, i){ return { hasText:true, ocr:true, lines:pg.lines.map(function(l){
    if(i!==pi || !l.items.some(function(x){ return x.s===from; })) return l;
    var it=l.items.map(function(x){ if(x.s===from && (nth==null || n++===nth)) return { s:to, x:x.x, w:x.w, alts:[{ s:from, src:'vision' }] }; return x; });
    return { text:it.map(function(x){ return x.s; }).join(' '), y:l.y, items:it }; }) }; }); }
  var Fc=lgLedgerExport([build('opt.pdf', { type:'pdf', ocrPages:alt(chase, 0, '200.00', '206.00') })], RAW).files[0];
  eq('E43c a confirmed optical repair: { field, page, read, taken, source }', [Fc.status, Fc.reading, Fc.opticalRepairs, 'ocrPagesUsed' in Fc],
    ['verified', 'optical alternatives', [{ field:'p1 r2 amount', page:1, read:'206.00', taken:'200.00', source:'vision' }], false]);
  var M=m1.map(function(p){ return { hasText:true, lines:p.lines.filter(function(l){ return !/Ending Balance/.test(l.text); }) }; });
  var Fr=lgLedgerExport([build('ref.pdf', { type:'pdf', ocrPages:alt(M, 0, '-425.00', '-429.00') })], RAW).files[0];
  eq('E43c a refused alternative: no opticalRepairs', [Fr.status, 'opticalRepairs' in Fr], ['breaks', false]);
  // hybrid + optical: text p2 and OCR p1 misread; the splice (text p1 + OCR p2) still breaks on OCR p2, whose Vision candidate fixes it
  function swap(pages, pi, from, to, ocr){ return pages.map(function(pg, i){ return { hasText:true, ocr:ocr||undefined, lines:pg.lines.map(function(l){
      if(i!==pi) return l; var it=l.items.map(function(x){ return x.s===from ? { s:to, x:x.x, w:x.w } : x; });
      return { text:it.map(function(x){ return x.s; }).join(' '), y:l.y, items:it }; }) }; }); }
  var Fh=lgLedgerExport([build('hyb-opt.pdf', { type:'pdf', pages:swap(chase, 1, '25.00', '26.00'), ocrPages:alt(swap(chase, 0, '100.00', '106.00', true), 1, '25.00', '27.00', 0) })], RAW).files[0];
  eq('E43c hybrid + optical keeps reading, opticalRepairs and ocrPagesUsed', [Fh.status, Fh.reading, (Fh.opticalRepairs||[]).map(function(o){ return [o.page, o.read, o.taken]; }), Fh.ocrPagesUsed],
    ['verified', 'optical alternatives', [[2, '27.00', '25.00']], [2]]);

  // E43d reading and ocrPagesUsed
  var tx=chase.map(function(p){ return { hasText:true, lines:p.lines }; }), ht=swap(chase, 1, '25.00', '26.00'), ho=swap(chase, 0, '100.00', '106.00', true);
  var Ft=lgLedgerExport([build('t.pdf', { type:'pdf', pages:tx })], RAW).files[0];
  eq('E43d a verified text layer: reading "text layer", no ocrPagesUsed', [Ft.status, Ft.reading, 'ocrPagesUsed' in Ft], ['verified', 'text layer', false]);
  var Fy=lgLedgerExport([build('h.pdf', { type:'pdf', pages:ht, ocrPages:ho })], RAW).files[0];
  eq('E43d a hybrid splice: reading "hybrid pages" with ocrPagesUsed', [Fy.status, Fy.reading, Fy.ocrPagesUsed], ['verified', 'hybrid pages', [2]]);
  var Fs=lgLedgerExport([build('sus.pdf', { type:'pdf', pages:ht, ocrPages:ho, suspectText:true })], RAW).files[0];
  eq('E43d suspect text: no hybrid reading, no ocrPagesUsed', [Fs.reading!=='hybrid pages', 'ocrPagesUsed' in Fs], [true, false]);
  var Fv=lgLedgerExport([build('t.csv', { type:'csv', parsedLedger:lgFromJsonTransactions({ transactions:[ {date:'2026-01-06',amount:-25,balance:1075}, {date:'2026-01-05',amount:100,balance:1100} ] }) })], RAW).files[0];
  eq('E43d CSV (a ledger already): neither reading nor ocrPagesUsed', keys(Fv), []);

  // E43e backwards compatibility: each file minus the five new keys is byte-for-byte the pre-PR-#29 export
  // (pinned: djb2 of the JSON, taken by running this block on the page before PR #29)
  function strip(F){ var o={}; Object.keys(F).forEach(function(k){ if(NEW.indexOf(k)<0) o[k]=F[k]; }); return o; }
  function h(s){ for(var i=0, x=5381; i<s.length; i++) x=(x*33+s.charCodeAt(i))>>>0; return x.toString(16); }
  eq('E43e old fields unchanged once the new keys are removed', [Fa, Fb, Fc, Fr, Fh, Ft, Fy, Fs, Fv].map(function(F){ return h(JSON.stringify(strip(F))); }), PINS);
})();
// E44 (PR #27): a statement keeps only the days it owns. The same statement loaded twice, or an interim statement inside
// a full one, would otherwise send its rows twice (gross credits doubled downstream). Synthetic data only.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+name+'  '+g); }
  if(typeof derivedKey==='undefined') globalThis.derivedKey=function(){ return '1'; };
  globalThis.fileMarkdownFinal=function(f){ return f.md||''; };   // these records carry their text in md, not as pages
  var RAW={ redact:false, compact:false };
  function R(date, signed){ return { date:date, signed:signed, cents:Math.abs(signed), section:'dep', desc:'CARD SETTLEMENT '+date, page:1, balance:null }; }
  function stmt(name, start, end, rows){ return { name:name, type:'csv', _ledgerKey:derivedKey({})+':0', _ledger:{ fileName:name, cls:'statement', status:'verified', account:'900001234',
    period:{ start:start, end:end }, summary:{ beginning:100000, ending:100000+rows.reduce(function(s,r){ return s+r.signed; },0), sections:{} }, rows:rows, daily:{}, checks:[], provenance:null } }; }
  function pick(x, name){ var F=x.files.filter(function(f){ return f.name===name; })[0]; return [F.rows.length, F.rowsOmitted||null, (F.omittedRows||[]).map(function(g){ return [g.ownedBy, g.rows.length]; })]; }
  var mar=[R('2026-03-02',50000), R('2026-03-16',50000), R('2026-03-30',50000)];
  var x1=lgLedgerExport([stmt('mar.pdf','2026-03-01','2026-03-31',mar), stmt('mar (1).pdf','2026-03-01','2026-03-31',mar)], RAW);
  eq('E44a same statement twice: the first keeps every row, the copy keeps none and names the owner',
    [pick(x1,'mar.pdf'), pick(x1,'mar (1).pdf')],
    [[3, null, []], [0, '3 rows on dates covered by mar.pdf (same transactions; omitted)', [['mar.pdf', 3]]]]);
  var x2=lgLedgerExport([stmt('interim.pdf','2026-03-10','2026-03-20',[R('2026-03-16',50000)]), stmt('mar.pdf','2026-03-01','2026-03-31',mar)], RAW);
  eq('E44b interim inside a full month: the earlier-starting statement owns the shared days, the interim drops them',
    [pick(x2,'mar.pdf'), pick(x2,'interim.pdf')],
    [[3, null, []], [0, '1 rows on dates covered by mar.pdf (same transactions; omitted)', [['mar.pdf', 1]]]]);
  var x3=lgLedgerExport([stmt('feb.pdf','2026-02-01','2026-02-28',[R('2026-02-16',50000)]), stmt('mar.pdf','2026-03-01','2026-03-31',mar)], RAW);
  eq('E44c consecutive statements: both keep every row', [pick(x3,'feb.pdf'), pick(x3,'mar.pdf')], [[1, null, []], [3, null, []]]);
  // computed follows the same owner: March's credits once, matching the exported rows; an unverified interim on owned days withholds nothing
  function marC(list){ var m=(lgComputed(list)[0].months||[]).filter(function(x){ return x.month==='2026-03'; })[0]; return [m.grossInflows, m.depositCount, m.verified]; }
  var bad=stmt('interim.pdf','2026-03-10','2026-03-20',[R('2026-03-16',50000)]); bad._ledger.status='breaks';
  eq('E44d interim inside a full month: computed March gross is not doubled and matches the exported rows',
    [marC([stmt('interim.pdf','2026-03-10','2026-03-20',[R('2026-03-16',50000)]), stmt('mar.pdf','2026-03-01','2026-03-31',mar)]),
     x2.files.reduce(function(s,F){ return s+F.rows.length; },0)], [[150000, 3, true], 3]);
  eq('E44e an unverified interim on days a verified statement owns does not withhold the month',
    marC([bad, stmt('mar.pdf','2026-03-01','2026-03-31',mar)]), [150000, 3, true]);
  // a fee dated the day before a statement's period, that only it lists (MESSY 27), is not a repeat of the earlier statement
  var x5=lgLedgerExport([stmt('feb.pdf','2026-02-01','2026-02-28',[R('2026-02-16',50000)]), stmt('mar.pdf','2026-03-01','2026-03-31',[R('2026-02-28',-3600)].concat(mar))], RAW);
  eq('E44f a row dated before its own period stays with its statement', pick(x5,'mar.pdf'), [4, null, []]);
})();
// E45: a workbook with no transaction table (an underwriting or scrubber workbook) says so, instead of an empty unparsed note.
(function(){
  var md='## Sheet: Summary\n\n| Item | Value |\n| --- | --- |\n| Revenue | 5 |';
  var W3=lgFileLedger({ name:'uw.xlsx', type:'spreadsheet', sheetCount:3, markdown:md, pages:[] }), W1=lgFileLedger({ name:'one.xlsx', type:'spreadsheet', sheetCount:1, markdown:md, pages:[] });
  var got=JSON.stringify([W3.status, W3.note, W1.note]), want=JSON.stringify(['unparsed', 'no transaction table found in 3 sheets', 'no transaction table found in 1 sheet']);
  print((got===want?'PASS ':'FAIL ')+'E45 workbook with no transaction table gets a note  '+got);
})();

// ---- E46: a table whose rows print two dates (posted, effective) is read again, as a whole, by the
// last date column only when that clears the daily balances it broke and nothing that passed breaks.
(function(){
  function twoDate(days){ return { type:'pdf', name:'t.pdf', pages:[{ hasText:true, lines:[
    L([at('Statement Period 07/01/26 - 07/31/26',65)]),
    L([at('Beginning Balance',65),R(560)('1,000.00')]),
    L([at('Deposits and Credits',65),R(560)('300.00')]),
    L([at('Withdrawals and Debits',65),R(560)('150.00')]),
    L([at('Ending Balance',65),R(560)('1,150.00')]),
    L([at('Deposits and Other Credits',65)]),
    L([at('POSTED',65),at('EFFECTIVE',110),at('DESCRIPTION',170),R(450)('AMOUNT')]),
    L([at('07/03',65),at('07/02',110),at('CARD SETTLEMENT',170),R(450)('200.00')]),
    L([at('07/07',65),at('07/06',110),at('CARD SETTLEMENT',170),R(450)('100.00')]),
    L([at('Withdrawals and Other Debits',65)]),
    L([at('POSTED',65),at('EFFECTIVE',110),at('DESCRIPTION',170),R(450)('AMOUNT')]),
    L([at('07/01',65),at('07/01',110),at('ACH PAYMENT',170),R(450)('100.00')]),
    L([at('07/06',65),at('07/03',110),at('TRANSFER OUT',170),R(450)('50.00')]),
    L([at('Daily Balance Summary',65)]),
    L([at('Date',65),at('Balance',200)]) ].concat(days.map(function(d){ return L([at(d[0],65),R(250)(d[1])]); })) }] }; }
  var good=lgBuild(twoDate([['07/01','900.00'],['07/02','1,100.00'],['07/03','1,050.00'],['07/06','1,150.00']]));
  var bad=lgBuild(twoDate([['07/01','900.00'],['07/02','1,111.00'],['07/03','1,050.00'],['07/06','1,150.00']]));
  var dates=function(X){ return X.rows.map(function(r){ return r.date; }).sort().join(','); };
  print((good.status==='verified' && dates(good)==='2026-07-01,2026-07-02,2026-07-03,2026-07-06' && /last date column/.test(good.note||'') ? 'PASS ':'FAIL ')+'E46 two-date table read by the effective date when the daily balances follow it  '+good.status+' '+dates(good));
  print((bad.status==='breaks' && dates(bad)==='2026-07-01,2026-07-03,2026-07-06,2026-07-07' && !/last date column/.test(bad.note||'') ? 'PASS ':'FAIL ')+'E46 kept on the posted date when the last date column still breaks  '+bad.status+' '+dates(bad));
})();

// ---- E47: summary lines that do not match the sections they are named after are taken as groups of
// whole sections only when exactly one grouping matches every line to the cent.
(function(){
  function mk(secs, sum){ var rows=[], d=0; Object.keys(secs).forEach(function(k){ secs[k].forEach(function(c){ d+=c; rows.push({ date:'2026-03-1'+rows.length, cents:c, signed:-c, kind:'debit', section:k, desc:'X', page:1, balance:null }); }); });
    var S={ beginning:100000, ending:100000-d, sections:{} }; Object.keys(sum).forEach(function(k){ S.sections[k]={ total:sum[k] }; });
    return lgFinalize({ cls:'statement', period:{ start:'2026-03-01', end:'2026-03-31' }, rows:rows, daily:{}, summary:S, unclaimed:[] }); }
  var sec=function(X){ return X.checks.filter(function(c){ return c.check==='section total vs summary'; }).map(function(c){ return c.result; }).join(','); };
  var U=mk({ elec:[20000,10000], chk:[10000], wd:[5000] }, { chk:30000, elec:15000 });
  var A=mk({ elec:[20000], chk:[10000], wd:[10000] }, { chk:20000, elec:20000 });
  print((sec(U)==='pass,pass' && U.checks.some(function(c){ return /only grouping/.test(c.detail||''); }) ? 'PASS ':'FAIL ')+'E47 the one grouping of sections that matches every summary line passes  '+sec(U));
  print((/break/.test(sec(A)) && !A.checks.some(function(c){ return /only grouping/.test(c.detail||''); }) ? 'PASS ':'FAIL ')+'E47 two groupings that both match: checked by name, still breaks  '+sec(A));
})();

// FIS / mainframe fixed-width statement (SouthState-style), all synthetic: a 13-digit account in the header and banner,
// "LAST STATEMENT" / "THIS STATEMENT" balances, counts and totals beside the minimum and average balances, spaced-dash
// section banners, DESCRIPTION | DATE | AMOUNT rows with wrapped lines, a three-across check grid with a "6229*09/04" gap
// marker, and a three-across DAILY BALANCE grid. Three months chained, each as one run per line and as positioned items.
(function(){
  // Synthetic FIS/mainframe fixed-width statement: one run per printed line (Courier text layer).
  function pad(s,n){ s=String(s); return s.length>=n?s:s+' '.repeat(n-s.length); }
  function lpad(s,n){ s=String(s); return s.length>=n?s:' '.repeat(n-s.length)+s; }
  function m2(c){ var n=(Math.abs(c)/100).toFixed(2).split('.'); return n[0].replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+n[1]; }
  function fisMonth(y, m, openCents){
    var mm=('0'+m).slice(-2), last=new Date(y,m,0).getDate(), yy=String(y).slice(2), pm=m===1?12:m-1, pmm=('0'+pm).slice(-2), py=m===1?y-1:y, plast=new Date(py,pm,0).getDate();
    var credits=[[2,500000,'REMOTE DEPOSIT CAPTURE','9:57'],[9,1250000,'ACH CREDIT EXAMPLE PAYMENTS SETTLEMENT',null],[16,375050,'MOBILE DEPOSIT','10:41'],[23,820000,'WIRE TRANSFER IN EXAMPLE HOLDINGS','REF 000123']];
    var checks=[[6229,4,10175],[6246,2,8428],[6249,15,42000],[6250,17,12500],[6251,20,99900]];
    var debits=[[5,150000,'ACH DEBIT EXAMPLE FUNDING LLC',null],[12,32999,'POS PURCHASE EXAMPLE','Services*866-555-0100'],[25,200000,'ONLINE TRANSFER TO SAVINGS','XXXX1234']];
    var ev={}; function add(d,c){ ev[d]=(ev[d]||0)+c; }
    credits.forEach(function(c){ add(c[0],c[1]); }); checks.forEach(function(c){ add(c[1],-c[2]); }); debits.forEach(function(c){ add(c[0],-c[1]); });
    var bal=openCents, daily=[]; for(var d=1; d<=last; d++) if(ev[d]!=null){ bal+=ev[d]; daily.push([d,bal]); }
    var close=bal, cr=credits.reduce(function(s,c){return s+c[1];},0), db=checks.reduce(function(s,c){return s+c[2];},0)+debits.reduce(function(s,c){return s+c[1];},0);
    var md=function(d){ return mm+'/'+('0'+d).slice(-2); }, rule='='.repeat(78);
    var p1=[ pad('',44)+'ACCOUNT: 8010001740001 '+mm+'/'+last+'/'+y, '', 'EXAMPLE TRADING CO LLC', 'PO BOX 100', 'ANYTOWN SC 29000', '', rule, lpad('SMALL BUS CHECKING ACCOUNT 8010001740001',58), rule,
      pad('LAST STATEMENT '+pmm+'/'+plast+'/'+String(py).slice(2),30)+lpad(m2(openCents),16),
      pad('MINIMUM BALANCE',30)+lpad(m2(openCents-100000),16)+lpad(credits.length+' CREDITS',14)+lpad(m2(cr),16),
      pad('AVG AVAILABLE BALANCE',30)+lpad(m2(openCents),16)+lpad((checks.length+debits.length)+' DEBITS',14)+lpad(m2(db),16),
      pad('AVERAGE BALANCE',30)+lpad(m2(openCents),16)+lpad('THIS STATEMENT '+mm+'/'+last+'/'+yy,24)+lpad(m2(close),16),
      'TOTAL DAYS IN STATEMENT PERIOD '+mm+'/01/'+yy+' THROUGH '+mm+'/'+last+'/'+yy+': '+last, '',
      '- - - - - - - - - - OTHER CREDITS - - - - - - - - - -', pad('DESCRIPTION',48)+pad('DATE',10)+lpad('AMOUNT',14) ];
    credits.slice(0,2).forEach(function(c){ p1.push(pad(c[2],48)+pad(md(c[0]),10)+lpad(m2(c[1]),14)); if(c[3]) p1.push('    '+c[3]); });
    var p2=[ pad('',44)+'ACCOUNT: 8010001740001 '+mm+'/'+last+'/'+y, pad('DESCRIPTION',48)+pad('DATE',10)+lpad('AMOUNT',14) ];
    credits.slice(2).forEach(function(c){ p2.push(pad(c[2],48)+pad(md(c[0]),10)+lpad(m2(c[1]),14)); if(c[3]) p2.push('    '+c[3]); });
    p2.push('', '- - - - - - - - - - - - - CHECKS - - - - - - - - - - - - -', 'CHECK #..DATE......AMOUNT   CHECK #..DATE......AMOUNT   CHECK #..DATE......AMOUNT');
    // gap marker: the first check is glued "NNNN*MM/DD" (a check number missing before it)
    var ck=function(c,i){ return (i===0 ? c[0]+'*'+md(c[1]) : pad(c[0],5)+md(c[1]))+lpad(m2(c[2]),12)+'   '; };
    for(var i=0;i<checks.length;i+=3) p2.push(checks.slice(i,i+3).map(function(c,j){ return ck(c,i+j); }).join('').trimEnd());
    var p3=[ pad('',44)+'ACCOUNT: 8010001740001 '+mm+'/'+last+'/'+y, '- - - - - - - - - - OTHER DEBITS - - - - - - - - - -', pad('DESCRIPTION',48)+pad('DATE',10)+lpad('AMOUNT',14) ];
    debits.forEach(function(c){ p3.push(pad(c[2],48)+pad(md(c[0]),10)+lpad(m2(c[1]),14)); if(c[3]) p3.push('    '+c[3]); });
    p3.push('', '- - - - - - - - - - DAILY BALANCE - - - - - - - - - -', 'DATE...........BALANCE   DATE...........BALANCE   DATE...........BALANCE');
    for(var k=0;k<daily.length;k+=3) p3.push(daily.slice(k,k+3).map(function(x){ return md(x[0])+lpad(m2(x[1]),14)+'   '; }).join('').trimEnd());
    return { pages:[p1,p2,p3], close:close, rows:credits.length+checks.length+debits.length, credits:credits.length, debits:checks.length+debits.length, daily:daily.length };
  }
  // one item per line at x=40, 6pt per character (Courier at 10pt)
  function fisPages(M){ return M.pages.map(function(lines){ return { lines:lines.filter(function(t){ return t.trim(); }).map(function(t){ return { text:t, y:0, items:[{ s:t, x:40, w:t.length*6 }] }; }) }; }); }
  // the same lines split at runs of 2+ spaces into items placed by column (6pt per character)
  function fisPagesSplit(M){ return M.pages.map(function(lines){ return { lines:lines.filter(function(t){ return t.trim(); }).map(function(t){
    var items=[], re=/\S+(?: \S+)*/g, m; while((m=re.exec(t))) items.push({ s:m[0], x:40+m.index*6, w:m[0].length*6 });
    return { text:items.map(function(i){ return i.s; }).join(' '), y:0, items:items }; }) }; }); }
  var open=10000000, res=[];
  [[2026,9],[2026,10],[2026,11]].forEach(function(ym){ var M=fisMonth(ym[0], ym[1], open);
    [fisPages, fisPagesSplit].forEach(function(shape){ var X=fin(lgParseColumnar(shape(M))), rows=X.rows||[], mm=('0'+ym[1]).slice(-2);
      var by=function(re){ return rows.filter(function(r){ return re.test(r.desc||''); })[0]||{}; }, gap=by(/^6229/), wrapC=by(/^REMOTE DEPOSIT/), wrapD=by(/^POS PURCHASE/);
      var bad=[X.status==='verified', rows.length===M.rows, rows.filter(function(r){ return r.signed>0; }).length===M.credits, rows.filter(function(r){ return r.signed<0; }).length===M.debits,
        lgAcct4(X)==='0001', X.period && X.period.start===ym[0]+'-'+mm+'-01', X.summary.beginning===open, X.summary.ending===M.close,
        X.summary.aggregate && X.summary.aggregate.credit.count===M.credits && X.summary.aggregate.debit.count===M.debits,
        Object.keys(X.daily||{}).length===M.daily, (X.checks||[]).some(function(c){ return /daily roll-forward/.test(c.check) && c.result==='pass'; }),
        gap.date===ym[0]+'-'+mm+'-04' && gap.signed===-10175, wrapC.desc==='REMOTE DEPOSIT CAPTURE 9:57' && wrapC.signed>0,
        wrapD.desc==='POS PURCHASE EXAMPLE Services*866-555-0100' && wrapD.signed===-32999,
        rows.every(function(r){ return /^\d{4}-\d\d-\d\d$/.test(r.date) && r.date.slice(5,7)===mm; })].map(function(v,i){ return v ? null : i; }).filter(function(i){ return i!=null; });
      if(bad.length) res.push(ym[1]+'/'+shape.name+' fails '+bad.join(','));
    });
    open=M.close;
  });
  // through lgBuild: the account stops before the date beside it, and a statement that breaks once still beats the
  // undated printout reading of the same lines
  var M9=fisMonth(2026, 9, 10000000), built=function(pages){ return lgBuild({ type:'pdf', name:'fis.pdf', pages:pages.map(function(p){ p.hasText=true; return p; }) }); };
  var brk=fisPagesSplit(M9); brk[0].lines.forEach(function(l){ if(/^REMOTE DEPOSIT/.test(l.text)) l.items.forEach(function(i){ i.s=i.s.replace('5,000.00','5,000.10'); }); });
  [['clean', built(fisPagesSplit(M9)), 'verified'], ['one break', built(brk), 'breaks']].forEach(function(c){ var X=c[1];
    if(!(X.cls==='statement' && X.status===c[2] && lgAcct4(X)==='0001' && X.rows.length===M9.rows && X.rows.every(function(r){ return /^2026-09-\d\d$/.test(r.date); })))
      res.push('lgBuild '+c[0]+' '+JSON.stringify([X.cls, X.status, lgAcct4(X), X.rows.length])); });
  if(lgFindAccount('ACCOUNT: 8010001740001 09/30/2026')!=='8010001740001') res.push('account bleeds into the date');
  print((res.length?'FAIL ':'PASS ')+'E-FIS mainframe statement: 3 chained months verify (balances, counts, check gap marker, wrapped lines, daily grid, last four)'+(res.length?'  '+res.join('; '):''));
})();

// A "Summary of Account(s)" table printed across: account, type, then Beginning | Deposits | Interest Paid* | Withdrawals |
// Fees | Ending. Fees are kept out of Withdrawals there, while the Withdrawals section lists them. All synthetic.
(function(){
  var p=[{ hasText:true, lines:[ L([at('Statement Period 10/01/2026 through 10/31/2026',300)]), L([at('Summary of Account(s)',40)]),
    L([at('Account',40),at('Type',110),at('Beginning Balance',170),at('Deposits',270),at('Interest Paid*',315),at('Withdrawals',400),at('Fees',470),at('Ending Balance',510)]),
    L([at('****1234',40),at('CK',110),at('$1,000.00',180),at('$500.00',270),at('$0.00',335),at('$200.00',405),at('$35.00',465),at('$1,265.00',515)]),
    L([at('Deposits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('10/05',40),at('Deposit',100),A('500.00')]),
    L([at('Withdrawals',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('10/10',40),at('ACH Debit Example Supply',100),A('200.00')]),
    L([at('10/31',40),at('Monthly Service Fee',100),A('20.00')]), L([at('10/31',40),at('Wire Fee',100),A('15.00')]) ]}];
  var X=fin(lgParseColumnar(p)), S=X.summary||{}, ag=S.aggregate||{};
  print((X.status==='verified' && S.beginning===100000 && S.ending===126500 && S.serviceCharge===3500 && S.interestPaid===0 && ag.credit && ag.credit.total===50000 && ag.debit && ag.debit.total===20000
    && X.checks.filter(function(c){ return /^total (credit|debit)s vs summary$/.test(c.check) && c.result==='pass'; }).length===2 ? 'PASS ' : 'FAIL ')
    +'E-HSUM horizontal account summary with fees inside Withdrawals verifies  '+JSON.stringify([X.status, S]));
})();
// An online activity printout (Deposits/Credits | Withdrawals/Debits | Ending Daily Balance): the account as a dotted mask under
// "Account", pending and authorized rows stay pending, repeated Totals lines are no rows. All synthetic.
(function(){
  var cr=R(380), db=R(470), bl=R(560);
  function hdr(){ return L([at('Date',40),at('Description',100),cr('Deposits/Credits'),db('Withdrawals/Debits'),bl('Ending Daily Balance')]); }
  function row(d, desc, k, amt, bal){ var it=[at(d,40),at(desc,100)]; if(k==='c') it.push(at('$',330),cr(amt)); else it.push(at('$',420),db(amt)); if(bal) it.push(at('$',510),bl(bal)); return L(it); }
  var X=lgBuild({ type:'pdf', name:'activity.pdf', pages:[{ hasText:true, lines:[ L([at('Account',40)]), L([at('Revenue',40)]), L([at('...4321',40)]),
    L([at('Current posted balance $ 5,000.00',40)]), L([at('Pending Transactions',40)]), L([at('Received for Processing',40)]), hdr(),
    row('10/22/26','MOBILE DEPOSIT EXAMPLE','c','300.00'), L([at('Authorized Transactions',40)]), row('10/21/26','POS PURCHASE EXAMPLE STORE','d','45.00'),
    L([at('Totals $300.00 $45.00',40)]), L([at('Posted Transactions',40)]), hdr(),
    row('10/20/26','ACH CREDIT EXAMPLE PAYMENTS','c','1,000.00','5,000.00'), row('10/19/26','ACH DEBIT EXAMPLE SUPPLY','d','250.00','4,000.00'),
    row('10/18/26','WIRE IN EXAMPLE HOLDINGS','c','2,000.00','4,250.00'), row('10/17/26','ONLINE TRANSFER EXAMPLE','d','500.00','2,250.00'),
    L([at('Totals $3,300.00 $795.00',40)]) ]}] });
  var pend=X.rows.filter(function(r){ return r.date==='PENDING' && r.section==='pending'; }), posted=X.rows.filter(function(r){ return r.date!=='PENDING'; });
  print((X.cls==='printout' && X.status==='verified' && lgAcct4(X)==='4321' && pend.length===2 && posted.length===4 && posted.every(function(r){ return /^2026-10-\d\d$/.test(r.date); })
    && lgFindAccount('Account\n...4321')==='****4321' ? 'PASS ' : 'FAIL ')+'E-WFPR online printout: dotted account mask, pending and authorized kept pending, posted verified  '+JSON.stringify([X.cls, X.status, lgAcct4(X), pend.length, posted.length]));
})();
// An item dated after the last printed day-end is in it only when no business day comes between
(function(){
  function X(item, last){ return fin(lgParseColumnar([{ hasText:true, lines:[ L([at('Statement Period 10/01/2026 through 10/31/2026',300)]),
    L([at('Beginning Balance',40),A('1,000.00')]), L([at('Ending Balance',40),A('1,400.00')]),
    L([at('Deposits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('10/05/2026',40),at('Deposit',100),A('500.00')]),
    L([at('Withdrawals',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at(item,40),at('MCA PAYMENT',100),A('100.00')]),
    L([at('Daily Balance',40)]), L([at('Date',40),at('Balance',140)]), L([at('10/05/2026',40),at('1,500.00',140)]), L([at(last,40),at('1,400.00',140)]) ]}])); }
  function day(x){ return x.checks.filter(function(k){ return /^daily roll-forward/.test(k.check); }).map(function(k){ return k.result; }).join(); }
  // 10/30/2026 is a Friday; 10/12/2026 is a bank holiday (a Monday)
  [['10/31/2026','10/30/2026','pass'],['10/12/2026','10/09/2026','pass'],['10/20/2026','10/13/2026','break'],['10/13/2026','10/09/2026','break'],['10/26/2026','10/23/2026','break']].forEach(function(c){
    var x=X(c[0], c[1]), got=day(x);
    print((got===c[2] && (x.status==='verified')===(c[2]==='pass') ? 'PASS ' : 'FAIL ')+'E-LASTDAY item '+c[0]+', last day-end '+c[1]+': '+c[2]+'  '+JSON.stringify([x.status, got])); });
})();
// A check image's caption after the daily balances ("No Check Image Available", "#0 10/20/2026 $1,234.56") is no day-end
// balance. All synthetic.
(function(){
  var X=fin(lgParseColumnar([{ hasText:true, lines:[ L([at('Statement Period 10/01/2026 through 10/31/2026',300)]),
    L([at('Beginning Balance',40),A('1,000.00')]), L([at('Ending Balance',40),A('1,300.00')]),
    L([at('Deposits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('10/20/2026',40),at('Deposit',100),A('300.00')]),
    L([at('Daily Balance',40)]), L([at('Date',40),at('Balance',140)]), L([at('10/20/2026',40),at('1,300.00',140)]) ]},
   { hasText:true, lines:[ L([at('No Check Image Available',40)]), L([at('#0',40),at('10/20/2026',100),at('$1,234.56',200)]) ]}]));
  var d=(X.daily||{})['2026-10-20'];
  print((X.status==='verified' && d && d.cents===130000 && lgDatePairs([{ s:'#0' }, { s:'10/20/2026' }, { s:'$1,234.56' }]).length===0 ? 'PASS ' : 'FAIL ')
    +'E-CKIMG a check-image caption does not overwrite the day-end balance  '+JSON.stringify([X.status, d && d.cents]));
})();
// A summary that prints its fee as "Service Fee", with a "Service Charges and Itemized Fees" box under it that
// breaks the fee down again: the box is no rows, and the fee row the debits list ties to the summary. All synthetic.
(function(){
  var X=lgBuild({ type:'pdf', name:'wstar.pdf', pages:[{ hasText:true, lines:[ L([at('Statement Period 11/01/2026 through 11/30/2026',300)]),
    L([at('Beginning Balance 1,000.00',40)]), L([at('1 Deposits/Credits 500.00',40)]), L([at('1 Checks/Debits 200.00',40)]), L([at('Service Fee 24.00',40)]),
    L([at('Ending Balance 1,276.00',40)]),
    L([at('Service Charges and Itemized Fees',40)]), L([at('11/30',40),at('Monthly Maintenance',100),A('20.00')]), L([at('11/30',40),at('Paper Statement',100),A('4.00')]),
    L([at('Deposits/Credits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('11/05',40),at('Deposit Example',100),A('500.00')]),
    L([at('Checks/Debits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('11/10',40),at('ACH Debit Example Supply',100),A('200.00')]),
    L([at('11/30',40),at('Service Fee',100),A('24.00-SC')]) ]}] });
  var cr=X.rows.filter(function(r){ return r.kind==='credit'; }), db=X.rows.filter(function(r){ return r.kind==='debit'; });
  print((X.status==='verified' && cr.length===1 && db.length===2 && (X.summary||{}).serviceCharge===2400 ? 'PASS ' : 'FAIL ')
    +'E-WSTAR "Service Fee" summary ties the fee row; the itemized fee box is no rows  '+JSON.stringify([X.cls, X.status, cr.length, db.length, (X.summary||{}).serviceCharge]));
})();
// A statement dated by "Statement Date - " and "Beginning/Ending Balance on MM/DD/YY", overdrawn at the start "($1,000.00)", a
// masked account after "Checking - ", two fee rows that make up the summary's "Service Charge", and "Average Ledger". All synthetic.
(function(){
  function pages(beg, end, avgLab){ return [{ hasText:true, lines:[ L([at('Statement Date - 11/30/2026',300)]), L([at('SMALL BUSINESS Checking - XXXXXX1234',40)]),
    L([at('Beginning Balance on 11/02/26 '+beg,40)]), L([at('1 Deposits/Credits 3,654.15',40)]), L([at('2 Checks/Debits 150.00',40)]),
    L([at('Service Charge $4.15',40)]), L([at(end,40)]), L([at(avgLab,40)]),
    L([at('Deposits/Credits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('11/05',40),at('Deposit Example',100),A('3,654.15')]),
    L([at('Checks/Debits',40)]), L([at('Date',40),at('Description',100),A('Amount')]), L([at('11/10',40),at('Check 101',100),A('100.00')]),
    L([at('11/12',40),at('Check 102',100),A('50.00')]), L([at('11/30',40),at('Maintenance Fee',100),A('(3.00)')]), L([at('11/30',40),at('Interest on Overdrafts',100),A('(1.15)')]) ]}]; }
  var res=[], f={ type:'pdf', name:'fub.pdf', pages:pages('($1,000.00)','Ending Balance on 11/30/26 $2,500.00','Average Ledger $1,234.56') }, X=lgBuild(f), P=lgPrintedExtras(f)||{};
  if(!(X.status==='verified' && lgAcct4(X)==='1234' && X.period && X.period.start && X.rows.every(function(r){ return !/^YYYY-/.test(r.date); }) && (X.summary||{}).beginning===-100000 && P.avgBalance===123456))
    res.push(JSON.stringify([X.cls, X.status, lgAcct4(X), X.period, (X.summary||{}).beginning, P.avgBalance]));
  var f2={ type:'pdf', name:'fub2.pdf', pages:pages('$ 1,000.00','Resulting Balance $ 500.00-','Avg Ledger Balance $ 500.00-') }, X2=lgBuild(f2), P2=lgPrintedExtras(f2)||{};
  if(!((X2.summary||{}).ending===-50000 && P2.avgBalance===-50000)) res.push('resulting '+JSON.stringify([(X2.summary||{}).ending, P2.avgBalance]));
  print((res.length?'FAIL ':'PASS ')+'E-FUB statement date, dated and overdrawn balances, masked account, two fee rows make the service charge, average ledger'+(res.length?'  '+res.join('; '):''));
})();
// Account number beside a card number: "Account Number" glued to the word before it, the card's mask never taken,
// a bare mask below a card line still found, a dotted mask after "Checking". All synthetic.
(function(){
  var res=[], c=[
    ['a', 'Example Bank AssociationAccount Number 1-234-5678-0834\nCard Number: xxxx-xxxx-xxxx-6426', '0834'],
    ['b', 'Gold Business Checking …0834', '0834'], ['b2', 'Gold Business Checking ...0834', '0834'],
    ['c', 'Card Number: xxxx-xxxx-xxxx-6426\nStatement summary\nXXXXXX0834', '0834'],
    ['card only', 'Card Number: xxxx-xxxx-xxxx-6426', null], ['subaccount', 'SUBACCOUNT NUMBER 5555', null]];
  c.forEach(function(x){ var a=lgFindAccount(x[1]); if((a?a.slice(-4):null)!==x[2]) res.push(x[0]+' '+JSON.stringify(a)); });
  if(lgFindAccount('Gold Business Checking …0834')!=='****0834') res.push('dotted mask kept masked');
  print((res.length?'FAIL ':'PASS ')+'E-USB-ACCT account number over card number, glued label, dotted mask'+(res.length?'  '+res.join('; '):''));
})();
// "Statement Ending 11/30/2026" dates the month; yearless "Dec 07" printout rows take their year from a printed
// date, and stay undated with none (no "YYYY-" period). All synthetic.
(function(){
  var res=[], P=lgFindPeriod('Statement Ending 11/30/2026');
  if(!P || P.start!=='2026-11-01' || P.end!=='2026-11-30') res.push('period '+JSON.stringify(P));
  function pr(head){ return [{ lines:(head?[L([at(head,50)])]:[]).concat([
    L([at('Date',50),at('Description',120),at('Amount',380),at('Type',450),at('Balance',520)]),
    L([at('Dec 07',50),at('Card purchase Example',120),at('-25.00',380),at('Debit',450),at('$1,175.00',520)]),
    L([at('Nov 30',50),at('Deposit Example',120),at('200.00',380),at('Deposit',450),at('$1,200.00',520)]) ]) }]; }
  var A=lgParsePrintout(pr('Statement Ending 12/31/2026')), ds=A.rows.map(function(r){ return r.date; });
  if(ds.join()!=='2026-12-07,2026-11-30') res.push('anchored '+JSON.stringify(ds));
  var N=lgParsePrintout(pr(null));
  if(N.period!==null || N.rows.some(function(r){ return /YYYY/.test(r.date||''); })) res.push('no anchor '+JSON.stringify([N.period, N.rows.map(function(r){ return r.date; })]));
  print((res.length?'FAIL ':'PASS ')+'E-FLG-MTD Statement Ending period; yearless printout dates anchored, undated without a year'+(res.length?'  '+res.join('; '):''));
})();
// Re-imported export: forged status/checks never outrank rows that are present; an all-omitted file keeps its carry. All synthetic.
(function(){
  var res=[], forged=[{ check:'forged', result:'pass' }];
  var x={ name:'s', 'class':'statement', columns:'date|section|amount|balance|page|description', rowsOmitted:1, status:'verified', checks:forged,
    summary:{ beginning:1000, ending:1100, sections:{ dep:{ label:'Deposits', count:1, total:100 } } }, rows:['2026-01-05|dep|250.00||1|SYNTHETIC DEPOSIT'] };
  var B=lgBuild({ parsedLedger:lgFromLedgerExportFile(x) });
  if(B.status!=='breaks' || B.carriedOmission || B.checks.some(function(c){ return c.check==='forged'; })) res.push('rows present '+JSON.stringify([B.status, B.carriedOmission]));
  var y={ name:'p', 'class':'printout', columns:'date|section|amount|balance|page|description', rowsOmitted:5, status:'verified', checks:forged, rows:[] };
  var C=lgBuild({ parsedLedger:lgFromLedgerExportFile(y) });
  if(C.carriedOmission!==5 || C.note!=='checks carried from the export (5)' || C.status!=='verified') res.push('all omitted '+JSON.stringify([C.carriedOmission, C.note, C.status]));
  var z=JSON.parse(JSON.stringify(y)); z.status='hacked'; z.checks=[{ nope:1 }];
  if(lgFromLedgerExportFile(z).carry) res.push('invalid status/checks carried');
  print((res.length?'FAIL ':'PASS ')+'E-CARRY re-import carry only for an all-omitted file, with a valid status and checks'+(res.length?'  '+res.join('; '):''));
})();
// Adversarial inputs finish fast (< 100 ms each) and ordinary ones read as before. All synthetic.
(function(){
  var res=[];
  function fast(name, fn){ var t0=Date.now(), v; try{ v=fn(); }catch(e){ res.push(name+' threw '+e.message); return; } var ms=Date.now()-t0; if(ms>=100) res.push(name+' '+ms+'ms'); return v; }
  var rows=[]; for(var i=0;i<10000;i++) rows.push({ date:'2026-01-05', signed:100, balance:7, page:1 });
  var ch=fast('balance chain, one day no order explains', function(){ return lgBalanceChain(rows, 0, false); });
  if(ch && ch.tested!==10000) res.push('chain tested '+ch.tested);
  var big=[], bal=0; for(var i=0;i<600;i++){ bal+=i+1; big.push({ date:'2026-01-06', signed:i+1, balance:bal, page:1 }); } big.push(big.splice(598,1)[0]);
  if(lgBalanceChain(big, 0, false).breaks.length!==2) res.push('600-row day not tested as listed');
  var ok=lgBalanceChain([{ date:'2026-01-05', signed:50, balance:150 }, { date:'2026-01-05', signed:100, balance:100 }], 0, false);
  if(ok.breaks.length) res.push('same-day reorder lost');
  fast('lgSectionOf framed run', function(){ return lgSectionOf('---'+' a'.repeat(20000)+' x'); });
  if(lgSectionOf('_..... MISC DEBITS ------')==null) res.push('framed heading lost');
  fast('html tables: opens without closes', function(){ return lgHtmlTablesToPipes('<table'.repeat(20000)); });
  fast('html tables: rows and cells without closes', function(){ return lgHtmlTablesToPipes('<table>'+'<tr><td>1 <'.repeat(20000)+'</table>'); });
  var h=lgHtmlTablesToPipes('x<table><thead><tr><th>Date</th><th>Amt</th></tr></thead><tr><td>01/05</td><td><b>A|B</b></td></tr></table>y');
  if(h!=='x\n| Date | Amt |\n| 01/05 | A/B |\ny') res.push('html tables '+JSON.stringify(h));
  fast('isMdSep long', function(){ return isMdSep(' '.repeat(50000)+'|x'); });
  if(!isMdSep('|---|:---:|') || !isMdSep(' --- | --- ') || isMdSep('| a |') || isMdSep('|-|')) res.push('isMdSep');
  if(lgOfxDate('00009999')!==null || lgOfxDate('20260230')!==null || lgOfxDate('20260105120000[-5:EST]')!=='2026-01-05') res.push('lgOfxDate');
  var span=fast('lgDays multi-century', function(){ return lgDays('0100-01-01','2026-01-01'); });
  if(span && (span.length!==3661 || span[span.length-1]!=='2026-01-01')) res.push('lgDays span '+span.length);
  if(lgDays('0000-99-99','2026-01-01').length || lgDays('2026-01-30','2026-02-02').join()!=='2026-01-30,2026-01-31,2026-02-01,2026-02-02') res.push('lgDays bounds');
  fast('lgPrintedExtras long line', function(){ return lgPrintedExtras({ pages:[{ hasText:true, lines:[{ text:'Total NSF'+' x'.repeat(50000) }] }] }); });
  var P=lgPrintedExtras({ pages:[{ hasText:true, lines:[{ text:'Total Overdraft Fees $35.00 $70.00' }] }] });
  if(!P || P.feePeriod!==3500) res.push('fee line '+JSON.stringify(P));
  print((res.length?'FAIL ':'PASS ')+'E-BOUNDS adversarial inputs < 100 ms; tables, separators, dates and fees read as before'+(res.length?'  '+res.join('; '):''));
})();
// A Glacier-family layout (Wheatland): summary counts in parentheses, a separate Service Charge and Interest Paid, a page-1
// "Service Charge Breakdown" above "Credit Transactions", "Debit Transactions" listing electronic checks as "CHECK <number>",
// a two-across "SUMMARY BY CHECK NUMBER" that lists those checks again with the paper ones, three-across "Daily Balance",
// then pages of check and deposit-slip images captioned under a spaced "Date Check No Amount" header. The text layer runs
// adjacent cells together ("$100.0010/15", "AmountDate") while the items stay apart. All synthetic.
(function(){
  var G=function(text, items){ return { text:text, y:0, items:items }; };   // a line whose text runs cells together
  var r=function(d, desc, amt){ return L([at(d,36),at(desc,63),at(amt,576-amt.length*5)]); };
  var hdr=function(){ return L([at('Date',36),at('Description',63),at('Amount',542)]); };
  var cell=function(c, x){ var out=[at(c[0],x)]; if(c[1]) out.push(at(c[1],x+98)); if(c[2]) out.push(at('*',x+123)); out.push(at(c[3],x+252-c[3].length*5)); return out; };
  // a blank check number leaves the amount against the next column's date: "10/25 $40.0010/22 2002003 * $75.00"
  var two=function(a, b){ var t=function(c){ return c[0]+(c[1]?' '+c[1]:'')+(c[2]?' *':'')+' '+c[3]; }; return G(t(a)+(b ? (a[1]?' ':'')+t(b) : ''), cell(a,36).concat(b?cell(b,324):[])); };
  var regHdr=function(){ return G('Date Check No AmountDate Check No Amount', [at('Date',36),at('Check No',119),at('Amount',254),at('Date',324),at('Check No',407),at('Amount',542)]); };
  // o: { sc: service charge row and summary line, intr: interest paid, scSum: summary service charge figure, regAfter: a headed
  // "Checks Paid" register after the daily balances (one more check), images: check-image pages, scWire: a second "Service
  // Charge" debit of $3.00 that Checks/Debits counts, so the rows named "Service Charge" no longer add up to the summary's line }
  function wheat(o){
    o=o||{};
    var sc=o.sc!==false, intr=o.intr||0, scAmt=sc?1200:0, chk=[  // [date, number, out of sequence, amount]
      ['10/08','2002001',true,'$250.00'], ['10/15','2002002',false,'$100.00'], ['10/15','2002002',false,'$100.00'],
      ['10/20','1001',false,'$300.00'], ['10/22','2002003',true,'$75.00'], ['10/25','',false,'$40.00'] ];
    var cr=[['10/05','Deposit Example Customer','$2,000.00'], ['10/12','Mobile Deposit Example','$1,000.00']];
    if(intr) cr.push(['10/31','Interest Paid','$'+(intr/100).toFixed(2)]);
    var crTot=300000+intr, dbTot=142500+(o.regAfter?1000:0)+(o.scWire?1500:0), end=100000+crTot-dbTot-(o.scWire?0:scAmt), $=function(c){ return '$'+(c/100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','); };
    var p1=[ L([at('Statement Dates 10/01/26 to 10/31/26 (31 Days)',36)]), L([at('Primary Account - 0099',36)]),
      L([at('Beginning Balance',50),at('$1,000.00',239),at('Minimum Balance',320),at('$900.00',518)]),
      L([at('Deposits/Credits ('+cr.length+')',50),at($(crTot),244),at('Average Balance',319),at('$2,500.00',518)]),
      L([at('Checks/Debits ('+(o.regAfter?9:o.scWire?10:8)+')',49),at($(dbTot),244)]),
      L([at('Service Charge',49),at($(scAmt),264)]), L([at('Interest Paid',49),at($(intr),269)]), L([at('Ending Balance',49),at($(end),234)]) ];
    if(sc) p1.push(L([at('Service Charge Breakdown',36)]), hdr(), r('10/31','Monthly Maintenance Fee $12','$12.00'));
    p1.push(L([at('Credit Transactions',63)]), hdr()); cr.forEach(function(c){ p1.push(r(c[0],c[1],c[2])); });
    var p2=[ L([at('Debit Transactions',63)]), hdr(), r('10/06','ACH Debit Example Supply Co','-$500.00'),
      L([at('10/08',36),at('CHECK',63),at('2002001 Example Payee One',117),at('-$250.00',544)]),
      L([at('10/15',36),at('CHECK',63),at('2002002 Example Payee Two',117),at('-$100.00',544)]) ];
    if(sc) p2.push(r('10/31','Service Charge','-$12.00'));
    if(o.scWire) p2.push(r('10/31','Service Charge','-$3.00'));
    p2.push(L([at('SUMMARY BY CHECK NUMBER',36)]), regHdr(), two(chk[0],chk[1]), two(chk[2],chk[3]), two(chk[5],chk[4]),
      G('* Indicates a skip in check numbers', [at('* Indicates a skip in check numbers',324)]));
    var p3=[ regHdr(), two(['10/27','1002',true,'$60.00']) ];   // the list runs onto the next page with no heading
    var dly=[['10/05',300000],['10/06',250000],['10/08',225000],['10/12',325000],['10/15',305000],['10/20',275000],['10/22',267500],['10/25',263500],['10/27',257500]];
    if(sc || intr) dly.push(['10/31',end]);
    p3.push(L([at('Daily Balance',36)]), G('Date AmountDate AmountDate Amount', [at('Date',36),at('Amount',158),at('Date',228),at('Amount',350),at('Date',420),at('Amount',542)]));
    for(var i=0;i<dly.length;i+=3) p3.push(G(dly.slice(i,i+3).map(function(d){ return d[0]+' '+$(d[1]); }).join(''), [].concat.apply([], dly.slice(i,i+3).map(function(d, j){ return [at(d[0],36+192*j),at($(d[1]),192+192*j-$(d[1]).length*5)]; }))));
    if(o.regAfter) p3.push(L([at('Checks Paid',36)]), L([at('Date',36),at('Check No',119),at('Amount',254)]), L([at('10/28',36),at('1003',134),at('$10.00',258)]));
    var pages=[{ hasText:true, lines:p1 }, { hasText:true, lines:p2 }, { hasText:true, lines:p3 }];
    if(o.images!==false){
      var ih=function(){ return L([at('Date',81),at('Check No',148),at('Amount',219),at('Date',346),at('Check No',412),at('Amount',484)]); };
      // two deposit slips side by side read like two day-end balances
      pages.push({ hasText:true, lines:[ ih(), L([at('10/05/26',81),at('$2,000.00',209),at('10/12/26',346),at('$1,000.00',474)]),
        ih(), L([at('10/20/26',81),at('1001',148),at('$300.00',219),at('10/27/26',346),at('1002',412),at('$60.00',485)]) ]});
    }
    return lgBuild({ type:'pdf', name:'wheat.pdf', pages:pages });
  }
  var show=function(X){ return JSON.stringify([X.status, X.rows.length, (X.checks||[]).filter(function(c){ return c.result!=='pass'; }).map(function(c){ return c.check+': '+c.detail; })]); };
  var n=function(X, f){ return X.rows.filter(f).length; }, sec=function(k){ return function(r){ return r.section===k; }; };
  var X=wheat();
  print((X.status==='verified' && n(X, function(r){ return r.kind==='credit'; })===2 && !X.rows.some(function(r){ return r.mixed; }) ? 'PASS ' : 'FAIL ')
    +'E-WHEAT1 "Credit Transactions" under a page-1 "Service Charge Breakdown" are credits, not a combined table  '+show(X));
  print((X.status==='verified' && n(X, sec('chk'))===5 && n(X, sec('wd'))===3 ? 'PASS ' : 'FAIL ')
    +'E-WHEAT2 "SUMMARY BY CHECK NUMBER" two across: "*", a blank number, glued cells and a headless continuation page  '+show(X));
  var d=X.daily||{};
  print((X.status==='verified' && X.rows.length===11 && d['2026-10-05'] && d['2026-10-05'].cents===300000 && d['2026-10-12'].cents===325000 ? 'PASS ' : 'FAIL ')
    +'E-WHEAT3 image captions after the daily balances are no rows and no day-end balances  '+show(X));
  var c15=X.rows.filter(function(r){ return r.section==='chk' && r.cents===10000; }).length, nums=X.rows.filter(sec('chk')).map(function(r){ return (String(r.desc).match(/\d+/)||[''])[0]; }).sort().join();
  print((X.status==='verified' && c15===1 && nums===',1001,1002,2002002,2002003' ? 'PASS ' : 'FAIL ')
    +'E-WHEAT4 a check listed under debits and in the summary counts once, one for one; paper and summary-only checks stay  '+show(X)+' '+nums);
  var S=X.summary||{}, N=wheat({ sc:false }), V=wheat({ scWire:true }), fee=X.rows.filter(sec('fee'));
  print((X.status==='verified' && fee.length===1 && fee[0].cents===1200 && S.serviceCharge===1200 && S.sections.dep && S.sections.dep.count===2 && S.sections.wd && S.sections.wd.count===8
    && N.status==='verified' && !N.rows.some(sec('fee')) && N.summary.serviceCharge==null && V.status==='verified' && !V.rows.some(sec('fee')) ? 'PASS ' : 'FAIL ')
    +'E-WHEAT5 the "Service Charge" row ties the summary\'s own line; "(n)" counts read; a month with none, or with rows that do not add up to it, stays as debits  '+show(X)+' '+show(N)+' '+show(V));
  var H=wheat({ regAfter:true, sc:false, images:false });
  print((H.status==='verified' && H.rows.some(function(r){ return r.section==='chk' && r.cents===1000; }) ? 'PASS ' : 'FAIL ')
    +'E-WHEAT6 a headed "Checks Paid" register after the daily balances still reads as checks  '+show(H));
  var I=wheat({ intr:125 });
  print((I.status==='verified' && n(I, function(r){ return r.kind==='credit'; })===3 && I.summary.interestPaid===125 ? 'PASS ' : 'FAIL ')
    +'E-WHEAT7 interest paid on this layout rolls forward  '+show(I));
})();
