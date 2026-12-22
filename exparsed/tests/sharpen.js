// ---- the larger second reading of a scan (lgSharpen, macOcrRead), and the repairs that go with it.
// Every name, number and amount is invented.
(function(){
function t(name, cond, got){ print((cond?'PASS ':'FAIL ')+'sharpen: '+name+(cond?'':'   got '+JSON.stringify(got))); }
var MD={ hf:false, hyph:false, head:false, page:false };
// a page as the server sends it, 144 px to the inch; a row is [text, x, right-aligned?] per item
function vis(rows){ var ls=[]; rows.forEach(function(r, k){ if(!r) return; r.forEach(function(c){ var w=c[0].length*10; ls.push({ t:c[0], x:c[2]?c[1]-w:c[1], y:100+k*30, w:w, h:18 }); }); }); return { w:1224, h:1584, pxPerPt:2, heightPt:792, lines:ls }; }
function page(rows){ var v=vis(rows); return visionToPage(v, 2, 792); }
function m(d, s, a){ return [[d,100],[s,220],[a,1000,true]]; }
// two pages: the withdrawals run over the page break. a: the figures as read
function stmt(a, end){ return [
  [[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]],
   [['Beginning Balance',100],['1,000.00',1000,true]], [['Total Deposits',100],['500.00',1000,true]], [['Total Withdrawals',100],['300.00',1000,true]], [['Ending Balance',100],[end||'1,200.00',1000,true]],
   [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit',a[0]),
   [['WITHDRAWALS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/07','Rent',a[1])],
  [[['WITHDRAWALS (continued)',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/09','Supplies',a[2]), a[3]?m('01/12','Fuel',a[3]):null] ]; }
var GOOD=['500.00','150.00','100.00','50.00'];
function P(a, end){ return stmt(a, end).map(page); }
var F={ name:'scan.pdf', type:'pdf', pages:[{ hasText:false, lines:[] },{ hasText:false, lines:[] }] };
function st(pages){ return lgReadLedgers(F, pages, MD).map(function(x){ return x.L.status; }).join(); }
function sharp(base, larger, over){ return lgSharpen(F, base, larger, MD, function(){ return Promise.resolve(); }, over||function(){ return false; }); }
t('the statement read right verifies; one figure misread does not', st(P(GOOD))==='verified' && st(P(['500.00','150.00','180.00','50.00']))==='breaks', [st(P(GOOD)), st(P(['500.00','150.00','180.00','50.00']))]);
var bad=P(['500.00','150.00','180.00','50.00']);
t('only the lines that differ are candidates', (function(){ var c=lgLargerLines(bad, [P(GOOD)]); return c.length===1 && c[0].page===1 && /100\.00/.test(c[0].line.text) && c[0].line.larger; })(), lgLargerLines(bad, [P(GOOD)]).map(function(c){ return c.line.text; }));
function later(name, p, check){ p.then(function(r){ var c=check(r); t(name, c===true, c); }, function(e){ t(name, false, 'threw '+e); }); }
later('a misread figure after the page break is taken from the larger reading', sharp(bad, [P(GOOD)]), function(r){ return !!r && st(r)==='verified' && r[1].lines.filter(function(l){ return l.larger; }).length===1 && !r[0].lines.some(function(l){ return l.larger; }); });
later('a line the first reading lost is put back', sharp(P(['500.00','150.00','100.00',null]), [P(GOOD)]), function(r){ return !!r && st(r)==='verified'; });
later('two damaged lines on two pages, one good in each size', sharp(P(['500.00','750.00','180.00','50.00']), [P(['500.00','150.00','160.00','50.00']), P(['500.00','450.00','100.00','50.00'])]), function(r){ return !!r && st(r)==='verified'; });
later('a larger reading that does not add up either changes nothing', sharp(bad, [P(['500.00','150.00','170.00','50.00'])]), function(r){ return r===null; });
later('two different lines that would each make it add up: neither is taken', sharp(P(['500.00','160.00','110.00','50.00'],'1,200.00').map(function(p){ return p; }), [P(['500.00','140.00','110.00','50.00']), P(['500.00','160.00','90.00','50.00'])]), function(r){ return r===null; });
// two withdrawals of one day and one amount, one of them misread: the totals cannot say which
function pair(a, b, dep){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]],
  [['Beginning Balance',100],['1,000.00',1000,true]], [['Total Deposits',100],['500.00',1000,true]], [['Total Withdrawals',100],['250.00',1000,true]], [['Ending Balance',100],['1,250.00',1000,true]],
  [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit',dep||'500.00'),
  [['WITHDRAWALS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/07','Rent',a), m('01/07','Advance payment',b)])]; }
t('(either correction alone would verify)', st(pair('150.00','150.00'))==='breaks' && st(pair('100.00','150.00'))==='verified' && st(pair('150.00','100.00'))==='verified');
later('the same new figure for two rows of one day: neither is taken', sharp(pair('150.00','150.00'), [pair('100.00','150.00'), pair('150.00','100.00')]), function(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); });
later('nor when another misread line is settled after them', sharp(pair('150.00','150.00','480.00'), [pair('100.00','150.00','480.00'), pair('150.00','100.00','480.00'), pair('150.00','150.00','500.00')]), function(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); });
later('one correction, read the same in both sizes, is taken', sharp(pair('150.00','150.00'), [pair('150.00','100.00'), pair('150.00','100.00')]), function(r){ return !!r && st(r)==='verified'; });
later('a correction both sizes read, and another only one of them read: neither is taken', sharp(pair('150.00','150.00'), [pair('100.00','150.00'), pair('100.00','150.00'), pair('150.00','100.00')]), function(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); });
// a larger reading that gets the figure right and another date: only a printed daily balance could tell the date
function dayOf(d, a){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]], [['Beginning Balance',100],['1,000.00',1000,true]], [['Total Deposits',100],['500.00',1000,true]], [['Total Withdrawals',100],['100.00',1000,true]], [['Ending Balance',100],['1,400.00',1000,true]],
  [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit','500.00'), [['WITHDRAWALS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m(d,'Rent',a)])]; }
