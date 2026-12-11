// Intake bounds: a dropped file is untrusted, and one file must not exhaust the tab.
var MAX_FILE_BYTES=100*1048576, MAX_PDF_PAGES=1000, ZIP_ENTRY_MAX=100*1048576, ZIP_TOTAL_MAX=300*1048576;
// A zip (xlsx, docx, ods) is checked from its central directory before anything inflates it.
function zipBoundsCheck(u){
  if(!(u[0]===0x50 && u[1]===0x4B && u[2]===3 && u[3]===4)) return;   // not a zip: .xls is CFB, bounded by MAX_FILE_BYTES
  var dv=new DataView(u.buffer, u.byteOffset, u.byteLength), e=-1, total=0;
  for(var i=u.length-22;i>=Math.max(0,u.length-65557);i--) if(dv.getUint32(i,true)===0x06054b50){ e=i; break; }
  if(e<0) throw new Error('damaged zip file (no central directory)');
  for(var n=dv.getUint16(e+10,true), p=dv.getUint32(e+16,true), k=0;k<n;k++){
    if(p+46>u.length || dv.getUint32(p,true)!==0x02014b50) throw new Error('damaged zip file (central directory)');
    var sz=dv.getUint32(p+24,true); total+=sz;
    if(sz>ZIP_ENTRY_MAX || total>ZIP_TOTAL_MAX) throw new Error('file too large once unpacked (limit '+ZIP_TOTAL_MAX/1048576+' MB)');
    p+=46+dv.getUint16(p+28,true)+dv.getUint16(p+30,true)+dv.getUint16(p+32,true);
  }
}
function extract(file){
  return pdfWorkerReady().then(function(){ return file.arrayBuffer(); }).then(function(buf){ return pdfjsLib.getDocument({
    data:new Uint8Array(buf),
    // Security: pdf.js <=4.2.66 compiles embedded font glyph programs into JS via
    // new Function() inside FontFaceObject.getPathGenerator(), which a malicious PDF
    // can abuse for arbitrary code execution. Verified against the pinned 3.11.174
    // source: getDocument honours `isEvalSupported` (src.isEvalSupported !== false)
    // and it gates exactly that path. That path runs during CANVAS GLYPH RENDERING.
    //
    // This comment used to claim the tool never renders to canvas and that the flag was
    // therefore free. That was FALSE, and dangerous as documentation: openPdfRasterizer()
    // below rasterizes pages through page.render({canvasContext}) for OCR, so
    // the vulnerable path IS reachable, on operator-supplied PDFs.
    // The flag is the actual mitigation, not a belt-and-braces nicety -- do not drop it
    // for render speed. It must stay set on BOTH getDocument calls (extraction here,
    // rasterization there); pdf.js falls back to an interpreted glyph path that still
    // renders correctly.
    //
    // Kept on 3.11.174 deliberately: 4.x+ are ESM-only on cdnjs (no UMD build), and
    // this file loads pdf.js via a plain <script> tag from a file:// page, where
    // ES-module loading is exactly the thing that breaks.
    isEvalSupported:false,
    standardFontDataUrl:PDFJS_STANDARD_FONTS
  }).promise.catch(function(e){ if(e && typeof e==='object') e.openFailed=true; throw e; }); })
    .then(function(pdf){
      if(pdf.numPages>MAX_PDF_PAGES){ try{ pdf.destroy(); }catch(e){} throw new Error('PDF has '+pdf.numPages+' pages (limit '+MAX_PDF_PAGES+')'); }
      var pages=[], chain=Promise.resolve(), prov={ pages:[] };
      // Provenance: producer metadata plus per-page construction (text runs, fonts, image
      // objects). Read-only and best-effort -- a failure here never blocks extraction.
      chain=chain.then(function(){ return pdf.getMetadata().then(function(m){ var i=(m&&m.info)||{}; prov.producer=i.Producer||''; prov.creator=i.Creator||''; prov.created=lgPdfDate(i.CreationDate); prov.modified=lgPdfDate(i.ModDate); prov.encrypted=!!i.EncryptFilterName; }).catch(function(){}); });
      for(var p=1;p<=pdf.numPages;p++){
        (function(n){ chain=chain.then(function(){
          return pdf.getPage(n).then(function(pg){ return pg.getTextContent().then(function(c){ var ls=pageToLines(c), page={ lines:ls, hasText:ls.length>0 }; pages.push(page);
            // the typed values of an unflattened form (AcroForm text fields): the text layer leaves them out
            return pg.getAnnotations().then(function(an){ var fl=(an||[]).filter(function(a){ return a.subtype==='Widget' && a.fieldType==='Tx' && typeof a.fieldValue==='string' && a.fieldValue.trim(); })
              .map(function(a){ return { name:String(a.fieldName||''), value:a.fieldValue.trim(), rect:(a.rect||[0,0,0,0]).slice(0,4) }; });
              if(fl.length) page.fields=fl; }, function(){}).then(function(){
            return pg.getOperatorList().then(function(ol){
              var O=pdfjsLib.OPS, img=0, fonts={}, nf=0;
              var IMG=[O.paintImageXObject,O.paintInlineImageXObject,O.paintImageMaskXObject,O.paintImageXObjectRepeat,O.paintInlineImageXObjectGroup,O.paintImageMaskXObjectGroup,O.paintImageMaskXObjectRepeat];
              for(var q=0;q<ol.fnArray.length;q++){ var fn=ol.fnArray[q]; if(IMG.indexOf(fn)>=0) img++; else if(fn===O.setFont){ var fk=String(ol.argsArray[q]&&ol.argsArray[q][0]); if(!fonts[fk]){ fonts[fk]=1; nf++; } } }
              prov.pages.push({ n:n, hasText:ls.length>0, images:img, fonts:nf });
            }).catch(function(){ prov.pages.push({ n:n, hasText:ls.length>0, images:null, fonts:null }); })
              .then(function(){ pg.cleanup(); }); });
          }); });
        }); })(p);
      }
      // Release the document once its text is read: pdf.js otherwise keeps every parsed
      // PDF (and its worker-side copy) alive, and memory grows with each file in a batch.
      // (pdf.js can open a damaged file and then fail on a page -- "Page dictionary kid reference
      // points to wrong type of object", June 850: five image-only pages, the sixth broken. When no
      // page read before the failure carries text, nothing readable is lost and OCR is the only way
      // in: that counts as not opening. A failure after text pages stays an error.)
      return chain.then(function(){ pages.prov=prov; return pages; })
        .catch(function(e){ if(!pages.some(function(p){ return p.hasText; }) && e && typeof e==='object') e.openFailed=true; throw e; })
        .finally(function(){ try{ pdf.destroy(); }catch(e){} });
    });
}

