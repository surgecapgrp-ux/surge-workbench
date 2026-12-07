// The headless CLI (exparsed/cli/parse-ledger.mjs): every format the page reads, on the page's own readers. Run: node --test workbench/tests/
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadRegions, parseFiles, parsePacket} from '../../exparsed/cli/parse-ledger.mjs';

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

const SAMPLES = Object.keys(baseline).map(sample);   // csv, xlsx, pdf (3), qfx

test('all 7 samples (CSV, XLSX, PDF, QFX) match the browser batch baseline', () => {
  const out = parse(...SAMPLES);
  assert.equal(out.format, 'ledger-v1');
  for(const f of out.files){
    const b = baseline[f.name];
    assert.deepEqual(measure(f), { status: b.status, rows: b.rows, credits: b.credits, debits: b.debits }, f.name);
  }
  assert.deepEqual(out.files.map(f => f.name), Object.keys(baseline));   // bare names, never a path
});

// The engine needs Python 3.10+: PYTHON, else the first python3.1x/python3 on PATH that is new enough.
const PY = [process.env.PYTHON, 'python3.13', 'python3.12', 'python3.11', 'python3.10', 'python3', 'python'].filter(Boolean)
  .find(p => spawnSync(p, ['-c', 'import sys; sys.exit(sys.version_info < (3, 10))']).status === 0);
test('the CLI output feeds the underwriting CLI', {skip: !PY && 'no Python 3.10+'}, () => {
  const ledger = write('ledger.json', run(...SAMPLES).stdout);
  const r = spawnSync(PY, [join(root, 'exparsed/underwriting/cli.py'), ledger], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).ok, true);
});

test('an untestable CSV carries its markdown table', () => {
  const [, wells] = parse(sample('chase-export.csv'), sample('wells-export.csv')).files;
  assert.equal(wells.status, 'untestable');
  assert.match(wells.markdown, /^\| 01\/05\/2026 \| 2500\.00 \|/);
  assert.match(wells.markdown, /\| 01\/07\/2026 \| -1500\.00 \| \* \|  \| ACME FUNDING PAYMENT \|$/);
});

test('the CLI prints exactly what parseFiles gives, from paths or bytes', async () => {
  const viaCli = parse(...SAMPLES), byPath = await parseFiles(SAMPLES);
  const byBytes = await parseFiles(SAMPLES.map(f => ({ name: f.split('/').pop(), data: readFileSync(f) })));
  for(const x of [viaCli, byPath, byBytes]) delete x.exportedAt;
  assert.deepEqual(byPath, viaCli);
  assert.deepEqual(byBytes, viaCli);
});