later('a correction that also changes the date it was read with is not taken', sharp(dayOf('01/07','180.00'), [dayOf('01/17','100.00')]), function(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); });
later('with the date unchanged it is', sharp(dayOf('01/07','180.00'), [dayOf('01/07','100.00')]), function(r){ return !!r && st(r)==='verified'; });
// daily balances: only one between the two days tells them apart
function dailyOf(d, name, a, bals){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]], [['Beginning Balance',100],['1,000.00',1000,true]], [['Ending Balance',100],['1,400.00',1000,true]],
  [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit','500.00'), [['WITHDRAWALS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m(d,name,a)].concat(bals.length ? [[['DAILY ENDING BALANCE',100]], [['Date',100],['Amount',1000,true]]] : [], bals.map(function(b){ return [[b[0],100],[b[1],1000,true]]; })))]; }
function lines(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); }
var END=[['01/31','1,400.00']], MID=[['01/05','1,500.00'],['01/10','1,500.00'],['01/31','1,400.00']];
t('(the daily balances are read)', st(dailyOf('01/17','MCA PAYMENT','100.00',MID))==='verified' && st(dailyOf('01/07','MCA PAYMENT','100.00',MID))==='breaks' && st(dailyOf('01/07','MCA PAYMENT','100.00',END))==='verified', [st(dailyOf('01/17','MCA PAYMENT','100.00',MID)), st(dailyOf('01/07','MCA PAYMENT','100.00',MID)), st(dailyOf('01/07','MCA PAYMENT','100.00',END))]);
later('a changed date with only the last day\'s balance: it holds for both days, not taken', sharp(dailyOf('01/07','MCA PAYMENT','180.00',END), [dailyOf('01/17','MCA PAYMENT','100.00',END)]), lines);
later('a changed date with a daily balance between the two days is taken', sharp(dailyOf('01/07','MCA PAYMENT','180.00',MID), [dailyOf('01/17','MCA PAYMENT','100.00',MID)]), function(r){ return !!r && st(r)==='verified'; });
later('not when that balance comes from the larger reading too', sharp(dailyOf('01/07','MCA PAYMENT','180.00',[['01/05','1,500.00'],['01/10','1,320.00'],['01/31','1,400.00']]), [dailyOf('01/17','MCA PAYMENT','100.00',MID)]), lines);
// names: the totals prove a figure, not whose payment it was
function named(b, a){ return dailyOf('01/07', b, a, []); }
later('two larger readings with one figure and two names: neither is taken', sharp(named('ACH','180.00'), [named('ACME FUNDING','100.00'), named('ACME SUPPLY','100.00')]), lines);
later('in the other order too', sharp(named('ACH','180.00'), [named('ACME SUPPLY','100.00'), named('ACME FUNDING','100.00')]), lines);
later('nor one that names another item than the first reading', sharp(named('ACME SUPPLY','180.00'), [named('ACME FUNDING','100.00')]), lines);
[0,1].forEach(function(k){ later('the name the first reading has settles it'+(k?', in the other order':''), sharp(named('ACME SUPPLY','180.00'), k?[named('ACME SUPPLY','100.00'), named('ACME FUNDING','100.00')]:[named('ACME FUNDING','100.00'), named('ACME SUPPLY','100.00')]), function(r){ return !!r && /SUPPLY/.test(lines(r).join()) || lines(r); }); });
later('a letter misread is no other name', sharp(named('ACNE FUNDlNG','180.00'), [named('ACME FUNDING','100.00'), named('ACME FUNOING','100.00')]), function(r){ return !!r && /ACME FUNDING/.test(lines(r).join()) || lines(r); });
later('a name where the first reading had none is taken', sharp(named('ACH DEBIT','180.00'), [named('ACH DEBIT ACME FUNDING','100.00')]), function(r){ return !!r && /ACME FUNDING/.test(lines(r).join()) || lines(r); });
// checks: [number, date, amount]; bals: daily balances
function checks(end, list, bals){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]], [['Beginning Balance',100],['1,000.00',1000,true]], [['Ending Balance',100],[end,1000,true]],
  [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit','500.00'), [['CHECKS PAID',100]], [['Check Number',100],['Date',400],['Amount',1000,true]]].concat(list.map(function(c){ return [[c[0],100],[c[1],400],[c[2],1000,true]]; }))
  .concat(bals ? [[['DAILY ENDING BALANCE',100]], [['Date',100],['Amount',1000,true]]] : [], (bals||[]).map(function(b){ return [[b[0],100],[b[1],1000,true]]; })))]; }
