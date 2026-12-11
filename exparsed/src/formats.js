function extractSpreadsheet(file, rec){
  return loadSheetJS().then(function(XLSX){
    return file.arrayBuffer().then(function(buf){
      zipBoundsCheck(new Uint8Array(buf));
      var wb=XLSX.read(new Uint8Array(buf), { type:'array', cellDates:false });
      var sections=[];
      var mergeCount=0, best=null, filled=0;
      wb.SheetNames.forEach(function(name){
        var ws=wb.Sheets[name];
        // Propagate merged-cell anchor values across the merge range so column headers
        // that visually span multiple columns appear above each column in the markdown.
        if(ws['!merges']){
          mergeCount+=ws['!merges'].length;
          // Bounded: a merge is clamped to the sheet's range, and a file's merges fill at most 200k cells
          // (a header spans a few columns; a hostile !merges list must not hang the tab).
          var ref=ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null;
          ws['!merges'].forEach(function(mg){
            var anchor=XLSX.utils.encode_cell({r:mg.s.r, c:mg.s.c});
            var anchorCell=ws[anchor];
            if(!anchorCell || !ref) return;
            var er=Math.min(mg.e.r, ref.e.r), ec=Math.min(mg.e.c, ref.e.c), n=(er-mg.s.r+1)*(ec-mg.s.c+1);
            if(n>20000 || filled+n>200000) return;
            filled+=n;
            for(var r=mg.s.r; r<=er; r++){
              for(var c=mg.s.c; c<=ec; c++){
                if(r===mg.s.r && c===mg.s.c) continue;
                var addr=XLSX.utils.encode_cell({r:r, c:c});
                // Fill covered cells that are absent OR empty. Real xlsx omits
                // merge-covered cells, but some exporters write empty ones — both
                // should receive the anchor value. Never overwrite a non-empty cell
                // (a malformed file could have stray content; preserve it).
                var exCell=ws[addr];
                if(!exCell || exCell.v===''||exCell.v==null) ws[addr]=anchorCell;
              }
            }
          });
        }
        // raw:false → SheetJS uses each cell's number format to render dates/currencies
        // as display strings instead of raw serial numbers.
        var rows=XLSX.utils.sheet_to_json(ws, { header:1, defval:'', raw:false, blankrows:false });
        if(!rows.length) return;
        // the sheet holding the most transactions becomes the ledger
        var SL=lgFromTableRows(rows, 'spreadsheet-transactions');
        if(SL && (!best || SL.rows.length>best.rows.length)){ best=SL; best.sheet=name; }
        sections.push('## Sheet: '+name);
        sections.push('');
        sections.push(tableToMarkdown(rows));
        sections.push('');
      });
      rec.markdown=sections.join('\n').trim();
      if(best){ if(wb.SheetNames.length>1) best.note='transactions read from sheet "'+best.sheet+'"'; delete best.sheet; rec.parsedLedger=best; }
      rec.sheetCount=wb.SheetNames.length;
      rec.mergeCount=mergeCount;
    });
  });
}

function extractText(file, rec){
  return file.arrayBuffer().then(function(buf){
    var text=decodeText(buf);
    var parts=splitMarkdownExport(text);
    if(parts){ rec.children=parts; return; }
    rec.markdown=text;
    rec.ledgerMarkdown=text;
  });
}
// exparsed's "All markdown" export is "# <file name>\n\n<markdown>" blocks joined by
// "\n\n---\n\n". A block boundary only counts when the next heading is a file name with
// an accepted extension, so page separators inside one file's OCR text never split it.
function splitMarkdownExport(text){
  var head=new RegExp('^# ([^\\n]+\\.(?:'+ACCEPTED_EXT+'))\\n','i');
  if(!head.test(text)) return null;
  var blocks=text.split(new RegExp('\\n\\n---\\n\\n(?=# [^\\n]+\\.(?:'+ACCEPTED_EXT+')\\n)','i'));
  return blocks.map(function(b){
    var m=b.match(head), md=b.slice(m[0].length).replace(/^\n+/,'');
    return { name:m[1].trim(), markdown:md, ledgerMarkdown:md };
  });
}

