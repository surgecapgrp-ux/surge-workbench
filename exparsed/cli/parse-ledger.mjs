#!/usr/bin/env node
// Headless statement files -> ledger-v1 JSON, read by the page's own readers on exparsed/src/ (cli/batch-node.mjs):
// PDF (text layer), XLSX/XLSM/XLS/XLSB/ODS, OFX/QFX/QBO/XML, CSV/TSV, JSON, MD/TXT. A PDF holding several
// accounts or statements becomes one file per account or statement, as in the page. No OCR: a scan reads as needs-ocr.
// Usage: node exparsed/cli/parse-ledger.mjs [--packet | --full-pack] <file> [more files]   (--packet: deal-packet-v1, the fields each application states; --full-pack: exparsed-full-pack-v1)
// Exit 0 = JSON on stdout (a ledger that breaks or is untestable is still data), 1 = unreadable or unsupported file, 2 = usage.
// API: parseFiles(inputs, { ocr, redact, compact }) -> the same ledger-v1 object; parsePacket(inputs, { ocr, redact, asOf, trueRevenueMonthlyCents }) -> deal-packet-v1 (asOf: the day ID expiry is judged on, default the export date; trueRevenueMonthlyCents: an underwriter's monthly true revenue, compared with stated revenue instead of gross inflows);
// parseFullPack(inputs, { ocr, redact, compact, asOf, trueRevenueMonthlyCents }) -> exparsed-full-pack-v1, every file read once.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {REGIONS, source} from '../build.mjs';
import {loadBatch} from './batch-node.mjs';

// The shared regions in page order; ai-calls is page-only and has no src/ file.
// host: more page globals for the regions to call (cli/batch-node.mjs passes the file readers' loaders).
export function loadRegions(host = {}){
  // derivedKey and $optRedact are a page cache key and checkbox; these are their values with redaction off.
  const ctx = vm.createContext({ console, TextDecoder, derivedKey: () => '1', $optRedact: { checked: false }, ...host });
  vm.runInContext(REGIONS.map(source).join('\n'), ctx, {filename: 'exparsed/src'});
  return ctx;
}

let shared = null;
// @internal test-only instrumentation: the one vm context every parse* call reads in, so tests can count reads
// (vendor pdf.js defines getDocument non-configurable and loadBatch's bindings are read-only, so nothing else can).
// Never mutate it in production. Every call in this process shares it: run one deal per OS process for isolation.
export const batchContext = () => shared ||= loadBatch();
// inputs: file paths, or { name, data } (data: Buffer or Uint8Array). Files keep their bare names, never a path.
// opts.ocr(rec): an OCR hook with doOcrMac's result shape (readRecords in src/read-file.js); without it, no OCR.
// opts.redact: as the page's "Redact before export" (off by default here); opts.compact: shorter row descriptions.
export async function parseFiles(inputs, { ocr = null, redact = false, compact = false } = {}){
  const { ctx, records, ocrFailed } = await readAll(inputs, ocr);
  const out = JSON.parse(JSON.stringify(ctx.lgLedgerExport(records, { redact: !!redact, compact: !!compact })));  // plain objects, out of the vm realm
  attachOcrNotes(out.files, records, ocrFailed);
  return out;
}

// The same inputs -> deal-packet-v1 (src/packet-app.js): the fields each application states. opts.redact masks as lgApplicationV1 says.
export async function parsePacket(inputs, { ocr = null, redact = false, asOf, trueRevenueMonthlyCents } = {}){
  const { ctx, records } = await readAll(inputs, ocr);
  return JSON.parse(JSON.stringify(ctx.lgDealPacketExport(records, { redact: !!redact, asOf, trueRevenueMonthlyCents })));
}

