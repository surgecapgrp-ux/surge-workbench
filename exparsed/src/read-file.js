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
  if(file.size>MAX_FILE_BYTES) return Promise.reject(Object.assign(new Error('file too large (limit '+MAX_FILE_BYTES/1048576+' MB)'), { content:c }));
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
// The list records a file reads to, as the page makes them: one per file, or one per account or
// statement a combined PDF splits into. opts.ocr(rec) resolves to doOcrMac's { ok, text, pages, secs,
// message }; without it nothing goes to OCR. With it, a scan (needs-ocr) or a text layer that does not
// reconcile (fallbackOcr) is read again by OCR. Rejects as readFileContent does.
// Gives { content, recs:[[rec, name]], via:'text'|'ocr', ocrFailed:'OCR failed: ...' when OCR answered no }.
async function readRecords(name, file, opts){
  var ocr=opts && opts.ocr, c=await readFileContent(file);
  var rec=recFromContent(name, file.size, c); rec.blob=file;
  var recs=c.children ? c.children.map(function(k){ return [childRecord(k, name, file.size), k.name]; }) : [[rec, name]];
  var needsOcr=ocr && !c.children && lgFileLedger(rec).status==='needs-ocr';
  var fallback=ocr && !c.children && !needsOcr && !!fileOcrNeed(rec).fallbackOcr;
  if(!(needsOcr || fallback)) return { content:c, recs:recs, via:'text' };
  var r; try{ r=await ocr(rec); }catch(e){ r={ ok:false, message:String(e && e.message || e) }; }   // a hook that throws counts as OCR failing
  // a fallback keeps its text reading: OCR failing does not make a read file unread
  if(!r || !r.ok) return { content:c, recs:fallback ? [[rec, name]] : [], via:fallback ? 'text' : 'ocr', ocrFailed:'OCR failed: '+(r&&r.message||'no result') };
  Object.assign(rec, { ocrMarkdown:r.text, ocrPages:r.pages||null, ocrSecs:r.secs, ocrStatus:'done', ocrProvider:'Mac OCR' });
  var kids=r.pages && lgAccountChildren(c, name, r.pages, { ocrStatus:'done', ocrProvider:'Mac OCR', ocrSecs:r.secs });
  recs=kids ? kids.map(function(k){ return [childRecord(k, name, file.size), k.name]; }) : [[rec, name]];
  return { content:c, recs:recs, via:'ocr' };
}
// One line per ledger a file reads to, for tests/batch/run.js: status, row count, posted totals in
// cents, the names of failed checks, the layout read, and whether OCR would be tried as a fallback
// (fallbackOcr: the text layer read but does not reconcile). opts as readRecords.
async function batchReport(name, file, opts){
  var R;
  try{ R=await readRecords(name, file, opts); }
  catch(e){ return [{ ledger:name, status:'error', note:String(e&&e.message||e), via:'text' }]; }
  if(!R.recs.length) return [{ ledger:name, status:'needs-ocr', note:R.ocrFailed, via:'ocr' }];
  var c=R.content, out=R.recs.map(function(p){
    var L=lgFileLedger(p[0]);
    var posted=(L.rows||[]).filter(function(r){ return r.date && r.date!=='PENDING'; });
    return { ledger:p[1], status:L.status, note:L.note||'', docKind:L.docKind||'', type:c.type, pages:(c.pages||[]).length, scanned:c.scanned||0, suspect:!!c.suspectText, rows:(L.rows||[]).length,
      credits:posted.reduce(function(t,r){ return t+(r.signed>0?r.signed:0); },0), debits:posted.reduce(function(t,r){ return t+(r.signed<0?-r.signed:0); },0), via:R.via,
      failed:(L.checks||[]).filter(function(k){ return k.result==='break'; }).map(function(k){ return k.check; }),
      layout:L.layout||'', fallbackOcr:!!fileOcrNeed(p[0]).fallbackOcr };
  });
  if(R.ocrFailed) out[0].note=(out[0].note?out[0].note+'; ':'')+R.ocrFailed;
  return out;
}
function recFromContent(name, size, content){ var r=makeRec(name, size, null); Object.assign(r, content); r._content=content; r.status='done'; return r; }
// A child of a file: an account or statement split from it (content), or a file re-imported from a ledger-v1 JSON or Markdown export.
function childRecord(c, parentName, parentSize){
  if(c.content) return recFromContent(c.name, parentSize, c.content);
  var r=makeRec(c.name, (c.markdown||'').length, null);
  r.status='done'; r.type='import'; r.importedFrom=parentName;
  r.markdown=c.markdown||''; r.ledgerMarkdown=c.ledgerMarkdown||null; r.parsedLedger=c.parsedLedger||null;
  if(c.provenance!==undefined) r.importedProvenance=c.provenance;
  return r;
}
