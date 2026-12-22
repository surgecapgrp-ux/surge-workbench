/* ============ EXTRACTION ============ */
function assembleLine(items){
  var size=0, txt='', prevEnd=null;
  for(var i=0;i<items.length;i++){
    var it=items[i]; if(it.size>size) size=it.size;
    var s=it.str; if(s===''){ prevEnd=it.x+it.w; continue; }
    if(prevEnd!==null){ var gap=it.x-prevEnd; if(gap>Math.max(1,it.size*0.25) && !/\s$/.test(txt) && !/^\s/.test(s)) txt+=' '; }
    txt+=s; prevEnd=it.x+it.w;
  }
  return { text:txt.replace(/\s+/g,' ').trim(), size:size };
}
// A page whose text runs mostly up or down the page (a landscape table printed on a portrait
// page -- M&T) is read in its own reading frame: every run's position is turned by that
// quarter turn, so a printed row becomes one line again instead of a column.
function pageToLines(content){
  var raw=[], up=0, down=0, flat=0;
  for(var i=0;i<content.items.length;i++){
    var it=content.items[i]; if(typeof it.str!=='string') continue;
    var t=it.transform, sz=Math.hypot(t[0],t[1])||it.height||0;
    if(it.str.trim()){ if(Math.abs(t[0])<0.01*sz && t[1]>0) up++; else if(Math.abs(t[0])<0.01*sz && t[1]<0) down++; else flat++; }
    raw.push({ str:it.str, x:t[4], y:t[5], w:it.width||0, size:sz });
  }
  var n=up+down+flat;
  // Letter-spaced text: an engine that prints every glyph apart gives runs like "498 . 7 6" and
  // "D e po s i t" (Alpine Bank), and splits runs at the real word gaps. On a page where most runs
  // look like that, a run that is mostly one- and two-character pieces, or only figures, is
  // joined back up ("498.76", "Deposit"); ordinary runs on the page are left alone.
  function spacedRun(t){ var tk=t.trim().split(/ +/); if(tk.length<2) return false; return tk.filter(function(x){ return x.length<=2; }).length>=Math.max(2,tk.length*0.5); }
  var longRuns=raw.filter(function(r){ return r.str.trim().length>=5; });
  if(longRuns.length>=10 && longRuns.filter(function(r){ return spacedRun(r.str); }).length>=longRuns.length*0.4)
    raw.forEach(function(r){ var t=r.str.trim(); if(spacedRun(t) || (/^[\d ,.\/*+$()-]+$/.test(t) && /\d \S/.test(t))) r.str=t.replace(/ +/g,''); });
  // Stray spaces inside words and figures (a font whose glyph widths are wrong for some letters:
  // "Beginning Ba la nce $682 ,1 97.04" -- Santander; "Wit hdrawals", "$ 0 .0 0" -- Macatawa).
  // Pieces are joined only when together they make a word statements print, or an amount;
  // and only on a page where that happens three times or more.
  var fixed=raw.map(function(r){ return lgUnsplit(r.str); });
  if(fixed.filter(function(x,i){ return x!==raw[i].str; }).length>=3) raw.forEach(function(r,i){ r.str=fixed[i]; });
  if(n && up>0.6*n) raw.forEach(function(r){ var x=r.x; r.x=r.y; r.y=-x; });
  else if(n && down>0.6*n) raw.forEach(function(r){ var x=r.x; r.x=-r.y; r.y=x; });
  return runsToLines(raw);
}
var LG_UNSPLIT_WORDS={}; ('balance beginning ending opening closing previous current available account accounts activity statement statements period summary '+
  'deposits deposit credits credit withdrawals withdrawal debits debit checks check posted posting description reference amount amounts daily '+
  'transaction transactions purchase purchases preauthorized authorized transfer transfers payment payments service charge charges fees fee '+
  'interest paid total subtractions additions number page continued customer business checking savings electronic other merchant terminal '+
  'deposited returned overdraft average collected ledger enclosures primary analysis maintenance indicates sequence through member as of').split(' ').forEach(function(w){ LG_UNSPLIT_WORDS[w]=1; });
function lgUnsplit(str){
  var t=String(str), lead=t.match(/^\s*/)[0], trail=t.match(/\s*$/)[0], core=t.trim();
  if(!/ /.test(core)) return str;
  // an amount with spaces inside it
  var nos=core.replace(/ +/g,'');
  if(/\d[ ,.]*\.[ ]*\d[ ]*\d/.test(core) && /^[+−–-]?\$?[+−–-]?[\d,]*\d\.\d\d-?$/.test(nos) && /\d \S|\S \d|\$ /.test(core)) return lead+nos+trail;
  // a date with spaces inside it ("0 6 / 0 8 / 2 6"), at the end of a run
  var dm=core.match(/^(.*?)((?:\d ?){1,2}\/ ?(?:\d ?){1,2}\/ ?(?:\d ?){2,4})$/);
  if(dm && / /.test(dm[2].trim()) && /^\d{1,2}\/\d{1,2}\/(\d{2}|\d{4})$/.test(dm[2].replace(/ /g,''))) core=dm[1]+dm[2].replace(/ /g,'');
  // ...or anywhere in it with a space beside a digit ("07/3 1 /2 6")
  core=core.replace(/\b(\d(?: ?\d)?) ?\/ ?(\d(?: ?\d)?) ?\/ ?(\d ?\d(?: ?\d ?\d)?)\b/g, function(m){ var j=m.replace(/ /g,''); return /^\d{1,2}\/\d{1,2}\/(\d{2}|\d{4})$/.test(j)?j:m; });
  var tk=core.split(/ +/), out=[], i=0, changed=core!==t.trim();
  while(i<tk.length){
    var best=0;
    for(var j=Math.min(tk.length,i+8);j>i+1;j--){ var w=tk.slice(i,j).join(''), lw=w.toLowerCase().replace(/[^a-z]/g,'');
      if(/^[A-Za-z]+[):,.]?$/.test(w) && LG_UNSPLIT_WORDS[lw] && tk.slice(i,j).some(function(p){ return !LG_UNSPLIT_WORDS[p.toLowerCase().replace(/[^a-z]/g,'')]; })){ best=j; break; } }
    if(best){ out.push(tk.slice(i,best).join('')); i=best; changed=true; } else out.push(tk[i++]);
  }
  return changed?lead+out.join(' ')+trail:str;
}
// Text runs { str, x, y, w, size } in PDF space (points, y up) -> lines, top of page first.
function runsToLines(raw){
  raw.sort(function(a,b){ return (b.y-a.y)||(a.x-b.x); });
  var lines=[], cur=[], curY=null;
  for(var j=0;j<raw.length;j++){
    var r=raw[j], tol=Math.max(2,(r.size||10)*0.5);
    if(curY===null||Math.abs(r.y-curY)<=tol){ cur.push(r); curY=(curY===null)?r.y:(curY*0.5+r.y*0.5); }
    else { lines.push(finishLine(cur,curY)); cur=[r]; curY=r.y; }
  }
  if(cur.length) lines.push(finishLine(cur,curY));
  return lines.filter(function(l){ return l.text.length>0; });
}
// items (text run + x + width) are kept per line for the ledger parser: column position,
// not text order, decides which figure is the row amount and which cell is which.
function finishLine(items,y){ items.sort(function(a,b){return a.x-b.x;}); var a=assembleLine(items); return { text:a.text, y:y, size:a.size, items:items.filter(function(it){ return it.str.trim()!==''; }).map(function(it){ var o={ s:it.str, x:it.x, w:it.w }; if(it.alts) o.alts=it.alts; return o; }) }; }
// Mac OCR (mac_ocr_server.py) returns a page image's text lines with pixel boxes, top-left
// origin, skew already removed. They become the same { lines, hasText } page a PDF text
// layer gives, so a scanned statement is read by the column parser that reads text PDFs.
// Vision joins a line's text across small gaps ("Aug 06 CHECK 3267"), but an amount is the
// cell the column parser must place, so every money figure becomes its own run, located by
// its word box. (Word boxes inside one line are interpolated, not measured, so they are
// used for that split only, never to find gaps.) A money figure is what the ledger's own
// lgIsMoney accepts; one of 1,000 or more without its comma ("1234.56") counts only at the
// end of the line, where a row's amounts sit -- inside a narrative it is text ("*EXCH:GBP
// 2000.00 AT 1.3" -- HSBC).
function visionMoney(words, i){
  if(!lgIsMoney(words[i].t)) return false;
  if(!/\d{4,}\./.test(words[i].t)) return true;
  for(var j=i+1;j<words.length;j++) if(!lgIsMoney(words[j].t)) return false;
  return true;
}
// A line's leading date as a sortable month*100+day ("Aug 27" -> 827, "08/27" -> 827), or null.
function visionDateKey(t){
  var m=String(t||'').match(/^([A-Za-z]{3,9})\.? (\d{1,2})\b/), mo;
  if(m && (mo=LG_MONTHS[m[1].toLowerCase()])) return mo*100+parseInt(m[2],10);
  m=String(t||'').match(/^(\d{1,2})[\/-](\d{1,2})\b/);
  return m ? parseInt(m[1],10)*100+parseInt(m[2],10) : null;
}
// Where the helper's two readings of a line disagree and both look valid ("Aug 21" / "Aug 27"),
// a dated line takes the reading that keeps its date column in order with the dated lines
// above and below it -- oldest first as statements list them, or newest first as an online
// printout does, whichever way most of the page's dates run.
// (a line holding an amount is rebuilt from its words, so a repair is made to its first word too)
function firstWord(l, from, to){ if(l.words && l.words[0] && l.words[0].t===from) l.words[0]=Object.assign({}, l.words[0], { t:to }); }
function visionPickDates(src){
  var dated=src.filter(function(l){ return visionDateKey(l.t)!=null; }).sort(function(a,b){ return a.y-b.y; });
  // A month misread by one letter ("Vay 08" in a column of May dates) takes the month of the
  // nearest dated line in its column, when that month's abbreviation is one letter away.
  src.forEach(function(l){
    var m=String(l.t||'').match(/^([A-Za-z]{3})(\.? \d{1,2}\b[\s\S]*)$/); if(!m || LG_MONTHS[m[1].toLowerCase()]) return;
    var near=null, best=Infinity;
    dated.forEach(function(o){ var d=Math.abs(o.y-l.y); if(Math.abs(o.x-l.x)<=l.h*2 && d<best){ best=d; near=o; } });
    if(!near || best>l.h*6) return;
    var mo=Math.floor(visionDateKey(near.t)/100), tok=m[1].toLowerCase();
    var fix=Object.keys(LG_MONTHS).filter(function(k){ return k.length===3 && LG_MONTHS[k]===mo && k.split('').filter(function(c,i){ return c!==tok[i]; }).length===1; })[0];
    // (from a neighbour that prints its month as a word: a numeric "05/14" has none to lend)
    var nm=String(near.t).match(/^[A-Za-z]{3}/);
    if(fix && nm){ l.t=nm[0]+m[2]; firstWord(l, m[1], nm[0]); }
  });
  // A numeric date with one character misread ("0//31" in a column of 07/31 rows -- Vision
  // reads that thin 7 as a slash at any size) takes the one single-character repair that
  // gives a date in the month of the nearest dated line in its column.
  src.forEach(function(l){
    // (a token with no slash is a check number leading its row, "1023 10/05" -- Chase and Wells
    // Fargo print checks number first -- not a date; but four digits whose middle "1" is the
    // slash, "7127" among 7/27 rows (First Community Bank's scan), are, when no date follows)
    var m=String(l.t||'').match(/^([\d\/]{3,5})(\s[\s\S]*)?$/); if(!m || /^\d{1,2}\/\d{1,2}$/.test(m[1])) return;
    var noSlash=m[1].indexOf('/')<0;
    if(noSlash && (!/^\d1\d\d$/.test(m[1]) || /^\s*\d{1,2}\/\d{1,2}\b/.test(m[2]||''))) return;
    var near=null, best=Infinity;
    dated.forEach(function(o){ var d=Math.abs(o.y-l.y); if(Math.abs(o.x-l.x)<=l.h*2 && d<best){ best=d; near=o; } });
    if(!near || best>l.h*6) return;
    var mo=Math.floor(visionDateKey(near.t)/100), tok=m[1], fixes=[];
    for(var i=0;i<tok.length;i++) (noSlash ? (tok[i]==='1' ? ['/'] : []) : '0123456789/'.split('')).forEach(function(c){
      var t2=tok.slice(0,i)+c+tok.slice(i+1), d=t2.match(/^(\d{1,2})\/(\d{1,2})$/);
      if(t2!==tok && d && +d[1]===mo && +d[2]>=1 && +d[2]<=31 && fixes.indexOf(t2)<0) fixes.push(t2);
    });
    if(fixes.length===1){ l.t=fixes[0]+(m[2]||''); firstWord(l, tok, fixes[0]); }
  });
  dated=src.filter(function(l){ return visionDateKey(l.t)!=null; }).sort(function(a,b){ return a.y-b.y; });
  var up=0, down=0;
  for(var q=1;q<dated.length;q++){ var k0=visionDateKey(dated[q-1].t), k1=visionDateKey(dated[q].t); if(k1>k0) up++; else if(k1<k0) down++; }
  var newestFirst=down>up;
  dated.forEach(function(l, i){
    var alt=l.a!=null ? visionDateKey(l.a) : null; if(alt==null) return;
    var col=function(o){ return Math.abs(o.x-l.x)<=l.h*2; };
    var prev=null, next=null, j;
    for(j=i-1;j>=0;j--) if(col(dated[j])){ prev=visionDateKey(dated[j].t); break; }
    for(j=i+1;j<dated.length;j++) if(col(dated[j])){ next=visionDateKey(dated[j].t); break; }
    var fits=function(k){ return newestFirst ? (prev==null||k<=prev) && (next==null||k>=next) : (prev==null||k>=prev) && (next==null||k<=next); };
    if(!fits(visionDateKey(l.t)) && fits(alt)) l.t=l.a;
  });
}
function visionToPage(v, pxPerPt, heightPt){
  // (a page the helper turned upright comes back with its width and height swapped)
  if(v && v.h) heightPt=v.h/pxPerPt;
  var src=(v&&v.lines)||[], hs=src.map(function(l){ return l.h; }).sort(function(a,b){ return a-b; });
  visionPickDates(src);
  var medH=hs.length?hs[hs.length>>1]:12*pxPerPt, raw=[];
  // alts: the helper's other readings of an amount (its "alts"), kept on the run as
  // [{ s, src:'vision' }] -- only well-formed amounts that differ from the reading, at most 3;
  // a run with none keeps the shape { str, x, y, w, size }
  function push(t, x, w, yc, h, alts){
    // a narrow letter in a letter-spaced word comes back on its own ("Depos i ts", "Opt i mumBank"
    // -- Simmons); English never has a lowercase "i" or "l" standing alone between letters
    t=String(t||'').trim().replace(/([A-Za-z]) ([il]) (?=[a-z])/g, '$1$2')
      // a stray mark read after a date ("09/01/", "09/02/26/" -- Truist, Simmons)
      .replace(/^(\d{1,2}\/\d{1,2}(?:\/\d{2}(?:\d{2})?)?)[\/.,](?=\s|$)/, '$1'); if(!t) return;
    // a box is ~1.25x the type size; clamped so a tall "$" or a heading cannot swing the
    // row tolerance (half the size) across neighbouring rows
    var size=Math.min(Math.max(h, medH*0.8), medH*2)/1.25/pxPerPt;
    var run={ str:t, x:x/pxPerPt, y:heightPt-yc/pxPerPt, w:w/pxPerPt, size:size }, as=[];
    if(lgIsMoney(t)) (alts||[]).forEach(function(a){ a=String(a==null?'':a).trim(); if(a && a!==t && lgIsMoney(a) && as.indexOf(a)<0 && as.length<3) as.push(a); });
    if(as.length) run.alts=as.map(function(a){ return { s:a, src:'vision' }; });
    raw.push(run);
  }
  // a line read as one cell: its one word's alternatives, or else the whole page's other reading
  // of the line (the helper's "a") when both readings are amounts
  function cellAlts(l, words){
    if(words.length===1 && words[0].t===l.t && words[0].alts) return words[0].alts;
    return l.a!=null && l.a!==l.t && lgIsMoney(l.t) && lgIsMoney(l.a) ? [l.a] : null;
  }
  // A day joined to the text after it, beside its month ("Jul" | "2 Electronic Withdrawal" -- U.S.
  // Bank), is split back off so the row reads "Jul 2".
  src=src.reduce(function(acc, l){
    var m=String(l.t||'').match(/^(\d{1,2}) (\S[\s\S]*)$/), ws=l.words||[];
    var mon=m && src.some(function(o){ return o!==l && LG_MONTHS[String(o.t||'').toLowerCase()] && Math.abs((o.y+o.h/2)-(l.y+l.h/2))<l.h*0.5 && o.x<l.x && l.x-(o.x+o.w)<l.h*2; });
    if(!mon || ws.length<2){ acc.push(l); return acc; }
    acc.push({ t:m[1], x:ws[0].x, y:l.y, w:ws[0].w, h:l.h, words:[ws[0]] });
    acc.push({ t:m[2], x:ws[1].x, y:l.y, w:l.x+l.w-ws[1].x, h:l.h, words:ws.slice(1), a:l.a });
    return acc;
  }, []);
  src.forEach(function(l){
    var yc=l.y+l.h/2, words=(l.words||[]).reduce(function(acc, wd){
      // a figure Vision split at its decimal point ("900 .00") is one figure again
      var pv=acc[acc.length-1];
      if(pv && /^[-+(]?\$?\d[\d,]*$/.test(pv.t) && /^\.\d{2}\)?-?$/.test(wd.t)){
        var ja=(pv.alts||[]).map(function(a){ return a+wd.t; }).concat(wd.alts||[]).filter(function(a){ return lgIsMoney(a); });
        acc[acc.length-1]={ t:pv.t+wd.t, x:pv.x, y:pv.y, w:wd.x+wd.w-pv.x, h:pv.h }; if(ja.length) acc[acc.length-1].alts=ja;
      }
      else acc.push(wd);
      return acc;
    }, []);
    if(words.length<(l.words||[]).length) l={ t:words.map(function(wd){ return wd.t; }).join(' '), x:l.x, y:l.y, w:l.w, h:l.h, words:words };
    if(words.length<2 || !words.some(function(wd, i){ return visionMoney(words, i); })){ push(l.t, l.x, l.w, yc, l.h, cellAlts(l, words)); return; }
    var run=null;
    words.forEach(function(wd, i){
      if(visionMoney(words, i)){ if(run) push(run.t, run.x, run.w, yc, l.h); run=null; push(wd.t, wd.x, wd.w, yc, l.h, wd.alts); return; }
      if(run){ run.t+=' '+wd.t; run.w=wd.x+wd.w-run.x; } else run={ t:wd.t, x:wd.x, w:wd.w };
    });
    if(run) push(run.t, run.x, run.w, yc, l.h);
  });
  // One figure boxed twice on a row, the second time without its first characters ("-48.25" with
  // "8.25" or "38.25" inside the same box -- a credit union's bold print): the longer reading stays. Two
// figures side by side ("1,100.00" and "100.00", balance and amount) are two, however alike they end.
  raw=raw.filter(function(b){
    var B=b.str.replace(/[^\d]/g,''); if(!/^[-+(]?\$?[\d,]*\.\d\d\)?-?$/.test(b.str)) return true;
    return !raw.some(function(a){ var A=a.str.replace(/[^\d]/g,'');
      if(a===b || a.str.length<=b.str.length || !/^[-+(]?\$?[\d,]*\d\.\d\d\)?-?$/.test(a.str) || Math.abs(a.y-b.y)>=a.size*0.5) return false;
      var over=Math.min(a.x+a.w, b.x+b.w)-Math.max(a.x, b.x);
      return b.x>a.x && over>0.5*b.w && A.slice(-2)===B.slice(-2); }); });
  // Vision's boxes are padded, so two blocks on one row can overlap ("06/16" and "06/16 retiro.
  // Withdrawal" -- Chase); the line builder would glue overlapping runs into one word
  // ("06/1606/16"). A run is trimmed to end a little short of the next one on its row.
  raw.forEach(function(a){ raw.forEach(function(b){
    if(b!==a && b.x>a.x && Math.abs(b.y-a.y)<a.size*0.5){ var gap=Math.max(2, a.size*0.4); if(a.x+a.w>b.x-gap) a.w=Math.max(1, b.x-gap-a.x); }
  }); });
  var lines=runsToLines(raw);
  return { lines:lines, hasText:lines.length>0, ocr:true };
}
// A copy of page `base` whose amounts gain, as alternatives tagged `src`, the amount another
// reading of the same page (`other`: a 360 dpi re-read, the PDF text layer) has at the same place,
// with that amount's own alternatives. The same place: one money item of `other` within
// max(3, size*0.6) points of the line's height and overlapping more than half the narrower item.
// An item with no such item, or with more than one, gains nothing. Nothing is changed in place;
// a page that gains nothing is returned as it is.
function lgMergeAlts(base, other, src){
  if(!base || !other || !Array.isArray(base.lines) || !Array.isArray(other.lines)) return base;
  var pool=[];
  other.lines.forEach(function(l){ (l.items||[]).forEach(function(it){ if(lgIsMoney(it.s)) pool.push({ it:it, y:l.y }); }); });
  if(!pool.length) return base;
  var changed=false;
  var lines=base.lines.map(function(l){
    var items=null, tol=Math.max(3, (l.size||10)*0.6);
    (l.items||[]).forEach(function(it, ii){
      if(!lgIsMoney(it.s)) return;
      var hits=pool.filter(function(p){
        if(Math.abs(p.y-l.y)>tol) return false;
        var ov=Math.min(it.x+it.w, p.it.x+p.it.w)-Math.max(it.x, p.it.x);
        return ov>0.5*Math.min(it.w, p.it.w);
      });
      if(hits.length!==1) return;
      var h=hits[0].it, cur=(it.alts||[]).slice(), got=false;
      [h.s].concat((h.alts||[]).map(function(a){ return a.s; })).forEach(function(s){
        if(s!==it.s && lgIsMoney(s) && !cur.some(function(a){ return a.s===s; }) && cur.length<3){ cur.push({ s:s, src:src }); got=true; }
      });
      if(!got) return;
      if(!items) items=l.items.slice();
      items[ii]=Object.assign({}, it, { alts:cur });
    });
    if(!items) return l;
    changed=true; return Object.assign({}, l, { items:items });
  });
  return changed ? Object.assign({}, base, { lines:lines }) : base;
}
