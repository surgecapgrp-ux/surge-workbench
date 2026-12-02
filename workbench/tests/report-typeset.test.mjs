// Issue #5a: in the Desk, figure columns are right-aligned and each fixed gap label has its own treatment. No word of
// the report changes, and the HTML export opts in (issue #5b).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FIGURE_COLUMNS, alignRight, cellHTML, engineBody, engineHTML, engineSummary, figureColumn} from '../desk/engine-report.js';

const sha = 'c'.repeat(64), dash = '—';
const text = html => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// The engine's table layout, read from SPEC in uw.py (the checker holds the engine to it). The Workbench runs the copy
// bundled in exparsed/underwriting-sources.json; exparsed/underwriting/engine/uw.py is the standalone copy.
const bundled = JSON.parse(readFileSync(new URL('../exparsed/underwriting-sources.json', import.meta.url), 'utf8'))['engine/uw.py'];
const standalone = readFileSync(new URL('../../exparsed/underwriting/engine/uw.py', import.meta.url), 'utf8');
function engineSpec(src) {
  const block = src.slice(src.indexOf('\nSPEC = ['), src.indexOf('\n]\n', src.indexOf('\nSPEC = [')));
  return new Map(block.split(/(?="Table )/).slice(1).map(chunk => {
    const strings = [...chunk.matchAll(/"([^"]*)"/g)].map(m => m[1]);
    return [/^Table (\S+) /.exec(strings[0])[1], {title:strings[0], columns:strings.slice(1)}];
  }));
}

