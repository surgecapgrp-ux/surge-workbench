/* ============ MARKDOWN BUILD ============ */
function median(arr){ if(!arr.length) return 0; var a=arr.toSorted(function(x,y){return x-y;}); var m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; }
function norm(s){ return s.replace(/\s+/g,' ').trim().replace(/\d+/g,'#'); }
function buildMarkdown(pages,o){
  if(!pages||!pages.length) return '';
  var sizes=[]; pages.forEach(function(pg){ pg.lines.forEach(function(l){ if(l.size) sizes.push(l.size); }); });
  var body=median(sizes)||10, stripSet={};
  if(o.hf && pages.length>1){
    var counts={};
    pages.forEach(function(pg){
      var L=pg.lines, cand=[];
      if(L[0]) cand.push(L[0].text); if(L[1]) cand.push(L[1].text);
      if(L.length>1&&L[L.length-1]) cand.push(L[L.length-1].text);
      if(L.length>2&&L[L.length-2]) cand.push(L[L.length-2].text);
      var seen={}; cand.forEach(function(t){ var n=norm(t); if(n.length<2||seen[n])return; seen[n]=1; counts[n]=(counts[n]||0)+1; });
    });
    var thresh=Math.max(2,Math.ceil(pages.length*0.5));
    Object.keys(counts).forEach(function(n){ if(counts[n]>=thresh) stripSet[n]=1; });
  }
  function isMargin(pg,idx){ var n=pg.lines.length; return idx<=1||idx>=n-2; }
  var out=[];
  pages.forEach(function(pg,pi){
    if(o.page&&pi>0) out.push('\n---\n');
    var L=pg.lines; if(!L.length) return;
    var gaps=[]; for(var i=1;i<L.length;i++){ var d=Math.abs(L[i-1].y-L[i].y); if(d>0.5) gaps.push(d); }
    var lineGap=median(gaps)||body*1.4;
    var para=''; function flush(){ if(para.trim()) out.push(para.trim()); para=''; }
    var tab=L.map(mdTabular);
    // a wrapped description line between two table rows belongs to the table
    for(var c=1;c<L.length-1;c++){ if(!tab[c] && tab[c-1] && tab[c+1] && !mdHeadingLike(L[c],body)) tab[c]='cont'; }
    for(var k=0;k<L.length;k++){
      var ln=L[k];
      if(o.hf&&isMargin(pg,k)&&stripSet[norm(ln.text)]) continue;
      if(tab[k]){
        flush();
        var block=[];
        while(k<L.length && tab[k]){ if(!(o.hf&&isMargin(pg,k)&&stripSet[norm(L[k].text)])) block.push(L[k]); k++; }
        k--;
        if(block.length) out.push(mdLayoutBlock(block));
        continue;
      }
      var isHeading=false, hlevel=0;
      if(o.head){ var words=ln.text.split(/\s+/).length, shortish=ln.text.length<=90&&words<=14;
        if(shortish&&ln.size>=body*1.5){ isHeading=true; hlevel=1; } else if(shortish&&ln.size>=body*1.22){ isHeading=true; hlevel=2; } }
      if(isHeading){ flush(); out.push((hlevel===1?'# ':'## ')+ln.text); continue; }
      if(para){ var prev=L[k-1], d2=prev?Math.abs(prev.y-ln.y):0; if(d2>lineGap*1.7) flush(); }
      if(!para){ para=ln.text; } else { if(o.hyph&&/[A-Za-z]-$/.test(para)&&/^[a-z]/.test(ln.text)) para=para.slice(0,-1)+ln.text; else para=para+' '+ln.text; }
    }
    flush();
  });
  return out.join('\n\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
// Statement tables used to be reflowed like prose: evenly spaced rows sit within the paragraph
// gap, so a whole transaction table became one paragraph and its columns were lost -- in the
// markdown exported for exactly the files whose ledger does not verify. Table lines (a row with
// a date and an amount, a column header, a label + figure line) are kept one per line inside a
// plain-text block, each run placed at its printed horizontal position so columns stay aligned.
function mdTabular(ln){
  var cl=lgCleanLine(ln), t=cl.text, it=cl.items;
  if(lgLooksLikeRow(t)) return true;
  if(it.length>=3 && lgColumnHeader(it, t, true)) return true;
  if(t.length<=140 && it.some(function(x){ return lgIsMoney(x.s); }) && mdCells(it)>=2) return true;
  return false;
}
function mdHeadingLike(ln, body){ return ln.size>=body*1.22 || !!lgSectionOf(ln.text); }
// cells = runs separated by more than a word gap
function mdCells(items){ var n=0, prev=null; items.forEach(function(x){ var cw=lgCharW(x)||5; if(!prev || x.x-(prev.x+prev.w)>cw*1.5) n++; prev=x; }); return n; }
function mdLayoutBlock(lines){
  var cl=lines.map(lgCleanLine), ws=[], minX=Infinity;
  cl.forEach(function(c){ c.items.forEach(function(x){ if(x.w>0 && x.s.length) ws.push(x.w/x.s.length); if(x.x<minX) minX=x.x; }); });
  var cw=median(ws)||5;
  var rows=cl.map(function(c){
    var str='';
    c.items.toSorted(function(a,b){ return a.x-b.x; }).forEach(function(x){
      var col=Math.min(220, Math.max(0, Math.round((x.x-minX)/cw)));
      if(str.length && col<str.length+1) col=str.length+1;
      str+=new Array(col-str.length+1).join(' ')+x.s.trim();
    });
    return str.replace(/\s+$/,'');
  });
  return '```\n'+rows.join('\n')+'\n```';
}
function computeMarkdown(f){ if(f.error) return ''; if(f.ocrPages) return buildMarkdown(f.ocrPages,options()); if(f.ocrMarkdown) return f.ocrMarkdown; if(f.markdown) return f.markdown; return buildMarkdown(f.pages,options()); }