function extractJson(file, rec){
  return file.arrayBuffer().then(function(buf){
    var text=decodeText(buf), data=null;
    try{ data=JSON.parse(text); }catch(e){}
    // exparsed exports dropped back in split into the files they contain.
    //  * Ledger JSON (ledger-v1): each file's ledger is rebuilt from its exported rows,
    //    balances and totals, and every check runs again.
    //  * All JSON: each file's markdown comes back; its ledger is re-parsed from that text.
    //    (A text-layer PDF's markdown is reflowed paragraphs, so its ledger may not rebuild
    //    -- the Ledger JSON export is the lossless one.)
    if(data && Array.isArray(data.files) && data.format==='ledger-v1'){
      rec.children=data.files.map(function(x){
        var L=lgFromLedgerExportFile(x);
        return { name:x.name, markdown:x.markdown || lgLedgerMarkdown(x), parsedLedger:L, ledgerMarkdown:x.markdown||null, provenance:x.provenance||null };
      });
      return;
    }
    if(data && Array.isArray(data.files) && data.exportedAt && data.files.some(function(x){ return x && x.markdown!=null; })){
      rec.children=data.files.filter(function(x){ return x && x.name; }).map(function(x){
        var c={ name:x.name, markdown:x.markdown||'', ledgerMarkdown:x.markdown||'', provenance:x.provenance||null };
        // a JSON file travels inside the export as a fenced json code block: read its transactions again
        var jm=/^```json\n([\s\S]*)\n```$/.exec(c.markdown);
        if(jm){ try{ c.parsedLedger=lgFromJsonTransactions(JSON.parse(jm[1])); }catch(e){} }
        return c;
      });
      return;
    }
    // exparsed's one-file JSON export ({ name, markdown, ledger, provenance }): the file comes back
    // as its markdown, and its ledger is read again from that text
    if(data && !Array.isArray(data) && typeof data.name==='string' && typeof data.markdown==='string' && data.markdown && (data.ledger || data.provenance || (data.source && 'pages' in data))){
      rec.children=[{ name:data.name, markdown:data.markdown, ledgerMarkdown:data.markdown, provenance:data.provenance||null }];
      return;
    }
    rec.markdown=data!==null ? '```json\n'+JSON.stringify(data, null, 2)+'\n```' : '```\n'+text+'\n```';
    if(data!==null) rec.parsedLedger=lgFromJsonTransactions(data);
  });
}

// XML -> readable nested outline. Uses the browser's built-in DOMParser (no dependency,
// no CDN). Rendering as an indented outline rather than dumping raw tags matters for the
// formats that actually show up here -- ISO 20022 camt.053 and OFX bank statements are
// deeply nested and nearly unreadable as raw XML, but each transaction becomes a legible
// block in outline form, which is what a downstream LLM needs to parse reliably.
var XML_MAX_DEPTH=24;   // guards against pathological nesting blowing the stack
var XML_MAX_NODES=20000; // guards against a huge file producing unusable output

function xmlOutline(node, depth, out, counter){
  if(depth>XML_MAX_DEPTH || counter.n>=XML_MAX_NODES) return;
  for(var i=0;i<node.childNodes.length;i++){
    var ch=node.childNodes[i];
    if(ch.nodeType!==1) continue; // elements only; text handled via its parent below
    counter.n++;
    if(counter.n>=XML_MAX_NODES){ out.push('  '.repeat(depth)+'- …output truncated at '+XML_MAX_NODES+' nodes'); return; }
    var attrs='';
    if(ch.attributes && ch.attributes.length){
      var parts=[];
      for(var a=0;a<ch.attributes.length;a++) parts.push(ch.attributes[a].name+'='+ch.attributes[a].value);
      attrs=' ('+parts.join(', ')+')';
    }
    // Direct text of this element, ignoring text belonging to nested elements
    var ownText='';
    for(var t=0;t<ch.childNodes.length;t++){
      if(ch.childNodes[t].nodeType===3) ownText+=ch.childNodes[t].nodeValue;
    }
    ownText=ownText.replace(/\s+/g,' ').trim();
    var hasElementChildren=false;
    for(var e=0;e<ch.childNodes.length;e++){ if(ch.childNodes[e].nodeType===1){ hasElementChildren=true; break; } }
    out.push('  '.repeat(depth)+'- **'+ch.nodeName+'**'+attrs+(ownText?': '+ownText:''));
    if(hasElementChildren) xmlOutline(ch, depth+1, out, counter);
  }
}

