/**
 * Ledger record L: what lgFileLedger(f) returns for one file, read by render, export, computed,
 * the integrity report, chat and the engine export. Readers: lgBuild and its per-format readers
 * (statement: columnar, OCR tables, camt, OFX; printout: activity, JSON, XML, decisionlogic text);
 * lgFinalize; lgFileLedger; the cross-file link step (linkedAccount, link, oldestDayComplete).
 * A field is set only by the readers listed, so a missing one means "not applicable", not "zero".
 * @typedef {Object} LedgerRecord
 * @property {'statement'|'printout'|'unparsed'} cls  every reader
 * @property {string} layout  reader name, e.g. 'columnar', 'ocr-tables', 'camt.053', 'ofx', 'activity-printout'
 * @property {{start:string,end:string}|null} period  ISO dates; null when no period was found
 * @property {string|null} account  last four as '****1234', or a name; null when not found
 * @property {Array<Object>} rows  one per transaction: iso, section, signed, balance, page, desc, type, signSource
 * @property {{beginning:number,ending:number,sections:Object}|null} summary  statement totals; null on printouts
 * @property {Object<string,{cents:number,page:number}>|null} daily  per-day balances keyed by ISO date; null on printouts
 * @property {Array<Object>} pageMarks  columnar only: page boundaries used by the page citations
 * @property {Array<Object>} unclaimed  lines with a date and an amount that no reader turned into a row
 * @property {Array<{check:string,result:'pass'|'break'|'review'|string,page?:number}>} checks  set by lgFinalize
 * @property {'verified'|'partial'|'breaks'|'untestable'|'unparsed'} status  set by lgFinalize (unparsed by lgBuild)
 * @property {number[]} reviewPages  pages with a failed check; set by lgFinalize
 * @property {string} [note]  one-line reason shown to the user; set by several readers and lgFileLedger
 * @property {string} [error]  set only on unparsed records
 * @property {string} [docKind]  unparsed PDFs: the document kind lgDocKind recognised
 * @property {string[]} [coverageFlags]  printouts: what the reader could not see
 * @property {Object<string,string>} [headerBalances]  printouts: balances from the header block
 * @property {string} [filter]  printouts: 'credits-only' or 'debits-only' when the report filtered rows
 * @property {boolean} [truncated]  printouts: the report was cut off
 * @property {Object} [viewMeta]  printouts: report metadata shown in the page
 * @property {Object} [printed]  lgPrintedExtras output for printouts printed from a statement
 * @property {Object} [provenance]  where the file came from, copied from the import
 * @property {string} [accountSource]  how the account was identified, e.g. 'account heading'
 * @property {string} [fileName]  set by lgFileLedger
 * @property {string} [linkedAccount]  statement linked to the printout that shares its account
 * @property {Object} [link]  { account, statement, opening, firstDate } for a linked printout
 * @property {boolean} [oldestDayComplete]  the oldest day of the printout covers the whole day
 * @property {Object} [carry]  export re-import only: checks and status carried from rows left out
 * @property {Array<Object>} [carriedOmission]  export re-import only: rows omitted as duplicates
 */
