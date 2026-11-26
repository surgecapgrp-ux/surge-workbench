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