/* ============ MULTI-FORMAT DISPATCH ============ */
// Route each file to the right parser based on extension. PDFs use the pdf.js path above;
// everything else writes directly to rec.markdown (which fileMarkdown() prefers if present).

function fileExt(name){ var m=name.match(/\.([^.]+)$/); return m?m[1].toLowerCase():''; }
var IMAGE_EXT={ jpg:1, jpeg:1, png:1, webp:1 };
// Every file extension exparsed accepts. The drop filter, the file picker and the
// re-import splitter all read this one list.
var ACCEPTED_EXT='pdf|csv|tsv|xlsx|xls|xlsm|xlsb|ods|txt|md|markdown|json|xml|ofx|qfx|qbo|jpg|jpeg|png|webp';

// A photo or screenshot of a statement is a one-page scan: no text layer, so it goes
// through OCR (any provider) and then into the ledger like a scanned PDF page.
function extractImage(file, rec){
  return createImageBitmap(file).then(function(bmp){
    rec.imageSize=[bmp.width, bmp.height]; if(bmp.close) bmp.close();
    rec.pages=[{ lines:[], hasText:false }]; rec.scanned=1;
  }, function(){ throw new Error('could not decode this image (JPG, PNG or WebP expected)'); });
}

// A file's first bytes say what it is, whatever its name: on FUNDED a phone photo (JPEG) and a
// Word document were both saved as ".pdf". A photo is read as an image (OCR); a Word document's
// paragraphs become the lines of one text page per 60 paragraphs.
function sniffKind(file){
  return file.slice(0, 1024).arrayBuffer().then(function(b){ var u=new Uint8Array(b);
    if(u[0]===0xFF && u[1]===0xD8 && u[2]===0xFF) return 'jpeg';
    if(u[0]===0x89 && u[1]===0x50 && u[2]===0x4E && u[3]===0x47) return 'png';
    if(u[0]===0x50 && u[1]===0x4B && u[2]===0x03 && u[3]===0x04) return 'zip';
    // (pdf.js finds the "%PDF-" header anywhere in the first 1 KB)
    for(var i=0;i+4<u.length;i++) if(u[i]===0x25 && u[i+1]===0x50 && u[i+2]===0x44 && u[i+3]===0x46 && u[i+4]===0x2D) return 'pdf';
    return 'nopdf'; }, function(){ return null; });
}
function extractDocx(file, rec){
  return loadSheetJS().then(function(XLSX){
    return file.arrayBuffer().then(function(buf){
      zipBoundsCheck(new Uint8Array(buf));
      var cfb=XLSX.CFB.read(new Uint8Array(buf), { type:'array' }), ix=cfb.FullPaths.findIndex(function(q){ return /\/word\/document\.xml$/.test(q); }), ent=ix>=0?cfb.FileIndex[ix]:null;
      if(!ent || !ent.content) throw new Error('an Office file saved with a .pdf name (no Word text inside)');
      var xml=new TextDecoder('utf-8').decode(ent.content);
      var paras=xml.split(/<\/w:p>/).map(function(p){
        var t=(p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>|<w:tab\/>/g)||[]).map(function(x){ return x==='<w:tab/>'?' ':x.replace(/<[^>]+>/g,''); }).join('');
        return lgNorm(t.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'"));
      }).filter(Boolean);
      var pages=[];
      for(var i=0;i<paras.length;i+=60) pages.push({ hasText:true, lines:paras.slice(i,i+60).map(function(t,k){ return { text:t, y:800-k*12, items:[{ s:t, x:40, w:t.length*5 }] }; }) });
      if(!pages.length) throw new Error('a Word document saved with a .pdf name, with no text');
      rec.pages=pages; rec.scanned=0; rec.fromDocx=true;
    });
  });
}
function dispatchFile(file, rec){
  var ext=fileExt(file.name);
  if(ext==='pdf') return sniffKind(file).then(function(k){
    if(k==='jpeg' || k==='png'){ rec.type='image'; rec.misnamed=k.toUpperCase()+' image saved with a .pdf name'; return extractImage(file, rec); }
    if(k==='zip'){ rec.type='pdf'; rec.misnamed='Word document saved with a .pdf name'; return extractDocx(file, rec); }
    rec.type='pdf'; if(k==='nopdf') rec.noPdfHeader=true; return extractPdfFile(file, rec);
  });
  if(ext==='csv'||ext==='tsv'){ rec.type='csv'; return extractCsv(file, rec, ext==='tsv'?'\t':null); }
  if(['xlsx','xls','xlsm','xlsb','ods'].indexOf(ext)>=0){ rec.type='spreadsheet'; return extractSpreadsheet(file, rec); }
  if(ext==='json'){ rec.type='json'; return extractJson(file, rec); }
  if(ext==='xml'){ rec.type='xml'; return extractXml(file, rec); }
  // Quicken / Money / QuickBooks downloads (OFX 1.x SGML or OFX 2.x XML)
  if(ext==='ofx'||ext==='qfx'||ext==='qbo'){ rec.type='xml'; rec.ofx=true; return extractOfx(file, rec); }
  if(ext==='txt'||ext==='md'||ext==='markdown'){ rec.type='text'; return extractText(file, rec); }
  if(IMAGE_EXT[ext]){ rec.type='image'; return extractImage(file, rec); }
  rec.error='unsupported file type: .'+ext;
  return Promise.resolve();
}

