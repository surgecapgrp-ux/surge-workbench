// PR #30: the headless CSV/TSV CLI (exparsed/cli/parse-ledger.mjs). Run: node --test workbench/tests/
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadRegions, readRecord} from '../../exparsed/cli/parse-ledger.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const CLI = join(root, 'exparsed/cli/parse-ledger.mjs');
const sample = n => join(root, 'exparsed/tests/samples', n);
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], {encoding: 'utf8'});
const parse = (...a) => { const r = run(...a); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const tmp = mkdtempSync(join(tmpdir(), 'parse-ledger-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const write = (n, body) => { const p = join(tmp, n); writeFileSync(p, body); return p; };
// The batch baseline's measure (exparsed/tests/batch/run.js): posted rows, credit and debit totals in cents.
const cents = f => f.rows.map(r => r.split('|')).filter(c => c[0] && c[0] !== 'PENDING').map(c => Math.round(parseFloat(c[2]) * 100));
const measure = f => ({ status: f.status, rows: f.rows.length,
  credits: cents(f).filter(v => v > 0).reduce((t, v) => t + v, 0), debits: -cents(f).filter(v => v < 0).reduce((t, v) => t + v, 0) });
const baseline = Object.fromEntries(readFileSync(join(root, 'exparsed/tests/batch/samples-baseline.jsonl'), 'utf8')
  .trim().split('\n').map(l => JSON.parse(l)).map(b => [b.file, b]));

test('chase and wells CSVs match the browser batch baseline', () => {
  const out = parse(sample('chase-export.csv'), sample('wells-export.csv'));
  assert.equal(out.format, 'ledger-v1');
  for(const f of out.files){
    const b = baseline[f.name];
    assert.deepEqual(measure(f), { status: b.status, rows: b.rows, credits: b.credits, debits: b.debits }, f.name);
  }
  assert.deepEqual(out.files.map(f => f.name), ['chase-export.csv', 'wells-export.csv']);   // bare names, never a path
});

test('an untestable CSV carries its markdown table', () => {
  const [, wells] = parse(sample('chase-export.csv'), sample('wells-export.csv')).files;
  assert.equal(wells.status, 'untestable');
  assert.match(wells.markdown, /^\| 01\/05\/2026 \| 2500\.00 \|/);
  assert.match(wells.markdown, /\| 01\/07\/2026 \| -1500\.00 \| \* \|  \| ACME FUNDING PAYMENT \|$/);
});

test('the CLI prints exactly what lgLedgerExport gives in the same regions', () => {
  const ctx = loadRegions();
  const files = [sample('chase-export.csv'), sample('wells-export.csv')];
  const direct = JSON.parse(JSON.stringify(ctx.lgLedgerExport(files.map(f => readRecord(ctx, f)), {redact: false, compact: false})));
  const viaCli = parse(...files);
  delete direct.exportedAt; delete viaCli.exportedAt;
  assert.deepEqual(viaCli, direct);
});

const HEAD = 'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #\n';
const ROWS = [['CREDIT', '01/05/2026', 'DEPOSIT', '2500.00', 'DEPOSIT', '3500.00'],
  ['DEBIT', '01/06/2026', 'POS PURCHASE', '-25.00', 'DEBIT_CARD', '3475.00']];
const body = (d, desc = x => x) => HEAD.replaceAll(',', d) + ROWS.map(r => [r[0], r[1], desc(r[2]), ...r.slice(3), ''].join(d)).join('\n') + '\n';
const amounts = f => f.rows.map(r => r.split('|').slice(0, 3).join('|'));

test('semicolon CSV, comma-heavy TSV and Windows-1252 CSV all parse', () => {
  const want = ['2026-01-06|debit|-25.00', '2026-01-05|credit|2500.00'];
  const semi = parse(write('semi.csv', body(';'))).files[0];
  assert.deepEqual(amounts(semi), want);
  // 7 commas on every line (in the unused last column) outscore 6 tabs in detectDelim: this parses only because .tsv forces the tab
  const commas = body('\t').replace(/\n/g, ',,,,,,,\n');
  assert.equal(loadRegions().detectDelim(commas), ',');
  const tsv = parse(write('commas.tsv', commas)).files[0];
  assert.deepEqual(amounts(tsv), want);
  const cp = Buffer.from(body(',', d => d === 'DEPOSIT' ? 'Café DEPOSIT' : d), 'latin1');   // é = 0xE9: not valid UTF-8
  const latin = parse(write('cp1252.csv', cp)).files[0];
  assert.deepEqual(amounts(latin), want);
  assert.match(latin.rows[1], /Café DEPOSIT/);
});

test('unsupported, missing and usage errors exit 1 or 2 with a reason', () => {
  for(const n of ['x.qfx', 'x.pdf', 'x.xlsx']){
    const r = run(write(n, 'x'));
    assert.equal(r.status, 1, n);
    assert.match(r.stderr, /needs the browser parser; open it in exparsed/);
    assert.equal(r.stdout, '');
  }
  const missing = run(join(tmp, 'nope.csv'));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ENOENT/);
  for(const a of [[], ['--redact', sample('chase-export.csv')]]){
    const r = run(...a);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^usage:/);
  }
});
