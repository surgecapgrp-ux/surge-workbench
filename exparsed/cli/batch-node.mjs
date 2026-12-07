// batchReport (src/read-file.js) without a browser: the page's file readers run in a vm context on
// exparsed/src/, with the pinned copies in exparsed/vendor/ standing in for what the page loads.
//   pdf.js 3.11.174 (legacy build, the page's version) + its standard fonts, SheetJS 0.20.3 (the page's
//   XLSX_SRI copy), and xmldom for DOMParser. No OCR: an opts.ocr hook is the caller's.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {loadRegions} from './parse-ledger.mjs';
import {vendorProblem} from '../build.mjs';

const require = createRequire(import.meta.url), V = fileURLToPath(new URL('../vendor/', import.meta.url));

// DOMParser in a browser never throws: malformed XML comes back with a <parsererror>, which
// extractXmlText checks. xmldom reports through onError instead, so any error is made to throw,
// and extractXmlText's catch takes the same malformed-XML path.
export function xmlParser(XmlDom){
  return class DOMParser {
    parseFromString(text, type){
      return new XmlDom({ onError(level, msg){ if(level !== 'warning') throw new Error(msg); } }).parseFromString(text, type);
    }
  };
}

// A browser decodes the image; extractImage keeps only its size, which no ledger reads.
// shortcut: checks the JPEG/PNG/WebP signature, not the whole image; a truncated image passes here but fails in a browser.
function createImageBitmap(blob){
  return blob.slice(0, 12).arrayBuffer().then(b => {
    const u = new Uint8Array(b), s = String.fromCharCode(...u);
    if((u[0] === 0xFF && u[1] === 0xD8 && u[2] === 0xFF) || s.startsWith('\x89PNG') || (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP')) return { width: 0, height: 0 };
    throw new Error('not an image');
  });
}

export function loadBatch(){
  const bad = vendorProblem(); if(bad) throw new Error(bad);
  // pdf.js logs its own warnings ("Warning: Cannot polyfill DOMMatrix", font notes) to console.log: batch output stays counts only
  if(!console.log.pdfjsWarnings){  // once per process: loadBatch may run again (tests, parseFiles)
    const log = console.log; console.log = (...x) => { if(!(typeof x[0] === 'string' && x[0].startsWith('Warning: '))) log(...x); };
    console.log.pdfjsWarnings = true;
  }
  const pdfjsLib = require(V + 'pdfjs/pdf.min.js'), XLSX = require(V + 'xlsx.full.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = V + 'pdfjs/pdf.worker.min.js';  // Node runs it in-process
  const ctx = loadRegions({
    pdfjsLib, PDFJS_STANDARD_FONTS: V + 'pdfjs/standard_fonts/', pdfWorkerReady: () => Promise.resolve(),
    loadSheetJS: () => Promise.resolve(XLSX), DOMParser: xmlParser(require(V + 'xmldom/lib/index.js').DOMParser), createImageBitmap,
    options: () => ({ hf: true, hyph: true, head: false, page: false }),  // the page's checkbox defaults
    nextId: 1, File, Blob, URL, TextEncoder, setTimeout, clearTimeout,
    $optRedact: { checked: true },  // the page's default; parseFiles passes its own redact to the export
  });
  return ctx;  // ctx.batchReport, and the readers under it (readFileContent) for tests
}
