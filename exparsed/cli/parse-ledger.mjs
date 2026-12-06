#!/usr/bin/env node
// Headless CSV/TSV -> ledger-v1 JSON, run on exparsed/src/, the parser source build.mjs stamps into both pages.
// Usage: node exparsed/cli/parse-ledger.mjs <file.csv|file.tsv> [more files]
// Exit 0 = JSON on stdout (a ledger that breaks or is untestable is still data), 1 = unreadable or unsupported file, 2 = usage.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {REGIONS, source} from '../build.mjs';

// The shared regions in page order; ai-calls is page-only and has no src/ file.
// host: more page globals for the regions to call (cli/batch-node.mjs passes the file readers' loaders).
export function loadRegions(host = {}){
  // derivedKey reads a page checkbox and fileMarkdownFinal a page cache; these are their no-OCR, no-redaction values.
  const ctx = vm.createContext({ console, TextDecoder, derivedKey: () => '1', fileMarkdownFinal: f => f.markdown || '', ...host });
  vm.runInContext(REGIONS.map(source).join('\n'), ctx, {filename: 'exparsed/src'});
  return ctx;
}

// Mirrors the page's readFileContent + extractCsv for .csv/.tsv.
export function readRecord(ctx, file){
  const ext = path.extname(file).slice(1).toLowerCase();
  if(ext !== 'csv' && ext !== 'tsv') throw new Error(`${file}: .${ext || '(none)'} needs the browser parser; open it in exparsed (this CLI reads .csv and .tsv only)`);
  const raw = fs.readFileSync(file);
  const text = ctx.decodeText(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const rows = ctx.parseCsvText(text, ext === 'tsv' ? '\t' : ctx.detectDelim(text));
  return { name: path.basename(file), type: 'csv', markdown: ctx.tableToMarkdown(rows), parsedLedger: ctx.lgFromTableRows(rows, 'csv-transactions') };
}

if(process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)){
  const args = process.argv.slice(2);
  if(!args.length || args.some(a => a.startsWith('-'))){
    process.stderr.write('usage: node exparsed/cli/parse-ledger.mjs <file.csv|file.tsv> [more files]\n');
    process.exit(2);
  }
  try {
    const ctx = loadRegions();
    const out = ctx.lgLedgerExport(args.map(f => readRecord(ctx, f)), { redact: false, compact: false });
    process.stdout.write(JSON.stringify(out) + '\n');
  } catch(e){
    process.stderr.write(`parse-ledger: ${e.message}\n`);
    process.exit(1);
  }
}