function lgFinalize(L){
  L.checks=lgIntegrity(L);
  if(L.unclaimed && L.unclaimed.length) L.checks.push({ check:'lines with a date and an amount not read as rows', result:'review',
    detail:L.unclaimed.length+' line(s): '+L.unclaimed.slice(0,3).map(function(u){ return 'p'+u.page+' "'+u.text.slice(0,60)+'" ('+u.why+')'; }).join('; ')+(L.unclaimed.length>3?'; …':''), page:L.unclaimed[0].page });
  var conv=(L.rows||[]).filter(function(r){ return r.signSource==='convention'; });
  // rows placed by column position (lgInferColumns): the table's column titles were not recognised
  var posn=(L.rows||[]).filter(function(r){ return r.signSource==='position'; });
  if(posn.length) L.checks.push({ check:'row direction', result:'review', detail:posn.length+' row(s) placed as deposits or withdrawals by column position (column titles not recognised); taken only when no other assignment of the columns reconciles' });
  // summary figures paired with their labels by position (lgSummary2D)
  var pd=L.summary && L.summary.paired;
  if(Array.isArray(pd) && pd.length) L.checks.push({ check:'summary figures paired by position', result:'info', detail:pd.map(function(p){ return p.field+' p'+p.page+' "'+p.label+'"'+(p.value!=null ? ' '+lgFmt(p.value) : '')+(p.text ? ' '+p.text : '')+' ('+p.how+')'; }).join('; ') });
  if(conv.length) L.checks.push({ check:'row direction', result:'review', detail:conv.length+' row(s) printed without a sign, read as '+(conv[0].kind==='credit'?'deposits':'withdrawals')+' because the list marks only its '+(conv[0].kind==='credit'?'withdrawals with "-"':'deposits with "+"') });
  var bad=L.checks.filter(function(c){ return c.result==='break'; }).length;
  var tested=L.checks.filter(function(c){ return c.result==='pass'||c.result==='break'; }).length;
  var full=L.checks.some(function(c){ return c.result==='pass' && c.full; });
  var dirs=L.checks.filter(function(c){ return c.dir && c.result==='pass'; }).map(function(c){ return c.dir; });
  if(dirs.indexOf('credit')>=0 && dirs.indexOf('debit')>=0) full=true;
  L.status=bad?'breaks':(full?'verified':(tested?'partial':'untestable'));
  L.reviewPages=[]; L.checks.forEach(function(c){ if(c.result==='break' && c.page && L.reviewPages.indexOf(c.page)<0) L.reviewPages.push(c.page); });
  return L;
}
// Which reading of a file becomes its ledger. Readings are tried in the order given; one
// replaces the reading in hand only when it ranks higher (verified 3, partial 2, any other with
// rows 1), so on a tie the earlier, more trusted reading stays. A verified reading ends the
// search. A reading marked ifNone runs only while nothing has been read; one marked final ends
// the search when it is taken. A reading that throws counts as none, and onError hears of it.
function lgReadingRank(X){ return !X?0:X.status==='verified'?3:X.status==='partial'?2:1; }
// the same rank for a reading that may have no rows: no rows ranks below any reading with rows
function lgRowsRank(X){ return X && X.rows && X.rows.length ? lgReadingRank(X) : 0; }
// Breaks a reading's checks found: a check that counts its own (the running-balance chain's
// breakCount) gives that number, any other failed check counts once.
function lgBreakTotal(L){
  return (L.checks||[]).reduce(function(n, c){ return n+(c.result!=='break' ? 0 : c.breakCount!=null ? c.breakCount : 1); }, 0);
}
// A running-balance chain that mostly holds: 10 or more printed balances tested and at most
// 1 in 10 of them broken. Such a reading's rows are mostly right, so it is kept and reported
// as BREAKS, and the failed checks point at the pages to look at.
function lgChainMostlyHolds(L){
  var ch=(L.checks||[]).filter(function(c){ return c.tested!=null && c.breakCount!=null && /running-balance chain/.test(c.check||''); })[0];
  return !!ch && ch.tested>=10 && ch.breakCount<=ch.tested*0.1;
}
function lgChooseReading(readings, onError){
  var best=null;
  for(var i=0;i<readings.length;i++){ var R=readings[i];
    if(best && best.status==='verified') break;
    if(R.ifNone && best) continue;
    var X=null; try{ X=R.read(); }catch(e){ X=null; if(onError) onError(e); }
    if(X && lgReadingBetter(X, best)){ best=X; best.reading=R.name; if(R.final) break; }
  }
  return best;
}
// Checks a reading passed, and printed balances its checks tested.
function lgPassedChecks(L){ return (L.checks||[]).filter(function(c){ return c.result==='pass'; }).length; }
function lgTestedBalances(L){ return (L.checks||[]).reduce(function(n, c){ return n+(c.tested||0); }, 0); }
// Whether reading X replaces the reading in hand (best). A higher rank always wins. Between two
// readings of rank 1 that both ran their checks, X wins only on the bank's own math: a chain that
// mostly holds beats a reading nothing could test, and fewer breaks beat more breaks when X
// passes as many checks and tests as many printed balances. Any other tie keeps the earlier,
// more trusted reading.
function lgReadingBetter(X, best){
  if(!X) return false;
  var rx=lgReadingRank(X), rb=lgReadingRank(best);
  if(rx!==rb) return rx>rb;
  if(rx!==1 || !Array.isArray(X.checks) || !Array.isArray(best.checks)) return false;
  if(X.status==='breaks' && best.status==='untestable' && lgChainMostlyHolds(X)) return true;
  if(X.status==='breaks' && best.status==='breaks'){
    var bx=lgBreakTotal(X), px=lgPassedChecks(X);
    return px+bx>0 && bx<lgBreakTotal(best) && px>=lgPassedChecks(best) && lgTestedBalances(X)>=lgTestedBalances(best);
  }
  return false;
}
// A PDF read both ways (text layer and Mac OCR), neither reconciling: the pages are spliced, each
// page taken from one reading or the other, and read again as one statement. First the pages the
// text reading's checks flagged come from OCR; then (12 pages or fewer) one OCR page at a time.
// Nothing is invented: every row is a row one of the two readings printed on that page, and the
// spliced reading wins only when its own checks against the bank's figures come out better.
// Returns the best splice (its note names the OCR pages), or null.
// suspect: true when the whole text layer does not read as words (f.suspectText), so nothing is spliced
// from it; or the page numbers whose text does not (f.suspectPages), which always come from OCR.
function lgHybridPages(textPages, ocrPages, readFn, textL, ocrL, suspect){
  if(!Array.isArray(textPages) || !Array.isArray(ocrPages) || textPages.length!==ocrPages.length || textPages.length<2) return null;
  if(suspect===true) return null;
  var n=textPages.length, best=null, bestPages=null, tried={};
  var forced=(Array.isArray(suspect) ? suspect : []).filter(function(p){ return p>=1 && p<=n && ocrPages[p-1]; }).map(function(p){ return p-1; });
  function attempt(swap){
    swap=swap.concat(forced.filter(function(i){ return swap.indexOf(i)<0; })).sort(function(a, b){ return a-b; });
    if(swap.length>=n) return;
    var key=swap.join(','); if(tried[key]) return; tried[key]=1;
    var pages=textPages.map(function(p, i){ return swap.indexOf(i)>=0 ? ocrPages[i] : p; });
    var X=null; try{ X=readFn(pages); }catch(e){ X=null; }
    if(X && lgReadingBetter(X, best)){ best=X; bestPages=swap.map(function(i){ return i+1; }); }
  }
  var review=textL && Array.isArray(textL.reviewPages) ? textL.reviewPages : [];
  if(review.length>0 && review.length<n){
    var swap=review.filter(function(p){ return p>=1 && p<=n && ocrPages[p-1]; }).map(function(p){ return p-1; }).sort(function(a, b){ return a-b; });
    if(swap.length) attempt(swap);
  }
  if(forced.length) attempt([]);
  if(!(best && best.status==='verified') && n<=12){
    for(var i=0;i<n;i++){
      if(best && best.status==='verified') break;
      if(!ocrPages[i] || !ocrPages[i].hasText || forced.indexOf(i)>=0) continue;
      attempt([i]);
    }
  }
  if(!best) return null;
  best.note=(best.note?best.note+'; ':'')+'OCR used on p. '+bestPages.join(', ');
  best.hybridPages=bestPages;
  return best;
}
// Whether page i (0-based) of f's text layer reads as words, so its figures may be offered to an OCR page
// (lgMergeAlts) or spliced in (lgHybridPages). A broken font map reads as symbols and is never trusted.
function lgTextPageTrusted(f, i){ return !f.suspectText && (f.suspectPages||[]).indexOf(i+1)<0; }
// ---- Mac OCR's other readings of an amount, tested against the bank's own figures ----
// A scanned statement that breaks may have misread a figure that Mac OCR also read another way:
// Vision's runner-up candidates, a second reading of the same text, a 360 dpi re-read, the PDF's
// text layer (alternatives on page items, see visionToPage and lgMergeAlts). Those readings are
// tried against the failed checks. Nothing is computed from a difference: every value tried was
// read on the page. One is taken only when it reconciles the statement (verified), no other
// reading does, a control figure it changes is confirmed by another check, and the pages read
// again with it give the same rows with only that figure changed.
var LG_OPTIC_FROM={ 'vision':'from Vision\'s other candidates', '360 dpi':'from the 360 dpi re-read', 'text layer':'from the PDF text layer', 'first reading':'from the first reading' };
// The sizes, in cents, of the differences the failed checks found (each size once): the summary
// roll-forward, each daily and running-balance break, and each section and direction total
// against the summary, by simple sums. A difference missed here only loses a candidate.
function lgOpticDiffs(L){
  var out=[], S=L.summary||{}, rows=L.rows||[], sec=S.sections||{};
  function add(d){ d=Math.abs(d||0); if(d && out.indexOf(d)<0) out.push(d); }
  var net=rows.reduce(function(s, r){ return s+r.signed; }, 0);
  if(S.beginning!=null && S.ending!=null) add(S.beginning+net-S.ending);
  (L.checks||[]).forEach(function(c){ if(c.result==='break' && Array.isArray(c.breaks)) c.breaks.forEach(function(b){ add(b.diff); }); });
  var chainRows=rows.filter(function(r){ return r.mixed; });
  if(chainRows.some(function(r){ return r.balance!=null; })) lgBalanceChain(chainRows, S.beginning, lgNewestFirst(chainRows, false)).breaks.forEach(function(b){ add(b.diff); });
  Object.keys(sec).forEach(function(k){ if(!sec[k] || sec[k].total==null) return; var skd=LG_CREDIT_KEYS.indexOf(k)>=0?'credit':'debit';
    add(rows.filter(function(r){ return r.section===k; }).reduce(function(s, r){ return s+(r.kind===skd||r.mixed?r.cents:-r.cents); }, 0)-sec[k].total); });
  ['credit','debit'].forEach(function(kd){
    var tot=rows.filter(function(r){ return r.kind===kd; }).reduce(function(s, r){ return s+r.cents; }, 0);
    if(S.aggregate && S.aggregate[kd] && S.aggregate[kd].total!=null) add(tot-S.aggregate[kd].total);
    var ks=Object.keys(sec).filter(function(k){ return sec[k] && sec[k].total!=null && (LG_CREDIT_KEYS.indexOf(k)>=0)===(kd==='credit'); });
    if(ks.length) add(tot-ks.reduce(function(s, k){ return s+sec[k].total; }, 0));
  });
  return out;
}
// L: a statement reading that breaks; pages: the pages it was read from (items may carry alts);
// readFn(pages): reads pages into a finalized ledger (lgBuild's readPages).
// Returns { ledger, tried, confirmed, refused, note }: ledger is the repaired reading (a new
// object; L and pages are never changed) or null; tried counts the patched ledgers evaluated;
// note says why nothing was taken, when there was something to take (the caller puts it on the
// reading it returns). Any exception: null.
function lgResolveOpticalBreaks(L, pages, readFn){
  try{
    var res={ ledger:null, tried:0, confirmed:0, refused:null, note:null };
    if(!L || L.cls!=='statement' || L.status!=='breaks' || !Array.isArray(L.rows) || !L.rows.length || !Array.isArray(pages)) return res;
    // the grounded pool: every other reading of an amount, in page, line, item, alternative order
    var G=[];
    pages.forEach(function(pg, pi){ ((pg && pg.lines)||[]).forEach(function(l, li){ (l.items||[]).forEach(function(it, ii){
      if(!Array.isArray(it.alts) || !lgIsMoney(it.s)) return;
      var c0=lgCents(it.s);
      it.alts.forEach(function(a, ai){ var c1=a && lgIsMoney(a.s) ? lgCents(a.s) : null;
        if(c0==null || c1==null || Math.abs(c1)===Math.abs(c0)) return;
        G.push({ pi:pi, li:li, ii:ii, ai:ai, from:it.s, to:a.s, src:a.src, v:Math.abs(c0), nv:Math.abs(c1), d:Math.abs(c1)-Math.abs(c0) }); });
    }); }); });
    if(!G.length) return res;
    // only a reading that differs by exactly a difference a failed check found can close it (each
    // control figure counts a field once, with a sign)
    var diffs=lgOpticDiffs(L);
    G=G.filter(function(g){ return diffs.indexOf(Math.abs(g.d))>=0; });
    if(!G.length) return res;
    // the fields each reading can be, by value: a row's amount or balance or a daily balance on its
    // page, or a summary figure on any page. One candidate per (reading, field).
    var S=L.summary||{}, D=L.daily||{}, cands=[];
    G.forEach(function(g){
      L.rows.forEach(function(r, k){
        if(r.page===g.pi+1 && Math.abs(r.cents)===g.v) cands.push({ g:g, f:{ t:'amount', k:k } });
        if(r.page===g.pi+1 && r.balance!=null && Math.abs(r.balance)===g.v) cands.push({ g:g, f:{ t:'balance', k:k } });
      });
      Object.keys(D).sort().forEach(function(d){ if(D[d] && D[d].page===g.pi+1 && Math.abs(D[d].cents)===g.v) cands.push({ g:g, f:{ t:'daily', d:d } }); });
      if(S.beginning!=null && Math.abs(S.beginning)===g.v) cands.push({ g:g, f:{ t:'beginning' } });
      if(S.ending!=null && Math.abs(S.ending)===g.v) cands.push({ g:g, f:{ t:'ending' } });
      Object.keys(S.sections||{}).forEach(function(k){ var x=S.sections[k]; if(x && x.total!=null && Math.abs(x.total)===g.v) cands.push({ g:g, f:{ t:'section', k:k } }); });
      Object.keys(S.aggregate||{}).forEach(function(k){ var x=S.aggregate[k]; if(x && x.total!=null && Math.abs(x.total)===g.v) cands.push({ g:g, f:{ t:'aggregate', k:k } }); });
    });
    if(!cands.length) return res;
    // a bounded search (about 0.25 ms per evaluation at 400 rows); more candidates than it allows are
    // refused, not cut short: a candidate left out could be a second way to reconcile
    var budget=Math.min(27, Math.floor(8000/Math.max(L.rows.length, 50)));
    if(cands.length>budget){ res.refused=res.note='Mac OCR alternative readings: '+cands.length+' match the differences, more than '+budget+' can be tested; none taken'; return res; }
    function sgn(x){ return x<0 ? -1 : 1; }
    function fkey(f){ return f.t+':'+(f.k!=null ? f.k : f.d!=null ? f.d : ''); }
    function control(f){ return f.t!=='amount'; }
    function ikey(g){ return g.pi+'/'+g.li+'/'+g.ii; }
    // a shallow copy of L with the candidates' fields set to their other readings, finalized
    function patched(list){
      var P=Object.assign({}, L), rows=L.rows.slice();
      P.rows=rows; P.checks=null;
      if(L.summary){ P.summary=Object.assign({}, L.summary);
        if(L.summary.sections) P.summary.sections=Object.assign({}, L.summary.sections);
        if(L.summary.aggregate) P.summary.aggregate=Object.assign({}, L.summary.aggregate); }
      if(L.daily) P.daily=Object.assign({}, L.daily);
      list.forEach(function(c){ var f=c.f, nv=c.g.nv, x;
        if(f.t==='amount'){ x=rows[f.k]; rows[f.k]=Object.assign({}, x, { cents:sgn(x.cents)*nv, signed:sgn(x.signed)*nv }); }
        else if(f.t==='balance'){ x=rows[f.k]; rows[f.k]=Object.assign({}, x, { balance:sgn(x.balance)*nv }); }
        else if(f.t==='daily') P.daily[f.d]=Object.assign({}, L.daily[f.d], { cents:sgn(L.daily[f.d].cents)*nv });
        else if(f.t==='beginning') P.summary.beginning=sgn(L.summary.beginning)*nv;
        else if(f.t==='ending') P.summary.ending=sgn(L.summary.ending)*nv;
        else if(f.t==='section') P.summary.sections[f.k]=Object.assign({}, L.summary.sections[f.k], { total:sgn(L.summary.sections[f.k].total)*nv });
        else P.summary.aggregate[f.k]=Object.assign({}, L.summary.aggregate[f.k], { total:sgn(L.summary.aggregate[f.k].total)*nv });
      });
      res.tried++;
      return lgFinalize(P);
    }
    var passed={}, base=lgBreakTotal(L);
    function ck(c){ return c.check+'|'+(c.section||''); }
    (L.checks||[]).forEach(function(c){ if(c.result==='pass') passed[ck(c)]=1; });
    // closes part of the breaks: fewer breaks, and no check that passed now breaks
    function improves(P){ return lgBreakTotal(P)<base && !(P.checks||[]).some(function(c){ return c.result==='break' && passed[ck(c)]; }); }
    // what to call a field in a note, and where it sorts (page, then row)
    function label(f){
      if(f.t==='amount' || f.t==='balance'){ var r=L.rows[f.k]; return 'p'+r.page+' r'+(f.k+1)+' '+f.t; }
      if(f.t==='daily') return 'daily balance '+f.d+' (p'+D[f.d].page+')';
      if(f.t==='beginning') return 'beginning balance';
      if(f.t==='ending') return 'ending balance';
      var x=(f.t==='section' ? S.sections : S.aggregate)[f.k]||{};
      return (x.label || (f.t==='aggregate' ? f.k+'s' : f.k))+' total';
    }
    function order(c){ var f=c.f, r=f.k!=null && (f.t==='amount' || f.t==='balance') ? L.rows[f.k] : null;
      return [r ? r.page : f.t==='daily' ? D[f.d].page : c.g.pi+1, r ? f.k : 1e9]; }
    function byPlace(a, b){ var x=order(a), y=order(b); return (x[0]-y[0]) || (x[1]-y[1]); }
    function trial(list){ var P=patched(list); return { c:list, P:P, ok:P.status==='verified', up:improves(P) }; }
    var singles=cands.map(function(c){ return trial([c]); }), wins=singles.filter(function(t){ return t.ok; });
    // The smallest fix first: two readings together are tried only when no single reading
    // reconciles, and only among readings that each close part of the breaks on their own: two
    // different items, two different fields, at most one of them a control figure.
    if(!wins.length){
      var up=singles.filter(function(t){ return t.up; }), pairs=[];
      for(var a=0;a<up.length;a++) for(var b=a+1;b<up.length;b++){ var ca=up[a].c[0], cb=up[b].c[0];
        if(ikey(ca.g)===ikey(cb.g) || fkey(ca.f)===fkey(cb.f) || (control(ca.f) && control(cb.f))) continue;
        pairs.push([ca, cb]); }
      if(pairs.length>budget-res.tried){ res.refused=res.note='Mac OCR alternative readings: '+pairs.length+' pairs match the differences, more than '+Math.max(0, budget-res.tried)+' can be tested; none taken'; return res; }
      wins=pairs.map(trial).filter(function(t){ return t.ok; });
    }
    if(!wins.length) return res;
    // Ambiguity is decided here: the distinct item substitutions (page, line, item, new value) that
    // reconcile. One substitution read from several sources, or matched to several fields, is one.
    var groups=[], seenKey={};
    wins.forEach(function(t){ var k=t.c.map(function(c){ return ikey(c.g)+'='+c.g.to; }).sort().join('&');
      if(!seenKey[k]){ seenKey[k]={ list:[] }; groups.push(seenKey[k]); } seenKey[k].list.push(t); });
    if(groups.length!==1){
      // (every field a reconciling reading could be, by page then row; when two readings are of one
      // field, how many readings there are)
      var named=[], names=[];
      wins.map(function(t){ return t.c.slice().sort(byPlace); }).sort(function(x, y){ return byPlace(x[0], y[0]); }).forEach(function(cs){
        var s=cs.map(function(c){ return label(c.f); }).join(' + '); if(named.indexOf(s)<0){ named.push(s); names.push(s); } });
      if(names.length<groups.length) names.push(groups.length+' readings');
      res.refused=res.note='Mac OCR alternative readings reconcile this statement more than one way ('+names.join(', ')+'); none taken';
      return res;
    }
    // Confirmed by reading the pages again with that substitution: the same rows, verified, and
    // exactly the fields of one of its mappings changed, to the same values.
    var grp=groups[0], subs=grp.list[0].c.map(function(c){ return c.g; }), pages2=pages.slice();
    function occurrences(s, sub){ var n=0, i=0; s=String(s||''); while(sub && (i=s.indexOf(sub, i))>=0){ n++; i+=sub.length; } return n; }
    for(var si=0; si<subs.length; si++){ var g=subs[si];
      var pg=pages2[g.pi]; if(pg===pages[g.pi]) pg=pages2[g.pi]=Object.assign({}, pg, { lines:pg.lines.slice() });
      var ln=pg.lines[g.li]; if(ln===pages[g.pi].lines[g.li]) ln=pg.lines[g.li]=Object.assign({}, ln, { items:ln.items.slice() });
      if(occurrences(ln.text, g.from)!==1) return res;          // the line's text cannot be rewritten unambiguously
      var it=ln.items[g.ii];
      ln.items[g.ii]=Object.assign({}, it, { s:g.to, alts:(it.alts||[]).filter(function(x){ return x.s!==g.to; }).concat([{ s:g.from, src:'first reading' }]) });
      ln.text=String(ln.text).replace(g.from, function(){ return g.to; });
    }
    var L2=readFn(pages2);
    if(!L2 || L2.status!=='verified' || !Array.isArray(L2.rows) || L2.rows.length!==L.rows.length) return res;
    if(!L.rows.every(function(r, k){ var q=L2.rows[k]; return q.date===r.date && q.desc===r.desc && q.kind===r.kind && q.section===r.section && q.page===r.page; })) return res;
    function changes(A, B){
      var out={}, SA=A.summary||{}, SB=B.summary||{}, DA=A.daily||{}, DB=B.daily||{};
      function nn(x){ return x==null ? null : x; }
      A.rows.forEach(function(r, k){ var q=B.rows[k];
        if(r.cents!==q.cents || r.signed!==q.signed) out['amount:'+k]=q.cents+'/'+q.signed;
        if(nn(r.balance)!==nn(q.balance)) out['balance:'+k]=nn(q.balance); });
      if(nn(SA.beginning)!==nn(SB.beginning)) out['beginning:']=nn(SB.beginning);
      if(nn(SA.ending)!==nn(SB.ending)) out['ending:']=nn(SB.ending);
      [['section', SA.sections||{}, SB.sections||{}], ['aggregate', SA.aggregate||{}, SB.aggregate||{}]].forEach(function(x){
        Object.keys(x[1]).concat(Object.keys(x[2])).forEach(function(k){ var p=x[1][k], q=x[2][k];
          if(!p || !q || nn(p.count)!==nn(q.count)) out[x[0]+':'+k]='shape';
          else if(nn(p.total)!==nn(q.total)) out[x[0]+':'+k]=nn(q.total); }); });
      Object.keys(DA).concat(Object.keys(DB)).forEach(function(d){ var p=DA[d], q=DB[d];
        if(!p || !q || p.page!==q.page) out['daily:'+d]='shape'; else if(p.cents!==q.cents) out['daily:'+d]=q.cents; });
      return JSON.stringify(Object.keys(out).sort().map(function(k){ return [k, out[k]]; }));
    }
    var got=changes(L, L2), match=grp.list.filter(function(t){ return changes(L, t.P)===got; })[0];
    if(!match) return res;
    // A control figure changed is taken only when another check confirms it.
    var RF=/^beginning \+ credits - debits = ending$/, DAILY=/^daily roll-forward/, CHAIN=/^running-balance chain/;
    function passes(re, full){ return (L2.checks||[]).some(function(c){ return re.test(c.check) && c.result==='pass' && (!full || c.full); }); }
    function dirPasses(kd){ return (L2.checks||[]).some(function(c){ return c.dir===kd && c.result==='pass'; }); }
    function interiorBalance(k){
      var rows=L2.rows.filter(function(r){ return r.mixed; }), r=L2.rows[k], S2=L2.summary||{};
      if(rows.indexOf(r)<0) return false;
      var ch=lgBalanceChain(rows, S2.beginning, lgNewestFirst(rows, false)), seq=/newest/.test(ch.order) ? rows.toReversed() : rows, i=seq.indexOf(r);
      return (S2.beginning!=null || seq.slice(0, i).some(function(q){ return q.balance!=null; })) && seq.slice(i+1).some(function(q){ return q.balance!=null; });
    }
    function interiorDay(d){ var dd=Object.keys(L2.daily||{}).sort(), i=dd.indexOf(d); return i>=0 && ((L2.summary||{}).beginning!=null || i>0) && i<dd.length-1; }
    function confirmed(f){
      var rf=passes(RF), daily=passes(DAILY), chain=passes(CHAIN);
      if(f.t==='amount') return true;
      if(f.t==='balance') return interiorBalance(f.k) || rf || daily;
      if(f.t==='daily') return interiorDay(f.d) || rf;
      if(f.t==='beginning') return [rf, daily, chain].filter(Boolean).length>=2;
      if(f.t==='ending') return daily || passes(CHAIN, true) || (dirPasses('credit') && dirPasses('debit'));
      return rf || daily;
    }
    var taken=match.c.slice().sort(byPlace);
    for(var ti=0; ti<taken.length; ti++) if(!confirmed(taken[ti].f)){ res.refused=res.note='Mac OCR alternative reading for the '+label(taken[ti].f)+' not taken: no other check confirms it'; return res; }
    function shown(f, X){ var S2=X.summary||{};
      if(f.t==='amount') return lgFmt(X.rows[f.k].cents);
      if(f.t==='balance') return lgFmt(X.rows[f.k].balance);
      if(f.t==='daily') return lgFmt(X.daily[f.d].cents);
      if(f.t==='beginning') return lgFmt(S2.beginning);
      if(f.t==='ending') return lgFmt(S2.ending);
      return lgFmt(((f.t==='section' ? S2.sections : S2.aggregate)[f.k]||{}).total); }
    var text='Mac OCR alternative reading taken: '+taken.map(function(c){
      return label(c.f)+' '+shown(c.f, L2)+' ('+(c.g.src==='first reading' ? '360 dpi reading ' : 'first reading ')+shown(c.f, L)+', '+(LG_OPTIC_FROM[c.g.src]||'from another reading')+')'; }).join('; ');
    L2.note=(L2.note ? L2.note+'; ' : '')+text;
    L2.opticalRepairs=taken.map(function(c){ return { field:label(c.f), page:c.g.pi+1, read:c.g.from, taken:c.g.to, source:c.g.src }; });
    L2.checks.push({ check:'Mac OCR alternative reading taken', result:'review', detail:text });
    res.confirmed=1; res.ledger=L2;
    return res;
  }catch(e){ return null; }
}
function lgBuild(f){
  var err=null, textUnread=null, ocrUnread=null;
  // Structured sources (re-imported Ledger JSON, JSON transactions, XML statements) arrive
  // as a ledger already; they get the same integrity checks as everything else.
  if(f.parsedLedger){
    try{
      var P=JSON.parse(JSON.stringify(f.parsedLedger)), carry=P.carry; delete P.carry;
      // (a file whose every row was left out as a duplicate still carries its checks)
      if(P.cls!=='unparsed' && ((P.rows && P.rows.length) || carry)){
        lgFinalize(P);
        if(carry && !(P.rows && P.rows.length)){ P.checks=carry.checks; P.status=carry.status; P.reviewPages=carry.reviewPages; P.note=carry.note; P.carriedOmission=carry.omitted; }
        return P;
      }
    }catch(e){ err=String(e&&e.message||e); }
  }
  // Text layer first: when it reconciles, it is proven and always wins -- OCR output (which
  // can drop columns and signs) is used only when the text layer is absent or fails.
  // Mac OCR pages carry text positions like a text layer, so they are read the same way, and
  // replace the text layer's reading only when they check out better.
  // the last reading by position readPages ran (its pages, the readings that break, why none was
  // taken), and what this file is: never read by position when it is another kind of document
  var lastGeo=null, geoKind;
  function geoAllowed(){ if(geoKind===undefined){ geoKind=null; if(f.type==='pdf'){ try{ geoKind=lgDocKind(f); }catch(e){} } } return !(geoKind && geoKind.status==='not-statement' && !geoKind.soft); }
  function readPages(tp){
    var textL=null;
    try{
    if(tp && tp.some(function(p){ return p.hasText; })){
      var firstText=(tp[0].lines||[]).slice(0,40).map(function(l){return l.text;}).join('\n');
      var isPrintout=tp.some(function(pg){ return (pg.lines||[]).some(function(l){ return lgPrintoutHeader((l.items||[]).map(function(i){return i.s.trim();})); }); });
      // A "Date / Description / Amount" header is also how some statements print their tables
      // (Bank of America), so with one present both readings are tried and the one that checks
      // out better wins; on a tie, a statement summary (beginning AND ending balance) decides.
      var colL=lgParseColumnar(tp);
      if(isPrintout){
        var prL=lgParsePrintout(tp), head2=tp.slice(0,2).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
        // (a mainframe summary prints "LAST STATEMENT 08/31/26 ..." and "THIS STATEMENT 09/30/26 ..." -- FIS)
        var stmtLike=(/\b(beginning|opening|previous)( statement)? balance\b/i.test(head2) || /\blast statement \d{1,2}\/\d{1,2}\/\d{2,4} -?[\d,]+\.\d\d-?(?!\S)/i.test(head2)) && (/\b(ending|closing|new|current|resulting)( statement)? balance\b/i.test(head2) || /\bthis statement \d{1,2}\/\d{1,2}\/\d{2,4} -?[\d,]+\.\d\d-?(?!\S)/i.test(head2));
        [prL,colL].forEach(function(X){ if(X.rows && X.rows.length) lgFinalize(X); });
        textL=lgRowsRank(colL)>lgRowsRank(prL)||(lgRowsRank(colL)===lgRowsRank(prL)&&stmtLike)?colL:prL;
      } else textL=colL;
      // Online printouts (Pending + Posted) print "Totals $x $y" that the columnar reader can take for statement sections.
      var allT=tp.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
      if(/^Pending Transactions$/im.test(allT) && /^Posted Transactions$/im.test(allT)){ var cdcL=lgParseCreditDebitColumns(tp); if(cdcL && cdcL.rows && cdcL.rows.length){ lgFinalize(cdcL); if(textL.rows && textL.rows.length && !textL.checks) lgFinalize(textL); if(cdcL.rows.some(function(r){ return r.pending; }) && lgReadingRank(cdcL)>=2 && !(textL.summary && textL.summary.beginning!=null && textL.summary.ending!=null)) textL=cdcL; } }
      if(/Printed from/i.test(firstText) && textL.cls!=='printout') textL.note='printed-from header but no activity table found';
      if(textL.rows && textL.rows.length){
        if(!textL.checks) lgFinalize(textL);
        if(textL===colL && colL.multiDate && colL.status!=='verified'){ var lastL=lgLastDateReading(tp, colL); if(lastL) textL=lastL; }
      }
      // A period with no activity ("Beginning Balance on May 1 $ 136.00" / "Ending Balance on May 31,
      // 2026 $ 136.00", nothing between -- U.S. Bank) is a statement with no rows, not an unread one.
      else if(textL.cls==='statement' && textL.period && textL.summary && textL.summary.beginning!=null && textL.summary.beginning===textL.summary.ending
              && !(textL.unclaimed||[]).length && !Object.keys(textL.summary.sections||{}).some(function(k){ return textL.summary.sections[k].total; })){
        textL.note='no transactions in this period'; lgFinalize(textL);
      }
      else { var na=lgNoActivity(tp, textL); if(na) textL=lgFinalize(na); else { textUnread=textL.unclaimed||textUnread; textL=null; } }
    }
    }catch(e){ err=String(e&&e.message||e); textL=null; }
    // not reconciled: the pages read again by position (lgGeometryRead) -- a summary whose figures
    // are not on their labels' lines, a table whose column titles are not recognised
    // (a file that also reads as an online printout gives way only to a statement that reconciles in full)
    if(!(textL && textL.status==='verified') && Array.isArray(tp) && tp.some(function(p){ return p && p.hasText; }) && geoAllowed()){
      var G=lgGeometryRead(tp, textL); lastGeo={ pages:tp, bases:G ? G.bases : [], refused:G ? G.refused : null };
      if(G && G.ledger && (G.ledger.status==='verified' || !(isPrintout || (textL && textL.cls!=='statement')))) textL=G.ledger;
    }
    return textL;
  }
  // Every reading of the file, in order of trust; lgChooseReading keeps the best (see there).
  var mdSrc=f.ocrMarkdown || f.ledgerMarkdown || null;
  // the text layer's and Mac OCR's readings (for the page splice), and whether any reading
  // before the fallbacks had rows: a fallback then replaces it only when it reconciles at
  // least partly, never on a tie among readings that break
  var textRead=null, ocrRead=null, hadRows=false;
  // the page splice's reading, and a note from the optical repair for the reading it ran on
  var hybridRead=null, opticNote=null, opticBase=null;
  // the readings by position of the text layer and of Mac OCR's pages (lastGeo, kept as each was
  // read), and why none was taken, for a file nothing reads
  var textGeo=null, ocrGeo=null, geoNote=null;
  function seen(X){ if(X && X.rows && X.rows.length) hadRows=true; return X; }
  // the page sources a fallback reader tries: the text layer, then Mac OCR's pages; the
  // better reading wins (lgReadingBetter) and a verified one ends the search
  function pageSources(){
    var srcs=[]; if((f.pages||[]).some(function(p){ return p && p.hasText; })) srcs.push(f.pages);
    if(f.ocrPages && f.ocrPages.length) srcs.push(f.ocrPages);
    if(!srcs.length && f.pages) srcs.push(f.pages);
    return srcs;
  }
  // Mac OCR's other readings, tried on the readings by position of the OCR pages that break, when no
  // other reading that breaks was there to try them on (at most 60 patched readings in all). One is
  // taken only when every reading confirmed gives the same rows.
  function geoOptical(withText){
    var G=ocrGeo; if(!G || !G.bases || !G.bases.length) return null;
    var pp=f.ocrPages.map(withText), got=[], tried=0, tu=textUnread, e0=err, lg0=lastGeo;
    for(var i=0; i<G.bases.length && tried+27<=60; i++){ var R=lgResolveOpticalBreaks(G.bases[i], pp, readPages);
      if(!R) continue; tried+=R.tried; if(R.ledger) got.push(R.ledger); else if(R.note && !geoNote) geoNote=R.note; }
    textUnread=tu; err=e0; lastGeo=lg0;
    var vs=[]; got.forEach(function(X){ var v=X.rows.map(function(r){ return r.page+'|'+r.date+'|'+r.signed; }).join(';'); if(vs.indexOf(v)<0) vs.push(v); });
    if(vs.length>1){ geoNote='Mac OCR alternative readings reconcile the columns read by position more than one way ('+vs.length+' readings); none taken'; return null; }
    return got[0]||null;
  }
  function bestOfSources(read){
    var srcs=pageSources(), best=null;
    for(var i=0;i<srcs.length;i++){ var X=read(srcs[i]); if(X && lgReadingBetter(X, best)) best=X; if(best && best.status==='verified') break; }
    return best;
  }
  var L=lgChooseReading([
    // the text layer: when it reconciles, it is proven and always wins
    { name:'text layer', read:function(){ if(f.type!=='pdf') return null; lastGeo=null; var X=readPages(f.pages); textGeo=lastGeo;
        if(X && X.status==='verified' && f.ocrMarkdown) X.note='text layer reconciled; OCR output not used for the ledger'; textRead=X; return seen(X); } },
    // Mac OCR pages carry text positions like a text layer, so they are read the same way
    { name:'OCR pages', read:function(){ lastGeo=null; ocrRead=f.ocrPages ? readPages(f.ocrPages) : null; ocrGeo=lastGeo && lastGeo.pages===f.ocrPages ? lastGeo : null; return seen(ocrRead); } },
    // neither reconciled: pages spliced from the two readings (lgHybridPages)
    { name:'hybrid pages', read:function(){
        if(f.type!=='pdf' || !Array.isArray(f.pages) || !Array.isArray(f.ocrPages) || f.pages.length!==f.ocrPages.length || f.pages.length<2) return null;
        var tu=textUnread, e0=err, H=lgHybridPages(f.pages, f.ocrPages, readPages, textRead, ocrRead, f.suspectText ? true : (f.suspectPages||[]));
        textUnread=tu; err=e0; hybridRead=H; return seen(H); } },
    // still breaking: Mac OCR's other readings of the amounts (lgResolveOpticalBreaks), on the
    // better of the OCR reading and the splice; a page that also has a text layer offers that
    // layer's figures as alternatives too
    { name:'optical alternatives', read:function(){
        if(!Array.isArray(f.ocrPages) || !f.ocrPages.length) return null;
        var tp=Array.isArray(f.pages) && f.pages.length===f.ocrPages.length ? f.pages : null, B=null, pp=null;
        function withText(op, i){ return tp && tp[i] && tp[i].hasText && op && lgTextPageTrusted(f, i) ? lgMergeAlts(op, tp[i], 'text layer') : op; }
        if(ocrRead && ocrRead.status==='breaks'){ B=ocrRead; pp=f.ocrPages.map(withText); }
        if(tp && hybridRead && hybridRead.status==='breaks' && Array.isArray(hybridRead.hybridPages) && (!B || lgReadingBetter(hybridRead, B))){
          B=hybridRead; pp=tp.map(function(p, i){ return hybridRead.hybridPages.indexOf(i+1)>=0 ? withText(f.ocrPages[i], i) : p; }); }
        if(!B) return seen(geoOptical(withText));
        var tu=textUnread, e0=err, R=lgResolveOpticalBreaks(B, pp, readPages);
        textUnread=tu; err=e0;
        if(!R) return null;
        if(R.note){ opticNote=R.note; opticBase=B; }
        var X=R.ledger;
        if(X && B.hybridPages){ X.hybridPages=B.hybridPages; X.note='OCR used on p. '+B.hybridPages.join(', ')+(X.note ? '; '+X.note : ''); }
        return seen(X); } },
    // a DecisionLogic report exported as text: its tables reflowed into paragraphs
    { name:'DecisionLogic text', final:true, read:function(){ if(!mdSrc || f.ocrMarkdown) return null; var d=lgParseDecisionLogicText(mdSrc); return seen(d ? lgFinalize(d) : null); } },
    // OCR output or statement text as markdown tables: replaces the text layer only when it
    // checks out better (verified, or partial against a text layer that is neither)
    { name:'markdown tables', read:function(){ if(!mdSrc) return null; var o=lgParseOcrTables(mdSrc, f.ocrMarkdown?'ocr-tables':'statement-text');
        if(o.rows && o.rows.length) return seen(lgFinalize(o)); ocrUnread=o.unclaimed||null; return null; } },
    // the fixed layouts one by one, on the text layer and on Mac OCR's pages (a scan with no
    // text layer gives them Mac OCR's pages only)
    { name:'fixed layouts', read:function(){
        var sd=bestOfSources(function(fp){ var X=lgParseCuSections(fp)||lgParseShareDraft(fp)||lgParseShareBlocks(fp)||lgParseCards(fp)||lgParseStackedRows(fp)||lgParseAmtDateBal(fp)||lgParseDayMonth(fp)||lgParseCreditDebitColumns(fp); return X ? lgFinalize(X) : null; });
        return sd && (!hadRows || lgReadingRank(sd)>=2) ? sd : null; } },
    // the general reader, only for a file that reads as a statement: never for a contract, a
    // report or a scan (soft: a label read from rows lgDocRows did not see; it still gets its try)
    { name:'general reader', read:function(){ if(!f.pages && !f.ocrPages) return null;
        var dk0=null; if(f.type==='pdf'){ try{ dk0=lgDocKind(f); }catch(e){} }
        if(dk0 && dk0.status!=='unparsed' && !dk0.soft) return null;
        var grs=[], hasOcr=!!(f.ocrPages && f.ocrPages.length);
        function readAll(pp){ [[false,false,false],[true,false,false],[false,true,false],[true,true,false],[false,false,true],[false,false,false,true]].forEach(function(o){
            var g=lgParseDatedRecords(pp,o[0],o[1],o[2],o[3]); if(g){ lgFinalize(g); g._brk=lgBreakTotal(g); grs.push(g); } }); }
        if(f.pages && ((f.pages||[]).some(function(p){ return p && p.hasText; }) || !hasOcr)) readAll(f.pages);
        if(hasOcr && !grs.some(function(g){ return g.status==='verified'; })) readAll(f.ocrPages);
        grs.sort(function(a,b){ return lgReadingBetter(b, a) ? 1 : lgReadingBetter(a, b) ? -1 : a._brk-b._brk; });
        var gr=grs[0]; if(gr){
        var mostly=lgChainMostlyHolds(gr);
        if((gr.status==='verified' || gr.status==='partial' || (gr.status==='breaks' && mostly) || (gr.status==='untestable' && gr.rows.every(function(r){ return r.signSource==='printed' || r.signSource==='described' || r.signSource==='convention'; })))
           && (!hadRows || lgReadingRank(gr)>=2)) return gr; }
        return null; } }
  ], function(e){ err=String(e&&e.message||e); });
  // (a note on why no other reading was taken goes only on the reading it was about, once chosen)
  if(L && opticNote && L===opticBase) L.note=(L.note ? L.note+'; ' : '')+opticNote;
  if(!L){
    // Nothing read: say what the file is (a statement layout not yet handled, a scan that needs
    // OCR, or another document) so non-statements are not counted as reader failures.
    var U={ cls:'unparsed', rows:[], checks:[], status:'unparsed', period:null, account:null, error:err, unclaimed:(ocrUnread&&ocrUnread.length?ocrUnread:textUnread)||[] };
    if(f.type==='pdf' && !err){ try{ var D=lgDocKind(f); if(D){ U.status=D.status; if(D.kind) U.docKind=D.kind; U.note=(D.status==='not-statement'?'not a bank statement ('+D.kind+'): ':D.status==='needs-ocr'?'needs OCR: ':'statement layout not read: ')+D.why; } }catch(e){} }
    // a picture, or a PDF pdf.js could not open, has no text until OCR reads it
    if(!f.ocrPages && !f.ocrMarkdown && (f.pdfOpenFailed || f.type==='image')){ U.status='needs-ocr'; U.note='needs OCR: '+(f.pdfOpenFailed?'pdf.js cannot open this PDF ('+f.pdfOpenFailed+'); Mac OCR reads it with PDFKit':(f.misnamed||'an image')+', with no text layer'); }
    // (why a reading by position was not taken)
    if(f.type==='spreadsheet' && !err && !U.note) U.note='no transaction table found in '+f.sheetCount+' sheet'+(f.sheetCount===1?'':'s');
    var gn=geoNote || (ocrGeo && ocrGeo.refused) || (textGeo && textGeo.refused);
    if(gn) U.note=(U.note ? U.note+'; ' : '')+gn;
    return U;
  }
  return L;
}