test('parseFiles redact: off by default, on masks as the page export does', async () => {
  const csv = write('acct.csv', HEAD + 'CREDIT,01/05/2026,DEPOSIT FROM pat@example.com,2500.00,DEPOSIT,3500.00,\n');
  const desc = o => o.files[0].markdown;   // one row does not reconcile, so the file exports its (redacted) markdown
  assert.match(desc(await parseFiles([csv])), /pat@example\.com/);
  assert.doesNotMatch(desc(await parseFiles([csv], { redact: true })), /pat@example\.com/);
  assert.match(desc(await parseFiles([csv])), /pat@example\.com/);   // the setting does not stick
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

test('unsupported, unreadable, missing and usage errors exit 1 or 2 with a reason', () => {
  for(const [n, why] of [['x.docx', /unsupported file type/], ['x.pdf', /not a PDF: the file has a \.pdf name but no PDF header/]]){
    const r = run(write(n, 'x'));
    assert.equal(r.status, 1, n);
    assert.match(r.stderr, why);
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

test('parseFiles redact holds per call when two calls overlap', async () => {
  const csv = write('acct2.csv', HEAD + 'CREDIT,01/05/2026,DEPOSIT FROM pat@example.com,2500.00,DEPOSIT,3500.00,\n');
  const [red, plain] = await Promise.all([parseFiles([csv], { redact: true }), parseFiles([csv, ...SAMPLES])]);
  assert.doesNotMatch(red.files[0].markdown, /pat@example\.com/);
  assert.match(plain.files[0].markdown, /pat@example\.com/);
});

test('a ledger-v1 JSON export reads back with each file\'s markdown and provenance', async () => {
  const csv = write('acct3.csv', HEAD + 'CREDIT,01/05/2026,DEPOSIT,2500.00,DEPOSIT,3500.00,\n');
  const first = await parseFiles([csv, sample('chase-export.csv')]);
  const again = await parseFiles([write('ledger.json', JSON.stringify(first))]);
  assert.deepEqual(again.files.map(f => f.name), first.files.map(f => f.name));
  const untestable = again.files.find(f => f.name === 'acct3.csv');
  assert.equal(untestable.markdown, first.files.find(f => f.name === 'acct3.csv').markdown);
  assert.deepEqual(again.files.map(f => f.provenance), first.files.map(f => f.provenance));
});

// A one-page PDF with no text layer: a scan, so it reads as needs-ocr.
const blankPdf = () => { const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>'];
  let s = '%PDF-1.4\n'; const at = o.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; });
  const x = s.length; s += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('');
  return s + `trailer\n<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`; };
test('OCR failing on one scan keeps it as needs-ocr and exports the rest', async () => {
  const out = await parseFiles([write('scan.pdf', blankPdf()), sample('chase-export.csv')], { ocr: async () => ({ ok: false, message: 'server down' }) });
  assert.deepEqual(out.files.map(f => [f.name, f.status]), [['scan.pdf', 'needs-ocr'], ['chase-export.csv', baseline['chase-export.csv'].status]]);
  assert.match(out.files[0].note, /OCR failed: server down/);
});

// A one-page PDF with Helvetica text cells [text, x, y].
const textPdf = cells => { const esc = t => t.replace(/[\\()]/g, '\\$&');
  const body = cells.map(([t, x, y]) => `BT /F1 10 Tf ${x} ${y} Td (${esc(t)}) Tj ET`).join('\n');
  const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>',
    `<</Length ${body.length}>>\nstream\n${body}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let s = '%PDF-1.4\n'; const at = o.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; });
  const x = s.length; s += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('');
  return s + `trailer\n<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`; };
const APP = [['BUSINESS FUNDING APPLICATION', 200, 760], ['Business Legal Name:', 40, 730], ['Acme Widgets LLC', 220, 730], ['Federal Tax ID / EIN #', 40, 710], ['12-3456789', 220, 710],
  ['Business Start Date', 40, 690], ['03/15/2018', 220, 690], ['Requested Amount', 40, 670], ['$50,000', 220, 670], ['Applicant Information', 40, 640],
  ['Owner Name', 40, 620], ['Pat Example', 220, 620], ['Ownership %', 40, 600], ['100', 220, 600], ['Social Security Number', 40, 580], ['123-45-6789', 220, 580],
  ['Date of Birth', 40, 560], ['01/02/1980', 220, 560], ['Monthly Revenue', 40, 540], ['$80,000.00', 220, 540], ['Signature', 40, 520], ['Date', 300, 520]];
const FIXTURE = join(root, 'exparsed/underwriting/tests/fixtures/sample_deal_packet.json');
const CHECK = [['Acme Widgets LLC', 40, 740], ['First Example Bank', 40, 720], ['VOID', 260, 680], ['1001', 500, 740], [':011000015: 123456789012\" 1001', 60, 620]];
const ID = [['CALIFORNIA', 40, 740], ['DRIVER LICENSE', 200, 740], ['DL D1234567', 40, 720], ['EXP 01/02/2030', 40, 700], ['LN EXAMPLE', 40, 680], ['FN PAT', 40, 660], ['DOB 01/02/1980', 40, 640]];
const MCA = [['PURCHASE AND SALE OF FUTURE RECEIPTS AGREEMENT', 100, 760], ['Funder Name: Example Funding LLC', 40, 740], ['Dated: 11/20/2026', 40, 720],
  ['Purchase Price:', 40, 700], ['The amount being paid to Seller', 160, 690], ['$50,000.00', 460, 690], ['Purchased Amount:', 40, 670], ['$67,500.00', 460, 660],
  ['Bank Name', 40, 620], ['Routing', 200, 620], ['Account', 360, 620], ['First Example Bank', 40, 605], ['011000015', 200, 605], ['123456789012', 360, 605]];
const AR = [['A/R Aging Summary', 200, 760], ['As of November 30, 2026', 200, 745], ['Current', 200, 720], ['1 - 30', 260, 720], ['31 - 60', 320, 720], ['61 - 90', 380, 720], ['91 and over', 440, 720], ['Total', 520, 720],
  ['Alpha Co', 40, 700], ['1,000.00', 200, 700], ['1,000.00', 520, 700], ['Beta Inc', 40, 685], ['250.00', 320, 685], ['250.00', 520, 685], ['TOTAL', 40, 670], ['1,000.00', 200, 670], ['250.00', 320, 670], ['1,250.00', 520, 670]];
test('--packet: an application, a voided check, an ID, an MCA contract and an A/R aging read into deal-packet-v1, matching the schema fixture', async () => {
  const app = write('application.pdf', textPdf(APP));
  const out = await parsePacket([app, write('voided-check.pdf', textPdf(CHECK)), write('license.pdf', textPdf(ID)),
    write('contract.pdf', textPdf(MCA)), write('ar-aging.pdf', textPdf(AR)), sample('chase-export.csv')], { asOf: '2026-12-06' });
  assert.deepEqual([out.asOf, out.voidedChecks.length, out.idDocs.length, out.funderDocs.length, out.arAging.length], ['2026-12-06', 1, 1, 1, 1]);
  const M = out.funderDocs[0], R = out.arAging[0];
  assert.deepEqual([M.docType, M.fields.purchasePriceCents.value, M.fields.purchasedAmountCents.value, M.fields.accountLast4.value], ['mca_contract', 5000000, 6750000, '9012']);
  assert.deepEqual([R.asOfDate.value, R.customers.length, R.computedTotals.totalCents, R.topDebtorPct, R.checks.map(c => c.result)], ['2026-11-30', 2, 125000, 80, ['pass', 'pass']]);
  const C = out.voidedChecks[0].fields, I = out.idDocs[0];
  assert.deepEqual([C.routingNumber.value, C.accountLast4.value, out.voidedChecks[0].routingChecksumValid], ['011000015', '9012', true]);
  assert.deepEqual([I.documentType, I.fields.documentNumberLast4.value, I.fields.expirationDate.value, I.isExpired], ['drivers_license', '4567', '2030-01-02', false]);
  assert.doesNotMatch(JSON.stringify(out), /12345678|D123/);
  out.exportedAt = '2026-01-01T00:00:00.000Z';   // pinned for the fixture
  assert.equal(out.schema, 'deal-packet-v1');
  assert.equal(out.applications.length, 1);   // the bank export is no application
  const A = out.applications[0], f = k => A.fields[k] && A.fields[k].value;
  assert.deepEqual([f('legalName'), f('ein'), f('businessStartDate'), f('requestedAmountCents')], ['Acme Widgets LLC', '12-3456789', '2018-03-15', 5000000]);
  assert.deepEqual([A.owners[0].fullName.value, A.owners[0].ownershipPct.value, A.owners[0].ssnLast4.value, A.owners[0].dob.value], ['Pat Example', 100, '6789', '1980-01-02']);
  assert.doesNotMatch(JSON.stringify(out), /123-45-6789|123456789/);
  // the bank export shows no account number and no full verified month, and predates the contract: those checks are untestable
  assert.deepEqual(out.crossDocChecks.map(c => c.check + ' = ' + c.result), ['routing number checksum = pass', 'voided check account vs bank statements = untestable',
    'stated revenue vs bank inflows = untestable', 'ID expiry = pass', 'owner name: application vs ID = pass', 'owner date of birth: application vs ID = pass',
    'business name: voided check holder vs application = untestable', 'business name: funder document merchant vs application = untestable',
    'funder document account vs bank statements = untestable', 'MCA contract: remittances in bank activity = untestable',
    'A/R aging row tie-out = pass', 'A/R aging column tie-out = pass', 'A/R customer concentration = review']);
  if(process.env.UPDATE_FIXTURES) writeFileSync(FIXTURE, JSON.stringify(out, null, 2) + '\n');
  assert.deepEqual(out, JSON.parse(readFileSync(FIXTURE, 'utf8')));   // exparsed/underwriting/tests validates this file against the schema
  const cli = run('--packet', app);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).applications[0].fields.legalName.value, 'Acme Widgets LLC');
  const tr = await parsePacket([app], { trueRevenueMonthlyCents: 7500000 });
  assert.match(tr.crossDocChecks[0].detail, /^stated \$80,000\.00 a month vs \$75,000\.00, the true monthly revenue supplied; ratio 1\.07/);
  assert.equal(tr.crossDocChecks[0].result, 'pass');
  const red = await parsePacket([app], { redact: true });
  assert.deepEqual([red.redacted, red.applications[0].fields.ein.value, red.applications[0].owners[0].dob.value], [true, '[REDACTED]', '[REDACTED]']);
});

test('an OCR hook that throws keeps the scan as needs-ocr and exports the rest', async () => {
  const out = await parseFiles([write('scan2.pdf', blankPdf()), sample('chase-export.csv')], { ocr: async () => { throw new Error('socket hang up'); } });
  assert.deepEqual(out.files.map(f => f.status), ['needs-ocr', baseline['chase-export.csv'].status]);
  assert.match(out.files[0].note, /OCR failed: socket hang up/);
});
