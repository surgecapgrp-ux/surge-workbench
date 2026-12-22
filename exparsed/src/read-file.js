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
  var parts=null; try{ pages=lgNormPages(pages); if(ocr) pages=lgOcrRepair(pages); parts=pages; parts=lgSplitAccounts(pages) || lgSplitStatements(pages); }catch(e){ parts=null; }
  if(!parts) return null;
  return parts.map(function(p){
    var k=Object.assign({}, c, { children:undefined, _splitGroup:c, splitFrom:name, splitLabel:p.label, splitOf:parts.length },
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

/* ---------- converted.json and the full pack (the page's All JSON / Full pack, and cli/parse-ledger.mjs) ---------- */
// lg-prefixed: the frozen workbench page defines parseMoneyCell, parseMarkdownTables, fileToJson and filesToJson itself.
// A money cell ("$1,234.56", "(45.67)") as a JS number, else null. Doubles: sum them in integer cents, never as floats.
function lgParseMoneyCell(s){
  if(s==null) return null;
  var t=String(s).replace(/\s+/g,' ').trim();
  if(!t) return null;
  var paren=/^\(.*\)$/.test(t);
  var n=t.replace(/[$,€£¥()\s]/g,'');
  if(!/^-?\d+\.\d{2}$/.test(n)) return null;
  var num=parseFloat(n);
  if(!isFinite(num)) return null;
  if(paren && num>0) num=-num;
  return num;
}
// Every Markdown table as { headers, rows }. Columns widen to the widest row (surplus cells get colN names, never dropped:
// ragged OCR rows are real data), money cells become numbers, all-empty rows are skipped, row order is kept.
function lgParseMarkdownTables(md){
  var lines=(md||'').split('\n'), tables=[], i=0;
  while(i<lines.length){
    if(i+1<lines.length && /\|/.test(lines[i]) && isMdSep(lines[i+1])){
      var headerCells=splitMdRow(lines[i]);
      i+=2;
      var rawRows=[];
      while(i<lines.length && /\|/.test(lines[i]) && !isMdSep(lines[i]) && lines[i].trim()){
        if(!/^\s*(\|\s*)+$/.test(lines[i])) rawRows.push(splitMdRow(lines[i]));
        i++;
      }
      var maxCols=headerCells.length;
      rawRows.forEach(function(r){ if(r.length>maxCols) maxCols=r.length; });
      var names=[];
      for(var h=0;h<maxCols;h++) names.push(headerCells[h]);
      var headers=uniqueHeaders(names), rows=[];
      rawRows.forEach(function(cells){
        var obj={}, empty=true;
        for(var c=0;c<headers.length;c++){
          var raw=cells[c]==null?'':cells[c];
          if(raw) empty=false;
          var money=lgParseMoneyCell(raw);
          obj[headers[c]]= money!=null ? money : raw;
        }
        if(!empty) rows.push(obj);
      });
      tables.push({ headers:headers, rows:rows });
      continue;
    }
    i++;
  }
  return tables;
}
// A file's final Markdown and whether redaction actually fired on it (a header line or an email), in one pass.
// redact: the export's setting; omitted, the "Redact before export" checkbox. A setting that differs from the
// checkbox leaves the page's cache, redaction counts and the reviewer's header-line choices as they were.
function lgMarkdownWithMeta(f, redact){
  var ui=!!(typeof $optRedact!=='undefined' && $optRedact && $optRedact.checked), red=redact==null ? ui : !!redact;
  var fired=function(){ return !!((headerRedactionApplies(f) && (f.redactHeaderLines||[]).some(function(c){ return c.redact; })) ||
    (f.redactHits && Object.keys(f.redactHits).some(function(k){ return f.redactHits[k]>0; }))); };
  if(!red) return { md:fileMarkdownFinal(f, false)||'', redacted:false };
  if(ui){ var md=fileMarkdownFinal(f, true)||''; return { md:md, redacted:fired() }; }
  var keep=[f.redactHits, f.redactHeaderLines, f.redactBoundaryFound];
  try { var md2=computeMarkdownFinal(f, true)||''; return { md:md2, redacted:fired() }; }
  finally { f.redactHits=keep[0]; f.redactHeaderLines=keep[1]; f.redactBoundaryFound=keep[2]; }
}
// One converted.json file entry. pre: its lgMarkdownWithMeta, when the caller already has it.
function lgFileToJson(f, opts, pre){
  var O=lgExportOpts(opts), M=pre || lgMarkdownWithMeta(f, O.redact), L=lgFileLedger(f);
  return {
    name: f.name,
    type: f.type||null,
    pages: f.type==='pdf' && f.pages ? f.pages.length : null,
    source: f.ocrMarkdown ? ('ocr:'+(f.ocrProvider||'unknown')) : (f.type||'extract'),
    ocrSeconds: f.ocrSecs||null,
    redacted: M.redacted,
    tables: lgParseMarkdownTables(M.md),
    markdown: M.md,
    // status + checks + provenance, not rows (rows live in the ledger export)
    ledger: { class:L.cls, status:L.status, docKind:L.docKind||undefined, period:L.period||null, checks:L.checks||[], reviewPages:L.reviewPages||[] },
    provenance: L.provenance||null
  };
}
// converted.json. preMap[i]: lgMarkdownWithMeta of list[i], when the caller already has it.
function lgFilesToJson(list, opts, preMap){
  var O=lgExportOpts(opts);
  list.forEach(function(f){ lgFileLedger(f); });
  var cross=lgCrossFile(list);
  return { exportedAt:new Date().toISOString(), fileCount:list.length, coverageStamp:lgCoverageStamp(list, cross), crossFile:cross,
    files:list.map(function(f, i){ return lgFileToJson(f, O, preMap && preMap[i]); }) };
}
// How many names appear more than once (a null-prototype map: "constructor" or "__proto__" is a name like any other).
function lgDuplicateNameCount(names){
  var n=Object.create(null), dup=0;
  (names||[]).forEach(function(x){ var k=String(x==null ? '' : x); n[k]=(n[k]||0)+1; if(n[k]===2) dup++; });
  return dup;
}
// A full pack's controlled refusals carry this code; the page shows their message, never another error's.
function lgFullPackErr(msg){ var e=new Error(msg); e.code='FULL_PACK_EXPORT'; return e; }
// A bare file name: not empty or blank, not . or .., no directory separator or control character.
function lgValidBareName(s){ return typeof s==='string' && s.trim().length>0 && s!=='.' && s!=='..' && !/[\/\\\x00-\x1f]/.test(s); }
// exparsed-full-pack-v1: converted.json, ledger-v1 and deal-packet-v1 of one batch, read once.
// Privacy contract (v1):
//  - converted.files[*].redacted: whether redaction actually fired on that file (a header line or an email masked);
//  - dealPacket.redacted: the redact mode asked for (opts.redact, else the checkbox);
//  - redact:true is NOT a PII certification: Markdown redaction masks emails only (PII_PATTERNS) and blanks PDF header
//    lines above the first transaction row; application fields in raw or fallback Markdown stay as read. A full pack is
//    sensitive evidence and must never go unrestricted to an external model.
// Names must be bare and unique, per document and per source file (two combined PDFs with one name split into
// differently named children): evidence downstream is matched to its document by name. Errors give counts, never a name.
// Node's parseFullPack refuses bad or repeated input names before anything is read or sent to OCR; the page lets such
// files load (to inspect or remove them) and refuses here, when a full pack is asked for.
function lgFullPackExport(list, opts){
  var eligible=(list||[]).filter(function(f){ return f && f.status==='done' && !f.error; });
  var bad=eligible.filter(function(f){ return !lgValidBareName(f.name); }).length;
  if(bad>0) throw lgFullPackErr('Full pack requires valid bare document names ('+bad+' invalid name(s))');
  var dup=lgDuplicateNameCount(eligible.map(function(f){ return f.name; }));
  if(dup>0) throw lgFullPackErr('Full pack requires unique document names ('+dup+' duplicate name(s); remove or rename duplicates before exporting)');
  var seen=[], srcNames=[];
  eligible.forEach(function(f){ var g=f._content && f._content._splitGroup;
    if(!g){ srcNames.push(f.name); return; }
    if(seen.indexOf(g)<0){ seen.push(g); srcNames.push(f.splitFrom); } });
  var srcDup=lgDuplicateNameCount(srcNames);
  if(srcDup>0) throw lgFullPackErr('Full pack requires unique source document names ('+srcDup+' duplicate source name(s); remove or rename duplicates before exporting)');
  var O=lgExportOpts(opts), convFiles=[], convPre=[];
  eligible.forEach(function(f){ var M=lgMarkdownWithMeta(f, O.redact); if(M.md.length>0){ convFiles.push(f); convPre.push(M); } });
  return { schema:'exparsed-full-pack-v1', generatedAt:new Date().toISOString(),
    converted:convFiles.length ? lgFilesToJson(convFiles, O, convPre) : null,
    ledger:lgLedgerExport(eligible, O),
    dealPacket:lgFullPackPacket(eligible, { redact:O.redact, asOf:opts && opts.asOf, trueRevenueMonthlyCents:opts && opts.trueRevenueMonthlyCents }) };
}
// An invalid trueRevenueMonthlyCents is the caller's to fix: a controlled refusal. Anything else stays an internal error.
function lgFullPackPacket(list, o){
  try { return lgDealPacketExport(list, o); }
  catch(e){ if(e && /^trueRevenueMonthlyCents:/.test(e.message)) e.code='FULL_PACK_EXPORT'; throw e; }
}