/* ---------- what an unread file is ---------- */
// Run only on a file no reader produced rows from. Answers one question: does this look like a
// bank statement or account printout that the readers missed ('unparsed'), a scan with no text
// layer ('needs-ocr'), or some other document ('not-statement', with a label: credit report,
// funding contract, application...)? Checked on FUNDED: 398 of 399 PDFs the readers did read
// come out as statements here, so a statement is rarely hidden as "not a statement".
// Order: a page with both a beginning and an ending balance and dated rows is always a
// statement; then a document type named on page 1 (credit bureau, contract, application...)
// unless the file also has heavy banking vocabulary and many dated rows; then banking
// vocabulary or many dated rows; anything else is another document.
var LG_DOC_KINDS=[
  ['credit report', /\b(equifax|experian|transunion|tradelines?|credit score)\b/ig, true],
  ['background report', /data provided to you by the application|\bCLEAR\b report|consumer reporting agency/ig, true],
  ['application', /\b(application|applicant)\b|business information|legal\/corporate name|business legal name|pre-qualification/ig, true],
  ['ACH authorization form', /\bach (debit )?authorization|authorization for direct deposit/ig, true],
  ['funding contract', /purchase and sale of\s+(future\s+)?(receivables|receipts)|addendum to the agreement|merchant cash advance|revenue purchase|future receivables|security agreement|promissory note|loan agreement|\bguarant(y|or)\b|financing disclosure|sales.based financing|commercial financing|offer summary|authorization agreement\s+for\s+(automated|ach)|merchant agreement|settlement agreement/ig, true],
  ['payoff / funder letter', /payoff\s+(letter|statement|amount|quote)|zero\s+balance\s+letter|good\s+through|renewal\s+payoff|remaining\s+loan/ig, true],
  ['funding analysis', /behavioral read/ig, true],
  ['check copy or payment voucher', /CHECK NO\.:[\s\S]{0,80}ISSUE DATE:/ig, true],
  ['account verification letter', /full account and routing number|account verification letter|bank verification letter/ig, true],
  ['payment processor report', /\bacct_[A-Za-z0-9]{8,}\b|^balance summary$/igm, true],
  ['merchant processing statement', /\bmerchant statement\b|\bmanual refunds\b|\bmerchant (id|number|no\.?)\s*:|\binterchange\b|\bcard processing\b/ig, true],
  ['tax return', /\bform (1120|1040|1065)|\bschedule c\b|\btax return\b|\bw-2\b|\b1099-?k\b/ig, true],
  ['ID document', /driver'?s? licen[cs]e|\bpassport\b|identification card/ig, true],
  ['corporate record', /articles of (organization|incorporation)|certificate of (formation|good standing|incorporation|organization)|operating agreement|secretary of state|\bUCC\b/ig, false],
  ['receivables / invoice report', /\baging\b|\binvoices?\b|\breceivables?\b|\bbalance due\b/ig, false],
  ['financial report', /profit (and|&) loss|balance sheet|income statement|general ledger/ig, false],
  ['voided check', /\bvoid(ed)?\b/ig, false]];
var LG_DOC_BEG=/\b(beginning|opening|previous|starting|prior)( statement| ledger)? balance\b|\bbalance (forward|last statement)\b/i;
var LG_DOC_END=/\b(ending|closing|new|current|resulting)( statement| ledger)? balance\b|\bbalance this statement\b/i;
var LG_DOC_BANK=/\b(available balance|current balance|ledger balance|statement period|account statement|account summary|account activity|transaction (history|details|search)|posted|pending|routing number|account number|checking|savings|deposits?|withdrawals?|debits?|credits?|posting date|post date|previous balance|statement of account|statement dates?|transactions?|daily balance|running balance|date range)\b/ig;
// (a long reference number may lead the date: "202609030 9/3/2026 PREAUTHO ..."; a printout may
// print the month and the day on lines of their own: "AUG" / "31")
var LG_DOC_ROW=/^\s*(?:\d{6,}\s+)?(\d{1,2}[\/-]\d{1,2}([\/-]\d{2,4})?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(, \d{4})?)\b/i;
// A dated row: a line starting with a date, with an amount on it or on one of the next 7 lines.
function lgDocRows(lines){ var n=0; for(var i=0;i<lines.length;i++) if(LG_DOC_ROW.test(lines[i]) || (/^\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*$/i.test(lines[i]) && /^\s*\d{1,2}\s*$/.test(lines[i+1]||''))){ for(var j=i;j<Math.min(lines.length,i+8);j++) if(/\d\.\d{2}\b|^\s*-\d[\d,]*\s*$/.test(lines[j])){ n++; break; } } return n; }
// A PDF whose text layer reads but does not reconcile: its checks break, or it reads as a
// statement with dated rows or unread lines that no reader took. Mac OCR re-reads its rendered
// pages (fileOcrNeed 'unreconciled', macOcrPlan). Not for a non-statement, a statement read with
// no checks to test (untestable), one with no amounts printed, or one account split from a file.
function lgTextUnreconciled(f){
  if(!f || f.type!=='pdf' || f.splitFrom) return false;
  var hasPages=Array.isArray(f.pages) && f.pages.some(function(p){ return p && p.hasText; });
  if(!hasPages && !f._ledger) return false;
  var L=lgFileLedger(f);
  if(!L) return false;
  if(L.status==='breaks') return true;
  if(L.status!=='unparsed' || L.docKind) return false;
  if((L.unclaimed||[]).length>0) return true;
  var lines=[]; (f.pages||[]).forEach(function(p){ (p&&p.lines||[]).forEach(function(l){ lines.push(l.text||''); }); });
  return lgDocRows(lines)>=1;
}
function lgDocKind(f){
  var pages=(f.ocrPages&&f.ocrPages.length)?f.ocrPages:(f.pages||[]);
  var texts=pages.map(function(p){ return (p.lines||[]).map(function(l){ return l.text; }); });
  if(f.ocrMarkdown && !(f.ocrPages&&f.ocrPages.length)) texts=[String(f.ocrMarkdown).split('\n')];
  if(!texts.length) return null;
  // a page "has text" when it carries more than a running header: 8+ lines or 300+ characters
  // (an online printout can keep its title as text and its table as an image); a one-page file
  // needs only some text
  var withText=texts.filter(function(t){ var n=t.join('').replace(/\s/g,'').length; return n>30 && (texts.length<2 || t.length>=8 || n>=300); }).length;
  // (one account split out of a statement keeps every page, most of them holding only the other
  // accounts' lines: the whole file's text layer was already checked before the split)
  if(withText*2<texts.length && !f.splitFrom) return { status:'needs-ocr', why:(texts.length-withText)+' of '+texts.length+' page(s) have no text layer or only a header' };
  // a one-page image whose text layer is only a scanner stamp or e-sign footer ("Scanned with CamScanner"): a scanned
  // check or ID that OCR must read. Not after OCR (its own sparse lines would send it back), and not when the few lines
  // already name a document kind or banking terms.
  var P0=f.prov && f.prov.pages && f.prov.pages[0], t0=texts.length===1 ? texts[0].join('\n') : '';
  if(texts.length===1 && !f.splitFrom && !(f.ocrPages&&f.ocrPages.length) && !f.ocrMarkdown && P0 && P0.images>0 && texts[0].length<8 && t0.replace(/\s/g,'').length<300
    && !t0.match(LG_DOC_BANK) && !LG_DOC_KINDS.some(function(K){ K[1].lastIndex=0; var hit=K[1].test(t0); K[1].lastIndex=0; return hit; }))
    return { status:'needs-ocr', why:'one scanned page whose text layer is only a stamp or footer' };
  // a text layer whose font map is broken reads as symbols (see suspectPages)
  var broken=brokenTextLevel(f, texts.length);
  if(!(f.ocrPages&&f.ocrPages.length) && (broken==='whole' || broken==='most')) return { status:'needs-ocr', why:(broken==='whole'?'the text layer':(f.suspectPages.length+' of '+texts.length+' page(s)'))+' does not read as words (broken font map)' };
  var all=texts.map(function(t){ return t.join('\n'); }), text=all.join('\n'), head=all.slice(0,3).join('\n'), p1=all[0]||'';
  // digits the font map scrambles too ("1',500.00", "$8.,634.46)" -- Bank of America eStatements
  // whose letters also read "B'nk o- A e™ic'"): the figures cannot be trusted, OCR reads the page
  var garbled=(text.match(/\d',\d{3}\.\d\d|'\d{1,3},\d{3}\.\d\d|\.,\d{3}\.\d\d|\d'\d,\d{3}\.\d\d/g)||[]).length;
  if(!(f.ocrPages&&f.ocrPages.length) && garbled>=5) return { status:'needs-ocr', why:garbled+' figures with scrambled digits in the text layer (broken font map)' };
  if(texts.some(function(t,i){ return LG_DOC_BEG.test(all[i]) && LG_DOC_END.test(all[i]) && lgDocRows(t)>=3; })) return { status:'unparsed', why:'a page has a beginning balance, an ending balance and dated rows' };
  function count(re,s){ re.lastIndex=0; return (s.match(re)||[]).length; }
  var nRows=lgDocRows([].concat.apply([],texts));
  // an online banking page with balances and no transaction list (account details, an accounts
  // overview, a balance report), or one transaction's detail view
  if(nRows<2 && !(LG_DOC_BEG.test(text)&&LG_DOC_END.test(text))){
    if(count(/\bposting date\b/ig,text)===1 && /transaction details/i.test(text)) return { status:'not-statement', kind:'single transaction detail', soft:true, why:'one transaction\'s detail page, no account activity' };
    if(/\b(available|current|ledger|accessible) balance\b/i.test(text) && !/\bstatement period\b/i.test(text)) return { status:'not-statement', kind:'account balance page', soft:true, why:'balances only, no transaction list' };
  }
  var bureau=count(LG_DOC_KINDS[0][1],head);
  var p1k=(bureau>=3||/(equifax|experian|transunion)\s*credit report\b/i.test(p1))?LG_DOC_KINDS[0]:null; for(var k=1;!p1k&&k<LG_DOC_KINDS.length;k++){ var K=LG_DOC_KINDS[k]; if(count(K[1],p1)){ p1k=K; break; } }
  var vocab={}; (head.match(LG_DOC_BANK)||[]).forEach(function(w){ vocab[w.toLowerCase()]=1; }); var bank=Object.keys(vocab).length;
  var rows=lgDocRows([].concat.apply([],texts.slice(0,12)));
  if(p1k && p1k[2] && (p1k[0]==='credit report' || bank<7 || rows<15)) return { status:'not-statement', kind:p1k[0], why:'page 1 reads as a '+p1k[0] };
  // an activity list printed without its amount column (cut off at the page's right edge): many
  // dated lines, almost no figures -- nothing a reader or OCR can recover from this file
  var datedLines=[].concat.apply([],texts).filter(function(t){ return LG_DOC_ROW.test(t); }).length, figs=(text.match(/\d\.\d\d\b/g)||[]).length;
  if(bank>=3 && datedLines>=10 && figs*5<datedLines) return { status:'unparsed', kind:'no amounts printed', why:datedLines+' dated lines but '+figs+' figures: the amount column was not printed (cut off at the page edge); print it in landscape or export a CSV' };
  if((LG_DOC_BEG.test(text)&&LG_DOC_END.test(text)) || (bank>=3&&rows>=3) || bank>=4 || (!p1k&&rows>=10&&bank>=1)) return { status:'unparsed', why:bank+' banking terms, '+rows+' dated rows' };
  var kind=p1k?p1k[0]:null; if(!kind) for(var m=0;m<LG_DOC_KINDS.length;m++) if(count(LG_DOC_KINDS[m][1],head) && (m>0||bureau>=3)){ kind=LG_DOC_KINDS[m][0]; break; }
  // a check without VOID printed (or read): its bottom line carries a valid ABA routing number (lgMicrLine, src/packet-identity.js)
  if(!kind && [].concat.apply([],texts).some(function(t){ return lgMicrLine(t); })) kind='voided check';
  return { status:'not-statement', kind:kind||'other document', why:'no statement summary, '+bank+' banking terms, '+rows+' dated rows' };
}

/* ---------- (4a) a DecisionLogic report whose tables were reflowed into paragraphs ---------- */
// exparsed's own markdown export of a DecisionLogic PDF (and other text dumps of one) runs each
// table together: "Date Codes Description Category Amount Balance 9/21/2026 bd, Online Transfer to
// CHK ...8681 ... 09/21 Transfers ($700.00) $4,639.32 9/21/2026 QT 1433 ...". Each transaction starts
// at a full date and carries its amount and running balance as a pair of figures ("($700.00)" is a
// withdrawal); the words after that pair, up to the next date, are the rest of its description. The
// summary's "Deposits/Credits" and "Withdrawals/Debits" and the "Calendar View" months are kept for
// the printout checks. A multi-account report gives the first account's activity; the note names
// how many others it holds.
function lgParseDecisionLogicText(md){
  if(!/DecisionLogic/i.test(String(md).slice(0,400))) return null;
  var t=lgNorm(String(md).replace(/\n---\n/g,' ')), HDR=/Date Codes Descrip\S*(?: ?on)? Category Amount Balance/ig, segs=[], m;
  while((m=HDR.exec(t))) segs.push({ start:m.index, body:m.index+m[0].length });
  if(!segs.length) return null;
  segs.forEach(function(sg, k){ var end=k+1<segs.length?segs[k+1].start:t.length, cal=t.indexOf('Calendar View', sg.body); sg.end=(cal>=0 && cal<end)?cal:end; sg.head=t.slice(k?segs[k-1].end:0, sg.start); });
  var sg=segs[0], seg=t.slice(sg.body, sg.end), MONEY='(\\(\\$[\\d,]+\\.\\d\\d\\)|-?\\$[\\d,]+\\.\\d\\d)';
  var PAIR=new RegExp(MONEY+' '+MONEY), dates=[], dr=/(?:^| )(\d{1,2})\/(\d{1,2})\/(\d{4})(?= )/g;
  while((m=dr.exec(seg))) dates.push({ at:m.index+(m[0][0]===' '?1:0), iso:m[3]+'-'+lgPad(+m[1])+'-'+lgPad(+m[2]), len:m[0].trim().length });
  var rows=[];
  dates.forEach(function(d, i){ var chunk=seg.slice(d.at+d.len, i+1<dates.length?dates[i+1].at:seg.length), p=chunk.match(PAIR);
    // (a full date inside a description, with no figures after it, belongs to the row before)
    if(!p){ if(rows.length) rows[rows.length-1].desc=lgNorm(rows[rows.length-1].desc+' '+d.iso+' '+chunk).slice(0,200); return; }
    var c=lgCents(p[1]), neg=/^\(|^-/.test(p[1]);
    rows.push({ date:d.iso, kind:neg?'debit':'credit', section:neg?'debit':'credit', cents:Math.abs(c), signed:neg?-Math.abs(c):Math.abs(c), balance:lgCents(p[2]),
                desc:lgNorm(chunk.slice(0,p.index)+' '+chunk.slice(p.index+p[0].length)).replace(/^[a-z]{2},?\s+/,'').slice(0,200), page:1, signSource:'printed' }); });
  if(rows.length<3) return null;
  var H={}, hd=sg.head, hm;
  if((hm=hd.match(/Deposits\/Credits \$?([\d,]+\.\d\d)/))) H['Deposits/Credits']=lgCents(hm[1]);
  if((hm=hd.match(/Withdrawals\/Debits \(?\$?([\d,]+\.\d\d)\)?/))) H['Withdrawals/Debits']=lgCents(hm[1]);
  if((hm=hd.match(/Current Balance (\(?-?\$[\d,]+\.\d\d\)?)/))) H['current balance']=lgCents(hm[1]);
  var monthly=[], cal=t.slice(sg.end, sg.end+4000), cr=new RegExp('\\b('+'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec'+') (\\d{4}) \\(?-?\\$[\\d,]+\\.\\d\\d\\)? \\d+ \\d+ (\\$[\\d,]+\\.\\d\\d) (\\(\\$[\\d,]+\\.\\d\\d\\)|\\$[\\d,]+\\.\\d\\d)','g');
  if(/^ ?Calendar View/.test(cal)) while((m=cr.exec(cal))) monthly.push({ month:m[2]+'-'+lgPad(LG_MONTHS[m[1].toLowerCase()]), deposits:lgCents(m[3]), withdrawals:Math.abs(lgCents(m[4])) });
  var acct=(sg.head.match(/Account Number \.{3}(\d{4})/)||[])[1]||null, ds=rows.map(function(r){ return r.date; }).sort();
  return { cls:'printout', layout:'decisionlogic-text', period:{ start:ds[0], end:ds[ds.length-1] }, account:acct, rows:rows, headerBalances:H, summary:null, daily:null, filter:null,
           truncated:false, coverageFlags:[], viewMeta:{ monthly:monthly }, note:'DecisionLogic report read from its text'+(segs.length>1?'; this report also covers '+(segs.length-1)+' other account(s), not read':'') };
}

/* ---------- (4b) a statement period with no activity ---------- */
// Banks still send a statement for a month with no transactions: the beginning and ending
// balances are equal and nothing is listed ("** No activity this statement period **", or just
// the two balances). The summary reader often misses them because the labels or the period are
// printed oddly: "Opening Ledger Balance" / "Ending Ledger Balance" (Chase commercial),
// "Beginning balance (6/30/2026)" with "This statement: July 31, 2026" (City National),
// "Beginning Balance on May 1 $ 136.00" (U.S. Bank), a one-row summary table (Wells Fargo).
// Read only when the balances match, at most one dated line carries an amount, and the file has
// at most 8 non-zero figures (balances and averages), so a statement with unread activity is
// never reported as empty.
function lgNoActivity(pages, X){
  var lines=[].concat.apply([], pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return lgNorm(l.text); }); }));
  var t=lines.join('\n').replace(/\*\*/g,''), S=(X&&X.summary)||{ sections:{} };
  if(Object.keys(S.sections||{}).some(function(k){ return S.sections[k].total; })) return null;
  // (dated balance lines are not activity: "08/01 Balance Forward $0.00" / "08/31 Your FREE BUSINESS CHECKING-
  // ENORTH Ending Balance $0.00" -- Numerica)
  if(lgDocRows(lines.filter(function(l){ return !/\b(?:Balance Forward|(?:Opening|Beginning|Previous|Starting|Ending|Closing)(?: Ledger)? Balance)\b/i.test(l); }))>1) return null;
  var nz=(t.match(/\$?\s?(?:\d{1,3}(?:,\d{3})*|\d*)\.\d\d\b/g)||[]).filter(function(x){ return lgCents(x); }).length;
  if(nz>8) return null;
  var M='\\$?\\s?((?:\\d{1,3}(?:,\\d{3})*|\\d*)\\.\\d\\d)', D='(?:\\s*\\(\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}\\)|\\s+on\\s+'+LG_MON+'\\s+\\d{1,2}(?:,?\\s+\\d{4})?)?';
  var beg=S.beginning, end=S.ending, m;
  if(beg==null && (m=t.match(new RegExp('\\b(?:(?:Opening|Beginning|Previous|Starting)(?: Ledger)? Balance|Balance Forward)'+D+'\\s*'+M,'i')))) beg=lgCents(m[1]);
  if(end==null && (m=t.match(new RegExp('\\b(?:Ending|Closing|Current)(?: Ledger)? Balance'+D+'\\s*'+M,'i')))) end=lgCents(m[1]);
  // a one-row summary table: "Beginning balance Total credits Total debits Ending balance" over its figures
  if(beg==null || end==null){ for(var i=0;i<lines.length-1;i++) if(/beginning balance.*ending balance/i.test(lines[i])){
    var f=(lines[i+1].match(/\$?(?:\d{1,3}(?:,\d{3})*|\d*)\.\d\d\b/g)||[]);
    if(f.length>=2 && f.slice(1,-1).every(function(x){ return !lgCents(x); })){ beg=lgCents(f[0]); end=lgCents(f[f.length-1]); }
    break; } }
  if(beg==null || end==null || beg!==end) return null;
  var period=lgFindPeriod(t), a, b;
  function next(d){ var x=new Date(d+'T00:00:00Z'); x.setUTCDate(x.getUTCDate()+1); return x.toISOString().slice(0,10); }
  if(!period){
    var last=t.match(/\bLast statement:\s*([A-Za-z]+\.? \d{1,2},? \d{4})/i), cur=t.match(/\bThis statement:\s*([A-Za-z]+\.? \d{1,2},? \d{4})/i);
    if(last && cur && (a=lgParseLongDate(last[1])) && (b=lgParseLongDate(cur[1]))) period={ start:next(a), end:b };
  }
  if(!period && (m=t.match(/Beginning balance \((\d{1,2}\/\d{1,2}\/\d{2,4})\)[\s\S]{0,400}?Ending balance \((\d{1,2}\/\d{1,2}\/\d{2,4})\)/i)) && (a=lgDateIso(m[1])) && (b=lgDateIso(m[2]))) period={ start:next(a), end:b };
  if(!period && (m=t.match(new RegExp('Beginning Balance on ('+LG_MON+') (\\d{1,2})\\b[\\s\\S]{0,200}?Ending Balance on ('+LG_MON+' \\d{1,2},? \\d{4})','i'))) && (b=lgParseLongDate(m[3]))){
    var mo=LG_MONTHS[m[1].replace(/\.$/,'').toLowerCase()], y=+b.slice(0,4); if(mo>+b.slice(5,7)) y--;
    if(mo) period={ start:y+'-'+lgPad(mo)+'-'+lgPad(+m[2]), end:b };
  }
  if(!period || period.start>period.end) return null;
  return { cls:'statement', layout:'no-activity', period:period, account:lgFindAccount(t), rows:[], summary:{ beginning:beg, ending:end, sections:{} }, daily:{}, unclaimed:[], note:'no transactions in this period' };
}

