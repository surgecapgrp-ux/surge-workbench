function splitMdRow(line){
  var t=line.trim();
  if(t.charAt(0)==='|') t=t.slice(1);
  if(t.charAt(t.length-1)==='|') t=t.slice(0,-1);
  var cells=[], cur='', i=0;
  while(i<t.length){
    if(t.charAt(i)==='\\' && t.charAt(i+1)==='|'){ cur+='|'; i+=2; continue; }
    if(t.charAt(i)==='|'){ cells.push(cur.trim()); cur=''; i++; continue; }
    cur+=t.charAt(i); i++;
  }
  cells.push(cur.trim());
  return cells;
}
function uniqueHeaders(headers){
  var seen={}, out=[];
  for(var i=0;i<headers.length;i++){
    var h=(headers[i]||('col'+(i+1)));
    var k=h, n=2;
    while(Object.prototype.hasOwnProperty.call(seen,k)){ k=h+'_'+n; n++; }
    seen[k]=true;
    out.push(k);
  }
  return out;
}
function isMdSep(line){
  return /^[\s:|-]+$/.test(line) && line.indexOf('|')>=0 && line.indexOf('---')>=0;   // (one character class: linear)
}
