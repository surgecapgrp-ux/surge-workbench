// Issue #4: the Desk tells engine output, model judgments and reviewer decisions apart, from report fields only.
// The HTML export opts in to the same labels (issue #5b).
import test from 'node:test';
import assert from 'node:assert/strict';
import {engineBody, engineHTML, engineProvenance, engineSummary, judgmentRows, provenanceBadge} from '../desk/engine-report.js';

const sha = 'b'.repeat(64);
const T = (title, columns, rows) => ({title, columns, rows});
const q = (id, type, extra = {}) => ({question_id:`Q-${id}`, type, txn_ids:[], ...extra});
function report({answers = [], open = [], judgments = 'set', transactions} = {}) {
  const questions = [
    q('credit-1', 'credit', {txn_ids:['t1'], transactions:[{txn_id:'t1', date:'2026-01-08', amount:'250.00', direction:'credit', description:'MOBILE DEPOSIT'}], default:'STRIP_UNRESOLVED'}),
    q('debit-1', 'debit_group', {descriptor:'ACME FUNDING', txn_ids:['t2', 't3'], count:2, default:'MCA'}),
    q('debit-2', 'debit_group', {descriptor:'ZED CAP', txn_ids:['t3'], count:1, default:'MCA'}),
    q('core-1', 'core_operation', {default:'text written by engine from Table 3'}),
    q('character-1', 'character', {default:'INDETERMINATE / INDETERMINATE: WILL-PAY shows the counts only'}),
    q('document-1', 'document', {doc_id:'doc-7', kind:'contract', default:'UNRELATED'}),
  ];
  return {format:'exparsed-underwriting-report-v1', ledger:{format:'ledger-v1', files:[]},
    judgments:judgments === null ? null : {ledger_sha256:sha, answers},
    questions:{ledger_sha256:sha, questions},
    audit:{report_gate:'PASS', ledger_sha256:sha, policy_version:'p', engine_version:'e', capacity:{status:'YES', binding:'Room'},
      questions_open:open, months:[],
      transactions:transactions ?? [
        {txn_id:'t0', tag:'REV_PROCESSOR', tag_source:'rule', source_ref:'r0'},
        {txn_id:'t1', tag:'REV_DEPOSIT', tag_source:'judgment', source_ref:'r1'},
        {txn_id:'t2', tag:'MCA', tag_source:'judgment', source_ref:'r2'},
        {txn_id:'t4', tag:'STRIP_UNRESOLVED', tag_source:'default', source_ref:'r4'},
        {txn_id:'t5', tag:'X', tag_source:'heuristic', source_ref:'r5'}],
      narrative:{core:'c', will:'Character LOW; failure-mode evidence NONE (model reading of engine evidence; capacity verdict independent).', peak:'p', flip:'f', commingling:'m', accounts:'a'}},
    tables:['1','2','3','4','4b','5','6','7','8','9'].map(n => n === '8'
      ? T('Table 8 — Conclusion', ['CAN THEY PAY','Max Monthly Payment','Max Weekly Payment','Max Daily Payment','Binding Constraint'], [['YES','$1.00','$1.00','$1.00','Room']])
      : n === '4' ? T('Table 4 — Live Stack', ['Position/Funder','Live?','Monthly Cost'], [['A','Y','$1.00'],['Total Live Stack','—','$1.00']])
      : T(`Table ${n} — X`, ['A'], [['x']]))};
}
const reviewer = {question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter'};
const model = {question_id:'Q-debit-1', tag:'MCA', funder:'ACME', reason:'recurring fixed debits', evidence:{kind:'bank_text', quote:'ACME FUNDING'}};

test('each classification is labelled from tag_source and the answer that set it', () => {
  const r = report({answers:[reviewer, model]});
  const p = engineProvenance(r), by = id => p.classification(r.audit.transactions.find(t => t.txn_id === id));
  assert.equal(by('t0'), 'rule');
  assert.equal(by('t4'), 'default');
  assert.equal(by('t1'), 'reviewer');          // reason 'underwriter' from the exparsed review queue
  assert.equal(by('t2'), 'model');             // an answer without the marker
  assert.deepEqual(by('t5'), {raw:'heuristic'});   // an unknown basis is shown as written, never mapped
  assert.equal(provenanceBadge(by('t0')), '<span class="badge provenance provenance-engine">ENGINE RULE</span>');
  assert.equal(provenanceBadge(by('t4')), '<span class="badge provenance provenance-engine">ENGINE DEFAULT</span>');
  assert.equal(provenanceBadge(by('t1')), '<span class="badge provenance provenance-reviewer">REVIEWER DECISION</span>');
  assert.equal(provenanceBadge(by('t2')), '<span class="badge provenance provenance-model">MODEL JUDGMENT</span>');
  assert.equal(provenanceBadge(by('t5')), '<span class="badge">heuristic</span>');
  assert.equal(provenanceBadge('engine'), '<span class="badge provenance provenance-engine">ENGINE CALCULATED</span>');
});

test('a judgment that cannot be traced to exactly one answer says the source is not recorded', () => {
  // t3 sits in two debit questions and both answers set MCA; t2's answer set a different tag; t1 has no answer.
  const transactions = [{txn_id:'t3', tag:'MCA', tag_source:'judgment'}, {txn_id:'t2', tag:'MCA', tag_source:'judgment'},
    {txn_id:'t1', tag:'REV_DEPOSIT', tag_source:'judgment'}];
  const r = report({transactions, answers:[{question_id:'Q-debit-1', tag:'MCA'}, {question_id:'Q-debit-2', tag:'MCA'}]});
  const p = engineProvenance(r);
  assert.equal(p.classification(transactions[0]), 'unrecorded');
  const r2 = report({transactions, answers:[{question_id:'Q-debit-1', tag:'NOT_MCA'}]});
  assert.equal(engineProvenance(r2).classification(transactions[1]), 'unrecorded');
  assert.equal(engineProvenance(r2).classification(transactions[2]), 'unrecorded');
  assert.equal(provenanceBadge('unrecorded'), '<span class="provenance-unrecorded">Source not recorded</span>');
});

test('the character read is the default unless an answer applies; core text has no recorded source', () => {
  assert.equal(engineProvenance(report({judgments:null})).character, 'default');
  assert.equal(engineProvenance(report({answers:[{question_id:'Q-character-1', tag:'unsure'}]})).character, 'default');
  assert.equal(engineProvenance(report({answers:[{question_id:'Q-character-1', tag:'LOW', failure_mode:'CAPACITY', text:'t'}]})).character, 'model');
  assert.equal(engineProvenance(report({answers:[{question_id:'Q-character-1', tag:'LOW', reason:'underwriter'}]})).character, 'reviewer');
  const core = engineProvenance(report({answers:[{question_id:'Q-core-1', text:'Restaurant with card sales.'}]}));
  assert.equal(core.rows.find(x => x.id === 'Q-core-1').by, 'unrecorded');
});

test('the answers table lists answered and open questions with who answered and the status', () => {
  const r = report({answers:[reviewer, model, {question_id:'Q-character-1', tag:'LOW', failure_mode:'CAPACITY', text:'Paid through stress <b>.'}],
    open:['Q-document-1', 'Q-credit-1']});
  const rows = judgmentRows(r);
  assert.deepEqual(rows.map(x => x[4]), ['Open', 'Answered', 'Answered', 'Open']);
  const [credit, debit, character, doc] = rows;
  assert.match(credit[0], /^<strong>Credit classification<\/strong><br>2026-01-08 · \$250\.00 · MOBILE DEPOSIT<br><span class="small">Q-credit-1<\/span>$/);
  assert.equal(credit[1], 'REV_DEPOSIT');
  assert.match(credit[2], /REVIEWER DECISION/);
  assert.equal(credit[3], '—');                       // the reviewer marker is not shown as a reason
  assert.match(debit[0], /Debit group<\/strong><br>ACME FUNDING · 2 debits/);
  assert.equal(debit[1], 'MCA · Funder ACME');
  assert.match(debit[2], /MODEL JUDGMENT/);
  assert.equal(debit[3], '<span class="judgment-quote">Quote “ACME FUNDING”</span><br><span class="judgment-quote">Reason: recurring fixed debits</span>');
  assert.equal(character[1], 'LOW · Failure mode CAPACITY<br><span class="judgment-text">Paid through stress &lt;b&gt;.</span>');
  assert.match(doc[0], /Document<\/strong><br>doc-7 · contract/);
  assert.equal(doc[1], 'No answer. Default: UNRELATED');
  assert.match(doc[2], /ENGINE DEFAULT/);
  // Only answered or open questions are listed; nothing reads as a verdict.
  assert.equal(rows.length, 4);
  assert.doesNotMatch(rows.flat().join(' ').replace(/<[^>]+>/g, ''), /approve|decline|recommend/i);
});

test('the Desk summary and body carry the badges; without the option nothing changes', () => {
  const r = report({answers:[reviewer, model, {question_id:'Q-character-1', tag:'LOW', reason:'underwriter'}]});
  const summary = engineSummary(r, {answers:true, provenance:true});
  assert.equal((summary.match(/ENGINE CALCULATED/g) || []).length, 2);   // Can they pay and Stack
  assert.match(summary, /Will-pay<span class="engine-answer-where"> · Table 8<\/span><\/a> <span class="badge provenance provenance-reviewer">REVIEWER DECISION<\/span>/);
  assert.match(summary, /<p>3 answers: 2 reviewer · 1 model · 0 source not recorded<\/p>/);
  // The engine's Will-pay sentence stays word for word after the badge.
  assert.match(engineBody(r, {anchors:true, provenance:true}),
    /<p id="engine-will-pay"><strong>Will-pay read<\/strong> <span class="badge provenance provenance-reviewer">REVIEWER DECISION<\/span> Character LOW; failure-mode evidence NONE \(model reading of engine evidence; capacity verdict independent\)\.<\/p>/);
  assert.equal(engineSummary(r, {answers:true}), engineSummary(r, {answers:true, provenance:false}));
  for (const html of [engineSummary(r), engineSummary(r, {answers:true}), engineBody(r)])
    assert.doesNotMatch(html, /provenance|ENGINE CALCULATED|MODEL JUDGMENT|REVIEWER DECISION|Source not recorded/);
  assert.match(engineSummary(r), /<p>3 judgment answers<\/p>/);
});

// Workflow 2 fix #1: exparsed writes answered_by on every answer, and a report that carries it is read from it alone.
const row = (r, id) => engineProvenance(r).rows.find(x => x.id === id);
const counts = html => html.match(/<p>\d+ answers?: [^<]+<\/p>/)?.[0];

test('a model answer that claims reason "underwriter" stays a model judgment once answered_by is recorded', () => {
  const spoof = [{question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter', answered_by:'model'},
    {question_id:'Q-character-1', tag:'LOW', failure_mode:'CAPACITY', text:'t', reason:' Underwriter ', answered_by:'model'}];
  const r = report({answers:spoof});
  const p = engineProvenance(r);
  assert.equal(p.classification(r.audit.transactions.find(t => t.txn_id === 't1')), 'model');
  assert.equal(p.character, 'model');
  assert.equal(row(r, 'Q-credit-1').by, 'model');
  assert.match(judgmentRows(r)[0][2], /MODEL JUDGMENT/);
  assert.equal(counts(engineSummary(r, {answers:true, provenance:true})), '<p>2 answers: 0 reviewer · 2 model · 0 source not recorded</p>');
});

test("the reviewer's core operation answer is a reviewer decision", () => {
  const r = report({answers:[{question_id:'Q-core-1', text:'Restaurant with card sales.', answered_by:'reviewer'}]});
  assert.equal(row(r, 'Q-core-1').by, 'reviewer');
  assert.match(judgmentRows(r)[0][2], /REVIEWER DECISION/);
  assert.equal(counts(engineSummary(r, {answers:true, provenance:true})), '<p>1 answer: 1 reviewer · 0 model · 0 source not recorded</p>');
});

test('a missing or unknown answered_by is not recorded once any answer carries one', () => {
  const r = report({answers:[{question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter'},
    {question_id:'Q-debit-1', tag:'MCA', answered_by:'underwriter'}, {question_id:'Q-core-1', text:'x', answered_by:'model'}]});
  assert.equal(row(r, 'Q-credit-1').by, 'unrecorded');   // the legacy marker no longer counts
  assert.equal(row(r, 'Q-debit-1').by, 'unrecorded');    // only "reviewer" and "model" are known
  assert.equal(row(r, 'Q-core-1').by, 'model');
  assert.match(judgmentRows(r)[0][2], /Source not recorded/);
  assert.equal(counts(engineSummary(r, {answers:true, provenance:true})), '<p>3 answers: 0 reviewer · 1 model · 2 source not recorded</p>');
});

test('a report without answered_by keeps the earlier labels', () => {
  const r = report({answers:[reviewer, model, {question_id:'Q-core-1', text:'Restaurant.'}, {question_id:'Q-character-1', tag:'LOW', reason:'underwriter'}]});
  assert.equal(row(r, 'Q-credit-1').by, 'reviewer');
  assert.equal(row(r, 'Q-debit-1').by, 'model');
  assert.equal(row(r, 'Q-core-1').by, 'unrecorded');
  assert.equal(engineProvenance(r).character, 'reviewer');
  assert.equal(counts(engineSummary(r, {answers:true, provenance:true})), '<p>4 answers: 2 reviewer · 1 model · 1 source not recorded</p>');
});

test('the bare "underwriter" marker never shows as a reason, in the Desk or the export', () => {
  const r = report({answers:[{question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter', answered_by:'reviewer'},
    {question_id:'Q-character-1', tag:'LOW', failure_mode:'CAPACITY', text:'t', reason:' UNDERWRITER', answered_by:'reviewer'},
    {question_id:'Q-debit-1', tag:'MCA', reason:'underwriter review of ACME', answered_by:'model'}]});
  const evidence = judgmentRows(r).map(x => x[3]).join(' ');
  assert.doesNotMatch(evidence, /Reason: \s*underwriter\s*</i);
  assert.match(evidence, /Reason: underwriter review of ACME/);   // a real sentence is still shown
  const html = engineHTML(r);
  assert.doesNotMatch(html, /Reason: \s*underwriter\s*</i);
  assert.match(html, /Reason: underwriter review of ACME/);
  assert.match(html, /REVIEWER DECISION/);
});

// Workflow 2 fix #2: the underwriter replaces some model answers in exparsed and leaves the rest. Each row keeps its own label.
test('overridden answers are reviewer decisions and untouched model answers stay model judgments, in the Desk and the export', () => {
  const r = report({answers:[
    {question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter', answered_by:'reviewer'},
    {question_id:'Q-debit-1', tag:'MCA', funder:'ACME', reason:'recurring fixed debits', evidence:{kind:'bank_text', quote:'ACME FUNDING'}, answered_by:'model'},
    {question_id:'Q-debit-2', tag:'MCA', reason:'same funder pattern', answered_by:'model'},
    {question_id:'Q-core-1', text:'Restaurant with card sales.', answered_by:'reviewer'},
    {question_id:'Q-character-1', tag:'LOW', failure_mode:'CAPACITY', text:'Paid through stress.', reason:'underwriter', answered_by:'reviewer'}]});
  const p = engineProvenance(r);
  assert.deepEqual(Object.fromEntries(p.rows.map(x => [x.id, x.by])),
    {'Q-credit-1':'reviewer', 'Q-debit-1':'model', 'Q-debit-2':'model', 'Q-core-1':'reviewer', 'Q-character-1':'reviewer'});
  assert.equal(p.character, 'reviewer');
  assert.equal(p.classification(r.audit.transactions.find(t => t.txn_id === 't1')), 'reviewer');
  assert.equal(p.classification(r.audit.transactions.find(t => t.txn_id === 't2')), 'model');
  const expected = '<p>5 answers: 3 reviewer · 2 model · 0 source not recorded</p>';
  assert.equal(counts(engineSummary(r, {answers:true, provenance:true})), expected);
  const byId = Object.fromEntries(judgmentRows(r).map(row => [row[0].match(/Q-[\w-]+/)[0], row[2]]));
  for (const id of ['Q-credit-1', 'Q-core-1', 'Q-character-1']) assert.match(byId[id], /REVIEWER DECISION/, id);
  for (const id of ['Q-debit-1', 'Q-debit-2']) assert.match(byId[id], /MODEL JUDGMENT/, id);
  const html = engineHTML(r);
  assert.ok(html.includes(expected.replace(/<\/?p>/g, '')));
  const table = html.slice(html.indexOf('id="engine-judgments"'), html.indexOf('</section>', html.indexOf('id="engine-judgments"')));
  assert.equal((table.match(/provenance-reviewer">REVIEWER DECISION/g) || []).length, 3);
  assert.equal((table.match(/provenance-model">MODEL JUDGMENT/g) || []).length, 2);
  assert.match(html, /Reason: recurring fixed debits/);
  assert.doesNotMatch(html, /Reason: \s*underwriter\s*</i);
});

// PR #12 M-B: the Desk shows who answered next to the summary figures, not inside the closed Calculation details.
test('the Desk answer count sits outside Calculation details; the engine and policy line stays inside', () => {
  const r = report({answers:[reviewer, model]});
  const summary = engineSummary(r, {answers:true, provenance:true});
  const details = summary.slice(summary.indexOf('<details><summary>Calculation details'), summary.indexOf('</details>', summary.indexOf('Calculation details')));
  assert.equal(counts(summary), '<p>2 answers: 1 reviewer · 1 model · 0 source not recorded</p>');
  assert.doesNotMatch(details, /answers?: /);
  assert.match(details, /exparsed engine e · Policy p/);
  assert.ok(summary.indexOf(counts(summary)) > summary.indexOf('</dl>'));
  assert.ok(summary.indexOf(counts(summary)) < summary.indexOf('Calculation details'));
  // The export is unchanged: one count line, no Calculation details.
  const html = engineHTML(r);
  assert.equal((html.match(/2 answers: 1 reviewer · 1 model · 0 source not recorded/g) || []).length, 1);
  assert.doesNotMatch(html, /Calculation details/);
});

// PR #12 M-D: the Core operation line under Table 2 carries who wrote it, in the Desk and the export.
const coreLine = html => html.match(/<p><strong>Core operation<\/strong> (.*?)<\/p>/)?.[1];
test('the Core operation line under Table 2 is labelled model, reviewer, engine default or not recorded', () => {
  const cases = [
    [[{question_id:'Q-core-1', text:'Model read.', answered_by:'model'}], 'core', 'model', '<span class="badge provenance provenance-model">MODEL JUDGMENT</span> c'],
    [[{question_id:'Q-core-1', text:'Restaurant.', answered_by:'reviewer'}], 'core', 'reviewer', '<span class="badge provenance provenance-reviewer">REVIEWER DECISION</span> c'],
    [[reviewer], 'core', 'default', '<span class="badge provenance provenance-engine">ENGINE DEFAULT</span> c'],
    [[reviewer, {question_id:'Q-core-1', text:'Restaurant.'}], 'core', 'unrecorded', '<span class="provenance-unrecorded">Source not recorded</span> c'],   // legacy: no answered_by
  ];
  for (const [answers, , by, line] of cases) {
    const r = report({answers});
    assert.equal(engineProvenance(r).core, by, by);
    assert.equal(coreLine(engineBody(r, {anchors:true, provenance:true})), line, `Desk ${by}`);
    assert.equal(coreLine(engineHTML(r)), line, `export ${by}`);
    assert.equal(coreLine(engineBody(r)), 'c');   // without the option the engine sentence is unchanged
  }
});

// PR #25 (M-A): the reviewer's own reason and the model answer a decision replaced.
const overridden = {question_id:'Q-document-1', answered_by:'reviewer', tag:'UNRELATED', reason:'underwriter', reviewer_reason:'Letter is for a <closed> account.',
  prior_model:{tag:'PAYOFF', funder:'ZED CAP', text:'Model read of the letter.', reason:'payoff letter',
    terms:{amount:'9,000.00', quote:'Payoff 9,000.00', good_through:'2026-09-30', date_quote:'good through 09/30/2026'}}};
test('a reviewer reason shows in Evidence and a superseded model answer under the decision, with no model badge', () => {
  const r = report({answers:[overridden, {question_id:'Q-debit-1', tag:'MCA', funder:'ACME', reason:'fixed debits', answered_by:'model'}]});
  const [questionCell, answerCell, by, evidence] = judgmentRows(r).find(row => row[0].includes('Q-document-1'));
  assert.ok(questionCell);
  assert.match(by, /REVIEWER DECISION/);
  assert.match(evidence, /<span class="judgment-quote">Reviewer reason: Letter is for a &lt;closed&gt; account\.<\/span>/);
  assert.doesNotMatch(evidence, /Reason: \s*underwriter\s*</i);
  assert.ok(answerCell.startsWith('UNRELATED<div class="judgment-superseded"><span class="judgment-superseded-label">Superseded model answer</span>'), answerCell);
  for (const part of ['PAYOFF · Funder ZED CAP · Amount 9,000.00 · Good through 2026-09-30', '<span class="judgment-text">Model read of the letter.</span>',
    'Terms “Payoff 9,000.00”', 'Date “good through 09/30/2026”', 'Reason: payoff letter'])
    assert.ok(answerCell.includes(part), part);
  assert.doesNotMatch(answerCell, /MODEL JUDGMENT|provenance-model/);
  // A model answer shows neither: no reviewer reason, no superseded block.
  const m = judgmentRows(r).find(row => row[0].includes('Q-debit-1'));
  assert.doesNotMatch(m[1] + m[3], /judgment-superseded|Reviewer reason/);
});

test('prior_model never counts as a model answer', () => {
  const r = report({answers:[overridden, {question_id:'Q-credit-1', tag:'REV_DEPOSIT', reason:'underwriter', answered_by:'reviewer', prior_model:{tag:'STRIP_FUNDING'}}]});
  const p = engineProvenance(r);
  assert.deepEqual(p.rows.filter(x => x.answer).map(x => x.by), ['reviewer', 'reviewer']);
  assert.equal(p.classification(r.audit.transactions.find(t => t.txn_id === 't1')), 'reviewer');
  assert.equal(counts(engineSummary(r, {answers:true, provenance:true})), '<p>2 answers: 2 reviewer · 0 model · 0 source not recorded</p>');
  const html = engineHTML(r), table = html.slice(html.indexOf('id="engine-judgments"'), html.indexOf('</section>', html.indexOf('id="engine-judgments"')));
  assert.equal((table.match(/MODEL JUDGMENT/g) || []).length, 0);
  assert.equal((table.match(/judgment-superseded"/g) || []).length, 2);
});