function lgLedgerMarkdown(x){
  var cols=String(x.columns||'date|section|amount|balance|page|description').split('|');
  var out=['## '+x.name+' — re-imported ledger ('+(x.status||'?')+')', '', '| '+cols.join(' | ')+' |', '|'+cols.map(function(){ return ' --- '; }).join('|')+'|'];
  (x.rows||[]).forEach(function(r){ out.push('| '+String(r).split('|').join(' | ')+' |'); });
  return out.join('\n');
}

function extractXml(file, rec){
  return file.arrayBuffer().then(function(buf){ extractXmlText(decodeText(buf), rec); });
}
// OFX 1.x is SGML: a header block, then tags whose values are usually left unclosed
// ("<TRNAMT>-25.00"). Drop the header, close every unclosed value tag and escape bare "&",
// which makes it the same XML document OFX 2.x already is.
function lgOfxToXml(text){
  var t=String(text||''), at=t.search(/<OFX>/i); if(at<0) return t;
  t=t.slice(at);
  t=t.replace(/<([A-Za-z0-9.]+)>([^<]*)/g, function(m, tag, val, off, all){
    var v=val.replace(/\s+$/,''); if(!v.trim()) return m;
    var rest=all.slice(off+m.length);
    if(rest.slice(0, tag.length+3).toUpperCase()==='</'+tag.toUpperCase()+'>') return m;
    return '<'+tag+'>'+v+'</'+tag+'>'+val.slice(v.length);
  });
  return t.replace(/&(?![a-zA-Z]+;|#\d+;)/g,'&amp;');
}
function extractOfx(file, rec){
  return file.arrayBuffer().then(function(buf){ extractXmlText(lgOfxToXml(decodeText(buf)), rec); });
}
function extractXmlText(text, rec){
  {
    var doc;
    try { doc=new DOMParser().parseFromString(text,'application/xml'); }
    catch(e){ doc=null; }
    // DOMParser reports malformed XML as a <parsererror> element rather than throwing,
    // so that has to be checked explicitly -- otherwise a broken file silently renders
    // as an outline of the error message itself.
    var perr=doc && doc.getElementsByTagName('parsererror');
    if(!doc || (perr && perr.length)){
      rec.xmlError=true;
      rec.markdown='> XML could not be parsed — showing raw contents.\n\n```xml\n'+text+'\n```';
      rec.nodeCount=0;
      return;
    }
    var out=[], counter={n:0};
    if(doc.documentElement){
      out.push('# '+doc.documentElement.nodeName);
      var rootAttrs=[];
      if(doc.documentElement.attributes){
        for(var a=0;a<doc.documentElement.attributes.length;a++){
          rootAttrs.push(doc.documentElement.attributes[a].name+'='+doc.documentElement.attributes[a].value);
        }
      }
      if(rootAttrs.length) out.push('', '('+rootAttrs.join(', ')+')');
      out.push('');
      xmlOutline(doc.documentElement, 0, out, counter);
    }
    rec.nodeCount=counter.n;
    rec.markdown=out.join('\n').replace(/\n{3,}/g,'\n\n').trim();
    if(!rec.markdown) rec.markdown='```xml\n'+text+'\n```';
    // Bank statement XML (ISO 20022 camt.053/052, OFX 2, DecisionLogic reports) also becomes a ledger.
    rec.parsedLedger=lgFromCamt(doc) || lgFromOfx(doc) || lgFromDecisionLogicXml(doc);
  }
}
