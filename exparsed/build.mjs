#!/usr/bin/env node
// Stamp exparsed/src/<region>.js into both copies of exparsed: the standalone page and the Workbench's.
//   node exparsed/build.mjs --write   # after editing src/: rewrite both pages
//   node exparsed/build.mjs --check   # exit 1 unless both pages carry src/ byte for byte and vendor/ matches SHA256SUMS
// Each page indents a region 4 spaces; src/ holds the same lines without that indent.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const at = rel => fileURLToPath(new URL(rel, import.meta.url));
export const REGIONS = ['providers', 'extraction', 'readers', 'common-words', 'csv', 'csv-reader', 'formats', 'markdown-build', 'markdown-final', 'md-rows', 'ledger', 'finalize', 'ownership', 'packet-app', 'packet-identity', 'packet-funder-ar', 'packet-checks', 'read-file'];  // page order
const PAGE_ONLY = ['ai-calls'];  // differs between the two pages on purpose; never stamped
const PAGES = {'exparsed/exparsed.html': at('./exparsed.html'), 'workbench/exparsed/index.html': at('../workbench/exparsed/index.html')};

export function validateText(name, text){
  if(text.includes('\r')) throw new Error(`src/${name}.js: carriage return; the pages are LF only`);
  if(/<\/script|<!--/i.test(text)) throw new Error(`src/${name}.js: '</script' or '<!--' cannot sit in a script element`);
  const odd = text.split('\n').findIndex(l => (l.match(/`/g) || []).length % 2);
  if(odd >= 0) throw new Error(`src/${name}.js: unmatched backtick on line ${odd + 1} (multiline template literals shift under 4-space HTML indent; use + concatenation)`);
  return text;
}

export const source = name => validateText(name, fs.readFileSync(at(`./src/${name}.js`), 'utf8'));
const indent = text => text.replace(/\n$/, '').split('\n').map(l => l && '    ' + l).join('\n');
const region = name => new RegExp(`(/\\* @test-begin ${name} \\*/\\n)([\\s\\S]*?)(\\n    /\\* @test-end \\*/)`);

// Every marker in the page must belong to a known region, once, before any region is touched.
function markers(html, pageName){
  const begins = [...html.matchAll(/\/\* @test-begin ([\w-]+) \*\//g)].map(m => m[1]);
  const ends = html.split('/* @test-end */').length - 1;
  const want = [...REGIONS, ...PAGE_ONLY].sort().join(', ');
  if(begins.length !== ends || [...begins].sort().join(', ') !== want)
    throw new Error(`${pageName}: found @test-begin ${begins.join(', ')} and ${ends} @test-end; want each of ${want} once`);
  for(const name of REGIONS){
    const m = html.match(region(name));
    if(!m || m[2].includes('/* @test-begin ')) throw new Error(`${pageName}: region ${name} does not end at its own '\\n    /* @test-end */'`);
  }
}

export function stamp(html, pageName = 'page', read = source){
  markers(html, pageName);
  // A function replacer: '$&' and "$'" in the JS stay literal.
  for(const name of REGIONS){ const body = indent(read(name)); html = html.replace(region(name), (_, open, _old, close) => open + body + close); }
  return html;
}

const readPages = () => Object.fromEntries(Object.entries(PAGES).map(([n, p]) => [n, fs.readFileSync(p, 'utf8')]));

// null when every page carries src/ byte for byte; otherwise the first page and region that differ.
export function check({pages = readPages(), read = source} = {}){
  try {
    for(const [pageName, html] of Object.entries(pages)){
      markers(html, pageName);
      const bad = REGIONS.find(name => html.match(region(name))[2] !== indent(read(name)));
      if(bad) return `${pageName}: region ${bad} differs from exparsed/src/${bad}.js`;
    }
  } catch(e){ return e.message; }
  return null;
}

// null when exparsed/vendor/ (the headless copies of pdf.js, SheetJS and xmldom that run.js --node loads)
// holds exactly the files SHA256SUMS lists, byte for byte, and its SheetJS and standard fonts are the copies both pages pin.
export function vendorProblem(){
  const dir = at('./vendor/'), hash = (alg, f) => crypto.createHash(alg).update(fs.readFileSync(path.join(dir, f)));
  try {
    const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n').map(l => l.match(/^([0-9a-f]{64}) {2}(\S.*)$/));
    if(sums.some(m => !m)) return 'vendor/SHA256SUMS: a line is not "<sha256>  <path>"';
    const listed = new Set(sums.map(m => m[2]));
    const extra = fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(e => e.isFile())
      .map(e => path.relative(dir, path.join(e.parentPath, e.name))).find(f => f !== 'SHA256SUMS' && !listed.has(f));
    if(extra) return `vendor/${extra}: not listed in SHA256SUMS`;
    const bad = sums.find(([, h, f]) => !fs.existsSync(path.join(dir, f)) || hash('sha256', f).digest('hex') !== h);
    if(bad) return `vendor/${bad[2]}: missing or its SHA-256 differs from SHA256SUMS`;
    const sri = 'sha384-' + hash('sha384', 'xlsx.full.min.js').digest('base64');
    const page = Object.entries(readPages()).find(([, html]) => !html.includes(`XLSX_SRI='${sri}'`));
    if(page) return `vendor/xlsx.full.min.js: not the SheetJS copy ${page[0]} pins in XLSX_SRI`;
    // the standard fonts: each one both pages pin (PINNED, sha384) and nothing else
    const fonts = fs.readdirSync(path.join(dir, 'pdfjs/standard_fonts')).filter(f => /\.(pfb|ttf)$/.test(f)).sort();
    for(const [name, html] of Object.entries(readPages())){
      const pins = [...html.matchAll(/'([\w-]+\.(?:pfb|ttf)) (sha384-[\w+/=]+)'/g)];
      if(pins.map(m => m[1]).sort().join() !== fonts.join()) return `vendor/pdfjs/standard_fonts: not the ${pins.length} fonts ${name} pins`;
      const off = pins.find(([, f, h]) => 'sha384-' + hash('sha384', 'pdfjs/standard_fonts/' + f).digest('base64') !== h);
      if(off) return `vendor/pdfjs/standard_fonts/${off[1]}: not the font ${name} pins`;
    }
  } catch(e){ return 'vendor/: ' + e.message; }
  return null;
}

// run as a script, not imported (a worker thread's argv[1] is not a file)
if(process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)){
  const mode = process.argv[2];
  if(process.argv.length !== 3 || !['--write', '--check'].includes(mode)){
    process.stderr.write('usage: node exparsed/build.mjs --write | --check\n');
    process.exit(2);
  }
  try {
    if(mode === '--write'){
      const pages = readPages(), out = Object.entries(pages).map(([n, html]) => [n, stamp(html, n)]);  // both in memory before either is written
      for(const [n, html] of out) if(html !== pages[n]) fs.writeFileSync(PAGES[n], html);
      console.log(`stamped ${REGIONS.length} regions into ${out.length} pages`);
    } else {
      const problem = check() || vendorProblem();
      if(problem){ process.stderr.write(`FAIL: ${problem}\n`); process.exit(1); }
      console.log('OK');
    }
  } catch(e){
    process.stderr.write(`FAIL: ${e.message}\n`);
    process.exit(1);
  }
}
