function makeRec(name, size, blob){
  return { id:nextId++, name:name, size:size, blob:blob||null, status:'busy', type:null, pages:[], scanned:0, error:null, markdown:null,
           rowCount:0, sheetCount:0, mergeCount:0, delim:null, nodeCount:0, xmlError:false, ocrMarkdown:null, ocrStatus:null, ocrSecs:null,
           ocrUsage:null, ocrLive:'', ocrErrorFull:null, ocrProvider:null, redactHeaderLines:null, redactHits:null, redactBoundaryFound:null, rev:0 };
}
// A file's content: everything read from its bytes (type, pages, text, a ledger it carries, the
// files or accounts it holds) and nothing about its row in the list (status, OCR progress,
// selection). readFileContent(file) gives a Promise of it; the Promise rejects when the file cannot
// be read (a password, a page that will not read), with what was read so far as err.content.
// A text-layer PDF statement holding several accounts comes back as one child content per
// account (lgAccountChildren); recFromContent makes a list record from a content.
function readFileContent(file){
  var c={ type:null, pages:[], scanned:0, error:null, markdown:null, rowCount:0, sheetCount:0, mergeCount:0, delim:null, nodeCount:0, xmlError:false };
  return dispatchFile(file, c).then(function(){
    if(c.type==='pdf' && !c.error && !c.children && !c.suspectText && c.pages.length && c.scanned!==c.pages.length){
      var kids=lgAccountChildren(c, file.name, c.pages, null); if(kids) c.children=kids; }
    return c;
  }, function(e){ if(e && typeof e==='object') e.content=c; throw e; });
}
// One child { name, content } per account (lgSplitAccounts), or null for a single account.
// pages: the pages to split (the text layer, or Mac OCR's pages with ocr holding the OCR fields).
function lgAccountChildren(c, name, pages, ocr){
  var parts=null; try{ parts=lgSplitAccounts(pages) || lgSplitStatements(pages); }catch(e){ parts=null; }
  if(!parts) return null;
  return parts.map(function(p){
    var k=Object.assign({}, c, { children:undefined, splitFrom:name, splitLabel:p.label, splitOf:parts.length },
      p.statement ? { splitStatement:p.id } : { splitAccount:p.id });
    if(ocr){ k.ocrPages=p.pages; k.ocrMarkdown=buildMarkdown(p.pages, options()).trim(); Object.assign(k, ocr); }
    else { k.pages=p.pages; k.scanned=0; k.suspectText=false; k.suspectPages=[]; }
    return { name:name+' · '+p.id, content:k }; });
}
// One line per ledger a file reads to, for tests/batch/run.js: status, row count, posted totals in
// cents and the names of failed checks. opts.ocr(rec) resolves to doOcrMac's { ok, text, pages, secs,
// message }; without it nothing goes to OCR. A file split into account ledgers reports each one.
async function batchReport(name, file, opts){
  var ocr=opts && opts.ocr, out=[], c;
  function report(rec, ledger, via){
    var L=lgFileLedger(rec);
    var posted=(L.rows||[]).filter(function(r){ return r.date && r.date!=='PENDING'; });
    out.push({ ledger:ledger, status:L.status, note:L.note||'', docKind:L.docKind||'', type:c.type, pages:(c.pages||[]).length, scanned:c.scanned||0, suspect:!!c.suspectText, rows:(L.rows||[]).length,
      credits:posted.reduce(function(t,r){ return t+(r.signed>0?r.signed:0); },0), debits:posted.reduce(function(t,r){ return t+(r.signed<0?-r.signed:0); },0), via:via,
      failed:(L.checks||[]).filter(function(k){ return k.result==='break'; }).map(function(k){ return k.check; }) });
  }
  try{ c=await readFileContent(file); }
  catch(e){ return [{ ledger:name, status:'error', note:String(e&&e.message||e), via:'text' }]; }
  var rec=recFromContent(name, file.size, c); rec.blob=file;
  var recs=c.children ? c.children.map(function(k){ return [recFromContent(k.name, file.size, k.content), k.name]; }) : [[rec, name]];
  var needsOcr=ocr && !c.children && lgFileLedger(rec).status==='needs-ocr';
  var fallback=ocr && !c.children && !needsOcr && !!fileOcrNeed(rec).fallbackOcr;
  if(needsOcr || fallback){
    var r=await ocr(rec);
    if(!r || !r.ok){
      // a fallback keeps its text reading: OCR failing does not make a read file unread
      if(fallback){ report(rec, name, 'text'); out[0].note=(out[0].note?out[0].note+'; ':'')+'OCR failed: '+(r&&r.message||'no result'); return out; }
      return [{ ledger:name, status:'needs-ocr', note:'OCR failed: '+(r&&r.message||'no result'), via:'ocr' }];
    }
    Object.assign(rec, { ocrMarkdown:r.text, ocrPages:r.pages||null, ocrSecs:r.secs, ocrStatus:'done', ocrProvider:'Mac OCR' });
    var kids=r.pages && lgAccountChildren(c, name, r.pages, { ocrStatus:'done', ocrProvider:'Mac OCR', ocrSecs:r.secs });
    recs=kids ? kids.map(function(k){ return [recFromContent(k.name, file.size, k.content), k.name]; }) : [[rec, name]];
    recs.forEach(function(p){ report(p[0], p[1], 'ocr'); });
    return out;
  }
  recs.forEach(function(p){ report(p[0], p[1], 'text'); });
  return out;
}
function recFromContent(name, size, content){ var r=makeRec(name, size, null); Object.assign(r, content); r._content=content; r.status='done'; return r; }