/* ---------- (4c) amount, then date, then balance on each row ---------- */
// Fremont Bank: "Description Transaction Amount Date Balance", rows "JPMorgan Chase Ext Trnsfr
// 29879689893 -1,200.00 08/06 34,062.23" (a withdrawal printed with "-"), opened by "BALANCE LAST
// STATEMENT 07/31 5,262.23" and closed by "BALANCE THIS STATEMENT 08/31 7,681.17". The summary line
// under "Balance Last Statement Credits Debits Balance This Statement" gives counts and totals:
// "$5,262.23 (5) $65,012.00 (13) $62,593.06 $7,681.17".
function lgParseAmtDateBal(pages){
  var lines=[].concat.apply([], pages.map(function(pg,pi){ return (pg.lines||[]).map(function(l){ return { t:lgNorm(l.text), page:pi+1 }; }); }));
  if(!lines.some(function(l){ return /^Description Transaction Amount Date Balance$/i.test(l.t); })) return null;
  var text=lines.map(function(l){ return l.t; }).join('\n'), period=lgFindPeriod(text); if(!period) return null;
  var M='(-?[\\d,]*\\d\\.\\d\\d)', ROW=new RegExp('^(.*?) '+M+' (\\d{1,2}\\/\\d{1,2}) '+M+'$');
  var rows=[], beg=null, end=null, agg=null, m;
  lines.forEach(function(l, i){
    if((m=l.t.match(new RegExp('^BALANCE LAST STATEMENT \\d{1,2}\\/\\d{1,2} '+M+'$','i')))){ beg=lgCents(m[1]); return; }
    if((m=l.t.match(new RegExp('^BALANCE THIS STATEMENT \\d{1,2}\\/\\d{1,2} '+M+'$','i')))){ end=lgCents(m[1]); return; }
    if(/^Balance Last Statement Credits Debits Balance This Statement$/i.test(l.t) && lines[i+1] && (m=lines[i+1].t.match(/^\$?([\d,]+\.\d\d) \((\d+)\) \$?([\d,]+\.\d\d) \((\d+)\) \$?([\d,]+\.\d\d) \$?(-?[\d,]+\.\d\d)$/)))
      agg={ credit:{ count:+m[2], total:lgCents(m[3]) }, debit:{ count:+m[4], total:lgCents(m[5]) } };
    if(beg==null || end!=null) return;
    if((m=l.t.match(ROW))){ var c=lgCents(m[2]), neg=c<0;
      rows.push({ date:lgIsoFromMMDD(m[3], period), section:neg?'wd':'dep', kind:neg?'debit':'credit', cents:Math.abs(c), signed:c, balance:lgCents(m[4]), desc:m[1], page:l.page, mixed:true, signSource:'printed' }); }
  });
  if(rows.length<2 || beg==null || end==null) return null;
  return { cls:'statement', layout:'amount-date-balance', period:period, account:lgFindAccount(text), rows:rows, summary:{ beginning:beg, ending:end, sections:{}, aggregate:agg }, daily:{}, unclaimed:[] };
}

/* ---------- (4d) the day on its own line, the month on the next ---------- */
// Jefferson Bank prints each row's date across two lines: "01" over "APR Deposit $5,085.00", or
// the day leading the row and the month under it: "03 Check# 11649 $368.05" over "APR". Rows sit
// in "Deposits & Other Credits", "Other Items - Charges" and "Checks"; "Daily Balance" lists
// "4/01 $22,659.65" three to a line. Summary: "Previous Balance", "17 Deposits/Credits
// $234,094.33", "90 Checks /Debits $214,617.89", "Service Charge $10.00", "Current Balance".
// Reading stops at "*** End of Statement ***" (check images follow).
function lgParseDayMonth(pages){
  var lines=[].concat.apply([], pages.map(function(pg,pi){ return (pg.lines||[]).map(function(l){ return { t:lgNorm(l.text), page:pi+1 }; }); }));
  var text=lines.map(function(l){ return l.t; }).join('\n'), period=lgFindPeriod(text); if(!period) return null;
  var MON='(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)', AMT=/\$?(-?[\d,]*\d\.\d\d)$/, m;
  function money(re){ var x=text.match(re); return x?lgCents(x[x.length-1]):null; }
  var beg=money(/^Previous Balance \$?(-?[\d,]+\.\d\d)/m), end=money(/^Current Balance \$?(-?[\d,]+\.\d\d)/m);
  var cr=text.match(/^(\d+) Deposits\/Credits \$?([\d,]+\.\d\d)/m), db=text.match(/^(\d+) Checks ?\/ ?Debits \$?([\d,]+\.\d\d)/m), sc=money(/^Service Charge \$?([\d,]+\.\d\d)/m);
  if(beg==null || end==null || !cr || !db) return null;
  var rows=[], daily={}, sec=null, last=null;
  for(var i=0;i<lines.length;i++){ var t=lines[i].t, pg=lines[i].page, nx=lines[i+1]?lines[i+1].t:'';
    if(/\*\*\* End of Statement \*\*\*/i.test(t)) break;
    if(/^Deposits & Other Credits$/i.test(t)){ sec='credit'; last=null; continue; }
    if(/^Other Items - Charges$|^Checks$/i.test(t)){ sec='debit'; last=null; continue; }
    if(/^Daily Balance$/i.test(t)){ sec='daily'; last=null; continue; }
    if(!sec) continue;
    if(sec==='daily'){ var re=/(\d{1,2}\/\d{1,2}) \$?(-?[\d,]+\.\d\d)/g, d; while((d=re.exec(t))){ var iso=lgIsoFromMMDD(d[1], period); if(iso) daily[iso]={ cents:lgCents(d[2]), page:pg }; } continue; }
    // "01" + "APR desc $amt", or "08desc" + "APR $amt", or "03 Check# n $amt" + "APR"
    var dm=t.match(/^(\d{1,2})(?!\d)\s*(.*)$/), mm=nx.match(new RegExp('^'+MON+'\\b\\s*(.*)$'));
    if(dm && +dm[1]>=1 && +dm[1]<=31 && mm){
      var body=lgNorm(dm[2]+' '+mm[2]), a=body.match(AMT); i++;
      if(!a){ last=null; continue; }
      var c=Math.abs(lgCents(a[1])), date=lgIsoFromMMDD(lgPad(LG_MONTHS[mm[1].toLowerCase()])+'/'+lgPad(+dm[1]), period);
      if(!c){ last=null; continue; }   // ("Check# 10001 $0.00": printed, not counted by the bank)
      last={ date:date, section:sec==='credit'?'dep':'wd', kind:sec, cents:c, signed:sec==='credit'?c:-c, desc:lgNorm(body.slice(0, a.index)), page:pg, mixed:true, signSource:'printed' };
      rows.push(last); continue; }
    // a wrapped description; page numbers, footers and the scrambled barcode lines are not
    if(last && /^[A-Za-z0-9 ,.#*&'\/:-]+$/.test(t) && !/^Page \d+$|^\d{6,}$/.test(t) && !AMT.test(t) && last.desc.length<160) last.desc=lgNorm(last.desc+' '+t);
  }
  if(rows.length<2) return null;
  return { cls:'statement', layout:'day-month', period:period, account:lgFindAccount(text), rows:rows,
           summary:{ beginning:beg, ending:end, sections:{}, serviceCharge:sc, aggregate:{ credit:{ count:+cr[1], total:lgCents(cr[2]) }, debit:{ count:+db[1], total:lgCents(db[2]) } } },
           daily:daily, unclaimed:[] };
}

/* ---------- (4e) deposits and withdrawals in their own columns, placed by position ---------- */
// Wells Fargo's online activity printed from a browser: "Date Description Deposits/Credits
// Withdrawals/Debits Ending Daily Balance", rows "07/14/26 BUSINESS TO BUSINESS ACH ... $ 1,852.30
// $ 2,226.28" with the "$" and the figure as separate pieces, the description wrapping onto the lines
// under it, and the balance only on a day's last row. A figure's column is the header whose right
// edge is nearest the figure's right edge (the columns are right-aligned). Rows under "Pending
// Transactions" are pending until "Posted Transactions". Header balances and the "Totals" line
// are kept for the printout checks.
function lgParseCreditDebitColumns(pages){
  var cols=null, m;
  pages.some(function(pg){ return (pg.lines||[]).some(function(l){
    var its=l.items||[], f=function(re){ return its.filter(function(it){ return re.test(lgNorm(it.s)); })[0]; };
    var dc=f(/^deposits\s*\/\s*credits$/i), wd=f(/^withdrawals\s*\/\s*debits$/i), bl=f(/^(ending daily balance|balance)$/i);
    if(dc && wd){ cols=[['credit', lgItemRight(dc)], ['debit', lgItemRight(wd)]].concat(bl?[['balance', lgItemRight(bl)]]:[]); return true; }
    return false; }); });
  if(!cols) return null;
  var rows=[], cur=null, pend=false, H={}, text=pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  function colOf(x){ var best=null, bd=Infinity; cols.forEach(function(c){ var d=Math.abs(c[1]-x); if(d<bd){ bd=d; best=c[0]; } }); return best; }
  pages.forEach(function(pg, pi){ (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text), its=l.items||[];
    if(/^Pending Transactions$/i.test(t)){ pend=true; cur=null; return; }
    if(/^Posted Transactions$/i.test(t)){ pend=false; cur=null; return; }
    if((m=t.match(/^Totals \$ ?([\d,]+\.\d\d) \$ ?([\d,]+\.\d\d)$/i))){ H['Deposits/Credits']=lgCents(m[1]); H['Withdrawals/Debits']=lgCents(m[2]); cur=null; return; }
    if((m=t.match(/^(Current posted balance|Ending collected balance(?: as of \S+)?) \$ ?([\d,]+\.\d\d)$/i))){ H[m[1].toLowerCase()]=lgCents(m[2]); return; }
    var d=its.length && lgNorm(its[0].s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if(d){ var amt=null, kind=null, bal=null, desc=[], neg=false;
      its.slice(1).forEach(function(it){ var s=lgNorm(it.s), g;
        if(s==='$') return;
        if(/^[−–-]$/.test(s)){ neg=true; return; }   // ("- $ 291.52": a negative balance, the sign apart)
        if(lgIsMoney(s)){ var k=colOf(lgItemRight(it)), v=lgCents(s)*(neg?-1:1); neg=false; if(k==='balance') bal=v; else if(amt==null){ amt=v; kind=k; } return; }
        // (a figure glued to the description: "ACH Payroll$575.84")
        if((g=s.match(/^(.*?)\$([\d,]+\.\d\d)$/)) && amt==null){ desc.push(g[1]); amt=lgCents(g[2]); kind=colOf(lgItemRight(it)); return; }
        desc.push(s); });
      cur=null; if(amt==null || !kind || kind==='balance') return;
      var iso=(d[3].length===2?'20'+d[3]:d[3])+'-'+lgPad(+d[1])+'-'+lgPad(+d[2]), c=Math.abs(amt);
      cur={ date:pend?'PENDING':iso, kind:kind, section:pend?'pending':kind, cents:c, signed:kind==='credit'?c:-c, balance:bal, desc:lgNorm(desc.join(' ')), page:pi+1, signSource:'printed', pending:pend };
      rows.push(cur); return; }
    if(cur && its.length && its[0].x>80 && !/^(Totals|Date )/i.test(t) && cur.desc.length<160) cur.desc=lgNorm(cur.desc+' '+t);
  }); });
  if(rows.length<3) return null;
  var dates=rows.filter(function(r){ return r.date!=='PENDING'; }).map(function(r){ return r.date; }).sort();
  return { cls:'printout', layout:'credit-debit-columns', period:dates.length?{ start:dates[0], end:dates[dates.length-1] }:null, account:lgFindAccount(text), rows:rows,
           headerBalances:H, summary:null, daily:null, filter:null, truncated:false, coverageFlags:[], viewMeta:{}, note:null };
}

/* ---------- (5b) credit-union account sections with counted totals ---------- */
// Valley Strong CU: an account prints "BUS PLUS CHECKING BEGINNING BALANCE $1,422.56-", "46 TOTAL
// CREDITS $201,471.70-", "290 TOTAL DEBITS $200,116.68-" and "ENDING BALANCE $2,777.58-", then a
// "DATE DEBIT TRANSACTION DESCRIPTION ... AMOUNT" section of rows "06/04 WITHDRAWAL $3,950.00-" and a
// "DATE CREDIT TRANSACTION DESCRIPTION" section of rows "06/04 DEPOSIT ... $2,500.00", with no
// running balance. The "-" after every summary figure is printed on positive balances too, so it is
// dropped: a balance that really is negative then fails the roll-forward check. A left-margin mark
// can sit before a row's date ("CLT 06/08 DRAFT ...", "00500595406/08 DRAFT ...", "13/76 06/17 ..."),
// so the date is the first valid MM/DD on the line. "SUMMARY BY CHECK NUMBER" and "FEES PAID" end a section. One
// account per page set: a statement with several is split first (lgSplitAccounts).
function lgParseCuSections(pages){
  var text=pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  if(!/\bDATE (?:DEBIT|CREDIT) TRANSACTION DESCRIPTION\b/.test(text) || !/^\d+ TOTAL (?:CREDITS|DEBITS) /m.test(text)) return null;
  var period=lgFindPeriod(text), pm;
  if(!period && (pm=text.match(/STATEMENT FOR (\d\d)\/(\d\d)\/(\d{4}) - (\d\d)\/(\d\d)\/(\d{4})/))) period={ start:pm[3]+'-'+pm[1]+'-'+pm[2], end:pm[6]+'-'+pm[4]+'-'+pm[5] };
  if(!period) return null;
  var M='\\$?([\\d,]+\\.\\d\\d)-?$', beg=[], end=[], agg={}, rows=[], sec=null, last=null, m;
  var BEG=new RegExp('BEGINNING BALANCE '+M), END=new RegExp('ENDING BALANCE '+M), TOT=new RegExp('^(\\d+) TOTAL (CREDITS|DEBITS) '+M);
  pages.forEach(function(pg, pi){ last=null; (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text), its=l.items||[];
    if((m=t.match(BEG))){ beg.push(lgCents(m[1])); sec=null; last=null; return; }
    if((m=t.match(TOT))){ agg[m[2]==='CREDITS'?'credit':'debit']={ count:+m[1], total:lgCents(m[3]) }; return; }
    if((m=t.match(END))){ end.push(lgCents(m[1])); return; }
    // (a margin mark can be glued to the header too: "1DATE CREDIT TRANSACTION DESCRIPTION")
    if((m=t.match(/DATE (DEBIT|CREDIT) TRANSACTION DESCRIPTION\b/))){ sec=m[1]==='DEBIT'?'debit':'credit'; last=null; return; }
    if(/SUMMARY BY CHECK NUMBER|^FEES PAID\b/.test(t)){ sec=null; last=null; return; }
    if(!sec) return;
    if((m=t.match(/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01]) (.+?) \$([\d,]+\.\d\d)(-?)$/))){
      var c=lgCents(m[4]); if(c==null) return;
      last={ date:lgIsoFromMMDD(m[1]+'/'+m[2], period), kind:sec, section:sec==='credit'?'dep':'wd', cents:c, signed:sec==='credit'?c:-c, balance:null,
             desc:lgNorm(m[3]), page:pi+1, signSource:'printed' };
      rows.push(last); return; }
    // a description's second line sits in the description column, with no date and no figure
    if(last && its.length && its[0].x>55 && its[0].x<80 && !/\d\.\d\d/.test(t) && last.desc.length<160) last.desc=lgNorm(last.desc+' '+t);
  }); });
  if(beg.length!==1 || end.length!==1 || !rows.length) return null;
  return { cls:'statement', layout:'cu-sections', period:period, account:lgFindAccount(text), rows:rows,
           summary:{ beginning:beg[0], ending:end[0], sections:{}, aggregate:agg }, daily:{}, unclaimed:[], note:null };
}