// Rows as the engine printed them for the fixture ledger (exparsed/underwriting/tests/fixtures), plus planted gap labels.
const ROWS = {
  '1': [['Operating ...1234', 'Jun-26 to Sep-26 (4)', '4: Jun-26, Jul-26', 'None', 'Pass', 'Path A (Exparsed)']],
  '2': [['Jun-26', '30', '$46,665', '$0', '$46,665', 'Yes'], ['Jul-26', '31', '$97,645', '$45,000 (STRIP_FUNDING)', '$52,645', 'Yes'],
        ['TOR', dash, dash, dash, '$50,638', dash], ['Last-3 Avg', dash, dash, dash, 'UNAVAILABLE', dash]],
  '3': [['REV_PROCESSOR SQUARE INC DEP', 'daily', '85 items, avg $1,593', '$135,413 (CV 0.02)', '66.9% of included revenue'],
        ['REV_ACH INTEREST', 'irregular', '1 item, avg $2', '$2 [N/A]', 'n/a']],
  '4': [['RAPIDFUND LLC', '07/29/26', '$40,000', 'Daily $525', '09/30/26', 'Y', 'CONFIRMED', '$10,500'],
        ['SUNCAP FUNDING', 'Not found', dash, 'Daily $300', 'UNAVAILABLE', 'U', 'SCENARIO $6,000/mo', dash],
        ['OLD CAP', '06/01/25', '$9,000', 'Weekly $500', '09/01/25', 'N', 'closed', '$0.00'],
        ['Total Live Stack', dash, dash, dash, dash, dash, dash, '$10,500'], ['Holdback % of Basis', dash, dash, dash, dash, dash, dash, 'N/A']],
  '4b': [['Peak Handled', 'UNAVAILABLE', 'UNAVAILABLE', 'UNAVAILABLE', 'no qualifying month'], ['Drop Since Peak', '$0', '$0', '$0', 'Peak Holdback 37.0%']],
  '5': [['Non-MCA Debt Service', '$0', 'NONE OBSERVED', 'No'], ['Owner Draws', 'UNVERIFIED (Fee: $35.00)', 'ZELLE', 'No']],
  '6': [['HEADLINE (min B,C)', '$5,917', '$1,479', '$296', '11.4%'],
        ['Binding Constraint', 'Room C: operating obligations; material uncertainty: SUNCAP FUNDING', dash, dash, dash],
        ['Room D', 'UNAVAILABLE; worst Jun-26', dash, dash, 'N/A']],
  '7': [['08/13/26', 'CHECK', '$98,000', 'N/A (OD-only)', 'N/A', 'Paid into overdraft', 'N/A (paid by OD)'], ['08/20/26', 'NSF FEE', 'UNVERIFIED (Fee: $35.00)', 'B', 'N/A', 'fee', 'N/A (OD-only)']],
  '8': [['YES (UNVERIFIED DATA)', 'UNAVAILABLE', '$1,479', '$296', 'Room C']],
  '9': [['Overdraft days', '3', '08/13/26'], ['NSF/OD fees', '2, $70', 'Aug-26'], ['Lowest balance', '-$3,162', '08/15/26'],
        ['Days below THIN_BALANCE', 'UNAVAILABLE', 'threshold UNAVAILABLE'], ['Commingling', 'NONE OBSERVED', 'sufficient coverage']],
};
const spec = engineSpec(bundled);
function report() {
  return {format:'exparsed-underwriting-report-v1', ledger:{format:'ledger-v1', files:[]}, judgments:null,
    questions:{ledger_sha256:sha, questions:[]},
    audit:{report_gate:'PASS', ledger_sha256:sha, policy_version:'p', engine_version:'e', capacity:{status:'YES', binding:'Room C'},
      questions_open:[], transactions:[], months:[],
      narrative:{core:'c', will:'Character INDETERMINATE; counts.', peak:'p', flip:'f', commingling:'m', accounts:'a'}},
    tables:['1','2','3','4','4b','5','6','7','8','9'].map(n => ({title:spec.get(n).title, columns:spec.get(n).columns, rows:ROWS[n]}))};
}
// Every cell of the Desk body: [table, column, class, inner HTML].
function cells(html) {
  const out = [];
  for (const [, n, section] of html.matchAll(/id="engine-table-(\S+?)">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/g))
    for (const [, cls, label, inner] of section.matchAll(/<td(?: class="([^"]*)")? data-label="([^"]*)">([\s\S]*?)<\/td>/g))
      out.push({n, column:label.replace(/&amp;/g, '&'), cls:cls ?? '', inner});
  return out;
}

test('the figure columns are columns the engine prints, and Table 1 has none', () => {
  assert.deepEqual([...spec.keys()], ['1','2','3','4','4b','5','6','7','8','9']);
  const other = engineSpec(standalone);
  for (const [n, t] of spec) assert.deepEqual(other.get(n).columns, t.columns, `Table ${n} columns differ between the two engine copies`);
  for (const [n, cols] of Object.entries(FIGURE_COLUMNS))
    for (const c of cols) assert.ok(spec.get(n).columns.includes(c), `Table ${n} has no column ${c}`);
  assert.equal(FIGURE_COLUMNS['1'], undefined);
  assert.equal(figureColumn('4', 'Funding Date'), false);      // dates stay left, in tabular figures
  assert.equal(figureColumn('4', 'Cadence/Payment'), false);   // "Daily $525" is text-led
  assert.equal(figureColumn('X', 'Monthly'), false);
});

test('a figure column right-aligns figures and gap labels, never a sentence', () => {
  assert.equal(alignRight('9', 'Value', '2, $70'), true);
  assert.equal(alignRight('9', 'Value', '-$3,162'), true);
  assert.equal(alignRight('6', '% of Basis', '11.4%'), true);
  assert.equal(alignRight('2', 'Gross Credits', dash), true);
  assert.equal(alignRight('6', 'Monthly', 'UNAVAILABLE; worst Jun-26'), true);
  assert.equal(alignRight('6', 'Monthly', 'Room C: operating obligations'), false);
  assert.equal(alignRight('2', 'Month', '$46,665'), false);
});

test('each gap label is matched exactly, with its qualifier kept as plain text', () => {
  const review = s => `<span class="badge warning gap gap-review">${s}</span>`, muted = s => `<span class="gap gap-muted">${s}</span>`;
  assert.equal(cellHTML('UNAVAILABLE'), review('UNAVAILABLE'));
  assert.equal(cellHTML('UNVERIFIED (Fee: $35.00)'), review('UNVERIFIED')+' (Fee: $35.00)');
  assert.equal(cellHTML('UNAVAILABLE; worst Jun-26'), review('UNAVAILABLE')+'; worst Jun-26');
  assert.equal(cellHTML('N/A'), muted('N/A'));
  assert.equal(cellHTML('N/A (OD-only)'), muted('N/A')+' (OD-only)');
  assert.equal(cellHTML('NONE OBSERVED'), muted('NONE OBSERVED'));
  assert.equal(cellHTML(dash), '<span class="gap gap-dash">—</span>');
  // Not the vocabulary: lowercase engine text, a label inside a word or later in the cell, a dash with text, zero.
  for (const s of ['n/a', 'n/a (paid by OD)', 'none observed', 'UNAVAILABLES', 'N/AX', 'threshold UNAVAILABLE', '— see notes', '$0', '$0.00', 'None', 'Not found'])
    assert.doesNotMatch(cellHTML(s), /gap/, s);
  // Fixed phrases are kept on one line without other styling.
  assert.equal(cellHTML('YES (UNVERIFIED DATA)'), 'YES (<span class="nobr">UNVERIFIED DATA</span>)');
  assert.equal(cellHTML('INSUFFICIENT DATA'), '<span class="nobr">INSUFFICIENT DATA</span>');
  assert.equal(cellHTML('NO (PROVISIONAL — INTEGRITY FAIL)'), 'NO (<span class="nobr">PROVISIONAL — INTEGRITY FAIL</span>)');
  assert.equal(cellHTML('a <b> & "c"'), 'a &lt;b&gt; &amp; &quot;c&quot;');
});

test('in the Desk body every table gets the right alignment and treatment, and no word changes', () => {
  const r = report(), html = engineBody(r, {anchors:true, typeset:true}), all = cells(html);
  assert.equal(all.length, Object.values(ROWS).flat(2).length);
  for (const c of all) {
    const raw = text(c.inner);
    assert.equal(c.cls === 'num', alignRight(c.n, c.column, raw), `Table ${c.n} ${c.column}: ${raw}`);
  }
  const at = (n, column, value) => all.find(c => c.n === n && c.column === column && text(c.inner) === value);
  assert.equal(at('2', 'Gross Credits', '$46,665').cls, 'num');
  assert.equal(at('2', 'Month', 'Jun-26').cls, '');
  assert.equal(at('6', 'Monthly', 'Room C: operating obligations; material uncertainty: SUNCAP FUNDING').cls, '');
  assert.equal(at('4', 'Monthly Cost', '$0.00').inner, '$0.00');              // zero is a plain Harbor figure
  assert.equal(at('2', 'Stripped Inflows', '$0').inner, '$0');
  // PR #26: the bundled engine prints these in capitals now; lowercase stays plain (cellHTML test above).
  assert.match(at('5', 'Basis (Counterparty/Evidence)', 'NONE OBSERVED').inner, /gap-muted/);
  assert.match(at('7', 'Tier', 'N/A').inner, /gap-muted/);
  assert.match(at('7', 'Cured (≤2bd)?', 'N/A (paid by OD)').inner, /^<span class="gap gap-muted">N\/A<\/span> \(paid by OD\)$/);
  assert.match(at('4', 'Last Debit', 'UNAVAILABLE').inner, /gap-review/);
  assert.match(at('9', 'Value', 'NONE OBSERVED').inner, /gap-muted/);
  // Headers of figure columns align with their figures; others stay left.
  assert.match(html, /<th scope="col" class="num">Total Inflow Amount \[CV\]<\/th>/);
  assert.match(html, /<th scope="col">Stream\/Descriptor<\/th>/);
  // The text a reader sees is the plain body's text, character for character.
  assert.equal(text(html), text(engineBody(r, {anchors:true})));
});

test('the answer strip uses the same treatment; without the option nothing changes (the export opts in, issue #5b)', () => {
  const r = report();
  const strip = engineSummary(r, {answers:true, typeset:true});
  assert.match(strip, /<dd class="engine-answer-lead">YES \(<span class="nobr">UNVERIFIED DATA<\/span>\)<\/dd>/);
  assert.match(strip, /<span>Max Monthly Payment<\/span> <span class="num"><span class="badge warning gap gap-review">UNAVAILABLE<\/span><\/span>/);
  assert.match(strip, /<span>Total Live Stack<span class="engine-answer-where"> · Y positions only<\/span><\/span> <span class="num">\$10,500<\/span>/);
  assert.equal(text(strip), text(engineSummary(r, {answers:true})));
  for (const html of [engineSummary(r), engineSummary(r, {answers:true}), engineBody(r), engineBody(r, {anchors:true})])
    assert.doesNotMatch(html, /<t[dh][^>]*class="num"|gap-|nobr/);
});

// PR #26 (Slice 2): the bundled engine's printed strings carry no lowercase gap label. Comments may still use the words.
test('the bundled engine prints no lowercase n/a or none observed', () => {
  const code = bundled.split('\n').map(line => line.replace(/^\s*#.*$/, '')).join('\n');
  const strings = [...code.matchAll(/(?:f|rf|fr|r)?("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/g)].map(m => m[1]);
  assert.ok(strings.length > 1000, 'string literals found');
  assert.deepEqual(strings.filter(s => /\bn\/a\b|none observed/.test(s)), []);
  for (const label of ['"NONE OBSERVED" if n else "UNAVAILABLE"', 'cured="N/A (paid by OD)"', '"NONE OBSERVED" if self.counted else "INDETERMINATE"'])
    assert.ok(bundled.includes(label), label);
  assert.doesNotMatch(bundled, /tiers\['T3'\]\}, n\/a/);
});
