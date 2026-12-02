#!/usr/bin/env node
// Headless CSV/TSV -> ledger-v1 JSON, run on the page's own shared @test-begin regions (no copy of the parser).
// Usage: node exparsed/cli/parse-ledger.mjs <file.csv|file.tsv> [more files]
// Exit 0 = JSON on stdout (a ledger that breaks or is untestable is still data), 1 = unreadable or unsupported file, 2 = usage.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const PAGE = fileURLToPath(new URL('../exparsed.html', import.meta.url));

// Same marker rule as exparsed/tests/extract.py; ai-calls is page-only and stays out.
export function loadRegions(page = PAGE){
  const s = fs.readFileSync(page, 'utf8');
  const begins = s.split('/* @test-begin ').length - 1, ends = s.split('/* @test-end */').length - 1;
  const found = [...s.matchAll(/\/\* @test-begin ([\w-]+) \*\/\n([\s\S]*?)\n    \/\* @test-end \*\//g)];
  if(!found.length || begins !== ends || found.length !== begins) throw new Error(`${page}: ${begins} @test-begin, ${ends} @test-end, ${found.length} regions read; markers must pair up`);
  // derivedKey reads a page checkbox and fileMarkdownFinal a page cache; these are their no-OCR, no-redaction values.
  const ctx = vm.createContext({ console, TextDecoder, derivedKey: () => '1', fileMarkdownFinal: f => f.markdown || '' });
  vm.runInContext(found.filter(m => m[1] !== 'ai-calls').map(m => m[2]).join('\n'), ctx, {filename: page});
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
