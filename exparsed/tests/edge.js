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