/* ---------- (5) credit-union share statements in whole cents ---------- */
// "08 03 6 EFT MERCHANT BANKCD ;080326;FEE 9790- 1622876": month, day, last digit of the year,
// description, amount and running balance printed in cents with no decimal point ("-" after an
// amount is a withdrawal). Each share runs from "... PREVIOUS BALANCE n" to "... NEW SHARE
// BALANCE n" (Ouachita Valley FCU); the share with the most rows is the ledger. Read only when
// no other reader found rows, and only in this exact shape.
function lgParseShareDraft(pages){
  var text=pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  var period=lgFindPeriod(text); if(!period){ var pm=text.match(/\b(\d{2})-(\d{2})-(\d{2}) (\d{2})-(\d{2})-(\d{2})\b/); if(pm) period={ start:'20'+pm[3]+'-'+pm[1]+'-'+pm[2], end:'20'+pm[6]+'-'+pm[4]+'-'+pm[5] }; }
  if(!period) return null;
  var blocks=[], cur=null, last=null;
  pages.forEach(function(pg,pi){ (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text), m;
    if((m=t.match(/^(\d\d) (\d\d) \d (.+?) PREVIOUS BALANCE (\d+)(-?)$/))){ cur={ name:m[3], beg:(m[5]?-1:1)*(+m[4]), end:null, rows:[] }; blocks.push(cur); last=null; return; }
    if(!cur) return;
    if((m=t.match(/^(\d\d) (\d\d) \d NEW (?:SHARE |DRAFT |LOAN )?BALANCE (\d+)(-?)$/))){ cur.end=(m[4]?-1:1)*(+m[3]); cur=null; last=null; return; }
    if((m=t.match(/^(\d\d) (\d\d) \d (.+?) (\d+)(-?) (\d+)(-?)$/))){
      var c=+m[4], neg=!!m[5]; last={ date:lgIsoFromMMDD(m[1]+'/'+m[2], period), section:neg?'wd':'dep', kind:neg?'debit':'credit', cents:c, signed:neg?-c:c, balance:(m[7]?-1:1)*(+m[6]), desc:m[3], page:pi+1, mixed:true, signSource:'printed' };
      cur.rows.push(last); return; }
    if(last && /^[A-Z0-9&;:#.,'\/ -]+$/.test(t) && !/\d{3,}$/.test(t)) last.desc=lgNorm(last.desc+' '+t);
  }); });
  var b=blocks.filter(function(x){ return x.rows.length && x.end!=null; }).sort(function(a,c){ return c.rows.length-a.rows.length; })[0];
  if(!b) return null;
  return { cls:'statement', layout:'share-cents', period:period, account:lgFindAccount(text), rows:b.rows, summary:{ beginning:b.beg, ending:b.end, sections:{} }, daily:{}, unclaimed:[],
           note:blocks.length>1?'share "'+b.name+'" read; '+(blocks.length-1)+' other share(s) on the statement not read':null };
}

/* ---------- one statement, several accounts ---------- */
// A credit-union statement prints each account under its own heading ("REGULAR SAVINGS - 0000",
// "BUSINESS INTEREST CHECKING - 0011", "BUSINESS NON-INTEREST CHECKING - 0012", "... - 0011
// (Continued)" on later pages), each with its own
// Previous / Ending Balance. Read as one ledger, the second account's rows land in the first
// one's checks. Returns one page set per account (page numbers kept; each page keeps only that
// account's lines), or null unless two or more accounts carry dated rows. Lines above the first
// heading (name, address, period) go to every account, except lines with amounts: the
// all-accounts balance summary would give each account the wrong opening balance.
var LG_ACCT_HEAD_RE=/(?:^|\s)([A-Z][A-Z&'\/ -]*?(?:CHECKING|SAVINGS|MONEY MARKET|SHARE DRAFT|SHARES?)) - (\d{4})(?: \(Continued\))?$/;
// A second heading style (Valley Strong CU): the first page lists "BUS PLUS CHECKING ID 0002 $2,777.58-"
// for each account, and each account's section opens with "BUS PLUS CHECKING BEGINNING BALANCE
// $1,422.56-" with no number. The n-th section of a name is the n-th listed account of that name.
var LG_ACCT_ID_LIST_RE=/^([A-Z][A-Z&'\/ -]*?) ID (\d{4}) \$?[\d,]+\.\d\d-?/;
var LG_ACCT_SECTION_BEG_RE=/^([A-Z][A-Z&'\/ -]*?) BEGINNING BALANCE \$?[\d,]+\.\d\d-?$/;
// A third style (Numerica CU): one member number, a share per store, "FREE BUSINESS CHECKING-E WENAT ID: 10".
var LG_ACCT_ID_HEAD_RE=/^([A-Z][A-Z&'\/ -]*?(?:CHECKING|SAVINGS|MONEY MARKET|SHARE DRAFT|SHARES?)(?:-? ?[A-Z&' ]*?)?) ID: (\d{2,4})$/;
// A fourth (Chase, Wells Fargo): each account's section names its own full number, "L & E PALLETS AND
// LUMBER, INC. Account Number: 000003799680815", "Statement period activity summaryAccount number:
// 2910038443 (primary account)". A masked number ("xxxxxx9901", on every page) opens nothing.
var LG_ACCT_NUM_HEAD_RE=/(?:\b|summary)Account Number: ?(\d{8,17})(?: ?\(primary account\))?$/i;
// A fifth (a credit union): each share's heading line carries its beginning balance, "BUSINESS CHECKING ID 0001
// BEGINNING BALANCE $1,000.00", "SHARE ID 76 REGULAR SAVINGS BEGINNING BALANCE $25.00"; tried after the others.
// The share number repeats from member to member, so the share's key carries the member's too (lgShareKey).
var LG_ACCT_ID_BEG_RE=/^([A-Z][A-Z&'\/ -]*?) ID:? (\d{2,4})(?: ([A-Z][A-Z&'\/ -]*?))? BEGINNING BALANCE:? (-?\$?-?[\d,]+\.\d\d-?)$/;
function lgSplitAccounts(pages){
  if(!pages || !pages.length) return null;
  var accts={}, order=[], cur=null, pre=[], listed=[];
  pages.forEach(function(pg){ (pg.lines||[]).forEach(function(l){ var m=lgNorm(l.text).match(LG_ACCT_ID_LIST_RE); if(m) listed.push({ name:m[1], id:m[2] }); }); });
  pages.forEach(function(pg,pi){ (pg.lines||[]).forEach(function(l,li){
    var t=lgNorm(l.text), m=t.match(LG_ACCT_HEAD_RE), k=null, label=null;
    // the all-accounts table after the last share ("Your Account Balances as of 06/30/2026") belongs to no share
    if(order.length && /^Your Account Balances as of\b/i.test(t)){ cur=null; return; }
    if(m){ k=m[2]; label=lgNorm(m[1])+' - '+k; }
    else if((m=t.match(LG_ACCT_ID_HEAD_RE))){ k=m[2]; label=lgNorm(m[1])+' ID '+k; }
    else if((m=t.match(LG_ACCT_NUM_HEAD_RE))){ k=m[1].replace(/^0+(?=\d{4})/,''); label='account ...'+k.slice(-4); }
    else if(listed.length && (m=t.match(LG_ACCT_SECTION_BEG_RE))){
      var hit=listed.filter(function(x){ return !x.used && x.name===m[1]; })[0];
      if(hit){ hit.used=true; k=hit.id; label=hit.name+' - '+k; }
    }
    if(!k && (m=t.match(LG_ACCT_ID_BEG_RE))){ k=m[2]; label=lgNorm(m[1]+(m[3]?' '+m[3]:''))+' ID '+k; }
    if(k){ cur=k; if(!accts[cur]){ accts[cur]={ id:cur, label:label, lines:{}, rows:0 }; order.push(cur); } }
    // (only lines above the first share go to every share; nothing after the shares end does)
    if(!cur){ if(!order.length && !/\d\.\d\d(?!\d)/.test(l.text)) pre.push(pi+':'+li); return; }
    var A=accts[cur]; (A.lines[pi]=A.lines[pi]||[]).push(li); if(lgLooksLikeRow(l.text)) A.rows++;
  }); });
  var withRows=order.filter(function(k){ return accts[k].rows>0; });
  if(withRows.length<2) return null;
  var preSet={}; pre.forEach(function(k){ preSet[k]=1; });
  return order.map(function(k){ var A=accts[k];
    var ps=pages.map(function(pg,pi){ var keep={}; (A.lines[pi]||[]).forEach(function(li){ keep[li]=1; });
      var c=Object.assign({}, pg); c.lines=(pg.lines||[]).filter(function(l,li){ return keep[li] || preSet[pi+':'+li]; }); return c; });
    ps.prov=pages.prov; return { id:A.id, label:A.label, pages:ps, rows:A.rows }; });
}

/* ---------- one file, several statements ---------- */
// Months scanned or saved into one file (KeyBank: July "page 1 of 6", August "page 1 of 7", September
// "page 1 of 8" in one 19-page scan): each "page 1 of N" after the first opens the next statement.
// Returns one page set per statement (page numbers kept; pages outside it left empty), or null unless
// two or more of them carry dated rows.
function lgSplitStatements(pages){
  if(!pages || pages.length<2) return null;
  var starts=[];
  pages.forEach(function(pg,pi){ if((pg.lines||[]).some(function(l){ return /\bpage:? 1 of \d+\b/i.test(lgNorm(l.text)); })) starts.push(pi); });
  if(starts.length<2) return null;
  if(starts[0]!==0) starts.unshift(0);
  var segs=starts.map(function(s,i){ var e=i+1<starts.length?starts[i+1]:pages.length;
    var rows=0, text=[]; for(var pi=s;pi<e;pi++) (pages[pi].lines||[]).forEach(function(l){ if(lgLooksLikeRow(l.text)) rows++; text.push(l.text); });
    return { s:s, e:e, rows:rows, period:lgFindPeriod(text.join('\n')) }; });
  if(segs.filter(function(g){ return g.rows>0; }).length<2) return null;
  return segs.map(function(g,i){
    var ps=pages.map(function(pg,pi){ return (pi>=g.s && pi<g.e) ? pg : Object.assign({}, pg, { lines:[] }); }); ps.prov=pages.prov;
    var id=g.period ? g.period.end : 'statement '+(i+1);
    return { id:id, label:'statement '+(g.period?g.period.start+' .. '+g.period.end:(i+1))+' (pages '+(g.s+1)+'-'+g.e+')', pages:ps, rows:g.rows, statement:true }; });
}

/* ---------- (6) credit-union share blocks with a running balance ---------- */
// Credit-union core statements (MAC FCU, Dirigo FCU, Greenville FCU): each share runs from
// "07/01 ID 13 BUSINESS DRAFT PLUS Balance Forward 335712.25" (or "Previous Balance",
// "Beginning Balance") to "07/31 Ending Balance 15041.37" (or "New Balance"); each row is
// "MM/DD[/YYYY] [MM/DD] description amount balance", a withdrawal marked by a leading "-" or a
// trailing "-" ("346.18-335366.07"). Lines after a row without amounts are its description.
// The share with the most rows is the ledger; the others are named in the note. Read only when
// no other reader found rows.
function lgParseShareBlocks(pages){
  var text=pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  var period=lgFindPeriod(text);
  if(!period){ var pm=text.match(/^\s*(\d\d)\/(\d\d)\/(\d\d) +(\d\d)\/(\d\d)\/(\d\d)\s*$/m); if(pm) period={ start:'20'+pm[3]+'-'+pm[1]+'-'+pm[2], end:'20'+pm[6]+'-'+pm[4]+'-'+pm[5] }; }
  if(!period) return null;
  var D='(\\d\\d\\/\\d\\d(?:\\/\\d{2,4})?)', M='(-?[\\d,]*\\d\\.\\d\\d)(-?)';
  var BEG=new RegExp('^'+D+'(?: \\d\\d\\/\\d\\d)? (?:ID (\\S+) (.*?) ?)?(?:Balance Forward|Previous Balance|Beginning Balance) '+M+'$','i');
  var END=new RegExp('^'+D+' (?:Ending|New) Balance '+M+'$','i');
  var ROW=new RegExp('^'+D+'(?: \\d\\d\\/\\d\\d)? (.*?) ?'+M+' ?'+M+'$');
  function iso(d){ var m=d.split('/'); return m.length===3?(m[2].length===2?'20'+m[2]:m[2])+'-'+m[0]+'-'+m[1]:lgIsoFromMMDD(d,period); }
  function amt(s,trail){ var c=lgCents(s); return c==null?null:(trail?-Math.abs(c):c); }
  var blocks=[], cur=null, last=null, name=null;
  pages.forEach(function(pg,pi){ last=null; (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text), m;
    if((m=t.match(/^ID (\S+) - (.+?)(?: \(Continued\))?(?: Dividends Paid.*)?$/i))){ name=m[1]+' '+m[2]; last=null; return; }
    if((m=t.match(BEG))){ cur={ name:m[2]?m[2]+' '+m[3]:(name||'share'), beg:amt(m[4],m[5]), end:null, rows:[] }; blocks.push(cur); last=null; return; }
    if(!cur) return;
    if((m=t.match(END))){ cur.end=amt(m[2],m[3]); cur=null; last=null; return; }
    if((m=t.match(ROW))){
      var c=amt(m[3],m[4]), bal=amt(m[5],m[6]); if(c==null||bal==null) return;
      var neg=c<0;
      last={ date:iso(m[1]), section:neg?'wd':'dep', kind:neg?'debit':'credit', cents:Math.abs(c), signed:c, balance:bal, desc:m[2]||(neg?'Withdrawal':'Deposit'), page:pi+1, mixed:true, signSource:'printed' };
      cur.rows.push(last); return; }
    if(/Continued|^Page \d|^\d{1,3},\d{3}$/i.test(t)){ last=null; return; }
    if(last && t && !/\d\.\d\d-?$/.test(t) && last.desc.length<160) last.desc=lgNorm(last.desc+' '+t);
  }); });
  var b=blocks.filter(function(x){ return x.rows.length && x.end!=null && x.beg!=null; }).sort(function(a,c){ return c.rows.length-a.rows.length; })[0];
  if(!b) return null;
  var others=blocks.filter(function(x){ return x!==b && x.rows.length; });
  return { cls:'statement', layout:'share-blocks', period:period, account:lgFindAccount(text), rows:b.rows, summary:{ beginning:b.beg, ending:b.end, sections:{} }, daily:{}, unclaimed:[],
           note:'share "'+b.name+'" read'+(others.length?'; '+others.length+' other share(s) with activity not read ('+others.map(function(x){ return x.name+': '+x.rows.length+' rows'; }).join(', ')+')':'') };
}

/* ---------- (7) online activity printed as cards ---------- */
// A phone-width online banking page prints each transaction as a card of labelled lines
// (Bank of America): "Posting date 04/29/2026" (or "Processing" for a pending one),
// "Description ...", "Type Bank Charge", "Amount -$10.00", "Available balance -$647.43".
// The balance after each card is the running balance, so the chain checks every row. Read only
// when no other reader found rows, and only with three or more complete cards.
function lgParseCards(pages){
  var rows=[], cur=null, mode=null, n=0;
  function done(){ if(cur && cur.cents!=null){ rows.push(cur); n++; } cur=null; mode=null; }
  // (a narrower print puts each label on a line of its own: "Posting date" / "04/27/2026")
  pages=pages.map(function(pg){ var L=pg.lines||[], out=[];
    for(var i=0;i<L.length;i++){ var t=lgNorm(L[i].text);
      if(/^(Posting date|Post date|Description|Type|Amount|Available balance|Running balance)$/i.test(t) && L[i+1]){ out.push({ text:t+' '+lgNorm(L[i+1].text), items:L[i].items }); i++; }
      else out.push(L[i]); }
    return { lines:out }; });
  pages.forEach(function(pg,pi){ (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text), m;
    if(/^https?:\/\//i.test(t) || /^\d{1,2}\/\d{1,2}\/\d{2}, \d{1,2}:\d\d [AP]M\b/.test(t)) return;
    // (the browser's page number can run into the date at a page break: "Posting date 10/16/20261")
    if((m=t.match(/^(?:Posting date|Post date|Date)\s+(\d{1,2}\/\d{1,2}\/(?:\d{4}(?=\d{0,3}$)|\d{2})|Processing|Pending)\d{0,3}$/i))){ done();
      cur={ date:/^\d/.test(m[1])?lgUSDate(m[1]):'PENDING', desc:'', type:'', cents:null, balance:null, page:pi+1 }; return; }
    if(!cur) return;
    if((m=t.match(/^Description\s+(.*)$/i))){ cur.desc=m[1]; mode='desc'; return; }
    if((m=t.match(/^Type\s+(.*)$/i))){ cur.type=m[1]; mode=null; return; }
    // (a footnote mark printed against the figure, "-$400.001", is not part of it; the chain checks it)
    if((m=t.match(/^Amount\s+(\S+)$/i)) && !lgIsMoney(m[1])){ var fn=m[1].match(/^([−–-]?\$[\d,]*\d\.\d\d)\d$/); if(fn) m[1]=fn[1]; }
    if(m && /^Amount\s/i.test(t) && lgIsMoney(m[1])){ var c=lgCents(m[1]); cur.signed=c; cur.cents=Math.abs(c); cur.kind=c<0?'debit':'credit';
      cur.section=cur.date==='PENDING'?'pending':cur.kind; mode=null; return; }
    if((m=t.match(/^(?:Available balance|Running balance|Balance)\s+(\S+)$/i)) && lgIsMoney(m[1])){ cur.balance=lgCents(m[1]); done(); return; }
    if(/^(View\/Edit|Reconcile)$/i.test(t)){ mode=null; return; }
    if(mode==='desc') cur.desc=lgNorm(cur.desc+' '+t);
  }); });
  done();
  if(n<3) return null;
  var text=pages.slice(0,1).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  var acct=(text.match(/^[^\n]* - (\d{4})\s*$/m)||[])[1]||lgFindAccount(text);
  var dates=rows.filter(function(r){ return r.date!=='PENDING'; }).map(function(r){ return r.date; }).filter(Boolean).sort();
  return { cls:'printout', layout:'card-printout', period:dates.length?{ start:dates[0], end:dates[dates.length-1] }:null, account:acct||null, rows:rows,
           headerBalances:{}, summary:null, daily:null, filter:null, truncated:false, coverageFlags:[], viewMeta:{}, note:null };
}

/* ---------- (7b) phone-app activity, one transaction on three lines ---------- */
// A screenshot of a bank's app (U.S. Bank) prints each posted transaction as its amount ("$271.25",
// "+$8,500.00" for a deposit), then the date and payee ("10/08/2026 Fast"), then the balance after it
// ("-$270.95"), newest first; pending ones above "Posted" sit on one line ("10/20/2026 Fast $271.25").
// Read only when no other reader found rows, and only with five or more complete transactions.
function lgParseStackedRows(pages){
  var rows=[], cur=null, posted=false, n=0, M=/^([+−–-])?\s?\$\s?([\d,]+\.\d\d)$/, D=/^(\d{1,2}\/\d{1,2}\/\d{4})(?:\d{1,2}\/\d{1,2}\/\d{4})?\s+(.*\S)$/;
  pages.forEach(function(pg,pi){ (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text).replace(/^([+−–-]?\$\s?[\d,]+\.\d\d)\1$/,'$1'), m;   // (a figure read twice: "$1,000.00$1,000.00")
    if(/^posted$/i.test(t)){ posted=true; cur=null; return; }
    if(!posted){ var pm=t.match(/^(\d{1,2}\/\d{1,2}\/\d{4})(?:\d{1,2}\/\d{1,2}\/\d{4})?\s+(.*?)\s+([+−–-])?\$\s?([\d,]+\.\d\d)$/);
      if(pm){ var pc=lgCents(pm[4]), pk=pm[3]==='+'?'credit':'debit'; rows.push({ date:'PENDING', section:'pending', kind:pk, cents:pc, signed:pk==='credit'?pc:-pc, balance:null, desc:pm[2], page:pi+1 }); }
      return; }
    if((m=t.match(M))){
      var c=lgCents(m[2]);
      if(cur && cur.date){ cur.balance=(m[1]&&m[1]!=='+')?-c:c; rows.push(cur); n++; cur=null; return; }
      var k=m[1]==='+'?'credit':'debit'; cur={ section:k, kind:k, cents:c, signed:k==='credit'?c:-c, balance:null, desc:'', page:pi+1 }; return; }
    if(cur && !cur.date && (m=t.match(D)) && !/\d\.\d\d/.test(m[2])){ cur.date=lgUSDate(m[1]); cur.desc=m[2]; return; }
    // (Mac OCR can join the balance onto the date line: "10/19/2026 Eminent Funding $3,203.20")
    if(cur && !cur.date && (m=t.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+(.*?\S)\s+([+−–-])?\$\s?([\d,]+\.\d\d)$/)) && !/\d\.\d\d/.test(m[2])){
      cur.date=lgUSDate(m[1]); cur.desc=m[2]; var bc=lgCents(m[4]); cur.balance=(m[3]&&m[3]!=='+')?-bc:bc; rows.push(cur); n++; cur=null; return; }
    // (the payee read above its date line, which then holds only the date and balance:
    // "Transfer Withdrawal To Account 7055" / "10/06/2026 $3,231.82")
    if(cur && !cur.date && (m=t.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+([+−–-])?\$\s?([\d,]+\.\d\d)$/))){
      cur.date=lgUSDate(m[1]); cur.desc=cur.pre||''; delete cur.pre; var bc2=lgCents(m[3]); cur.balance=(m[2]&&m[2]!=='+')?-bc2:bc2; rows.push(cur); n++; cur=null; return; }
    if(cur && !cur.date && t && !/\d\.\d\d/.test(t) && !/^\d{1,2}\/\d{1,2}\/\d{4}/.test(t)){ cur.pre=lgNorm((cur.pre||'')+' '+t); return; }
    // (or the payee and balance above a line holding only the date: "Columbia Dist $12.37" / "10/01/2026")
    if(cur && !cur.date && cur.preBal==null && (m=t.match(/^([A-Za-z].*?\S)\s+([+−–-])?\$\s?([\d,]+\.\d\d)$/))){ cur.pre=lgNorm((cur.pre||'')+' '+m[1]); var pb=lgCents(m[3]); cur.preBal=(m[2]&&m[2]!=='+')?-pb:pb; return; }
    if(cur && !cur.date && cur.preBal!=null && (m=t.match(/^(\d{1,2}\/\d{1,2}\/\d{4})$/))){ cur.date=lgUSDate(m[1]); cur.desc=cur.pre||''; cur.balance=cur.preBal; delete cur.pre; delete cur.preBal; rows.push(cur); n++; cur=null; return; }
    if(cur && cur.date && t && !/\d\.\d\d/.test(t)){ cur.desc=lgNorm(cur.desc+' '+t); return; }
  }); });
  rows.forEach(function(r){ delete r.pre; delete r.preBal; });
  if(n<5) return null;
  var text=pages.slice(0,1).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  var acct=(text.match(/\.\.\.(\d{4})\b/)||[])[1]||lgFindAccount(text);
  var dates=rows.filter(function(r){ return r.date!=='PENDING'; }).map(function(r){ return r.date; }).filter(Boolean).sort();
  return { cls:'printout', layout:'stacked-rows', period:dates.length?{ start:dates[0], end:dates[dates.length-1] }:null, account:acct||null, rows:rows,
           headerBalances:{}, summary:null, daily:null, filter:null, truncated:false, coverageFlags:[], viewMeta:{}, note:null };
}