var TWO=checks('1,300.00', [['1001','01/07','180.00'],['1002','01/17','180.00']]), DAYS=[['01/05','1,500.00'],['01/07','1,400.00'],['01/17','1,300.00']];
later('(two checks, both figures corrected, each on its own day)', sharp(TWO, [checks('1,300.00', [['1001','01/07','100.00'],['1002','01/17','100.00']])]), function(r){ return !!r && st(r)==='verified'; });
later('two checks that trade days while their figures are corrected are not taken', sharp(TWO, [checks('1,300.00', [['1001','01/17','100.00'],['1002','01/07','100.00']])]), lines);
later('nor with daily balances, which hold for both', sharp(checks('1,300.00', [['1001','01/07','180.00'],['1002','01/17','180.00']], DAYS), [checks('1,300.00', [['1001','01/17','100.00'],['1002','01/07','100.00']], DAYS)]), lines);
// the number of a check names it as a lender's name does
later('two larger readings with two check numbers: neither is taken', sharp(named('CHECK 101','180.00'), [named('CHECK 102','100.00'), named('CHECK 103','100.00')]), lines);
later('nor one whose number is not the first reading\'s', sharp(named('CHECK 101','180.00'), [named('CHECK 102','100.00')]), lines);
later('two numbers where the first reading had none: neither', sharp(named('CHECK','180.00'), [named('CHECK 102','100.00'), named('CHECK 103','100.00')]), lines);
[0,1].forEach(function(k){ later('the number the first reading has settles it'+(k?', in the other order':''), sharp(named('CHECK 101','180.00'), k?[named('CHECK 101','100.00'), named('CHECK 102','100.00')]:[named('CHECK 102','100.00'), named('CHECK 101','100.00')]), function(r){ return !!r && /CHECK 101/.test(lines(r).join()) || lines(r); }); });
later('a third reading does not settle two that disagree', sharp(named('ACME','180.00'), [named('ACME FUNDING','100.00'), named('ACME SUPPLY','100.00'), named('ACME FUNDING','100.00')]), lines);
// a line the first reading lost, read in two sizes a little apart on the page
t('two names for a line the first reading lost are one line in doubt, wherever it stands', [0,1,2,3,4,5].every(function(k){
  function pg(ls){ return [{ lines:ls.map(function(l){ return { y:l[1], items:[{ s:l[0] }], text:l[0] }; }) }]; }
  var c=lgLargerLines(pg([['01/05 Deposit 500.00',700]]), [pg([['01/07 ACME FUNDING 100.00',600+k]]), pg([['01/07 ACME SUPPLY 100.00',601.5+k]])]); return c.length===1 && c[0].unsure && c[0].votes===2; }), null);
