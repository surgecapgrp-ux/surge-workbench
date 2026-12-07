#!/usr/bin/env node
// Headless statement files -> ledger-v1 JSON, read by the page's own readers on exparsed/src/ (cli/batch-node.mjs):
// PDF (text layer), XLSX/XLSM/XLS/XLSB/ODS, OFX/QFX/QBO/XML, CSV/TSV, JSON, MD/TXT. A PDF holding several
// accounts or statements becomes one file per account or statement, as in the page. No OCR: a scan reads as needs-ocr.
// Usage: node exparsed/cli/parse-ledger.mjs [--packet] <file> [more files]   (--packet: deal-packet-v1, the fields each application states)
// Exit 0 = JSON on stdout (a ledger that breaks or is untestable is still data), 1 = unreadable or unsupported file, 2 = usage.
// API: parseFiles(inputs, { ocr, redact, compact }) -> the same ledger-v1 object; parsePacket(inputs, { ocr, redact, asOf, trueRevenueMonthlyCents }) -> deal-packet-v1 (asOf: the day ID expiry is judged on, default the export date; trueRevenueMonthlyCents: an underwriter's monthly true revenue, compared with stated revenue instead of gross inflows).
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
// inputs: file paths, or { name, data } (data: Buffer or Uint8Array). Files keep their bare names, never a path.
// opts.ocr(rec): an OCR hook with doOcrMac's result shape (readRecords in src/read-file.js); without it, no OCR.
// opts.redact: as the page's "Redact before export" (off by default here); opts.compact: shorter row descriptions.
export async function parseFiles(inputs, { ocr = null, redact = false, compact = false } = {}){
  const { ctx, records, ocrFailed } = await readAll(inputs, ocr);
  const out = JSON.parse(JSON.stringify(ctx.lgLedgerExport(records, { redact: !!redact, compact: !!compact })));  // plain objects, out of the vm realm
  for(const f of out.files) if(ocrFailed[f.name]) f.note = (f.note ? f.note + '; ' : '') + ocrFailed[f.name];
  return out;
}

// The same inputs -> deal-packet-v1 (src/packet-app.js): the fields each application states. opts.redact masks as lgApplicationV1 says.
export async function parsePacket(inputs, { ocr = null, redact = false, asOf, trueRevenueMonthlyCents } = {}){
  const { ctx, records } = await readAll(inputs, ocr);
  return JSON.parse(JSON.stringify(ctx.lgDealPacketExport(records, { redact: !!redact, asOf, trueRevenueMonthlyCents })));
}

async function readAll(inputs, ocr){
  const ctx = shared ||= loadBatch(), accepted = new RegExp(`\\.(${ctx.ACCEPTED_EXT})$`, 'i'), records = [], ocrFailed = {};
  for(const input of inputs){
    const name = typeof input === 'string' ? path.basename(input) : input.name;
    if(!accepted.test(name)) throw new Error(`${name}: unsupported file type (exparsed reads ${ctx.ACCEPTED_EXT.replaceAll('|', ', ')})`);
    const file = new File([typeof input === 'string' ? fs.readFileSync(input) : input.data], name);
    let R;
    try { R = await ctx.readRecords(name, file, { ocr }); }
    catch(e){ throw new Error(`${name}: ${e && e.message || e}`); }
    // OCR failed on a scan: it stays in the export as needs-ocr, with the reason, so the rest of the deal still exports
    if(!R.recs.length){ records.push(ctx.recFromContent(name, file.size, R.content)); ocrFailed[name] = R.ocrFailed; continue; }
    records.push(...R.recs.map(p => p[0]));
  }
  return { ctx, records, ocrFailed };
}

// run as a script, not imported (a worker thread's argv[1] is not a file)
if(process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)){
  const packet = process.argv[2] === '--packet', args = process.argv.slice(packet ? 3 : 2);
  if(!args.length || args.some(a => a.startsWith('-'))){
    process.stderr.write('usage: node exparsed/cli/parse-ledger.mjs [--packet] <file> [more files]\n');
    process.exit(2);
  }
  (packet ? parsePacket : parseFiles)(args).then(out => process.stdout.write(JSON.stringify(out) + '\n'), e => {
    process.stderr.write(`parse-ledger: ${e.message}\n`);
    process.exit(1);
  });
}
