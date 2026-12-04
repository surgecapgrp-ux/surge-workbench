// Handle UTF-8 (with or without BOM), UTF-16, and fall back to Windows-1252 for
// legacy bank exports. TextDecoder(utf-8, {fatal:true}) throws on invalid sequences,
// which is our signal to try the legacy encoding.
function decodeText(buf){
  var view=new Uint8Array(buf);
  if(view.length>=3 && view[0]===0xEF && view[1]===0xBB && view[2]===0xBF) return new TextDecoder('utf-8').decode(buf.slice(3));
  if(view.length>=2 && view[0]===0xFF && view[1]===0xFE) return new TextDecoder('utf-16le').decode(buf.slice(2));
  if(view.length>=2 && view[0]===0xFE && view[1]===0xFF) return new TextDecoder('utf-16be').decode(buf.slice(2));
  try { return new TextDecoder('utf-8',{fatal:true}).decode(buf); }
  catch(e){
    console.warn('[csv] not valid UTF-8, falling back to windows-1252');
    return new TextDecoder('windows-1252').decode(buf);
  }
}

// RFC 4180 CSV parser: state machine over characters. Handles quoted fields,
// escaped quotes (""), embedded newlines within quotes, and CRLF line endings.
function parseCsvText(text, delim){
  var rows=[], row=[], cell='', i=0, len=text.length, inQuote=false;
  while(i<len){
    var c=text.charAt(i);
    if(inQuote){
      if(c==='"'){
        if(i+1<len && text.charAt(i+1)==='"'){ cell+='"'; i+=2; }
        else { inQuote=false; i++; }
      } else { cell+=c; i++; }
    } else {
      if(c==='"' && cell===''){ inQuote=true; i++; }
      else if(c===delim){ row.push(cell); cell=''; i++; }
      else if(c==='\n'){ row.push(cell); rows.push(row); row=[]; cell=''; i++; }
      // CR ends a row as well: CRLF (consume both) and a bare CR, which classic-Mac
      // and some legacy banking exports still emit. This used to just skip the CR and
      // rely on a following LF, so a CR-only file collapsed into a SINGLE row with
      // every transaction concatenated into its last cell.
      else if(c==='\r'){ if(text.charAt(i+1)==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; i++; }
      else { cell+=c; i++; }
    }
  }
  if(cell!=='' || row.length>0){ row.push(cell); rows.push(row); }
  return rows;
}

// Score delimiter candidates by column consistency across the first non-empty lines.
// A consistent 8 commas per line beats an inconsistent 15 semicolons.
function detectDelim(text){
  var sample=text.slice(0,4096).split('\n').slice(0,5).filter(function(l){ return l.length>0; });
  if(!sample.length) return ',';
  var candidates=[',','\t',';','|'];
  var best=',', bestScore=-1;
  for(var i=0;i<candidates.length;i++){
    var d=candidates[i];
    var counts=sample.map(function(l){
      var n=0;
      for(var j=0;j<l.length;j++) if(l.charAt(j)===d) n++;
      return n;
    });
    var first=counts[0];
    if(first===0) continue;
    var consistent=counts.every(function(c){ return c===first; });
    var score=first*(consistent?10:1);
    if(score>bestScore){ bestScore=score; best=d; }
  }
  return best;
}

// Emit rows as a valid GFM markdown table. Escapes `|` in cells, collapses embedded
// newlines to spaces (markdown tables can't hold multi-line cells natively), pads
// ragged rows to a common column count, and synthesizes headers if row 0 is blank.
function tableToMarkdown(rows){
  if(!rows.length) return '';
  var cols=0;
  rows.forEach(function(r){ if(r.length>cols) cols=r.length; });
  if(!cols) return '';
  function esc(v){
    var s=(v===null||v===undefined)?'':String(v);
    return s.replace(/\|/g,'\\|').replace(/\r?\n/g,' ').trim();
  }
  var out=[], header=[];
  for(var i=0;i<cols;i++) header.push(esc(rows[0][i]));
  var headerBlank=header.every(function(h){ return h===''; });
  if(headerBlank){ for(var k=0;k<cols;k++) header[k]='col'+(k+1); }
  out.push('| '+header.join(' | ')+' |');
  var sep=[]; for(var m=0;m<cols;m++) sep.push('---');
  out.push('| '+sep.join(' | ')+' |');
  // Row 0 is always the header (synthesized as col1..colN when blank), so data starts at 1.
  for(var r=1;r<rows.length;r++){
    var row=rows[r], cells=[];
    for(var c=0;c<cols;c++) cells.push(esc(row[c]===undefined?'':row[c]));
    out.push('| '+cells.join(' | ')+' |');
  }
  return out.join('\n');
}