// one missing line read as two figures is one row, whichever adds up
function lost(end, a, y){ var P=dailyOf('01/07','Rent','50.00',[]), o=P[0].lines, g=o[o.length-1], e=end; o.forEach(function(l){ l.items.forEach(function(i){ if(i.s==='1,400.00') i.s=e; }); l.text=l.items.map(function(i){ return i.s; }).join(' '); });
  if(a){ var its=[['01/09',0],['MCA PAYMENT',1],[a,2]].map(function(c){ return Object.assign({}, g.items[c[1]], { s:c[0] }); }); o.push(Object.assign({}, g, { y:g.y-15-(y||0), items:its, text:its.map(function(i){ return i.s; }).join(' ') })); } return P; }
later('(a missing payment is put back)', sharp(lost('1,350.00'), [lost('1,350.00','100.00')]), function(r){ return !!r && st(r)==='verified'; });
[0,2].forEach(function(y){ later('two figures read for one missing line are not both added'+(y?', a little apart':''), sharp(lost('1,150.00'), [lost('1,150.00','100.00'), lost('1,150.00','200.00',y)]), lines); });
later('nor one beside the first reading of the same line', sharp(lost('1,150.00','100.00'), [lost('1,150.00','200.00',5)]), lines);
t('the dates of a line, in every form', ['01/07 Rent','2026-01-07 Rent','Jan 7 Rent','JAN07 Rent','7 Jan 2026 Rent','ACH 07 Jan','1001 01/07/26 5.00'].every(function(x){ var d=lgLineDates({ items:[{ s:x }] }); return d.length===1 && d[0].md==='1/7'; }) && !lgLineDates({ items:[{ s:'MARKET 5 1,234.56' }] }).length, ['Jan 7 Rent','7 Jan 2026 Rent','ACH 07 Jan'].map(function(x){ return lgLineDates({ items:[{ s:x }] }); }));
// (the date after a check's number)
function chkOf(d, a){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]], [['Beginning Balance',100],['1,000.00',1000,true]], [['Total Deposits',100],['500.00',1000,true]], [['Total Checks',100],['100.00',1000,true]], [['Ending Balance',100],['1,400.00',1000,true]],
  [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit','500.00'), [['CHECKS PAID',100]], [['Check Number',100],['Date',400],['Amount',1000,true]], [['1001',100],[d,400],[a,1000,true]]])]; }
t('(a check with its date after its number is read)', st(chkOf('01/07','180.00'))==='breaks' && st(chkOf('01/07','100.00'))==='verified', [st(chkOf('01/07','180.00')), st(chkOf('01/07','100.00'))]);
later('a date after the check number that changes is seen too', sharp(chkOf('01/07','180.00'), [chkOf('01/17','100.00')]), function(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); });
[['Jan 7','Jan 17'],['JAN 07','JAN 17'],['Jan 7, 2026','Jan 17, 2026'],['01/07/2026','01/17/2026']].forEach(function(d){
  t('(dates printed as "'+d[0]+'" are read)', st(dayOf(d[0],'180.00'))==='breaks' && st(dayOf(d[0],'100.00'))==='verified', [st(dayOf(d[0],'180.00')), st(dayOf(d[0],'100.00'))]);
  later('"'+d[0]+'" read again as "'+d[1]+'" is not taken', sharp(dayOf(d[0],'180.00'), [dayOf(d[1],'100.00')]), function(r){ return r===null || r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }); });
  later('"'+d[0]+'" with only the figure corrected is', sharp(dayOf(d[0],'180.00'), [dayOf(d[0],'100.00')]), function(r){ return !!r && st(r)==='verified'; }); });