// The page's Full pack (src/read-file.js lgFullPackExport) from one read of the inputs.
// redact defaults to false. Even with redact:true a full pack is sensitive evidence, not certified PII-free:
// Markdown redaction masks emails and PDF header lines only. Never send it unrestricted to an external model.
// Input file names must be unique (checked before anything is read or sent to OCR); the error gives a count, never a name.
export async function parseFullPack(inputs, { ocr = null, redact = false, compact = false, asOf, trueRevenueMonthlyCents } = {}){
  const { ctx, records, ocrFailed } = await readAll(inputs, ocr, true);
  const out = JSON.parse(JSON.stringify(ctx.lgFullPackExport(records, { redact: !!redact, compact: !!compact, asOf, trueRevenueMonthlyCents })));
  attachOcrNotes(out.ledger.files, records.filter(f => f.status === 'done' && !f.error), ocrFailed);  // the records the pack exports
  return out;
}

// ledger files are in record order (lgLedgerExport maps its list): a note goes to its own record, never by name.
function attachOcrNotes(files, records, ocrFailed){
  files.forEach((f, i) => { const note = ocrFailed.get(records[i]); if(note) f.note = (f.note ? f.note + '; ' : '') + note; });
}

// unique: refuse two inputs with one file name, before anything is read (the error gives a count, never a name).
async function readAll(inputs, ocr, unique = false){
  const ctx = batchContext(), accepted = new RegExp(`\\.(${ctx.ACCEPTED_EXT})$`, 'i'), records = [], ocrFailed = new Map();
  // A path keeps its base name; an object's name must already be bare (a directory part is refused, never stripped).
  const names = inputs.map(input => typeof input === 'string' ? (/[\\/]$/.test(input) ? '' : path.basename(input)) : input && typeof input === 'object' ? input.name : null);
  const badCount = names.filter(n => !ctx.lgValidBareName(n)).length;
  if(badCount){ const err = new Error(`Invalid input filename (${badCount} invalid name(s); bare filename required)`); err.code = 'FULL_PACK_EXPORT'; throw err; }
  for(const name of names) if(!accepted.test(name)) throw new Error(`${name}: unsupported file type (exparsed reads ${ctx.ACCEPTED_EXT.replaceAll('|', ', ')})`);
  const dup = new Set(names.filter((n, i) => names.indexOf(n) !== i)).size;
  if(unique && dup) throw new Error(`Full pack requires unique input filenames (${dup} duplicate basename(s))`);
  for(const [i, input] of inputs.entries()){
    const name = names[i];
    const file = new File([typeof input === 'string' ? fs.readFileSync(input) : input.data], name);
    let R;
    try { R = await ctx.readRecords(name, file, { ocr }); }
    catch(e){ throw new Error(`${name}: ${e && e.message || e}`); }
    // OCR failed on a scan: it stays in the export as needs-ocr, with the reason, so the rest of the deal still exports.
    // (A failed fallback OCR keeps its text reading and gets no note: readRecords returns its record.)
    if(!R.recs.length){ const rec = ctx.recFromContent(name, file.size, R.content); records.push(rec); ocrFailed.set(rec, R.ocrFailed); continue; }
    records.push(...R.recs.map(p => p[0]));
  }
  return { ctx, records, ocrFailed };
}

// run as a script, not imported (a worker thread's argv[1] is not a file)
if(process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)){
  const mode = ['--packet', '--full-pack'].includes(process.argv[2]) ? process.argv[2] : null, args = process.argv.slice(mode ? 3 : 2);
  if(!args.length || args.some(a => a.startsWith('-'))){
    process.stderr.write('usage: node exparsed/cli/parse-ledger.mjs [--packet | --full-pack] <file> [more files]\n');
    process.exit(2);
  }
  ({ '--packet': parsePacket, '--full-pack': parseFullPack }[mode] || parseFiles)(args).then(out => process.stdout.write(JSON.stringify(out) + '\n'), e => {
    process.stderr.write(`parse-ledger: ${e.message}\n`);
    process.exit(1);
  });
}
