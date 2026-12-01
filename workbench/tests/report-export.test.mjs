// Issue #5b: the committee HTML export. One self-contained file with the Surge header (only metadata the report or the
// Desk holds), the Desk's answer strip, provenance and typography, the open questions, the answers table and the
// statement rows behind each cited engine ID. Engine words are verbatim; the embedded report data is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineBody, engineHTML, engineSummary} from '../desk/engine-report.js';
import {EXPORT_CSS} from '../desk/export-style.js';

const sha = 'd'.repeat(64), dash = '—';
const text = html => html.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const MATCHED = 'chase statement.csv-0123456789ab', UNMATCHED = 'cu.csv-aaaaaaaaaaaa', OTHER = 'chase statement.csv-bbbbbbbbbbbb';
const markup = html => html.slice(html.indexOf('</style>'));
const T = (n, title, columns, rows) => ({title:`Table ${n} — ${title}`, columns, rows});

function report({coverageShort = false, notes = `Daily debits ${MATCHED}, ${UNMATCHED}; again ${MATCHED}`, exportedAt = '2026-11-20T15:04:05.000Z'} = {}) {
  const questions = [
    {question_id:'Q-credit-1', type:'credit', txn_ids:['t1'], transactions:[{txn_id:'t1', date:'2026-07-08', amount:'250.00', description:'MOBILE DEPOSIT'}], default:'STRIP_UNRESOLVED'},
    {question_id:'Q-character-1', type:'character', txn_ids:[], default:'INDETERMINATE'},
    {question_id:'Q-debit-1', type:'debit_group', descriptor:'ZED CAP', txn_ids:['t2'], count:1, default:'MCA'},
  ];
  return {format:'exparsed-underwriting-report-v1',
    ledger:{format:'ledger-v1', ...(exportedAt ? {exportedAt} : {}), files:[{name:'chase statement.csv', period:{start:'2026-06-01', end:'2026-09-30'}}, {name:'cu.csv'}]},
    judgments:{ledger_sha256:sha, answers:[{question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter'}, {question_id:'Q-character-1', tag:'LOW', evidence:{quote:'paid on time'}}]},
    questions:{ledger_sha256:sha, questions},
    audit:{report_gate:'PASS', ledger_sha256:sha, policy_version:'Workbench guide revision 1', engine_version:'4.1-workbench',
      capacity:{status:coverageShort ? 'INSUFFICIENT DATA' : 'YES', binding:coverageShort ? 'Insufficient counted months' : 'Room C', coverage_block:coverageShort ? ['Jul-26 missing'] : []},
      questions_open:['Q-debit-1'], months:[{counted:true}, {counted:false}],
      transactions:[{txn_id:MATCHED, tag:'MCA', tag_source:'rule', source_ref:'r1'}, {txn_id:UNMATCHED, tag:'MCA', tag_source:'judgment', source_ref:'r2'}],
      narrative:{core:'Card sales', will:'Character LOW; failure-mode evidence NONE OBSERVED.', peak:'Peak UNAVAILABLE', flip:'More months', commingling:'None', accounts:'None'}},
    tables:[
      T('1', 'Coverage', ['Account', 'Notes'], [['Operating ...1234', 'Pass']]),
      T('2', 'Revenue', ['Month', 'Days Counted', 'Gross Credits', 'Stripped Inflows', 'True Revenue', 'Counted?'], [['Jun-26', '30', '$46,665', '$0', '$46,665', 'Yes'], ['TOR', dash, dash, dash, 'UNAVAILABLE', dash]]),
      T('3', 'Sources', ['Source', 'Total Inflow Amount [CV]'], [['REV_ACH', '$2 [N/A]']]),
      T('4', 'Live Stack', ['Position/Funder', 'Funding Amount', 'Live?', 'Notes', 'Monthly Cost'], [['RAPIDFUND', '$40,000', 'Y', notes, '$10,500'], ['OLD CAP', '$9,000', 'N', 'closed', '$0.00'], ['Total Live Stack', dash, dash, dash, '$10,500']]),
      T('4b', 'Peak MCA Load', ['Measure', 'Monthly', 'Weekly', 'Daily'], [['Peak Handled', 'UNAVAILABLE', 'UNAVAILABLE', 'UNAVAILABLE']]),
      T('5', 'Non-MCA Obligations', ['Obligation', 'Monthly Avg'], [['Debt Service', 'NONE OBSERVED']]),
      T('6', 'Capacity', ['Basis', 'Monthly', 'Weekly', 'Daily', '% of Basis'], [['HEADLINE', '$5,917', '$1,479', '$296', '11.4%']]),
      T('7', 'RETURN/OD/BOUNCE Log', ['Date', 'Descriptor', 'Amount'], [['08/13/26', `NSF ${OTHER}`, 'UNVERIFIED (Fee: $35.00)']]),
      T('8', 'Conclusion', ['CAN THEY PAY', 'Max Monthly Payment', 'Max Weekly Payment', 'Max Daily Payment', 'Binding Constraint'], [['YES (UNVERIFIED DATA)', '$5,917', '$1,479', '$296', 'Room C']]),
      T('9', 'Integrity', ['Check', 'Value'], [['Reconciliation', 'N/A']]),
    ]};
}
// What app.js passes: core.engineCitations(review) (only this report's IDs; null when not one ledger row) and source names.
const citations = {rows:new Map([[MATCHED, {date:'2026-07-29', amount:-52500, description:'RAPIDFUND ACH', account:'...1234', sourceId:'s1', sourceRef:'chase statement.csv p1 r4'}], [UNMATCHED, null], [OTHER, {date:'2026-08-13', amount:3500, description:'NSF REFUND', account:'...1234', sourceId:'s1', sourceRef:'chase statement.csv p2 r9'}]]),
  bySuffix:new Map([['0123456789ab', [MATCHED]], ['aaaaaaaaaaaa', [UNMATCHED]], ['bbbbbbbbbbbb', [OTHER]]])};
const meta = {reviewName:'Acme Stack LLC · synthetic', exportedAt:'2026-11-22T09:30:00.000Z', citations, sourceNames:new Map([['s1', 'chase statement.csv']])};

test('the header carries the logo, the review name and only metadata the report or the Desk holds', () => {
  const html = engineHTML(report(), meta);
  assert.match(html, /<title>Acme Stack LLC · synthetic · Underwriting report<\/title>/);
  assert.match(html, /<header class="report-head"><div class="report-logo"><svg [^>]*role="img" aria-label="Surge Capital"><title>Surge Capital<\/title>/);
  assert.match(html, /<h1>Acme Stack LLC · synthetic<\/h1><p class="report-kind">Underwriting report<\/p>/);
  const dts = [...html.slice(0, html.indexOf('</header>')).matchAll(/<dt>([^<]+)<\/dt><dd>(.*?)<\/dd>/g)].map(m => [m[1], text(m[2])]);
  assert.deepEqual(dts, [['Source statements', 'chase statement.csv · cu.csv'], ['Ledger exported', '2026-11-20 15:04 UTC'],
    ['Report exported', '2026-11-22 09:30 UTC'], ['Engine', 'exparsed engine 4.1-workbench'], ['Policy', 'Workbench guide revision 1'], ['Ledger SHA-256', sha]]);
  assert.match(html, /<time datetime="2026-11-20T15:04:05.000Z">/);
  assert.doesNotMatch(text(html), /built|Built/);
  // Nothing passed, nothing shown: no review name, no export time, no ledger time the report does not carry.
  const bare = engineHTML(report({exportedAt:null}));
  assert.match(bare, /<title>Underwriting report<\/title>/);
  assert.match(bare, /<h1>Underwriting report<\/h1>\s*<dl/);
  assert.doesNotMatch(markup(bare), /Report exported|Ledger exported|report-kind/);
  // Same input, same file.
  assert.equal(engineHTML(report(), meta), engineHTML(report(), meta));
});

test('the export reads offline: no Desk instructions, controls, disclosures or external URLs', () => {
  const r = report({coverageShort:true});
  const html = engineHTML(r, meta);
  assert.match(html, /<p>Review the coverage notes for missing periods\.<\/p>/);
  assert.match(engineSummary(r), /before you rerun underwriting\./);   // the Desk keeps its sentence
  assert.doesNotMatch(html, /rerun|data-jump|data-cite|cite-id|data-source|<button|<details|<summary|Export the report/);
  assert.doesNotMatch(html, /(?:src|href)="(?!#)/);
  assert.match(html, /<h3>Coverage flags<\/h3><ul><li>Jul-26 missing<\/li><\/ul><p>2 answers: 1 reviewer · 1 model · 0 source not recorded<\/p>/);
  // Embedded report data is the JSON export, unchanged.
  assert.deepEqual(JSON.parse(html.match(/<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/)[1]), r);
});

test('ten report tables, every engine word verbatim, no verdict', () => {
  const r = report(), html = engineHTML(r, meta), words = text(html);
  assert.equal(html.match(/<table>/g).length, 10, 'the ten report tables keep a bare <table>');
  assert.equal(html.match(/<h3 id="engine-table-/g).length, 10);
  assert.equal(html.match(/<table class="supplement">/g).length, 3, 'open questions, answers and cited rows');
  for (const t of r.tables) { assert.ok(words.includes(t.title)); for (const row of t.rows) for (const c of row) assert.ok(words.includes(c), c); }
  for (const k of Object.keys(r.audit.narrative)) assert.ok(words.includes(r.audit.narrative[k]));
  assert.ok(words.includes('Capacity test with return/OD exception log. Not a fund recommendation.'));
  assert.doesNotMatch(words, /approve|decline|recommend(?!ation)|fund this/i);
  // Table text matches the plain body once markup is stripped, apart from the will-pay badge.
  const tables = h => text(h.slice(h.indexOf('<section class="report-section"><h3'), h.lastIndexOf('</section>') + 10));
  assert.equal(tables(engineBody(r, {anchors:true, provenance:true, typeset:true, export:true, cite:x => x})).replace('ENGINE DEFAULT ', '').replace('MODEL JUDGMENT ', ''),
    tables(engineBody(r)));
});

test('the Desk strip, provenance badges, typography and answers table come with it', () => {
  const html = engineHTML(report(), meta);
  assert.match(html, /<a href="#engine-table-8">Can they pay<span class="engine-answer-where"> · Table 8<\/span><\/a> <span class="badge provenance provenance-engine">ENGINE CALCULATED<\/span>/);
  assert.match(html, /<a href="#engine-table-4">Stack<span class="engine-answer-where"> · Table 4<\/span><\/a>/);
  assert.match(html, /<a href="#engine-will-pay">Will-pay<span class="engine-answer-where"> · Table 8<\/span><\/a> <span class="badge provenance provenance-model">MODEL JUDGMENT<\/span>/);
  assert.match(html, /<p id="engine-will-pay"><strong>Will-pay read<\/strong> <span class="badge provenance provenance-model">MODEL JUDGMENT<\/span> Character LOW;/);
  assert.match(html, /<td class="num" data-label="True Revenue"><span class="badge warning gap gap-review">UNAVAILABLE<\/span><\/td>/);
  assert.match(html, /<td class="num" data-label="Monthly Avg"><span class="gap gap-muted">NONE OBSERVED<\/span><\/td>/);
  assert.match(html, /<td class="num" data-label="Days Counted"><span class="gap gap-dash">—<\/span><\/td>/);
  assert.match(html, /<td class="num" data-label="Monthly Cost">\$0\.00<\/td>/);
  assert.match(html, /<th scope="col" class="num">Gross Credits<\/th>/);
  assert.match(html, /<h2 id="open-questions">Open questions \(1\)<\/h2>[\s\S]*?Debit group<\/strong><br>ZED CAP · 1 debit[\s\S]*?<td data-label="Status">Open<\/td>/);
  assert.match(html, /<h2 id="engine-judgments">Answers to the engine's questions \(2 answered · 1 open\)<\/h2>/);
  assert.match(html, /<td data-label="Answered by"><span class="badge provenance provenance-reviewer">REVIEWER DECISION<\/span><\/td>/);
  assert.match(html, /<nav aria-label="Report tables"><a href="#engine-table-1">Table 1<\/a>/);
});

test('cited engine IDs link to their statement rows, numbered by first citation; unmatched IDs say so', () => {
  const html = engineHTML(report(), meta);
  assert.match(html, /Daily debits <a href="#cited-1" class="cite-link">chase statement\.csv-0123456789ab<\/a>, <a href="#cited-2" class="cite-link">cu\.csv-aaaaaaaaaaaa<\/a>; again <a href="#cited-1" class="cite-link">/);
  assert.match(html, /NSF <a href="#cited-3" class="cite-link">chase statement\.csv-bbbbbbbbbbbb<\/a>/);
  const rows = [...html.matchAll(/<tr id="cited-(\d+)">(.*?)<\/tr>/g)].map(m => [m[1], text(m[2])]);
  assert.deepEqual(rows, [
    ['1', `1${MATCHED}2026-07-29-$525.00RAPIDFUND ACH...1234chase statement.csvchase statement.csv p1 r4`],
    ['2', `2${UNMATCHED}${UNMATCHED} could not be matched to exactly one ledger row.`],
    ['3', `3${OTHER}2026-08-13+$35.00NSF REFUND...1234chase statement.csvchase statement.csv p2 r9`]]);
  assert.match(html, /<td class="num" data-label="Amount">-\$525\.00<\/td>/);
  assert.match(html, /<th scope="col" class="num">#<\/th>.*<th scope="col" class="num">Amount<\/th>/);
  // No cited IDs (or no citation index): no links and no appendix.
  for (const h of [engineHTML(report({notes:'none'}), {...meta, citations:{rows:new Map(), bySuffix:new Map()}}), engineHTML(report())])
    assert.doesNotMatch(markup(h), /cite-link|cited-rows|Cited source rows/);
});

test('the inline stylesheet repeats the Desk tokens and keeps to the design rules', () => {
  const desk = readFileSync(new URL('../desk/style.css', import.meta.url), 'utf8');
  const root = Object.fromEntries([...desk.slice(desk.indexOf(':root{'), desk.indexOf('}', desk.indexOf(':root{'))).matchAll(/--([a-z0-9]+):([^;]+);/g)].map(m => [m[1], m[2]]));
  const own = [...EXPORT_CSS.slice(0, EXPORT_CSS.indexOf('}')).matchAll(/--([a-z0-9]+):(#[0-9A-F]+)/gi)];
  assert.ok(own.length >= 10);
  for (const [, k, v] of own) assert.equal(v.toUpperCase(), root[k].toUpperCase(), k);
  assert.deepEqual([...new Set([...EXPORT_CSS.matchAll(/font-family:([^;}]+)/g)].map(m => m[1]))], ['Arial,Helvetica,sans-serif']);
  for (const [, v] of EXPORT_CSS.matchAll(/font-size:([^;}]+)/g)) assert.doesNotMatch(v, /\d(px|pt)\b/, v);
  // The only shadow is the shared focus halo; Current teal only as the summary's 4px edge (and inside the logo).
  assert.deepEqual([...EXPORT_CSS.matchAll(/box-shadow:([^;}]+)/g)].map(m => m[1]), ['0 0 0 2px var(--white)', 'none']);
  assert.deepEqual([...EXPORT_CSS.matchAll(/var\(--current\)/g)].length, 1);
  assert.match(EXPORT_CSS, /\.engine-summary\{border-inline-start:4px solid var\(--current\)/);
  assert.match(EXPORT_CSS, /@media\(forced-colors:active\)/);
  assert.match(EXPORT_CSS, /@media print\{/);
  assert.equal(EXPORT_CSS.match(/overflow-wrap:anywhere/g).length, 1, 'only the 64-character hash may break anywhere');
  assert.doesNotMatch(EXPORT_CSS, /url\(|@import|system-ui/);
});

// PR #25 (M-A): the export carries the reviewer's reason and the superseded model answer, styled as on the Desk.
test('the export shows the reviewer reason and the superseded model answer, with their style', () => {
  const r = report();
  r.judgments.answers[0] = {question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter', answered_by:'reviewer', reviewer_reason:'Customer deposit, per invoice.',
    prior_model:{tag:'STRIP_FUNDING', reason:'looks like a funding credit', evidence:{kind:'bank_text', quote:'MOBILE DEPOSIT'}}};
  r.judgments.answers[1] = {...r.judgments.answers[1], answered_by:'model'};
  const html = engineHTML(r, meta);
  assert.match(html, /<td data-label="Evidence"><span class="judgment-quote">Reviewer reason: Customer deposit, per invoice\.<\/span><\/td>/);
  assert.match(html, /<td data-label="Answer">REV_DEPOSIT<div class="judgment-superseded"><span class="judgment-superseded-label">Superseded model answer<\/span><br>STRIP_FUNDING<br><span class="judgment-quote">Quote “MOBILE DEPOSIT”<\/span><br><span class="judgment-quote">Reason: looks like a funding credit<\/span><\/div><\/td>/);
  assert.match(html, /\(2 answered · 1 open\)/);
  assert.equal((markup(html).match(/provenance-model">MODEL JUDGMENT/g) || []).length, 3);   // the Will-pay strip, the read and the one model row
  assert.match(EXPORT_CSS, /\.judgment-superseded\{[^}]*border-inline-start:\.0625rem solid var\(--line\)[^}]*\}/);
  const desk = readFileSync(new URL('../desk/style.css', import.meta.url), 'utf8');
  assert.ok(desk.includes(EXPORT_CSS.match(/\.judgment-superseded\{[^}]*\}/)[0]), 'the Desk and the export style it the same way');
});
