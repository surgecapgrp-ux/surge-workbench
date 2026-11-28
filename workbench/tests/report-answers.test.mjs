// Issue #3: the Desk's answer strip repeats Table 8, Table 4 and the Will-pay read word for word, and the HTML export
// carries it with plain in-page links (issue #5b).
import test from 'node:test';
import assert from 'node:assert/strict';
import {engineAnswers, engineBody, engineHTML, engineSummary} from '../desk/engine-report.js';

const sha = 'a'.repeat(64), dash = '—';
const T = (title, columns, rows) => ({title, columns, rows});
function report({t8, t4, will = 'Character ACCEPTABLE; failure-mode evidence NONE (model reading of engine evidence; capacity verdict independent). Counts: 0.'} = {}) {
  const cols4 = ['Position/Funder','Funding Date','Funding Amount','Cadence/Payment','Last Debit','Live?','Notes','Monthly Cost'];
  return {format:'exparsed-underwriting-report-v1', ledger:{format:'ledger-v1', files:[]}, judgments:null,
    questions:{ledger_sha256:sha, questions:[]},
    audit:{report_gate:'PASS', ledger_sha256:sha, policy_version:'p', engine_version:'e', capacity:{status:'YES', binding:'Room'},
      questions_open:[], transactions:[], months:[],
      narrative:{core:'c', will, peak:'p', flip:'f', commingling:'m', accounts:'a'}},
    tables:[
      T('Table 1 — Coverage & Integrity', ['A'], [['x']]), T('Table 2 — Monthly Revenue', ['A'], [['x']]),
      T('Table 3 — Primary Revenue-Streams Breakdown', ['A'], [['x']]),
      t4 ?? T('Table 4 — Live Stack', cols4, [
        ['ACME (WATCH)', dash, dash, 'Daily $250.00', '01/15/26', 'U', 'n', dash],
        ['↳ 01/15/26 STOPPED', dash, dash, 'x', dash, 'Y', 'd', dash],
        ['BOLT FUNDING', '12/01/25', '$20,000.00', 'Daily $300.00', '01/30/26', 'Y', 'n', '$6,300.00'],
        ['Square (off-bank)', 'Not found', dash, 'Daily $50.00', 'Off-bank', 'Y', 'n', '$1,050.00'],
        ['OLD CAP', '06/01/25', '$9,000.00', 'Weekly $500.00', '09/01/25', 'N', 'n', '$0.00'],
        ['Total Live Stack', dash, dash, dash, dash, dash, dash, '$7,350.00'],
        ['Holdback % of Basis', dash, dash, dash, dash, 'Y', dash, '12.0%']]),
      T('Table 4b — Peak MCA Load', ['A'], [['x']]), T('Table 5 — Obligations', ['A'], [['x']]),
      T('Table 6 — Payment Ceiling', ['A'], [['x']]), T('Table 7 — RETURN/OD/BOUNCE Log', ['A'], [['x']]),
      t8 ?? T('Table 8 — Conclusion', ['CAN THEY PAY','Max Monthly Payment','Max Weekly Payment','Max Daily Payment','Binding Constraint'],
        [['YES (FLAGGED)', '$4,200.00', '$1,050.00', '$200.00', 'Room']]),
      T('Table 9 — Liquidity Stress', ['A'], [['x']])]};
}

test('the answers are the report cells word for word; counts are position rows only', () => {
  assert.deepEqual(engineAnswers(report()), {
    status:'YES (FLAGGED)',
    ceilings:[{label:'Max Monthly Payment', value:'$4,200.00'}, {label:'Max Weekly Payment', value:'$1,050.00'}, {label:'Max Daily Payment', value:'$200.00'}],
    // The ↳ event row and the Holdback total carry Y here and are not counted; the off-bank row is a Y position.
    counts:{Y:2, U:1, N:1}, liveStack:'$7,350.00', character:'Character ACCEPTABLE'});
  const html = engineSummary(report(), {answers:true});
  for (const text of ['YES (FLAGGED)', '$4,200.00', 'Y 2 · U 1 · N 1', '$7,350.00', 'Character ACCEPTABLE', 'href="#engine-will-pay"'])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ''), /approve|decline|recommend/i);
});