/* ---------- (8) any listing whose transactions start on a dated line ---------- */
// The last reader tried. Online banking pages printed from a browser come in many layouts, but
// nearly all list each transaction as a record that starts on a line beginning with its date
// ("06/30/2026", "Aug 18, 2026", "2026-08-18", or "AUG" / "31" on two lines) and carries the
// amount and, usually, the running balance after it. A record is everything up to the next
// dated line. Its first figure is the amount and, with two or more, its last is the balance.
// A printed sign ("-$12.50", "(12.50)", "+$3,067.00") gives the direction; otherwise the
// running balance settles it (lgSettleSigns). The result is used only when its checks pass
// (verified or partial), or when every direction was printed and there is nothing to check.
var LG_DR_MON='(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?';
// Lines put back together before records are read, for layouts that split a row's date or wrap
// it in page furniture:
//  - sidebar text glued to a full date ("Line of Credit08/06/2026 LUCKY STAR CAFE" -- Bluevine);
//  - the same text before every row's date ("1040 06/23/2026 ...", "9990196264 Puerto Plata Seafood
//    08/24/2026 ...": an account number and nickname in an export), when 5+ rows and at least half
//    of the mid-line dates share it;
//  - "Pending Sep 15, CHECKING" (Taylor Bank): the date first, the row marked pending;
//  - a weekday heading over a day's rows ("Thursday, February 5, 2026", then "-$596.70" /
//    "$679.15 Pending" / the description -- CNB);
//  - the month alone with the day glued to the amount a few lines down ("JUN" / "0020 From ..." /
//    "29$1,400.00 $1,403.62" -- Scott Credit Union);
//  - the month glued to the description, the amount next and the day after it ("AUGCASH APP*..." /
//    "-$200.00" / "31" -- the Buddy drivers printout).
function lgDrPrep(pages){
  var pre={}, nMid=0, D=/\d{1,2}\/\d{1,2}\/\d{2,4}/;
  pages.forEach(function(pg){ (pg.lines||[]).forEach(function(l){ var t=lgNorm(String(l.text||'').replace(/[\uE000-\uF8FF]/g,' ')), m=t.match(/^(\S.{0,58}?) (\d{1,2}\/\d{1,2}\/\d{2,4})\b/);
    if(m && !D.test(m[1])){ pre[m[1]]=(pre[m[1]]||0)+1; nMid++; } }); });
  var strip=Object.keys(pre).filter(function(k){ return pre[k]>=5 && pre[k]*2>=nMid; });
  // A sticky page header repeated on 3+ pages ("BUSINESS CHECKING $3,427.18", "******9362") is page
  // furniture: dropped where it stands alone, and its words and figure taken off a row it is glued
  // to ("BUSINESS CHECKINGAUGInternet transfer ... $3,427.18$3,000.00", "******936227Check #0 ...").
  // (same text at the same height on each page: a transaction repeated word for word -- the same
  // card purchase on several days -- lands at different heights)
  var onPages={}; pages.forEach(function(pg, pi){ var seen={}; (pg.lines||[]).forEach(function(l){ var t=lgNorm(l.text), key=t+'@'+Math.round((l.y||0)/3); if(t && !seen[key]){ seen[key]=1; (onPages[key]=onPages[key]||[]).push(pi); } }); });
  var stickyKeys=Object.keys(onPages).filter(function(k){ return onPages[k].length>=3; }).map(function(k){ return k.replace(/@-?\d+$/,''); });
  onPages={}; stickyKeys.forEach(function(t){ onPages[t]=[0,1,2]; });
  var sticky=Object.keys(onPages).filter(function(t){ return onPages[t].length>=3 && pages.length>=3 && t.length<=60 && !/^https?:|^Page \d|^\d{1,2}\/\d{1,2}\/\d{2},? \d/i.test(t) && (/^[A-Za-z][A-Za-z .&'-]+ \$[\d,]+\.\d\d$/.test(t) || /^[*X•]{3,}\d{3,}$/.test(t)); });
  // (only an account name with an unsigned balance, or an account mask: a payment repeated at the
  // same height on every page -- "$640.00", "CCD DLP FUND DAILY -$1,952.00" -- is a transaction)
  var stickyParts=sticky.map(function(t){ return { words:lgNorm(t.replace(/[+−–-]?\$[\d,]+\.\d\d/g,'')), money:t.match(/[+−–-]?\$[\d,]+\.\d\d/g)||[] }; });
  function unsticky(t){
    if(sticky.indexOf(t)>=0) return '';
    stickyParts.forEach(function(sp){ if(sp.words && t.indexOf(sp.words)===0 && t.length>sp.words.length){ t=t.slice(sp.words.length); sp.money.forEach(function(mn){ var k=t.lastIndexOf(mn); if(k>=0) t=t.slice(0,k)+' '+t.slice(k+mn.length); }); } });
    return lgNorm(t);
  }
  var MON3='(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)', monAlone=new RegExp('^'+MON3+'$'), monGlued=new RegExp('^(?:\\*+\\d+)?'+MON3+'(?:([A-Z0-9*#].*)| ([A-Z*#][A-Za-z].*))$');
  var weekday=new RegExp('^(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, ('+LG_MON+' \\d{1,2},? \\d{4})$','i'), money1=/^[+−–-]?\$[\d,]+\.\d\d$/;
  var day=null, furn=/^https?:\/\/|^\d{1,2}\/\d{1,2}\/\d{2},? \d{1,2}:\d\d ?[AP]M\b/i;
  // the first line of the next page that is not its print header (a row can break across pages)
  function nextPageLine(pi){ var L=(pages[pi+1]||{}).lines||[]; for(var k=0;k<L.length;k++){ var t=lgNorm(L[k].text); if(t && !furn.test(t)) return t; } return ''; }
  // (a "Pending" heading counts only when a "Posted" heading closes its section)
  var skipNext=null, pendingSec=false, hasPosted=pages.some(function(pg){ return (pg.lines||[]).some(function(l){ return /^Posted( transactions)?$/i.test(lgNorm(l.text)); }); });
  return pages.map(function(pg, pi){
    // (an icon font's private-use glyph can lead a row: Bluevine prints one before some dates)
    var src=(pg.lines||[]).map(function(l){ return { text:unsticky(lgNorm(String(l.text||'').replace(/[\uE000-\uF8FF]/g,' '))), y:l.y }; }).filter(function(x){ return x.text; }), out=[], m;
    // (a row whose day and balance line the previous page took)
    if(skipNext!=null){ var sk=src.findIndex(function(x){ return !furn.test(x.text); }); if(sk>=0 && src[sk].text===skipNext) src.splice(sk,1); skipNext=null; }
    for(var i=0;i<src.length;i++){ var t=src[i].text;
      strip.forEach(function(k){ if(t.indexOf(k+' ')===0) t=t.slice(k.length+1); });
      // a sign printed apart from its figure ("+ $3,000.00" -- U.S. Bank); rows under a "Pending"
      // heading, until "Posted", are pending
      t=t.replace(/^([+−–-]) (\$[\d,]+\.\d\d)$/, '$1$2');
      // a year glued to the day: "APR 292026 Posted" (First Horizon)
      t=t.replace(new RegExp('^('+MON3+' \\d{1,2})((?:19|20)\\d\\d)\\b','i'), '$1 $3');
      if(hasPosted && /^Pending( transactions)?$/i.test(t)){ pendingSec=true; continue; }
      if(/^Posted( transactions)?$/i.test(t)){ pendingSec=false; continue; }
      if(pendingSec && /^\d{1,2}\/\d{1,2}\/\d{4}\b/.test(t)) t=t+' PENDING';
      if((m=t.match(/^(.*?[A-Za-z])(\d{1,2}\/\d{1,2}\/\d{4}\b.*)$/)) && !/\d\/\d/.test(m[1])) t=m[2];
      if((m=t.match(new RegExp('^Pending ('+LG_MON+' \\d{1,2}\\b.*)$','i')))) t=m[1]+' PENDING';
      if((m=t.match(weekday))){ day=m[1]; continue; }
      if(day && money1.test(t)){ var nx=src.slice(i+1).filter(function(x){ return !furn.test(x.text); })[0], nt=nx?nx.text:nextPageLine(pi);
        if(/^[+−–-]?\$[\d,]+\.\d\d\b/.test(nt)) t=day+' '+t; }
      if(monAlone.test(t) && !(src[i+1] && /^\d{1,2}$/.test(src[i+1].text))){
        for(var j=i+1;j<=i+3 && j<src.length;j++){ var dm=src[j].text.match(/^(\d{1,2})([+−–-]?\$[\d,]+\.\d\d.*)$/);
          if(dm){ t=t+' '+dm[1]+' '+src.slice(i+1,j).map(function(x){ return x.text; }).join(' ')+' '+dm[2]; src.splice(i+1, j-i); break; }
          if(monAlone.test(src[j].text)) break; } }
      else if((m=t.match(monGlued)) && (m[2]=m[2]||m[3])){ var dd=null;
        for(var j2=i+1;j2<=i+2 && j2<src.length;j2++){ var dd=src[j2].text.match(/^(\d{1,2})\s*([+−–-]?\$[\d,]+\.\d\d(?: [+−–-]?\$[\d,]+\.\d\d)?)?$/), between=src.slice(i+1,j2);
          // (the day can also lead the wrapped end of the description: "165414 Merchant Category Code:
          // 6011-$1.00 $7,664.82" is day 16 -- two digits when they make a day, else one)
          var dg=!dd && src[j2].text.match(/^(\d+)(.*?)([+−–-]?\$[\d,]+\.\d\d(?: [+−–-]?\$[\d,]+\.\d\d)?)$/);
          if(dg){ var two=dg[1].length>=2 && +dg[1].slice(0,2)>=1 && +dg[1].slice(0,2)<=31, dy=dg[1].slice(0, two?2:1);
            if(+dy>=1){ dd=[null, dy, dg[3]]; between=between.concat([{ text:lgNorm(dg[1].slice(dy.length)+dg[2]) }]); } }
          if(dd && (dd[2] || (between.length && between.every(function(x){ return money1.test(x.text); })))){
            t=m[1]+' '+dd[1]+' '+m[2]+' '+between.map(function(x){ return x.text; }).join(' ')+(dd[2]?' '+dd[2]:''); src.splice(i+1, j2-i); dd='done'; break; } }
        // the row's last line on this page: its day and balance line opens the next page
        if(dd!=='done' && src.slice(i+1).every(function(x){ return furn.test(x.text) || money1.test(x.text); })){
          var nl=nextPageLine(pi), ng=nl.match(/^(\d+)\s*(.*?)([+−–-]?\$[\d,]+\.\d\d)$/);
          if(ng){ var two2=ng[1].length>=2 && +ng[1].slice(0,2)>=1 && +ng[1].slice(0,2)<=31, dy2=ng[1].slice(0, two2?2:1);
            if(+dy2>=1){ var mids=src.slice(i+1).filter(function(x){ return money1.test(x.text); }).map(function(x){ return x.text; });
              t=m[1]+' '+dy2+' '+m[2]+' '+mids.join(' ')+' '+lgNorm(ng[1].slice(dy2.length)+' '+ng[2])+' '+ng[3];
              src.splice(i+1, src.length-i-1, ...src.slice(i+1).filter(function(x){ return !money1.test(x.text); })); skipNext=nl; } } } }
      out.push({ text:lgNorm(t), y:src[i].y });
    }
    return { lines:out };
  });
}
function lgParseDatedRecords(pages, near, balFirst, after, mid){
  var all=pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  var yrs={}; (all.match(/\b20\d\d\b/g)||[]).forEach(function(y){ yrs[y]=(yrs[y]||0)+1; });
  var year=Object.keys(yrs).sort(function(a,b){ return yrs[b]-yrs[a]; })[0]||null;
  // (no four-digit year: a browser's print header "9/15/26, 1:16 PM" gives it)
  if(!year){ var y2=all.match(/\b\d{1,2}\/\d{1,2}\/(\d{2}),? \d{1,2}:\d\d/); if(y2) year='20'+y2[1]; }
  // a table whose only figure column is "Debit" (BridgeRock's export): every figure is a withdrawal
  // (only a header line made of column names and ending in "Debit" -- "Account Number Post Date
  // Check Description Debit" -- counts: a sentence such as "Description of debit card fees" is not one)
  var DO_COL=/^(?:account|number|no\.?|#|post|posted|posting|transaction|trans\.?|effective|value|date|check|chk|ref|reference|type|memo|category|description|debits?)$/i;
  var debitOnly=pages.some(function(pg){ return (pg.lines||[]).some(function(l){ var t=lgNorm(l.text), w=t.split(' ');
    return t.length<=80 && /\bdescription\b/i.test(t) && /\bdebits?$/i.test(t) && w.every(function(x){ return DO_COL.test(x); }); }); });
  // A figure clipped at its cell's edge ("–$2,609.5"), its last digit wrapped onto the line below at the
  // same place (M&T's online activity: "9/24/2026 INOVA PAYROLL OF TAX COL –$2,609.5" over "9/24/2026 ...
  // –$115.05 9 $12,176.06"): the digit goes back to the figure. Top to bottom, so each line first gets
  // its own digit back, then gives up the one it holds for the line above.
  pages=pages.map(function(pg){
    var L=(pg.lines||[]).map(function(l){ return { text:l.text, y:l.y, items:(l.items||[]).map(function(it){ return { s:it.s, x:it.x, w:it.w||0 }; }) }; }), moved=false;
    for(var k=0;k+1<L.length;k++){
      L[k].items.forEach(function(f){ var m=f.s.trim().match(/^[+−–-]?\$?[\d,]*\d\.(\d?)$/); if(!m) return; var need=2-m[1].length;
        var nx=L[k+1].items, di=-1; nx.forEach(function(it,ii){ if(di<0 && new RegExp('^\\d{'+need+'}$').test(it.s.trim()) && it.x>=f.x && it.x<=f.x+f.w+12) di=ii; });
        if(di>=0){ f.s=f.s.trim()+nx[di].s.trim(); nx.splice(di,1); moved=true; } });
    }
    if(!moved) return pg;
    L.forEach(function(l){ l.text=l.items.map(function(it){ return it.s; }).join(' '); });
    return { lines:L, hasText:pg.hasText, ocr:pg.ocr };
  });
  pages=lgDrPrep(pages);
  var reMDY=/^(?:[A-Za-z]{3}, )?(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d|,? \d{1,2}:\d\d)/, reISO=/^(\d{4})-(\d\d)-(\d\d)\b/;
  var reMon=new RegExp('^'+LG_DR_MON+' (\\d{1,2}),? ((?:19|20)\\d\\d)\\b','i'), reDayMon=new RegExp('^(\\d{1,2}) '+LG_DR_MON+',? ((?:19|20)\\d\\d)\\b','i');
  var reMonOnly=new RegExp('^'+LG_DR_MON+'$','i'), reMonDay=new RegExp('^'+LG_DR_MON+' (\\d{1,2})(?![\\d:]|,\\s?\\d)','i');
  function lineDate(t, next){ var r=lineDate0(t, next); if(r && r.iso){ var p=r.iso.split('-'); if(!(+p[1]>=1 && +p[1]<=12 && +p[2]>=1 && +p[2]<=31 && +p[0]>=1990 && +p[0]<=2099)) return null; } return r; }
  function lineDate0(t, next){ var m;
    if(/^\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d\d/.test(t)) return null;   // a browser's print header
    if((m=t.match(reMDY))) return { iso:(m[3].length===2?'20'+m[3]:m[3])+'-'+lgPad(+m[1])+'-'+lgPad(+m[2]), len:m[0].length };
    if((m=t.match(reISO))) return { iso:m[1]+'-'+m[2]+'-'+m[3], len:m[0].length };
    // "09-01-2026#" (Greater Texas FCU: "#" marks an effective-dated row)
    if((m=t.match(/^(\d{1,2})-(\d{1,2})-(\d{4})#?(?=\s|$)/))) return { iso:m[3]+'-'+lgPad(+m[1])+'-'+lgPad(+m[2]), len:m[0].length };
    if((m=t.match(reMon))) return { iso:m[3]+'-'+lgPad(LG_MONTHS[m[1].toLowerCase().replace(/\.$/,'')])+'-'+lgPad(+m[2]), len:m[0].length };
    if((m=t.match(reDayMon))) return { iso:m[3]+'-'+lgPad(LG_MONTHS[m[2].toLowerCase().replace(/\.$/,'')])+'-'+lgPad(+m[1]), len:m[0].length };
    // "02SEP2026" (HSBC) and "JAN01" (Digital FCU) print day and month with no space
    if((m=t.match(/^(\d{1,2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{4})\b/i))) return { iso:m[3]+'-'+lgPad(LG_MONTHS[m[2].toLowerCase()])+'-'+lgPad(+m[1]), len:m[0].length };
    if(year && (m=t.match(/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})\b/))) return { iso:year+'-'+lgPad(LG_MONTHS[m[1].toLowerCase()])+'-'+m[2], len:m[0].length };
    if(year && (m=t.match(reMonDay)) && LG_MONTHS[m[1].toLowerCase().replace(/\.$/,'')]) return { iso:year+'-'+lgPad(LG_MONTHS[m[1].toLowerCase().replace(/\.$/,'')])+'-'+lgPad(+m[2]), len:m[0].length };
    if(year && (m=t.match(reMonOnly)) && next && /^\d{1,2}$/.test(next.trim())) return { iso:year+'-'+lgPad(LG_MONTHS[m[1].toLowerCase().replace(/\.$/,'')])+'-'+lgPad(+next.trim()), len:t.length, eatNext:true };
    return null; }
  // Records by page. A line of figures only ("$1.81") belongs to the record above it, or (near) to
  // the dated line nearest it on the page (U.S. Bank prints a row's amount just above its date line
  // and its balance just below); a line with words continues the record above it. Both are tried. Figures read top to bottom, left to right.
  // (mid: each row spans three lines -- description and amount, then the date, then the category
  // and running balance, First Horizon's online view. The line just after a date is that row's; the
  // one or two before the next date are the next row's. The pieces are joined onto the date line
  // in that order, so the first figure is the amount and the last the balance.)
  if(mid) pages=pages.map(function(pg){
    var L=(pg.lines||[]).filter(function(l){ var t=l.text; return t && !/^https?:\/\//i.test(t) && !/^\d{1,2}\/\d{1,2}\/\d{2},? \d{1,2}:\d\d ?[AP]M\b/i.test(t); });
    var ds=[]; L.forEach(function(l,k){ if(lineDate(l.text, L[k+1]&&L[k+1].text)) ds.push(k); });
    if(ds.length<2) return pg;
    var out=L.slice(0, Math.max(0, ds[0]-1));
    ds.forEach(function(d, n){ var prevEnd=n?ds[n-1]:-1, nextD=n+1<ds.length?ds[n+1]:L.length;
      // (before: the line above the date, and the one above that only when the nearer one has no figure)
      var lo=n?prevEnd+2:0, before=d-1>=lo?[L[d-1]]:[], after=d+1<nextD && (n+1<ds.length?nextD-d-1>=2:true)?[L[d+1]]:[];
      if(before.length && !/\d\.\d\d\b/.test(before[0].text) && d-2>=lo) before.unshift(L[d-2]);
      if(n+1<ds.length && nextD-d-1===1 && !/[A-Za-z]{3}/.test(L[d+1].text.replace(/\$[\d,.]+/g,''))) after=[L[d+1]];
      var dt=lineDate(L[d].text), t=L[d].text;
      out.push({ text:lgNorm(t.slice(0,dt.len)+' '+before.map(function(x){ return x.text; }).join(' ')+' '+t.slice(dt.len)+' '+after.map(function(x){ return x.text; }).join(' ')), y:L[d].y }); });
    return { lines:out };
  });
  var recs=[], cur=null, buf=[], block=0, blockHasRows=false, closed=false;
  function isMoneyTok(s){ return lgIsMoney(s) && /[$.]/.test(s); }
  pages.forEach(function(pg,pi){ var L=pg.lines||[], pageRecs=[], loose=[];
    for(var k=0;k<L.length;k++){ var t=lgNorm(L[k].text);
      if(!t || /^https?:\/\//i.test(t) || /\bPage \d+ of \d+\b/i.test(t) && t.length<40 || /^\d{1,2}\/\d{1,2}\/\d{2},? \d{1,2}:\d\d ?[AP]M\b/i.test(t)) continue;
      // a date wrapped after the decade digit ("05/04/2" / "026 PREAUTHORIZED ...") is joined back
      // (the year can break after any digit: "05/04/2" / "026 ...", "04/13/202" / "6 CHECK ..." --
      // Premier; the next line gives exactly the digits the year still needs)
      var nx=L[k+1]&&lgNorm(L[k+1].text), wrap=t.match(/^(\d{1,2}\/\d{1,2}\/2\d{0,2})(?=\D|$)/), need=wrap?4-wrap[1].split('/')[2].length:0, nd=wrap&&nx&&nx.match(new RegExp('^\\d{'+need+'}'));
      if(wrap && nd){ t=wrap[1]+nd[0]+' '+t.slice(wrap[0].length)+' '+nx.slice(need).trim(); k++;
        // ...and a balance cut the same way ("$2,825." on the first line, "34" ending the second)
        // (cut before or after the point: "$2,825." ... "34", or "$10,077" ... ".48"; or between the
        // cents: "$100,166.3" ... "1")
        t=t.replace(/(\$[\d,]*\d)(\.)?(\s.*?)\s(\.)?(\d\d)$/, function(m,a,d1,mid,d2,c){ return (d1||d2)&&!(d1&&d2)?a+'.'+c+mid:m; });
        // (that balance sat right of the amount, so it goes back to the end of the row)
        t=t.replace(/(\$[\d,]*\d\.\d)(\s.*?)\s(\d)$/, function(m,a,mid,c){ return mid.trim()+' '+a+c; }); }
      var d=lineDate(t, L[k+1]&&L[k+1].text), y=L[k].y;
      // an account's opening line after rows of another account starts a new block (Digital FCU)
      var tb=d?t.slice(d.len).trim():t;
      if(/^(PREVIOUS|BEGINNING|OPENING) BALANCE\b|^BALANCE (BROUGHT )?FORWARD\b/i.test(tb)){ if(blockHasRows||closed){ block++; blockHasRows=false; } closed=false; cur=null; buf=[]; continue; }
      // the account's closing line ends it: recap tables printed after it (checks cleared, deposits
      // by date) repeat its rows and are not read
      if(d && /^(NEW|ENDING|CLOSING) BALANCE\b/i.test(tb)){ if(blockHasRows) closed=true; cur=null; buf=[]; continue; }
      // an online list's "Load More" / "Show More" ends what the print holds: the account panel
      // printed after it (statement balance, date opened, YTD averages) is not activity
      if(/^(Load|Show|View) More$/i.test(t) && blockHasRows){ closed=true; cur=null; buf=[]; continue; }
      if(closed){ continue; }
      // a second dated line before the record has any figure is its value date (HSBC: "15APR2026
      // ... TRANSFER 881827" / "16APR2026 RBH15046K19NP6RK ..."), not a new transaction
      if(d && d.iso && !after && cur && cur.page===pi+1 && !cur.nLoose && !cur.top.length && !cur.words.some(function(w){ return /\d\.\d\d\b/.test(w); }) && cur.words.length<4){ var r2=t.slice(d.len).trim(); if(r2) cur.words.push(r2); continue; }
      if(d && d.iso && !/NaN|undefined/.test(d.iso)){ cur={ date:d.iso, page:pi+1, y:y, words:[], top:[], block:block }; recs.push(cur); pageRecs.push(cur); blockHasRows=true;
        // (after: a transaction's lines come before its date line, which closes it -- BMO)
        if(after){ buf.slice(-3).forEach(function(b){ if(b.loose) cur.top.push(b.loose); else cur.words.push(b.t); }); buf=[]; }
        var rest=t.slice(d.len).trim(); if(rest) cur.words.push(rest); if(d.eatNext) k++; if(after) cur=null; continue; }
      // a figure split over two lines ("$1,825." / "... 34"): the cents are the next line's last word
      t=t.replace(/(\$[\d,]*\d\.)$/, function(m){ var c=nx&&nx.match(/\s(\d\d)$/); return c?m+c[1]:m; });
      var toks=t.replace(/(\d\.\d\d) (DR|CR)\b/g,'$1$2').split(/\s+/), allMoney=toks.every(function(x){ return isMoneyTok(x); });
      if(after){ buf.push(allMoney?{ loose:{ y:y, pi:pi, toks:toks } }:{ t:t }); continue; }
      if(allMoney){ loose.push({ y:y, pi:pi, toks:toks, prev:cur }); if(cur) cur.nLoose=(cur.nLoose||0)+1; }
      else if(cur) cur.words.push(t);
    }
    loose.forEach(function(m){ var best=null, bd=Infinity; if(near) pageRecs.forEach(function(r){ var dd=Math.abs(r.y-m.y); if(dd<bd){ bd=dd; best=r; } }); (best||m.prev||{ top:[] }).top.push(m); });
  });
  var rows=[];
  recs.forEach(function(rc){
    if(rc.words.length>12) rc.words=rc.words.slice(0,12);   // a record that runs on is a page's footer
    var money=[], words=[];
    // figures inside the record's own text (date line and continuation lines), then the loose
    // figure lines in page order (top first: PDF y grows upward)
    rc.words.forEach(function(w){ var tk=w.replace(/(\d\.\d\d) (DR|CR)\b/g,'$1$2').split(/\s+/), keep=[], mw=[];
      for(var i=tk.length-1;i>=0;i--){ var x=tk[i], m;
        if(isMoneyTok(x) && !/^AT$/i.test(tk[i-1]||'')) { mw.unshift(x); continue; }   // ("GBP5401.5 AT 1.18": a rate)
        if((m=x.match(/^(.*?[^\s$])([+−–-]?\$[\d,]+\.\d{2})$/)) && lgIsMoney(m[2])){ mw.unshift(m[2]); keep.unshift(m[1]); continue; }
        if((m=x.match(/^([+−–-]?\$[\d,]+\.\d{2})([A-Za-z].*)$/)) && lgIsMoney(m[1])){ mw.unshift(m[1]); keep.unshift(m[2]); continue; }
        keep.unshift(x); }
      money=money.concat(mw); words.push(keep.join(' ')); });
    rc.top.sort(function(a,b){ return (a.pi-b.pi) || (b.y-a.y); }).forEach(function(m){ m.toks.forEach(function(x){ money.push(x); }); });
    if(!money.length) return;
    // (balFirst: the date line carries the balance and the line under it the amount -- BMO)
    var a=balFirst&&money.length>=2?money[money.length-1]:money[0], b=money.length>=2?(balFirst?money[0]:money[money.length-1]):null, txt=words.join(' ');
    var c=lgCents(a); if(c==null) return;
    var signed=/^[(\s]*[−–-]|^\(|[−–-]\s*$|DR\s*$/i.test(a)?'debit':(/^\s*\+|CR\s*$/i.test(a)?'credit':(debitOnly?'debit':null));
    // no printed sign: the bank's own words for the entry give it ("ACH Debit", "Deposit"), marked as such
    // (the first such word decides: "ACH Debit Payment Credit One Bank" is a debit)
    var said=null; if(!signed){ var sw=txt.match(/\b(debit|withdrawal|payment to|purchase|fee|check \d|credit|deposit)/i); if(sw) said=/^(credit|deposit)/i.test(sw[1])?'credit':'debit'; }
    if(/^(NEW|PREVIOUS|BEGINNING|ENDING|OPENING|CLOSING) BALANCE\b|^BALANCE (BROUGHT|CARRIED) FORWARD\b|^(ENDING )?DAILY (LEDGER )?BALANCE\b/i.test(txt.trim())) return;   // a balance line ("Daily Ledger Balance" each day), not a transaction
    var pend=/\bpending\b|\bprocessing\b/i.test(txt);
    rows.push({ block:rc.block, date:pend?'PENDING':rc.date, kind:signed||said||'credit', cents:Math.abs(c), signSource:signed?'printed':'assumed', said:said, plus:/^\s*\+/.test(a), minus:signed==='debit' && !debitOnly, balance:b!=null?lgCents(b):null,
                desc:lgNorm(lgLigFix(txt)).slice(0,160), page:rc.page, mixed:true, pending:pend });
  });
  rows=rows.filter(function(r){ return r.cents>0; });
  var nb={}; rows.forEach(function(r){ nb[r.block]=(nb[r.block]||0)+1; }); var bk=Object.keys(nb), main=bk.sort(function(a,b){ return nb[b]-nb[a]; })[0];
  var otherBlocks=bk.length-1; if(otherBlocks) rows=rows.filter(function(r){ return String(r.block)===main; });
  // a figure or two from page furniture ("BUSINESS CHECKING $3,427.18") is not a balance column
  if(rows.filter(function(r){ return r.balance!=null; }).length*5<rows.length) rows.forEach(function(r){ r.balance=null; });
  var bals={}; rows.forEach(function(r){ if(r.balance!=null) bals[r.balance]=1; });
  if(rows.length<3 || (rows.some(function(r){ return r.balance!=null; }) && Object.keys(bals).length<3)) return null;
  lgSettleSigns(rows.filter(function(r){ return !r.pending; }), null);
  // (after the running balance has settled what it can) a listing that marks its credits "+$3,102.05" and prints no minus anywhere (Taylor Bank): an
  // amount without a sign is a withdrawal
  if(rows.some(function(r){ return r.plus; }) && !rows.some(function(r){ return r.minus; })) rows.forEach(function(r){ if(r.signSource==='assumed'){ r.kind='debit'; r.signSource='convention'; r.said=null; } });
  // ...and one that marks its withdrawals "-$200.00" and never prints a plus: an amount without a
  // sign is a deposit (the running balance, when there is one, still checks every row)
  else if(rows.some(function(r){ return r.minus; }) && !rows.some(function(r){ return r.plus; })) rows.forEach(function(r){ if(r.signSource==='assumed'){ r.kind='credit'; r.signSource='convention'; r.said=null; } });
  rows.forEach(function(r){ delete r.plus; delete r.minus; });
  rows.forEach(function(r){ if(r.signSource==='assumed' && r.said){ r.kind=r.said; r.signSource='described'; } r.signed=r.kind==='credit'?r.cents:-r.cents; r.section=r.pending?'pending':r.kind; delete r.said; });
  var dates=rows.filter(function(r){ return r.date!=='PENDING'; }).map(function(r){ return r.date; }).sort();
  var text1=pages.slice(0,1).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  return { cls:'printout', layout:'dated-records', period:dates.length?{ start:dates[0], end:dates[dates.length-1] }:null, account:lgFindAccount(text1), rows:rows,
           headerBalances:{}, summary:null, daily:null, filter:null, truncated:false, coverageFlags:[], viewMeta:{}, note:'read by the general dated-record reader'+(otherBlocks?'; '+otherBlocks+' other account section(s) in the file not read':'') };
}

/* ---------- integrity (single file) ---------- */
function lgClassify(diff, rows){
  // A difference equal to one logged amount = a row dropped or duplicated in
  // extraction; twice one amount = a sign flip. Anything else is an unexplained break.
  var a=Math.abs(diff);
  for(var i=0;i<rows.length;i++){ if(rows[i].cents===a) return 'CONVERSION (equals one row: dropped/duplicate?)'; if(rows[i].cents*2===a) return 'CONVERSION (twice one row: sign flip?)'; }
  // two rows together (two dropped or duplicated rows): a lookup of amounts seen, so a 2,000-row
  // statement costs one pass rather than every pair
  var seen={};
  for(var j=0;j<rows.length;j++){ var c=rows[j].cents, need=a-c; if(need>0 && seen[need]) return 'CONVERSION (equals two rows: '+lgFmt(need)+' + '+lgFmt(c)+', dropped/duplicate?)'; seen[c]=1; }
  return 'BREAK';
}
// A columnar table whose rows print two dates (posted and effective) is read by the first; some banks'
// daily balances follow the second. The whole table is read again by its last date column (never row
// by row), and that reading is taken only when its daily balances now all tie where they broke, it
// has the same rows, no check that passed now breaks, and it breaks less. -> the reading, or null.
function lgLastDateReading(tp, A){
  var daily=function(X){ return (X.checks||[]).filter(function(c){ return /daily roll-forward/.test(c.check); })[0]; };
  if(!daily(A) || daily(A).result!=='break') return null;
  var B=lgParseColumnar(tp, { lastDate:true });
  if(!B.rows || B.rows.length!==A.rows.length) return null;
  lgFinalize(B);
  var passed=(A.checks||[]).filter(function(c){ return c.result==='pass'; }).map(function(c){ return c.check; });
  if(!daily(B) || daily(B).result!=='pass' || (B.checks||[]).some(function(c){ return c.result==='break' && passed.indexOf(c.check)>=0; })) return null;
  if(!(lgBreakTotal(B)<lgBreakTotal(A))) return null;
  B.note=(B.note?B.note+'; ':'')+'dates read from the last date column: the daily balances follow it';
  return B;
}
function lgIntegrity(L){
  var checks=[];
  if(L.cls==='statement'){
    var S=L.summary||{ sections:{} }, keys=Object.keys(S.sections||{});
    var byKey=Object.groupBy(L.rows, function(r){ return r.section; });
    if(S.aggregate){
      // Summary states totals by direction only ("PLUS 44 DEPOSITS AND OTHER CREDITS").
      // Service charges the summary states on a line of their own ("Total Service Charges (-)" --
      // Huntington), listed with their waivers in a fee section, are checked as that section
      // rather than inside either direction's total.
      var feeApart=S.serviceCharge!=null && (byKey.fee||[]).length>0 && S.aggregate.debit && S.aggregate.debit.count==null;
      if(feeApart && keys.indexOf('fee')<0) keys.push('fee');
      ['credit','debit'].forEach(function(kd){ var exp=S.aggregate[kd]; if(!exp) return;
        var rs=L.rows.filter(function(r){ return r.kind===kd && !(feeApart && r.section==='fee'); }), tot=rs.reduce(function(a,r){ return a+r.cents; },0);
        var ok=tot===exp.total && (exp.count==null || rs.length===exp.count);
        // a separately printed service charge / interest line the total leaves out
        var extra=kd==='debit'?S.serviceCharge:S.interestPaid;
        if(!ok && extra && tot===exp.total+extra && (exp.count==null || (rs.length>exp.count && rs.length<=exp.count+4))){ ok=true; exp={ count:exp.count==null?null:rs.length, total:exp.total+extra, note:' (summary total + separately printed '+(kd==='debit'?'service charge':'interest')+' '+lgFmt(extra)+')' }; }
        checks.push({ check:'total '+kd+'s vs summary', section:kd, dir:kd, result:ok?'pass':'break', detail:'rows '+rs.length+(exp.count==null?'':'/'+exp.count)+', '+lgFmt(tot)+' vs '+lgFmt(exp.total)+(exp.note||'')+(tot===exp.total?'':' (diff '+lgFmt(tot-exp.total)+', '+lgClassify(tot-exp.total,rs)+')'), page:ok?null:(rs[0]&&rs[0].page) }); });
    } else if(keys.length && L.rows.some(function(r){ return r.mixed; })){
      // A combined table cannot split checks from card spend from transfers the way the
      // summary does, so its rows are checked per direction against the summary lines' sums.
      ['credit','debit'].forEach(function(kd){
        var ks=keys.filter(function(k){ return (LG_CREDIT_KEYS.indexOf(k)>=0)===(kd==='credit'); }); if(!ks.length) return;
        var expT=0, expN=0, nKnown=true;
        ks.forEach(function(k){ expT+=S.sections[k].total; if(S.sections[k].count==null) nKnown=false; else expN+=S.sections[k].count; });
        var rs=L.rows.filter(function(r){ return r.kind===kd; }), tot=rs.reduce(function(a,r){ return a+r.cents; },0);
        var okT=tot===expT, okN=!nKnown||rs.length===expN, xtra='';
        // a separately printed service charge / maintenance fee the direction total leaves out
        var sc=kd==='debit'?S.serviceCharge:S.interestPaid;
        if(!okT && sc && tot===expT+sc && rs.some(function(r){ return r.cents===sc; })){ okT=true; okN=!nKnown||rs.length===expN+1; expT+=sc; xtra=' + separately printed '+(kd==='debit'?'fee':'interest')+' '+lgFmt(sc); }
        checks.push({ check:'total '+kd+'s vs summary', section:kd, dir:kd, result:(okT&&okN)?'pass':'break',
          detail:'rows '+rs.length+(nKnown?'/'+expN:'')+', '+lgFmt(tot)+' vs '+lgFmt(expT)+' (summary: '+ks.map(function(k){ return S.sections[k].label||k; }).join(' + ')+xtra+')'+(okT?'':' (diff '+lgFmt(tot-expT)+', '+lgClassify(tot-expT,rs)+')'),
          page:(!okT||!okN)&&rs[0]?rs[0].page:null });
      });
      keys=[];
    } else {
      // A summary with one figure per direction ("Credits +$52,536.50", "Debits -$52,753.09" --
      // Pinnacle, whose Debits cover its "Other Debits" and "Checks" sections) is checked against
      // all the rows of that direction, when another section of it has no summary line.
      var dirDone=[];
      ['credit','debit'].forEach(function(kd){
        var isK=function(k){ return (LG_CREDIT_KEYS.indexOf(k)>=0)===(kd==='credit'); };
        var ks=keys.filter(isK), rks=Object.keys(byKey).filter(isK);
        if(ks.length!==1 || !/^(credits|debits)$/i.test(S.sections[ks[0]].label||'') || !rks.some(function(k){ return !S.sections[k]; })) return;
        var exp=S.sections[ks[0]], rs=L.rows.filter(function(r){ return r.kind===kd; }), tot=rs.reduce(function(a,r){ return a+r.cents; },0), okT=tot===exp.total;
        checks.push({ check:'total '+kd+'s vs summary', section:kd, dir:kd, result:okT?'pass':'break',
          detail:'rows '+rs.length+', '+lgFmt(tot)+' vs '+lgFmt(exp.total)+' (summary: '+exp.label+'; sections '+rks.join(' + ')+')'+(okT?'':' (diff '+lgFmt(tot-exp.total)+', '+lgClassify(tot-exp.total,rs)+')'), page:okT?null:(rs[0]&&rs[0].page) });
        dirDone=dirDone.concat(ks, rks);
      });
      keys=keys.filter(function(k){ return dirDone.indexOf(k)<0; });
      // Per-section summary: every section that produced rows is checked, even one the
      // summary never mentions (it reports as untestable rather than vanishing).
      Object.keys(byKey).forEach(function(k){ if(keys.indexOf(k)<0 && dirDone.indexOf(k)<0) keys.push(k); });
    }
    // A direction's only summary line can cover sections the bank lists apart: First Merchants'
    // "- Withdrawals and Debits (54)" is its 43 debits plus the 11 checks under their own heading.
    // When that line does not match its own section but matches every row of its direction (count
    // included), it is checked as the direction's total and covers those sections.
    var dirCover={};
    ['credit','debit'].forEach(function(kd){
      var isK=function(k){ return (LG_CREDIT_KEYS.indexOf(k)>=0)===(kd==='credit'); };
      var sk=Object.keys(S.sections||{}).filter(isK); if(sk.length!==1 || keys.indexOf(sk[0])<0) return;
      var e=S.sections[sk[0]], own=(byKey[sk[0]]||[]).reduce(function(a,r){ return a+r.cents; },0);
      if(own===e.total) return;
      // a fee section the summary prints apart as its service charge is not part of the direction's line
      var apart=function(k){ return k==='fee' && S.serviceCharge!=null; };
      var dr=L.rows.filter(function(r){ return r.kind===kd && keys.indexOf(r.section)>=0 && !apart(r.section); }), dt=dr.reduce(function(a,r){ return a+r.cents; },0);
      var others=Object.keys(byKey).filter(function(k){ return isK(k) && k!==sk[0] && !apart(k); });
      if(others.length && others.every(function(k){ return !S.sections[k]; }) && dt===e.total && (e.count==null || dr.length===e.count)) dirCover[sk[0]]=[sk[0]].concat(others);
    });
    var covered=[].concat.apply([], Object.keys(dirCover).map(function(k){ return dirCover[k].slice(1); }));
    // Several summary lines in a direction that do not match the sections they are named after can
    // still each be the sum of whole sections the bank lists apart. Taken only when exactly one way of
    // giving every section of the direction to one summary line matches every line to the cent (and
    // its count when printed); otherwise the sections are checked by their own names, as before.
    var part={};
    ['credit','debit'].forEach(function(kd){
      var isK=function(k){ return (LG_CREDIT_KEYS.indexOf(k)>=0)===(kd==='credit'); };
      var sk=Object.keys(S.sections||{}).filter(function(k){ return isK(k) && S.sections[k] && S.sections[k].total!=null && dirCover[k]==null; });
      var rk=Object.keys(byKey).filter(function(k){ return isK(k) && keys.indexOf(k)>=0 && covered.indexOf(k)<0 && !dirCover[k]; });
      if(sk.length<2 || !rk.length || Math.pow(sk.length, rk.length)>4096) return;
      var tot={}, cnt={}; rk.forEach(function(k){ tot[k]=byKey[k].reduce(function(s,r){ return s+(r.kind===kd||r.mixed?r.cents:-r.cents); },0); cnt[k]=byKey[k].length; });
      function fits(asg){ return sk.every(function(s, si){ var m=rk.filter(function(_, j){ return asg[j]===si; });
        return m.reduce(function(a,k){ return a+tot[k]; },0)===S.sections[s].total && (S.sections[s].count==null || m.reduce(function(a,k){ return a+cnt[k]; },0)===S.sections[s].count); }); }
      if(fits(rk.map(function(k){ return sk.indexOf(k); })) && rk.every(function(k){ return sk.indexOf(k)>=0; })) return;   // the names already match
      var hit=null, n=0;
      for(var i=0;i<Math.pow(sk.length, rk.length) && n<2;i++){
        var x=i, asg=rk.map(function(){ var d=x%sk.length; x=Math.floor(x/sk.length); return d; });
        if(fits(asg)){ n++; hit=asg; } }
      if(n!==1) return;
      sk.forEach(function(s, si){ part[s]=rk.filter(function(_, j){ return hit[j]===si; }); });
      part[kd]=rk.concat(sk);
    });
    var partDone=(part.credit||[]).concat(part.debit||[]);
    keys.forEach(function(k){
      if(partDone.indexOf(k)>=0) return;
      // (net of any row against the section's direction: a fee waiver in the fee list -- Huntington)
      var rs=byKey[k]||[], skd=LG_CREDIT_KEYS.indexOf(k)>=0?'credit':'debit', tot=rs.reduce(function(s,r){return s+(r.kind===skd||r.mixed?r.cents:-r.cents);},0), exp=S.sections[k];
      if(covered.indexOf(k)>=0) return;
      if(dirCover[k]){ var cr=L.rows.filter(function(r){ return dirCover[k].indexOf(r.section)>=0; });
        checks.push({ check:'section total vs summary', section:k, result:'pass', detail:'rows '+cr.length+(exp.count!=null?'/'+exp.count:'')+', '+lgFmt(cr.reduce(function(a,r){ return a+r.cents; },0))+' vs '+lgFmt(exp.total)+' (summary line covers sections '+dirCover[k].join(' + ')+')' }); return; }
      // a fee section's total may only be in the summary's "Service Charge" line
      if(!exp && k==='fee' && S.serviceCharge!=null) exp={ label:'Service Charges', count:null, total:S.serviceCharge };
      if(!exp){ checks.push({ check:'section total vs summary', section:k, result:'untestable', detail:'no summary line for this section' }); return; }
      var okT=tot===exp.total, okN=(exp.count==null)||rs.length===exp.count;
      checks.push({ check:'section total vs summary', section:k, result:(okT&&okN)?'pass':'break',
        detail:'rows '+rs.length+(exp.count!=null?'/'+exp.count:'')+', '+lgFmt(tot)+' vs '+lgFmt(exp.total)+(okT?'':' (diff '+lgFmt(tot-exp.total)+', '+lgClassify(tot-exp.total,rs)+')'),
        page:(!okT||!okN)&&rs[0]?rs[0].page:null });
    });
    Object.keys(part).forEach(function(s){ if(s==='credit' || s==='debit') return;
      var e=S.sections[s], cr=L.rows.filter(function(r){ return part[s].indexOf(r.section)>=0; });
      checks.push({ check:'section total vs summary', section:s, result:'pass', detail:'rows '+cr.length+(e.count!=null?'/'+e.count:'')+', '+lgFmt(e.total)+' (summary line covers sections '+(part[s].join(' + ')||'none')+'; the only grouping of the sections that matches every summary line)' }); });
    var net=L.rows.reduce(function(s,r){return s+r.signed;},0);
    if(S.beginning!=null && S.ending!=null){
      var rf=S.beginning+net;
      checks.push({ check:'beginning + credits - debits = ending', full:true, result:rf===S.ending?'pass':'break', detail:lgFmt(S.beginning)+' + '+lgFmt(net)+' = '+lgFmt(rf)+' vs '+lgFmt(S.ending) });
    } else checks.push({ check:'beginning + credits - debits = ending', result:'untestable', detail:'no beginning/ending balance found' });
    var D=L.daily||{}, dd=Object.keys(D).sort();
    if(dd.length && S.beginning!=null){
      // A row dated before the period counts on the bank's own daily-table line for a day
      // before the period, when it prints one (ConnectOne opens July with "Jun 30 -$11,134.97"
      // and June with "May 31 -$5,219.76", each already net of fees this statement lists
      // with earlier dates: Jun 30, May 29).
      var preDays=L.period ? dd.filter(function(d){ return d<L.period.start; }) : [];
      var perDay={}; L.rows.forEach(function(r){
        var d=r.date;
        if(r.itemDate && L.period && r.itemDate<L.period.start){ var on=preDays.filter(function(p){ return p>=r.itemDate; })[0]; if(on) d=on; }
        perDay[d]=(perDay[d]||0)+r.signed; });
      var days=Object.keys(perDay).concat(dd).filter(function(v,i,a){ return a.indexOf(v)===i; }).sort();
      var bal=S.beginning, breaks=[], missing=[];
      days.forEach(function(d){
        bal+=perDay[d]||0;
        if(D[d]){ if(bal!==D[d].cents){ var df=bal-D[d].cents; breaks.push({ date:d, diff:df, page:D[d].page, cls:lgClassify(df,L.rows.filter(function(r){return r.date===d;})) }); } bal=D[d].cents; }
        else missing.push(d);
      });
      // tested: the printed day-ends this check tested, so lgReadingBetter counts them as it counts a chain's balances
      // (no breakCount: lgChainMostlyHolds reads the running-balance chain only)
      checks.push({ check:'daily roll-forward vs printed daily ending balance', full:true, result:breaks.length?'break':'pass', tested:dd.length,
        detail:dd.length+' printed day-ends, '+breaks.length+' breaks'+(L.rows.some(function(r){return r.itemDate;})?' ('+L.rows.filter(function(r){return r.itemDate;}).length+' row(s) dated outside the period placed on the nearest period day)':'')+(breaks.length?': '+breaks.map(function(b){return b.date+' '+lgFmt(b.diff)+' '+b.cls;}).join('; '):'')+(missing.length?'; '+missing.length+' activity day(s) with no printed balance':''),
        page:breaks.length?breaks[0].page:null, breaks:breaks });
    } else checks.push({ check:'daily roll-forward vs printed daily ending balance', result:'untestable', detail:'no daily ending balance block' });
    // Combined tables usually print a balance after each row (or each day): the strongest
    // control on statements that have no daily-balance block, and it points at the exact row.
    var chainRows=L.rows.filter(function(r){ return r.mixed; });
    if(chainRows.some(function(r){ return r.balance!=null; })) checks.push(lgChainCheck(lgBalanceChain(chainRows, S.beginning, lgNewestFirst(chainRows, false)), chainRows.length+' rows'));
    var assumed=L.rows.filter(function(r){ return r.signSource==='assumed'; }).length;
    if(assumed) checks.push({ check:'row direction', result:'review', detail:assumed+' row(s) in a single Amount column printed without a sign and not settled by a running balance; read as credits' });
  }
  if(L.cls==='printout'){
    var posted=L.rows.filter(function(r){ return r.date!=='PENDING'; });
    var withBal=posted.filter(function(r){ return r.balance!=null; });
    // Row-level is valid here because the bank computed these balances in posting order.
    var newest=lgNewestFirst(posted, true);
    var pend=L.rows.filter(function(r){ return r.date==='PENDING'; });
    // Pending rows that print a running balance of their own sit in the bank's chain (the balance
    // after a posted row already counts the pending items listed above it): they are chained too.
    // (Only when that chain holds better: DecisionLogic prints a pending row's balance outside the chain.)
    var chPosted=lgBalanceChain(posted, null, newest), chAll=pend.length && pend.every(function(r){ return r.balance!=null; }) ? lgBalanceChain(L.rows, null, newest) : null;
    var useAll=chAll && chAll.breaks.length<chPosted.breaks.length;
    checks.push(lgChainCheck(useAll?chAll:chPosted, posted.length+' posted rows'+(useAll?' + '+pend.length+' pending rows with balances':'')));
    var H=L.headerBalances||{}, present=null, closing=null;
    // (a core system's "Memo Ledger Balance" / "Current Available Balance" add or hold items not yet
    // posted; its "Current Ledger Balance" is the one the rows end at -- InSouth Bank)
    var curLedger=Object.keys(H).filter(function(k){ return /^\W*current ledger balance/i.test(k); })[0];
    Object.keys(H).forEach(function(k){ if(/present|current|ledger/i.test(k)) present=H[k]; if(/closing ledger balance/i.test(k)) closing=H[k]; });
    if(curLedger) present=H[curLedger];
    // HSBC prints the range's "Closing ledger balance brought forward" and also a "Current ledger
    // balance" as at the download, which includes activity after the range
    if(closing!=null) present=closing;
    var latestDate=((newest?withBal[0]:withBal[withBal.length-1])||{}).date, asOf=(L.viewMeta||{}).closingFrom;
    if(closing!=null && asOf && latestDate && asOf>latestDate){
      // the export was taken days after its range: the closing balance includes activity it does not show
      checks.push({ check:'header balance ties to rows', result:'untestable', detail:'closing ledger balance '+lgFmt(closing)+' is as of '+asOf+', after the last row shown ('+latestDate+')' });
    } else if(present!=null && withBal.length){
      // Banks differ: a "present" balance usually includes pending items, a "ledger" balance
      // usually does not. Either identity passing ties the tile to the rows.
      var latest=newest?withBal[0]:withBal[withBal.length-1];
      var pn=pend.reduce(function(s,r){return s+r.signed;},0), calc=latest.balance+pn;
      var ok1=calc===present, ok0=latest.balance===present;
      checks.push({ check:'header balance ties to rows', result:(ok1||ok0)?'pass':'break',
        detail:ok0?('latest posted '+lgFmt(latest.balance)+' = header '+lgFmt(present)+' (pending excluded)'):(lgFmt(latest.balance)+' + pending '+lgFmt(pn)+' = '+lgFmt(calc)+' vs header '+lgFmt(present)), page:1 });
    } else checks.push({ check:'header balance ties to rows', result:'untestable', detail:posted.length&&!withBal.length?'no running balance column in this view':'no present/ledger balance tile bound by position' });
    // Totals the view prints for itself (DecisionLogic's "Deposits/Credits" and "Withdrawals/Debits",
    // the withdrawals counting the pending holds) and month by month (its "Calendar View").
    var tot=function(rs, kd){ return rs.filter(function(r){ return r.kind===kd; }).reduce(function(a,r){ return a+r.cents; },0); };
    var hkey=function(re){ var x=Object.keys(H).filter(function(k){ return re.test(k); })[0]; return x==null?null:Math.abs(H[x]); };
    var hCred=hkey(/^deposits\s*\/\s*credits$/i), hDeb=hkey(/^withdrawals\s*\/\s*debits$/i);
    // (the printed totals may count the pending rows on either side: DecisionLogic counts both)
    var pCred=tot(posted,'credit'), pDeb=tot(posted,'debit'), pendDeb=tot(pend,'debit'), pendCred=tot(pend,'credit');
    if(hCred!=null || hDeb!=null){
      var okC=hCred==null || hCred===pCred || hCred===pCred+pendCred, okD=hDeb==null || hDeb===pDeb || hDeb===pDeb+pendDeb;
      checks.push({ check:'header totals tie to rows', result:okC&&okD?'pass':'break', page:1,
        detail:(hCred!=null?'credits '+lgFmt(pCred)+(pendCred?' (+ pending '+lgFmt(pendCred)+')':'')+' vs '+lgFmt(hCred):'')+(hCred!=null&&hDeb!=null?'; ':'')+(hDeb!=null?'debits '+lgFmt(pDeb)+(pendDeb?' (+ pending '+lgFmt(pendDeb)+')':'')+' vs '+lgFmt(hDeb):'') });
    }
    var M=((L.viewMeta||{}).monthly||[]).filter(function(m){ return m.deposits!=null || m.withdrawals!=null; });
    if(M.length){
      var off=[];
      M.forEach(function(m){
        var rs=posted.filter(function(r){ return String(r.date).slice(0,7)===m.month; }), c=tot(rs,'credit'), d=tot(rs,'debit');
        var okc=m.deposits==null || Math.abs(m.deposits)===c || Math.abs(m.deposits)===c+pendCred, okd=m.withdrawals==null || Math.abs(m.withdrawals)===d || Math.abs(m.withdrawals)===d+pendDeb;
        if(!okc) off.push(m.month+' credits '+lgFmt(c)+' vs '+lgFmt(Math.abs(m.deposits)));
        if(!okd) off.push(m.month+' debits '+lgFmt(d)+' vs '+lgFmt(Math.abs(m.withdrawals)));
      });
      checks.push({ check:'monthly totals vs the report\'s calendar', result:off.length?'break':'pass', detail:M.length+' months'+(off.length?': '+off.join('; '):', deposits and withdrawals each match') });
    }
  }
  return checks;
}
// Whether rows are listed newest first, from their dates (equal first / last dates: `tie`).
function lgNewestFirst(rows, tie){
  var ds=rows.map(function(r){ return r.date; }).filter(function(d){ return d && d!=='PENDING'; });
  if(!ds.length || ds[0]===ds[ds.length-1]) return tie;
  return ds[0]>ds[ds.length-1];
}
// Running-balance chain over rows in listed order: between two printed balances the signed
// amounts must add up exactly (rows with no printed balance accumulate into the next one).
// Statements list oldest first, online views often newest first; both orders are tried and
// the one with fewer breaks is kept (`preferNewest` breaks a tie). `opening` is the balance
// before the oldest row, when known.
function lgBalanceChain(rows, opening, preferNewest){
  // (Within one day a listing may print a row without a balance on the far side of the row whose
  // balance already counts it -- Bluevine: "VIVINT -$75.64" over "VIVINT -$111.80 $3,543.00". When
  // a balance misses, the same-day rows after it that print no balance are counted with it if
  // that makes it hold; they are then not counted again.)
  // (Online views also sort a day's rows their own way. When every row of a day prints a balance,
  // the day's rows are first chained in whatever order makes each balance follow from the one
  // before -- each row is still tested once; only a day no order explains is tested as listed.)
  function run(seq){
    var anchor=opening, pend=0, segN=0, tested=0, covered=0, brk=[], failedTo=-1;   // (a day no order explains is not re-tried from each of its rows)
    for(var i=0;i<seq.length;i++){ var r=seq[i];
      if(i>=failedTo && anchor!=null && pend===0 && r.balance!=null && r.date && r.date!=='PENDING'){
        var e=i; while(e<seq.length && seq[e].date===r.date && seq[e].balance!=null) e++;
        if(e-i>=2){ if(e-i<=500){ var left=seq.slice(i,e), a=anchor, ok=true;   // (a day over 500 rows is tested as listed, never re-scanned)
          while(left.length){ var hit=-1; for(var q=0;q<left.length;q++) if(a+left[q].signed===left[q].balance){ hit=q; break; }
            if(hit<0){ ok=false; break; } a=left[hit].balance; left.splice(hit,1); }
          if(ok){ tested+=e-i; covered+=e-i; anchor=a; i=e-1; continue; } } failedTo=e; } }
      pend+=r.signed; segN++; if(r.balance==null) continue;
      if(anchor!=null){ tested++; covered+=segN;
        if(anchor+pend!==r.balance){
          var add=0, j=i+1; while(j<seq.length && seq[j].balance==null && seq[j].date===r.date){ add+=seq[j].signed; j++; }
          if(j>i+1 && anchor+pend+add===r.balance){ anchor=r.balance; pend=-add; segN=0; continue; }
          brk.push({ date:r.date, page:r.page, diff:anchor+pend-r.balance }); } }
      anchor=r.balance; pend=0; segN=0; }
    return { tested:tested, breaks:brk, untested:seq.length-covered };
  }
  var asc=run(rows), desc=run(rows.toReversed());
  var useDesc=desc.breaks.length<asc.breaks.length || (desc.breaks.length===asc.breaks.length && desc.tested>=asc.tested && preferNewest);
  var pick=useDesc?desc:asc; pick.order=useDesc?'listed newest first':'listed oldest first';
  return pick;
}
// Covers every row when all but the oldest one (whose own amount precedes the first balance
// when no opening balance is known) sit between two tested balances.
function lgChainCheck(ch, what){
  return { check:'running-balance chain (row level)', full:ch.tested>0 && ch.untested<=1, result:!ch.tested?'untestable':(ch.breaks.length?'break':'pass'),
    tested:ch.tested, breakCount:ch.breaks.length,
    detail:what+', '+ch.tested+' printed balances tested ('+ch.order+'), '+ch.breaks.length+' breaks'+(ch.untested>1?', '+ch.untested+' row(s) outside the chain':'')+(ch.breaks.length?': '+ch.breaks.slice(0,5).map(function(b){return b.date+' p'+b.page+' '+lgFmt(b.diff);}).join('; '):''),
    page:ch.breaks.length?ch.breaks[0].page:null };
}

