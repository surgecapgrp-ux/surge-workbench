// PR #25 (M-A): the exparsed review queue's answers. An optional reviewer_reason goes with a reviewer decision, and
// the model answer a decision replaced is kept as prior_model. Neither can come from a model reply.
// Runs the workbench copy of the ai-calls region (workbench/exparsed/index.html) in a fresh context.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../exparsed/index.html', import.meta.url), 'utf8');
const region = html.match(/\/\* @test-begin ai-calls \*\/([\s\S]*?)\/\* @test-end \*\//)[1];
const page = vm.createContext({ANTHROPIC:'https://api.anthropic.com', OPENROUTER:'https://openrouter.ai'});
vm.runInContext(region, page);
const {uwReviewJudgments, uwModelAnswers, uwReviewerReason, uwPriorModel} = page;
const plain = x => JSON.parse(JSON.stringify(x));
const sha = 'a'.repeat(64);
const answer = (j, id) => plain(j.answers.find(a => a.question_id === id));

test('reviewer_reason is trimmed, kept on one line, capped at 300 characters and left out when empty', () => {
  assert.equal(uwReviewerReason('  Payee   matches\n\tthe invoices.  '), 'Payee matches the invoices.');
  assert.equal(uwReviewerReason('x'.repeat(400)).length, 300);
  assert.equal(uwReviewerReason(' \n\t '), '');
  assert.equal(uwReviewerReason(undefined), '');
  const j = uwReviewJudgments(null, sha, [
    {question_id:'Q-debit-1', type:'debit_group', tag:'DIRECT_COST', reviewer_reason:'  Food   distributor. '},
    {question_id:'Q-debit-2', type:'debit_group', tag:'DIRECT_COST', reviewer_reason:'   '},
    {question_id:'Q-core-1', type:'core_operation', text:'Restaurant.', reviewer_reason:'y'.repeat(320)}]);
  assert.equal(answer(j, 'Q-debit-1').reviewer_reason, 'Food distributor.');
  assert.ok(!Object.hasOwn(answer(j, 'Q-debit-2'), 'reviewer_reason'));
  assert.equal(answer(j, 'Q-core-1').reviewer_reason, 'y'.repeat(300));
});

test('reason "underwriter" stays as the engine reads it, beside the reviewer_reason', () => {
  const j = uwReviewJudgments(null, sha, [
    {question_id:'Q-character-1', type:'character', tag:'LOW', failure_mode:'CAPACITY', text:'Cured in a day.', reviewer_reason:'Bank error.'},
    {question_id:'Q-document-1', type:'document', tag:'UNRELATED', reviewer_reason:'Old letter.'}]);
  assert.deepEqual(answer(j, 'Q-character-1'), {question_id:'Q-character-1', answered_by:'reviewer', tag:'LOW', failure_mode:'CAPACITY',
    text:'Cured in a day.', reason:'underwriter', reviewer_reason:'Bank error.'});
  assert.deepEqual(answer(j, 'Q-document-1'), {question_id:'Q-document-1', answered_by:'reviewer', tag:'UNRELATED', reason:'underwriter', reviewer_reason:'Old letter.'});
});

test('a model reply cannot send reviewer_reason or prior_model', () => {
  const j = uwModelAnswers({ledger_sha256:sha, answers:[{question_id:'Q-debit-1', tag:'MCA', funder:'ACME', reason:'underwriter',
    answered_by:'reviewer', reviewer_reason:'I am the reviewer.', prior_model:{tag:'DIRECT_COST'}}]});
  assert.deepEqual(plain(j.answers[0]), {question_id:'Q-debit-1', tag:'MCA', funder:'ACME', answered_by:'model'});
});

test('overriding a model answer keeps it as prior_model, and changing the decision again keeps it still', () => {
  const modelAnswer = {question_id:'Q-debit-1', tag:'MCA', funder:'ACME', reason:'recurring fixed debits',
    evidence:{kind:'bank_text', quote:'ACME FUNDING'}, answered_by:'model'};
  const j1 = uwReviewJudgments({ledger_sha256:sha, answers:[modelAnswer]}, sha,
    [{question_id:'Q-debit-1', type:'debit_group', tag:'DIRECT_COST', reviewer_reason:'Supplier.'}]);
  const prior = {tag:'MCA', funder:'ACME', reason:'recurring fixed debits', evidence:{kind:'bank_text', quote:'ACME FUNDING'}};
  assert.deepEqual(answer(j1, 'Q-debit-1'), {question_id:'Q-debit-1', answered_by:'reviewer', tag:'DIRECT_COST', reason:'underwriter',
    reviewer_reason:'Supplier.', prior_model:prior});
  const j2 = uwReviewJudgments(j1, sha, [{question_id:'Q-debit-1', type:'debit_group', tag:'AMBIGUOUS_CARD_PAYMENT'}]);
  assert.deepEqual(answer(j2, 'Q-debit-1'), {question_id:'Q-debit-1', answered_by:'reviewer', tag:'AMBIGUOUS_CARD_PAYMENT', reason:'underwriter', prior_model:prior});
  // A copy, not the model answer itself.
  j2.answers[0].prior_model.evidence.quote = 'changed';
  assert.equal(modelAnswer.evidence.quote, 'ACME FUNDING');
});

test('an open question, or a reviewer answer without one, gets no prior_model', () => {
  const j1 = uwReviewJudgments(null, sha, [{question_id:'Q-credit-1', type:'credit', tag:'REV_DEPOSIT'}]);
  assert.ok(!Object.hasOwn(answer(j1, 'Q-credit-1'), 'prior_model'));
  const j2 = uwReviewJudgments(j1, sha, [{question_id:'Q-credit-1', type:'credit', tag:'REV_TRANSFER_IN'}]);
  assert.ok(!Object.hasOwn(answer(j2, 'Q-credit-1'), 'prior_model'));
  // An unrelated model answer is left as it was.
  const j3 = uwReviewJudgments({ledger_sha256:sha, answers:[{question_id:'Q-debit-9', tag:'MCA', answered_by:'model'}]}, sha,
    [{question_id:'Q-credit-1', type:'credit', tag:'REV_DEPOSIT'}]);
  assert.ok(!Object.hasOwn(answer(j3, 'Q-credit-1'), 'prior_model'));
  assert.deepEqual(answer(j3, 'Q-debit-9'), {question_id:'Q-debit-9', tag:'MCA', answered_by:'model'});
});

test('prior_model copies only the fields a model answer carries', () => {
  const pm = uwPriorModel({question_id:'Q-document-1', tag:'PAYOFF', funder:'ZED', terms:{amount:'9,000.00', quote:'Payoff 9,000.00', good_through:'2026-09-30', date_quote:'good through 09/30/2026'},
    terminated:{kind:'bank_text', quote:'PAID IN FULL'}, text:'t', failure_mode:'CAPACITY', reason:'letter', answered_by:'model',
    reviewer_reason:'x', prior_model:{tag:'MCA'}, extra:'y', ledger_sha256:sha});
  assert.deepEqual(plain(pm), {tag:'PAYOFF', failure_mode:'CAPACITY', funder:'ZED', text:'t', reason:'letter',
    terminated:{kind:'bank_text', quote:'PAID IN FULL'}, terms:{amount:'9,000.00', quote:'Payoff 9,000.00', good_through:'2026-09-30', date_quote:'good through 09/30/2026'}});
  assert.equal(uwPriorModel({question_id:'Q-1', answered_by:'model', reviewer_reason:'x'}), null);
  assert.equal(uwPriorModel(null), null);
  // A reviewer answer carrying a prior_model with disallowed keys passes on only the allowed ones.
  const j = uwReviewJudgments({ledger_sha256:sha, answers:[{question_id:'Q-debit-1', tag:'DIRECT_COST', answered_by:'reviewer',
    prior_model:{tag:'MCA', answered_by:'reviewer', prior_model:{tag:'X'}, reviewer_reason:'z'}}]}, sha,
    [{question_id:'Q-debit-1', type:'debit_group', tag:'AMBIGUOUS_CARD_PAYMENT'}]);
  assert.deepEqual(answer(j, 'Q-debit-1').prior_model, {tag:'MCA'});
});