test('a value the report does not carry is left out, never filled in', () => {
  const t8 = {title:'Table 8 — Conclusion', columns:['Status','Binding Constraint'], rows:[['YES','Room']]};
  const a = engineAnswers(report({t8, will:'Counts only.'}));
  assert.equal(a.status, null);
  assert.ok(a.ceilings.every(c => c.value === null));
  assert.equal(a.character, null);
  const html = engineSummary(report({t8, will:'Counts only.'}), {answers:true});
  assert.equal(html.match(/See the table/g).length, 2);
  const t4 = {title:'Table 4 — Live Stack', columns:['Position/Funder','Notes'], rows:[['None', dash]]};
  assert.deepEqual([engineAnswers(report({t4})).counts, engineAnswers(report({t4})).liveStack], [null, null]);
});

test('without Desk options the summary and body carry no strip, jumps or anchors; the export has no jump hooks', () => {
  const r = report();
  for (const html of [engineSummary(r), engineBody(r)])
    assert.doesNotMatch(html, /engine-answers|data-jump|engine-will-pay/);
  // The export carries the strip (issue #5b), with plain in-page links and no Desk jump hooks.
  assert.doesNotMatch(engineHTML(r), /data-jump/);
  assert.match(engineBody(r, {anchors:true}), /<p id="engine-will-pay"><strong>Will-pay read<\/strong> Character ACCEPTABLE;/);
});

// PR #13 P8: Total Live Stack counts Y positions only, so a $0.00 beside unresolved positions never reads as "no stack".
test('the strip says Total Live Stack counts Y positions only, in the Desk and the export', () => {
  const r = report();
  const label = /<span>Total Live Stack<span class="engine-answer-where"> · Y positions only<\/span><\/span> <span class="num">\$7,350\.00<\/span>/;
  assert.match(engineSummary(r, {answers:true}), label);
  assert.match(engineSummary(r, {answers:true, provenance:true, typeset:true}), /Total Live Stack<span class="engine-answer-where"> · Y positions only<\/span>/);
  assert.match(engineHTML(r), label);
  assert.equal((engineHTML(r).match(/Y positions only/g) || []).length, 1);
  assert.doesNotMatch(engineSummary(r), /Y positions only/);   // no strip without the option
});

// M-E policy ruling (PR #24): with no monthly ceiling, UNAVAILABLE stays on the primary monthly cell and the derived
// weekly and daily cells keep the engine's "—". The strip copies each cell; it never fills, blanks or matches them.
test('M-E: UNAVAILABLE stays on the monthly ceiling; derived weekly and daily keep —', () => {
  const t8 = T('Table 8 — Conclusion', ['CAN THEY PAY','Max Monthly Payment','Max Weekly Payment','Max Daily Payment','Binding Constraint'],
    [['INSUFFICIENT DATA', 'UNAVAILABLE', dash, dash, 'Insufficient counted months']]);
  const r = report({t8});
  assert.deepEqual(engineAnswers(r).ceilings, [{label:'Max Monthly Payment', value:'UNAVAILABLE'},
    {label:'Max Weekly Payment', value:dash}, {label:'Max Daily Payment', value:dash}]);
  const monthly = /<span>Max Monthly Payment<\/span> <span class="num"><span class="badge warning gap gap-review">UNAVAILABLE<\/span><\/span>/;
  const derived = l => new RegExp(`<span>${l}<\\/span> <span class="num"><span class="gap gap-dash">—<\\/span><\\/span>`);
  for (const html of [engineSummary(r, {answers:true, provenance:true, typeset:true}), engineHTML(r)]) {
    assert.match(html, monthly);
    for (const l of ['Max Weekly Payment', 'Max Daily Payment']) assert.match(html, derived(l));
  }
  const strip = engineSummary(r, {answers:true, provenance:true, typeset:true}).match(/<dl class="engine-answers">[\s\S]*?<\/dl>/)[0];
  assert.equal((strip.match(/UNAVAILABLE/g) || []).length, 1);
  assert.match(engineSummary(r, {answers:true}), /<span>Max Weekly Payment<\/span> <span class="num">—<\/span>/);
});