function extractPdfFile(file, rec){
  return extract(file).then(function(pages){
    rec.pages=pages;
    rec.prov=pages.prov||null;
    rec.scanned=pages.filter(function(p){return !p.hasText;}).length;
    // A PDF's rendered appearance and its extractable text are two independent data
    // paths: rendering uses embedded glyph outlines by position; text extraction
    // depends on a separate ToUnicode character-code map. If that map is missing or
    // broken (common in browser print-to-PDF exports of web dashboards, which is what
    // this looks like when it happens), pdf.js still returns non-empty strings -- they
    // just don't correspond to the displayed characters. hasText alone can't catch
    // this, since the page genuinely isn't empty. Score the extracted text for basic
    // English legibility so we can route it to OCR (which reads pixels, not character
    // codes, so it's immune to this failure) instead of silently trusting garbage.
    var raw=pages.map(function(p){ return p.lines.map(function(l){return l.text;}).join(' '); }).join(' ');
    var leg=legibilityScore(raw);
    rec.legibility=leg;
    rec.suspectText=!leg.insufficient && leg.score<LEGIBILITY_THRESHOLD;
    // A font map can scramble digits while the words still score as English ("1',500.00",
    // "$8.,634.46)"): five such figures mark the whole text layer as unreadable, so OCR is offered
    // and reads every page.
    if((raw.match(/\d',\d{3}\.\d\d|'\d{1,3},\d{3}\.\d\d|\.,\d{3}\.\d\d|\d'\d,\d{3}\.\d\d/g)||[]).length>=5) rec.suspectText=true;
    // The same test per page: one broken font on some pages (a different statement engine for
    // the check images, or an inserted page) is invisible in the whole-document score.
    rec.suspectPages=rec.suspectText?[]:pages.map(function(p,i){
      if(!p.hasText) return 0;
      var l=legibilityScore(p.lines.map(function(x){return x.text;}).join(' '));
      return (!l.insufficient && l.score<LEGIBILITY_THRESHOLD)?i+1:0;
    }).filter(Boolean);
  }, function(err){
    // pdf.js refuses some damaged files ("Page dictionary kid reference points to wrong type of
    // object") that Apple's PDFKit still draws: such a file is kept as one with no text layer,
    // so Mac OCR (which draws pages with PDFKit) can read it. A password stays an error.
    if(err && err.name==='PasswordException') throw err;
    // (an error after the file opened -- a page that will not read -- stays an error: the pages
    // already read are not silently dropped)
    if(!(err && err.openFailed)) throw err;
    // Fix 3: a file with no PDF header is not a damaged PDF, and Mac OCR cannot read it either
    if(rec.noPdfHeader) throw new Error('not a PDF: the file has a .pdf name but no PDF header');
    rec.pdfOpenFailed=String(err&&err.message||err||'could not open').slice(0,120);
    rec.pages=[]; rec.scanned=0;
  });
}