// the closing balance alone replaced, so that a misread withdrawal seems to add up
function plain(w, end, tot){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]], [['Beginning Balance',100],['1,000.00',1000,true]]].concat(
  tot?[[['Deposits and Other Credits',100],['500.00',1000,true]], [['Withdrawals and Other Debits',100],['100.00',1000,true]]]:[], [[['Ending Balance',100],[end,1000,true]], [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit','500.00'), [['WITHDRAWALS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/07','Rent',w)]))]; }
t('(the misread withdrawal does not add up; with the closing balance misread to match, it would)', st(plain('180.00','1,400.00'))==='breaks' && st(plain('180.00','1,320.00'))==='verified', [st(plain('180.00','1,400.00')), st(plain('180.00','1,320.00'))]);
later('a larger reading that changes only the closing balance proves nothing: not taken', sharp(plain('180.00','1,400.00'), [plain('180.00','1,320.00')]), function(r){ return r===null; });
later('the row is taken, not the balance, when the larger reading has both', sharp(plain('180.00','1,400.00'), [plain('180.00','1,320.00'), plain('100.00','1,400.00')]), function(r){ return !!r && st(r)==='verified' && /100\.00/.test(r[0].lines.filter(function(l){ return l.larger; }).map(function(l){ return l.text; }).join('|')); });
later('a misread closing balance is replaced when the printed totals prove the rows', sharp(plain('100.00','1,480.00',true), [plain('100.00','1,400.00',true)]), function(r){ return !!r && st(r)==='verified'; });
// the total of the deposits alone printed: it proves the deposits, never the withdrawals
function oneTotal(w, end, tot){ return [page([[['TEST COMPANY LLC',100]], [['Statement Period: 01/01/2026 - 01/31/2026',100]], [['Account Number: 1000000001',100]], [['Beginning Balance',100],['1,000.00',1000,true]], tot,
  [['Ending Balance',100],[end,1000,true]], [['DEPOSITS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/05','Deposit','500.00'), [['WITHDRAWALS',100]], [['Date',100],['Description',220],['Amount',1000,true]], m('01/07','Rent',w)])]; }
[['Total Deposits',[['Total Deposits',100],['500.00',1000,true]]], ['a count and a total of the deposits',[['1 DEPOSITS = $500.00',100]]]].forEach(function(c){
  t('('+c[0]+', nothing for the withdrawals: a closing balance misread to match verifies)', st(oneTotal('180.00','1,400.00',c[1]))==='breaks' && st(oneTotal('180.00','1,320.00',c[1]))==='verified', [st(oneTotal('180.00','1,400.00',c[1])), st(oneTotal('180.00','1,320.00',c[1]))]);
  later(c[0]+', nothing for the withdrawals: a closing balance alone is not taken', sharp(oneTotal('180.00','1,400.00',c[1]), [oneTotal('180.00','1,320.00',c[1])]), function(r){ return r===null; }); });
later('out of time: nothing is taken', sharp(bad, [P(GOOD)], function(){ return true; }), function(r){ return r===null; });
later('a statement that adds up is left alone', sharp(P(GOOD), [P(['500.00','150.00','180.00','50.00'])]), function(r){ return r===null; });

// ---- through macOcrRead, with a fake server
function res(ok, body){ return { ok:ok, status:ok?200:404, json:function(){ return Promise.resolve(body); } }; }
function port(byDpi, dpi, fail){ var log=[]; return { log:log,
  upload:function(){ return Promise.resolve(res(true, dpi?{ id:'u1', pages:2, dpi:dpi }:{ id:'u1', pages:2 })); },
  page:function(id, i, o){ var d=o&&o.dpi||0; log.push(d+':'+i); if(d && fail==='throw') return Promise.reject(new Error('gone')); if(d && fail==='404') return Promise.resolve(res(false, {})); return Promise.resolve(res(true, vis(stmt(byDpi[d]||byDpi[0])[i]))); },
  release:function(){ log.push('release'); }, fail:function(){ return Promise.resolve({ ok:false, message:'failed' }); } }; }
function read(name, p, check, cancelled, now){
  later(name, macOcrRead(Object.assign({}, F), p, { md:MD, now:now||function(){ return 0; }, wait:function(){ return Promise.resolve(); }, progress:function(){}, cancelled:cancelled||function(){ return false; } }),
    function(r){ return check(r, p.log.join())===true || { ok:r.ok, cancelled:r.cancelled, sharpened:r.sharpened, log:p.log.join() }; }); }
var B=['500.00','150.00','180.00','50.00'], B2=['500.00','150.00','170.00','50.00'];
read('the page its checks point at is read at 360 dpi first; what still breaks is read whole at 300, once, and the pages say so', port({ 0:B, 300:GOOD }, [150,450]), function(r, log){ return r.ok && String(r.sharpened)==='2' && st(r.pages)==='verified' && /100\.00/.test(r.text) && !/180\.00/.test(r.text) && log==='0:0,0:1,360:0,300:0,300:1,release'; });
read('then at 360 when 300 does not settle it; a page already read at 360 is not asked for twice', port({ 0:B, 300:B2, 360:GOOD }, [150,450]), function(r, log){ return r.ok && st(r.pages)==='verified' && log==='0:0,0:1,360:0,300:0,300:1,360:1,release'; });
read('no size settles it: the first reading stands', port({ 0:B }, [150,450]), function(r, log){ return r.ok && /180\.00/.test(r.text) && !/larger/.test(JSON.stringify(r.pages)) && /450:1,release$/.test(log); });
read('a server without 360 dpi is not asked again', port({ 0:B }, [150,300]), function(r, log){ return r.ok && log==='0:0,0:1,release'; });
read('an older server, which names no sizes, is asked once', port({ 0:B, 300:GOOD }, null), function(r, log){ return r.ok && !r.sharpened && log==='0:0,0:1,release'; });
read('a statement that adds up is not read again', port({ 0:GOOD }, [150,450]), function(r, log){ return r.ok && !r.sharpened && log==='0:0,0:1,release'; });
read('the server failing on a larger page keeps the first reading', port({ 0:B, 300:GOOD }, [150,450], 'throw'), function(r, log){ return r.ok && /180\.00/.test(r.text) && log==='0:0,0:1,360:0,release'; });
read('and so does a refused larger page', port({ 0:B, 300:GOOD }, [150,450], '404'), function(r){ return r.ok && !r.sharpened && /180\.00/.test(r.text); });
var pc=port({ 0:B, 300:GOOD }, [150,450]);
read('a cancel during the larger reading stops the run', pc, function(r, log){ return r.cancelled===true && log==='0:0,0:1,360:0,300:0,release'; }, function(){ return pc.log.indexOf('300:0')>=0; });
var clock=0, pt=port({ 0:B }, [150,450]);
read('three minutes at most', pt, function(r, log){ return r.ok && log==='0:0,0:1,360:0,300:0,300:1,release'; }, null, function(){ return pt.log.indexOf('300:0')>=0 ? (clock+=100000) : 0; });

// ---- what the larger reading does not have to settle
[2,-3].forEach(function(gap){ var v=vis([m('01/05','MCA PAYMENT','1,100.00')]), b=v.lines[2]; v.lines.push({ t:'100.00', x:b.x+b.w+gap*2, y:b.y, w:60, h:b.h }); var l=visionToPage(v, 2, 792).lines;
  t('a balance and an amount side by side ('+gap+' points apart) are two figures', l.length===1 && l[0].items.map(function(i){ return i.s; }).slice(-2).join()==='1,100.00,100.00', l.map(function(x){ return x.items.map(function(i){ return i.s; }); })); });
t('a figure boxed twice, the second box its tail, is one figure', (function(){ var v=vis([m('01/05','Fee','48.25')]); var b=v.lines[2]; v.lines.push({ t:'8.25', x:b.x+b.w-40, y:b.y, w:40, h:b.h }); var l=visionToPage(v, 2, 792).lines; return l.length===1 && l[0].text.replace(/\s+/g,' ')==='01/05 Fee 48.25'; })());
// a portal's tracking code stamped over the figures of a page
function at(s,x,w){ return { s:s, x:x, w:w==null?s.length*5:w }; }
function L(items){ return { text:items.map(function(i){ return i.s; }).join(' '), y:0, items:items }; }
function under(items){ var cp=[]; for(var p=0;p<3;p++){ var ls=[]; for(var u=0;u<4;u++) ls.push(L([at('ABC-1D2E3-F4G5H',200)])); cp.push({ ocr:true, lines:ls }); } cp[0].lines.push(L(items)); var out=lgOcrRepair(cp)[0].lines; return out[out.length-1]; }
var g=under([at('ABC-1D2E309-04',50),at('Payment',140),at('250.00',300)]);
t('a date buried in the tracking code', g && g.text==='09-04 Payment 250.00', g&&g.text);

// ---- online activity headed "Credit | Debit", its sort arrows read as signs
var HD=[at('Date +',50),at('Description -',130),at('Category - 83',320),at('Credit | Debit -',420),at('Balance',520)];
function row(d,a,b,s){ return L([at(d,50)].concat(s?[at(s,130)]:[], [at('Select one',320), at(a,450), at(b,520)])); }
function words(s){ return L([at(s,130)]); }
function Y(pages){ return pages.map(function(ls){ var y=750; return { lines:ls.map(function(l){ y-=l.gap||12; return Object.assign({}, l, { y:y, size:9 }); }) }; }); }
var act=lgParsePrintout(Y([[L(HD), words('Pending: Card'), words('TEST SHOP'), row('01/12/2026','-$5.00','$995.00'), words('MAIN STREET'), row('01/09/2026','-$20.00','$1,000.00','Check # 118 v'),
    row('01/08/2026 Check # 117','-$30.00','$1,020.00'), L([at('01/08/2026',50),at('$1,020.00',520),at('Daily Ledger Balance',130)])],
  [row('01/07/2026','-$50.00','$1,050.00','Fuel'), row('01/06/2026','$100.00','$1,100.00','Deposit'), row('01/05/2026','-$10.00','$1,000.00','Fee')]]));
lgFinalize(act);
t('a header whose sort arrows were read as signs, over a page break', act.rows.length===6 && act.status==='verified', { s:act.status, r:act.rows.map(function(r){ return [r.date, r.signed, r.desc]; }) });
t('"Pending:" above the row opens its description and makes it pending', act.rows[0] && act.rows[0].date==='PENDING' && /^Pending: Card TEST SHOP/.test(act.rows[0].desc), act.rows[0]);
t('the words boxed with the date are the description, the menu arrow is not', act.rows[1].desc==='Check # 118' && act.rows[2].desc==='Check # 117', act.rows.slice(1,3).map(function(r){ return r.desc; }));
// (the date in such a box is the row's own, not the one of the row above)
function boxed(d){ var A=lgParsePrintout(Y([[L(HD), row('01/02/2026','-$5.00','$945.00','Fee'), row(d+' Check # 117','-$30.00','$950.00'), row('12/30/2025','-$20.00','$980.00','Fuel')]])); lgFinalize(A); return A; }
t('a check boxed with its date keeps its own date', boxed('12/31/2025').rows.map(function(r){ return r.date; }).join()==='2026-01-02,2025-12-31,2025-12-30', boxed('12/31/2025').rows.map(function(r){ return r.date; }));
t('and with a two-digit year', boxed('12/31/25').rows[1].date==='2025-12-31' && boxed('12/31/25').rows[1].desc==='Check # 117', boxed('12/31/25').rows[1]);
t('a day that does not exist is never dated as the row above it', boxed('12/32/2025').status==='breaks' && boxed('12/32/2025').rows.length===2 && /12\/32\/2025/.test(JSON.stringify(boxed('12/32/2025').checks)), boxed('12/32/2025').rows);
})();
