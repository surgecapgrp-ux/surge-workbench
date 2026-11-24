import {copyFile, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Locator, Page} from '@playwright/test';
import {expect, test} from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import {scanA11y, WCAG_TAGS} from './a11y';
import type {Workbench} from './workbench';

// Workflow 2 fix #2: after a model run, every model answer is listed in the exparsed review queue with its reason and
// quotes, marked MODEL JUDGMENT. The underwriter can replace any of them; only the rows they change become theirs.

function routePyodide(page: Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  return page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!, name), headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
  });
}

const REASON = {credit:'Branch deposit wording in the description.', core:'Card settlements and deposits are the revenue streams.',
  character:'Debits cleared through the window.'};
const CORE_TEXT = 'Retail sales paid by card and branch deposit.';
const CHARACTER_TEXT = 'Debits cleared in the window. One return was cured. Coverage is one month.';

// A synthetic model that never leaves the browser. The first credit it answers needs a quote (STRIP_TRANSFER, quoting the
// first word of the description); the others are REV_DEPOSIT. only(q) limits which questions it answers.
async function routeModel(page: Page, only: (q: any) => boolean = () => true) {
  await page.route('https://api.anthropic.com/**', async route => {
    const cors = {'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*', 'Content-Type':'application/json'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204, headers:cors});
    if (route.request().url().includes('/v1/models'))
      return route.fulfill({headers:cors, body:JSON.stringify({data:[{id:'synthetic-model', max_tokens:8192}], has_more:false})});
    const body = JSON.parse(route.request().postData() || '{}');
    let qs: any = null; try { qs = JSON.parse(body.messages.at(-1).content); } catch {}
    const answers: any[] = [];
    let first = true;
    for (const q of qs?.questions ?? []) {
      if (!only(q)) continue;
      if (q.type === 'credit') {
        if (first) answers.push({question_id:q.question_id, tag:'STRIP_TRANSFER', reason:REASON.credit,
          evidence:{kind:'bank_text', quote:String(q.transactions[0].description).split(' ')[0]}});
        else answers.push({question_id:q.question_id, tag:'REV_DEPOSIT', reason:REASON.credit});
        first = false;
      } else if (q.type === 'core_operation') answers.push({question_id:q.question_id, text:CORE_TEXT, reason:REASON.core});
      else if (q.type === 'character') answers.push({question_id:q.question_id, tag:q.allowed.character[0], failure_mode:q.allowed.failure_mode[0],
        text:CHARACTER_TEXT, reason:REASON.character});
    }
    return route.fulfill({headers:cors, body:JSON.stringify({content:[{type:'text', text:JSON.stringify({ledger_sha256:qs?.ledger_sha256, answers})}], stop_reason:'end_turn'})});
  });
}

async function modelRun(w: Workbench, page: Page, {files, only}: {files?: string[], only?: (q: any) => boolean} = {}) {
  await routePyodide(page);
  // Opening Settings checks the optional Mac OCR helper; answer it here, as nothing listens on 8091 in CI.
  await page.route('http://127.0.0.1:8091/health', route => route.fulfill({json:{status:'healthy', engine:'mac-vision', pdf:true}}));
  await routeModel(page, only);
  const x = w.exparsed;
  await w.loadStatements(files);
  await x.locator('#settingsBtn').click();
  await x.locator('#apiKey').fill('sk-ant-synthetic-test-key-000000000000');
  await expect(x.locator('#model')).toHaveValue('synthetic-model');
  await x.getByRole('dialog', {name:'Settings'}).getByRole('button', {name:'Close'}).click();
  await expect(x.locator('#settingsPanel')).toHaveAttribute('inert', '');
  await x.getByRole('button', {name:'Underwrite', exact:true}).click();
  await x.getByRole('button', {name:'Run underwriting', exact:true}).click();
  await expect(x.locator('#uwDeskReport')).toBeEnabled({timeout:90000});
  await expect(x.locator('#uwStatus')).toHaveText('Underwriting finished.');
}

// The judgments file exparsed holds now, read through its own download.
async function judgments(w: Workbench, page: Page) {
  const tools = w.exparsed.locator('details.uwtools').filter({has:w.exparsed.locator('#uwDlJudg')});
  if (!(await tools.evaluate((d: HTMLDetailsElement) => d.open))) await tools.locator('summary').click();
  const download = page.waitForEvent('download');
  await w.exparsed.locator('#uwDlJudg').click();
  const j = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  return new Map<string, any>(j.answers.map((a: any) => [a.question_id, a]));
}

const rows = (w: Workbench) => w.exparsed.locator('.uwq');
const modelCredits = (w: Workbench) => rows(w).filter({has:w.exparsed.locator('.uwbadge-model')}).filter({hasText:/^Classify/});
const coreRow = (w: Workbench) => rows(w).filter({hasText:'What does the business do?'});
const characterRow = (w: Workbench) => rows(w).filter({hasText:'Character read'});
const idOf = (row: Locator) => row.getByRole('combobox', {name:/^tag for /}).getAttribute('aria-label').then(s => s!.replace('tag for ', ''));
const apply = async (w: Workbench) => {
  await w.exparsed.getByRole('button', {name:'Apply answers'}).click();
  await expect(w.exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
};
const borders = (el: Locator, side = 'Top') => el.evaluate((e, s) => { const c = getComputedStyle(e) as any; return [c[`border${s}Style`], c[`border${s}Width`]]; }, side);

test('every model answer is listed with its reason and quote, marked as a model judgment', async ({workbench, page}) => {
  await modelRun(workbench, page);
  const x = workbench.exparsed;
  const credits = modelCredits(workbench);
  await expect(credits).toHaveCount(4);
  const quoted = credits.filter({has:workbench.exparsed.locator('.uwquote')});
  await expect(quoted).toHaveCount(1);
  const block = quoted.locator('.uwmodel');
  await expect(block.locator('.uwmodelh')).toHaveText('Model answer');
  await expect(block).toContainText('STRIP_TRANSFER');
  await expect(block.locator('.uwquote')).toHaveText(/^\S+$/);
  await expect(block).toContainText(`Reason${REASON.credit}`);
  for (const row of await credits.all()) {
    await expect(row.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
    await expect(row.getByRole('combobox', {name:/^tag for /})).toHaveValue('');
    await expect(row.getByRole('combobox', {name:/^tag for /}).locator('option').first()).toHaveText('Keep model answer');
  }
  await expect(coreRow(workbench).locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
  await expect(coreRow(workbench).locator('.uwmodel')).toContainText(`Answer${CORE_TEXT}`);
  await expect(coreRow(workbench).locator('.uwmodel')).toContainText(`Reason${REASON.core}`);
  await expect(coreRow(workbench).locator('textarea')).toHaveValue('');
  // The character row shows the model's own read, not an empty "Keep current read".
  const ch = characterRow(workbench);
  await expect(ch.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
  await expect(ch.locator('.uwmodel')).toContainText(/Payment behavior.+· ELEVATED/);
  await expect(ch.locator('.uwmodel')).toContainText(`Read${CHARACTER_TEXT}`);
  await expect(ch.locator('.uwmodel')).toContainText(`Reason${REASON.character}`);
  await expect(ch.getByRole('combobox', {name:'character risk'}).locator('option').first()).toHaveText('Keep model answer');
  // PR #12 M3: the failure-mode blank keeps the model's answer too, not "Not assessed".
  await expect(ch.getByRole('combobox', {name:'failure-mode evidence'}).locator('option').first()).toHaveText('Keep model answer');
  await expect(ch.locator('.uwhint').first()).toContainText('Current treatment: the model answer');
  await expect(x.locator('.uwbadge-reviewer')).toHaveCount(0);
  // Order: open questions, then model answers.
  const kinds = await rows(workbench).evaluateAll(els => els.map(e => e.classList.contains('model') ? 'model' : e.classList.contains('applied') ? 'applied' : 'open'));
  expect(kinds.join(' ')).toMatch(/^(open )*(model ?)+$/);
  await expect(x.locator('#uwQueue .uwprogress')).toContainText(/^\d+ open · 6 model · Choose answers, then apply them$/);
});

test('applying an open question leaves every untouched model answer as the model\'s', async ({workbench, page}) => {
  await modelRun(workbench, page);
  const before = await judgments(workbench, page);
  const debit = rows(workbench).filter({hasText:/^Review debits to/}).first();
  const debitId = await idOf(debit);
  await debit.getByRole('combobox', {name:/^tag for /}).selectOption('OTHER');
  await apply(workbench);
  const after = await judgments(workbench, page);
  expect(after.get(debitId)).toMatchObject({tag:'OTHER', answered_by:'reviewer'});
  const model = [...before.values()].filter(a => a.answered_by === 'model');
  expect(model.length).toBe(6);
  for (const a of model) expect(after.get(a.question_id), a.question_id).toEqual(a);
  await expect(workbench.exparsed.locator('.uwbadge-model')).toHaveCount(6);
  await expect(workbench.exparsed.locator('.uwbadge-reviewer')).toHaveCount(1);
  await expect(workbench.exparsed.locator('#uwVerdict')).toContainText('1 underwriter · 6 model (synthetic-model)');
  // Changing the applied answer replaces it; the model answers still stay as they were.
  const applied = rows(workbench).filter({has:workbench.exparsed.locator('.uwbadge-reviewer')});
  await expect(applied.locator('.uwqstate')).toHaveText('Applied');
  await applied.getByRole('combobox', {name:/^tag for /}).selectOption('RENT');
  await apply(workbench);
  const again = await judgments(workbench, page);
  expect(again.get(debitId)).toMatchObject({tag:'RENT', answered_by:'reviewer'});
  for (const a of model) expect(again.get(a.question_id), a.question_id).toEqual(a);
  expect(again.size).toBe(7);
});

test('overriding a credit, the core operation and the character read makes only those rows reviewer decisions', async ({workbench, page}) => {
  await modelRun(workbench, page);
  const x = workbench.exparsed;
  // Credit: adopt the model's quoted answer with "Use model answer"; it is ready to apply, never applied by itself.
  const credit = modelCredits(workbench).filter({has:x.locator('.uwquote')});
  const creditId = await idOf(credit);
  const modelQuote = await credit.locator('.uwquote').innerText();
  await credit.getByRole('button', {name:'Use model answer'}).click();
  await expect(credit.getByRole('combobox', {name:/^tag for /})).toHaveValue('STRIP_TRANSFER');
  await expect(credit.getByRole('textbox', {name:/Words from the transaction description/})).toHaveValue(modelQuote);
  await expect(credit.locator('.uwqstate')).toHaveText('Ready to apply');
  await expect(x.locator('#uwStatus')).toHaveText('Underwriting finished.');
  // Core operation: the underwriter's own sentence.
  await coreRow(workbench).locator('textarea').fill('Restaurant with card and cash sales.');
  // Character: start from the model's read, then change the failure-mode evidence.
  const ch = characterRow(workbench);
  await ch.getByRole('button', {name:'Use model answer'}).click();
  await expect(ch.getByRole('textbox', {name:/Strongest fact/})).toHaveValue(CHARACTER_TEXT);
  await ch.getByRole('combobox', {name:'failure-mode evidence'}).selectOption('INDETERMINATE');
  await apply(workbench);

  const j = await judgments(workbench, page);
  const reviewer = [...j.values()].filter(a => a.answered_by === 'reviewer').map(a => a.question_id).sort();
  const coreId = [...j.values()].find(a => a.question_id.startsWith('Q-core'))!.question_id;
  const charId = [...j.values()].find(a => a.question_id.startsWith('Q-character'))!.question_id;
  expect(reviewer).toEqual([creditId, coreId, charId].sort());
  expect(j.get(creditId)).toMatchObject({tag:'STRIP_TRANSFER', evidence:{kind:'bank_text', quote:modelQuote}, reason:'underwriter'});
  expect(j.get(charId)).toMatchObject({failure_mode:'INDETERMINATE', text:CHARACTER_TEXT, reason:'underwriter'});
  expect([...j.values()].filter(a => a.answered_by === 'model')).toHaveLength(3);
  await expect(x.locator('.uwbadge-reviewer')).toHaveCount(3);
  await expect(x.locator('.uwbadge-model')).toHaveCount(3);
  await expect(x.locator('#uwQueue .uwprogress')).toContainText(/^\d+ open · 3 model · 3 applied · /);
  await expect(x.locator('#uwVerdict')).toContainText('3 underwriter · 3 model (synthetic-model)');

  // The Desk shows the same split, row by row, and Table 8 reads the character answer as the underwriter's.
  const send = x.locator('#uwDeskReport');
  await send.click();
  if (/^Send with/.test(await send.innerText())) await send.click();
  await workbench.importAll();
  const {desk} = workbench;
  await expect(desk.getByRole('heading', {name:'Underwriting report', exact:true})).toBeVisible();
  await expect(desk.locator('#engine-will-pay')).toContainText('(underwriter reading of engine evidence');
  await desk.locator('#engine-judgments > summary').click();
  const deskRow = (id: string) => desk.locator('#engine-judgments tbody tr').filter({hasText:id});
  for (const id of [creditId, coreId, charId]) await expect(deskRow(id).locator('td').nth(2)).toHaveText('REVIEWER DECISION');
  for (const a of [...j.values()].filter(a => a.answered_by === 'model')) await expect(deskRow(a.question_id).locator('td').nth(2)).toHaveText('MODEL JUDGMENT');
  await expect(desk.locator('.engine-summary details').filter({hasText:'Calculation details'})).not.toHaveAttribute('open', '');
  await expect(desk.getByText(/^6 answers: 3 reviewer · 3 model · 0 source not recorded$/)).toBeVisible();
  // PR #12 M-D: the overridden core operation line is the reviewer's, in the Desk and the export.
  await expect(desk.locator('.report-section').filter({has:desk.locator('#engine-table-2')}).locator('p').filter({hasText:/^Core operation/}).locator('.badge')).toHaveText('REVIEWER DECISION');
  const file = test.info().outputPath('export.html');
  await copyFile((await (await workbench.download(desk.getByRole('button', {name:'Export HTML report'}))).path())!, file);
  expect(await readFile(file, 'utf8')).toMatch(/<p><strong>Core operation<\/strong> <span class="badge provenance provenance-reviewer">REVIEWER DECISION<\/span> /);
});

test('"Use for similar credits" never replaces a credit the model answered', async ({workbench, page}, testInfo) => {
  const csv = testInfo.outputPath('shared-branch.csv');
  await writeFile(csv, [
    'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
    'CREDIT,01/05/2026,"Deposit Shared Branch 202",750.00,DEPOSIT,2750.00,',
    'CREDIT,01/05/2026,"Deposit Shared Branch 101",750.00,DEPOSIT,2000.00,',
    'DEBIT,01/02/2026,"POS PURCHASE STARBUCKS",-25.00,DEBIT_CARD,1250.00,',
    '',
  ].join('\n'));
  // The model answers only the 202 credit and the core operation. A character answer would go stale once the open credit is
  // classified (the engine then asks the character question again), which is not what this test is about.
  await modelRun(workbench, page, {files:[csv], only:q => q.type === 'core_operation' || String(q.transactions?.[0]?.description).includes('202')});
  // PR #12 M3: the model left the character read open, so its failure-mode blank still reads "Not assessed".
  await expect(characterRow(workbench).locator('.uwbadge-model')).toHaveCount(0);
  await expect(characterRow(workbench).getByRole('combobox', {name:'failure-mode evidence'}).locator('option').first()).toHaveText('Not assessed');
  const credit = (text: string) => rows(workbench).filter({hasText:/^Classify/}).filter({hasText:text});
  const answered = credit('Branch 202'), open = credit('Branch 101');
  await expect(answered.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
  await expect(open.locator('.uwbadge')).toHaveCount(0);
  const answeredId = await idOf(answered);
  const before = (await judgments(workbench, page)).get(answeredId);
  await open.getByRole('combobox', {name:/^tag for /}).selectOption('REV_DEPOSIT');
  await expect(open.locator('.uwsim')).toBeHidden();
  await expect(answered.getByRole('combobox', {name:/^tag for /})).toHaveValue('');
  await apply(workbench);
  expect((await judgments(workbench, page)).get(answeredId)).toEqual(before);
});

// PR #14 M1: classifying an open credit changes the payment evidence, so the engine asks the character question again under a
// new id and rejects the earlier character answer as stale. Apply sets that answer aside, re-runs the engine once in the page
// (no model call) and shows a notice on the new, open character row. Nothing is pre-filled from the set-aside answer.
async function sharedBranchCsv(outputPath: (name: string) => string) {
  const csv = outputPath('shared-branch.csv');
  await writeFile(csv, [
    'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
    'CREDIT,01/05/2026,"Deposit Shared Branch 202",750.00,DEPOSIT,2750.00,',
    'CREDIT,01/05/2026,"Deposit Shared Branch 101",750.00,DEPOSIT,2000.00,',
    'DEBIT,01/02/2026,"POS PURCHASE STARBUCKS",-25.00,DEBIT_CARD,1250.00,',
    '',
  ].join('\n'));
  return csv;
}
const SET_ASIDE_STATUS = 'Underwriter answers applied. The character read was set aside because the payment evidence changed.';
const creditRow = (w: Workbench, text: string) => rows(w).filter({hasText:/^Classify/}).filter({hasText:text});
const characterIds = (j: Map<string, any>) => [...j.keys()].filter(id => id.startsWith('Q-character-'));
const queueOrder = (w: Workbench) => rows(w).evaluateAll(els => els.map(e => {
  const id = (e as HTMLElement).dataset.questionId || '';
  return id.startsWith('Q-character-') ? 'character' : id;
}));
// The reviewer's own read on the character row: the first allowed label, the first failure mode, and a short text.
async function answerCharacter(row: Locator) {
  const risk = row.getByRole('combobox', {name:'character risk'});
  await risk.selectOption(await risk.locator('option').nth(2).getAttribute('value') as string);
  const mode = row.getByRole('combobox', {name:'failure-mode evidence'});
  await mode.selectOption(await mode.locator('option').nth(1).getAttribute('value') as string);
  await row.getByRole('textbox', {name:/Strongest fact/}).fill(CHARACTER_TEXT);
}
async function expectBlank(row: Locator) {
  await expect(row.getByRole('combobox', {name:'character risk'})).toHaveValue('');
  await expect(row.getByRole('combobox', {name:'failure-mode evidence'})).toHaveValue('');
  await expect(row.getByRole('textbox', {name:/Strongest fact/})).toHaveValue('');
}
// The model answers the core operation, the 202 credit and (when asked) the character read; credit 101 is left open.
async function setAsideRun(w: Workbench, page: Page, outputPath: (name: string) => string, modelCharacter: boolean) {
  const csv = await sharedBranchCsv(outputPath);
  await modelRun(w, page, {files:[csv], only:q => q.type === 'core_operation' || (modelCharacter && q.type === 'character')
    || String(q.transactions?.[0]?.description).includes('202')});
}

test('M1: a model character read on older evidence is set aside, with no model call, and the reviewer answers afresh', async ({workbench, page}, testInfo) => {
  await setAsideRun(workbench, page, p => testInfo.outputPath(p), true);
  const x = workbench.exparsed, ch = characterRow(workbench);
  await expect(ch.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
  const before = await judgments(workbench, page);
  expect(characterIds(before)).toHaveLength(1);
  const open = creditRow(workbench, 'Branch 101'), openId = await idOf(open);
  const order = await queueOrder(workbench);
  let modelCalls = 0;
  page.on('request', r => { if (new URL(r.url()).hostname === 'api.anthropic.com') modelCalls++; });
  await open.getByRole('combobox', {name:/^tag for /}).selectOption('REV_DEPOSIT');
  await x.getByRole('button', {name:'Apply answers'}).click();
  await expect(x.locator('#uwStatus')).toHaveText(SET_ASIDE_STATUS);
  await expect(x.locator('#uwQueue .uwqnote')).toBeHidden();
  // The character row is open again, under its new id, with a notice that names the set-aside answer and its labels.
  await expect(ch.locator('.uwbadge')).toHaveCount(0);
  const notice = ch.locator('.uwaside');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('MODEL JUDGMENT');
  await expect(notice).toContainText(/ELEVATED/);
  await expect(notice).toContainText('run underwriting again');
  await expect(ch.getByRole('combobox', {name:'character risk'})).toHaveAccessibleDescription(/MODEL JUDGMENT/);
  await expectBlank(ch);
  const after = await judgments(workbench, page);
  expect(characterIds(after)).toEqual([]);
  expect(after.get(openId)).toMatchObject({tag:'REV_DEPOSIT', answered_by:'reviewer'});
  const model = [...before.values()].filter(a => a.answered_by === 'model' && !a.question_id.startsWith('Q-character-'));
  expect(model.length).toBe(2);
  for (const a of model) expect(after.get(a.question_id), a.question_id).toEqual(a);
  expect(after.size).toBe(3);
  expect(await queueOrder(workbench)).toEqual(order);
  expect(modelCalls).toBe(0);

  // The reviewer's own read on the new evidence clears the notice and is the reviewer's decision.
  await answerCharacter(ch);
  await apply(workbench);
  await expect(ch.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
  await expect(ch.locator('.uwaside')).toHaveCount(0);
  const last = await judgments(workbench, page);
  const [charId] = characterIds(last);
  expect(charId).not.toBe(characterIds(before)[0]);
  expect(last.get(charId)).toMatchObject({answered_by:'reviewer', reason:'underwriter', text:CHARACTER_TEXT});
  expect(modelCalls).toBe(0);
});

test('M1: a reviewer character read given in the same Apply as a credit is set aside and not pre-filled', async ({workbench, page}, testInfo) => {
  await setAsideRun(workbench, page, p => testInfo.outputPath(p), false);
  const x = workbench.exparsed, ch = characterRow(workbench);
  await expect(ch.locator('.uwbadge')).toHaveCount(0);
  await answerCharacter(ch);
  await creditRow(workbench, 'Branch 101').getByRole('combobox', {name:/^tag for /}).selectOption('REV_DEPOSIT');
  await x.getByRole('button', {name:'Apply answers'}).click();
  await expect(x.locator('#uwStatus')).toHaveText(SET_ASIDE_STATUS);
  await expect(ch.locator('.uwbadge')).toHaveCount(0);
  await expect(ch.locator('.uwaside')).toContainText('REVIEWER DECISION');
  await expect(ch.getByRole('combobox', {name:'character risk'})).toHaveAccessibleDescription(/REVIEWER DECISION/);
  await expectBlank(ch);
  expect(characterIds(await judgments(workbench, page))).toEqual([]);
  // Another answer applied without a character read keeps the notice and still writes no character answer.
  await coreRow(workbench).locator('textarea').fill('Restaurant with card and cash sales.');
  await apply(workbench);
  await expect(ch.locator('.uwaside')).toContainText('REVIEWER DECISION');
  expect(characterIds(await judgments(workbench, page))).toEqual([]);
  await answerCharacter(ch);
  await apply(workbench);
  await expect(ch.locator('.uwaside')).toHaveCount(0);
  await expect(ch.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
  const ids = characterIds(await judgments(workbench, page));
  expect(ids).toHaveLength(1);
});

// PR #14 M5: Apply keeps every row where it was, so an applied answer can be checked in place; focus lands on the progress line.
test('M5: rows keep their order after Apply and focus moves to the progress line', async ({workbench, page}) => {
  await modelRun(workbench, page);
  const x = workbench.exparsed;
  const order = await queueOrder(workbench);
  expect(order.every(Boolean)).toBe(true);
  const debit = rows(workbench).filter({hasText:/^Review debits to/}).first(), debitId = await idOf(debit);
  const credit = modelCredits(workbench).filter({hasNot:x.locator('.uwquote')}).first(), creditId = await idOf(credit);
  await debit.getByRole('combobox', {name:/^tag for /}).selectOption('OTHER');
  await credit.getByRole('combobox', {name:/^tag for /}).selectOption('REV_DEPOSIT');
  await apply(workbench);
  expect(await queueOrder(workbench)).toEqual(order);
  for (const id of [debitId, creditId]) {
    const row = x.locator(`.uwq[data-question-id="${id}"]`);
    await expect(row.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
    await expect(row.locator('.uwqstate')).toHaveText('Applied');
  }
  await expect(x.locator('#uwProgress')).toBeFocused();
  await expect(x.locator('#uwProgress')).toHaveAttribute('tabindex', '-1');
  // A second Apply keeps the same order.
  await x.locator(`.uwq[data-question-id="${debitId}"]`).getByRole('combobox', {name:/^tag for /}).selectOption('RENT');
  await apply(workbench);
  expect(await queueOrder(workbench)).toEqual(order);
  await expect(x.locator('#uwProgress')).toBeFocused();
});

test.describe('set-aside notice accessibility', () => {
  test.use({expectedErrors:[/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});
for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the set-aside notice passes axe, is rem-sized and flat, and is CanvasText in forced colours`, async ({workbench, page}, testInfo) => {
    await page.setViewportSize({width, height});
    await setAsideRun(workbench, page, p => testInfo.outputPath(p), true);
    const x = workbench.exparsed;
    await creditRow(workbench, 'Branch 101').getByRole('combobox', {name:/^tag for /}).selectOption('REV_DEPOSIT');
    await x.getByRole('button', {name:'Apply answers'}).click();
    await expect(x.locator('#uwStatus')).toHaveText(SET_ASIDE_STATUS);
    const notice = characterRow(workbench).locator('.uwaside');
    await notice.scrollIntoViewIfNeeded();
    await expect(notice).toBeVisible();
    expect(await notice.evaluate(e => { const c = getComputedStyle(e); return [c.fontSize, c.color, c.boxShadow, c.backgroundColor]; }))
      .toEqual(['13px', 'rgb(143, 82, 0)', 'none', 'rgba(0, 0, 0, 0)']);
    expect(await notice.evaluate(e => [...document.styleSheets].filter(sh => !sh.href).flatMap(sh => [...sh.cssRules])
      .flatMap(r => 'cssRules' in r && !('selectorText' in r) ? [...(r as CSSGroupingRule).cssRules] : [r])
      .filter(r => 'selectorText' in r && /\.uwaside/.test((r as CSSStyleRule).selectorText) && /px$/.test((r as CSSStyleRule).style.fontSize)).length)).toBe(0);
    await characterRow(workbench).screenshot({path:testInfo.outputPath(`set-aside-${width}.png`)});
    expect(await scanA11y(page)).toEqual([]);
    await page.emulateMedia({forcedColors:'active'});
    const canvasText = await x.locator('body').evaluate(() => { const d = document.createElement('div'); d.style.color = 'CanvasText'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    expect(await notice.evaluate(e => getComputedStyle(e).color)).toBe(canvasText);
    const {violations} = await new AxeBuilder({page}).include('#pane-exparsed').withTags(WCAG_TAGS).analyze();
    expect(violations.map(v => v.id)).toEqual([]);
    await page.emulateMedia({forcedColors:'none'});
  });
}
});

test.describe('accessibility', () => {
  // axe reads cross-origin stylesheets with a request; exparsed's policy refuses that read (as in a11y.spec.ts).
  test.use({expectedErrors:[/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});
for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the queue with model answers passes axe; forced colours keep dashed and solid rules`, async ({workbench, page}) => {
    await page.setViewportSize({width, height});
    await modelRun(workbench, page);
    const debit = rows(workbench).filter({hasText:/^Review debits to/}).first();
    await debit.getByRole('combobox', {name:/^tag for /}).selectOption('OTHER');
    await apply(workbench);
    await expect(workbench.exparsed.locator('.uwbadge-reviewer')).toHaveCount(1);
    expect(await scanA11y(page)).toEqual([]);
    for (const [name, row] of [['model', characterRow(workbench)], ['credit', modelCredits(workbench).first()], ['reviewer', rows(workbench).filter({has:workbench.exparsed.locator('.uwbadge-reviewer')})]] as const) {
      await row.scrollIntoViewIfNeeded();
      await row.screenshot({path:test.info().outputPath(`row-${name}-${width}.png`)});
    }
    const model = workbench.exparsed.locator('.uwbadge-model').first(), reviewer = workbench.exparsed.locator('.uwbadge-reviewer').first();
    expect(await borders(model)).toEqual(['dashed', '1px']);
    expect(await borders(reviewer)).toEqual(['solid', '1px']);
    await page.emulateMedia({forcedColors:'active'});
    expect(await borders(model)).toEqual(['dashed', '1px']);
    expect(await borders(reviewer)).toEqual(['solid', '2px']);
    expect(await borders(workbench.exparsed.locator('.uwmodel').first(), 'Left')).toEqual(['dashed', '1px']);
    await page.emulateMedia({forcedColors:'none'});
  });
}
});

// PR #13 polish: the panel is a named region with its own heading, sized in rem, flat, with the shared focus treatment and
// no Current teal; the character read shows once; Apply says why it is disabled; a ready row's state is a neutral badge
// (Mark in forced colours); at 375px nothing overflows.
test.describe('polish', () => {
  test.use({expectedErrors:[/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});
for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the underwriting panel is headed, rem-sized, flat and fits`, async ({workbench, page}) => {
    await page.setViewportSize({width, height});
    await modelRun(workbench, page);
    const x = workbench.exparsed, panel = x.locator('#uwPanel');
    // P6: the panel is a region named by its h2; the verdict heading sits under it.
    const region = x.getByRole('region', {name:'Underwriting', exact:true});
    await expect(region.getByRole('heading', {level:2, name:'Underwriting', exact:true})).toBeVisible();
    await expect(region.locator('#uwVerdict').getByRole('heading', {level:3})).toBeVisible();
    // P1: computed sizes are unchanged and no panel rule declares a px font size.
    const type = await panel.evaluate(root => ({
      sizes: [...new Set([root, ...root.querySelectorAll('*')].filter(e => (e as HTMLElement).getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())).map(e => getComputedStyle(e).fontSize))].sort(),
      token: getComputedStyle(root).getPropertyValue('--text-sm').trim(),
      pxRules: [...document.styleSheets].filter(sh => !sh.href).flatMap(sh => [...sh.cssRules]).flatMap(r => 'cssRules' in r && !('selectorText' in r) ? [...(r as CSSGroupingRule).cssRules] : [r])
        .filter(r => 'selectorText' in r && /\.uw/.test((r as CSSStyleRule).selectorText) && /px$/.test((r as CSSStyleRule).style.fontSize)).map(r => (r as CSSStyleRule).selectorText),
    }));
    expect(type.token).toBe('.8125rem');
    expect(type.pxRules).toEqual([]);
    for (const size of type.sizes) expect(['12px', '13px', '14px', '16px', '24px']).toContain(size);
    // P2: nothing in the panel carries a shadow at rest.
    expect(await panel.evaluate(root => [...root.querySelectorAll('*')].filter(e => (e as HTMLElement).getClientRects().length && getComputedStyle(e).boxShadow !== 'none').map(e => e.className))).toEqual([]);
    // P3: the model's character read appears once, in the Model answer block, with no "now:" line.
    const ch = characterRow(workbench);
    await expect(ch.locator('.uwql')).toHaveCount(0);
    expect((await ch.innerText()).split(CHARACTER_TEXT).length - 1).toBe(1);
    // P4: the disabled Apply button is described by the caption that says why.
    const applyBtn = x.getByRole('button', {name:'Apply answers'});
    await expect(applyBtn).toBeDisabled();
    await expect(applyBtn).toHaveAttribute('aria-describedby', 'uwProgress');
    await expect(applyBtn).toHaveAccessibleDescription(/Choose answers, then apply them$/);
    // P5: a ready row's state is a neutral badge, not a tint alone; no dashed edge, no teal.
    await coreRow(workbench).locator('textarea').fill('Restaurant with card and cash sales.');
    await expect(applyBtn).toBeEnabled();
    await expect(applyBtn).toHaveAccessibleDescription(/1 ready to apply$/);
    const state = coreRow(workbench).locator('.uwqstate');
    await expect(state).toHaveText('Ready to apply');
    const look = (el: typeof state) => el.evaluate(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.color, c.borderTopStyle, c.borderRadius]; });
    expect(await look(state)).toEqual(['rgb(238, 242, 243)', 'rgb(82, 101, 107)', 'none', '4px']);
    expect(await coreRow(workbench).evaluate(e => [getComputedStyle(e).borderLeftStyle, getComputedStyle(e).borderLeftColor])).not.toContainEqual('dashed');
    // P2: keyboard focus shows the 2px Harbor outline and a white halo, with no Current teal border, on plain and primary buttons.
    for (const btn of [ch.getByRole('button', {name:'Use model answer'}), applyBtn]) {
      await btn.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
      await expect(btn).toBeFocused();
      // button.act animates box-shadow, so wait for the halo to settle.
      await expect.poll(() => btn.evaluate(e => { const c = getComputedStyle(e); return [e.matches(':focus-visible'), c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderTopColor === 'rgb(0, 138, 121)']; }))
        .toEqual([true, 'solid', '2px', 'rgb(16, 46, 56)', 'rgb(255, 255, 255) 0px 0px 0px 2px', false]);
    }
    // M5: nothing overflows sideways, in the panel, the frame or the page.
    expect(await panel.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    expect(await x.locator('body').evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const amount = panel.locator('.uwev .amount').first();
    expect(await amount.evaluate(e => [getComputedStyle(e).textAlign, getComputedStyle(e).whiteSpace])).toEqual(['right', 'nowrap']);
    await panel.screenshot({path:test.info().outputPath(`panel-${width}.png`)});
    expect(await scanA11y(page)).toEqual([]);
    // P5 in forced colours: the ready badge takes the system Mark colours.
    await page.emulateMedia({forcedColors:'active'});
    const [mark, markText] = await x.locator('body').evaluate(() => ['Mark', 'MarkText'].map(n => { const d = document.createElement('div'); d.style.color = n; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }));
    expect((await look(state)).slice(0, 2)).toEqual([mark, markText]);
    // Scan the exparsed frame only: axe-core does not model forced colours and reports the shell bar's author colours,
    // which forced colours replace (critique Workflow 3, M4: an emulation artefact, not a defect).
    const {violations} = await new AxeBuilder({page}).include('#pane-exparsed').withTags(WCAG_TAGS).analyze();
    expect(violations.map(v => v.id)).toEqual([]);
    await page.emulateMedia({forcedColors:'none'});
  });
}
});

test.describe('on a touch screen', () => {
  test.use({hasTouch:true, isMobile:true, viewport:{width:390, height:844}});
  test('the queue fields are at least 16px', async ({workbench, page}) => {
    await modelRun(workbench, page);
    const x = workbench.exparsed;
    expect(await x.locator('body').evaluate(() => matchMedia('(pointer:coarse)').matches)).toBe(true);
    const sizes = await x.locator('#uwQueue').locator('select, input, textarea').evaluateAll(els => els.map(e => parseFloat(getComputedStyle(e).fontSize)));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
  });
});

// PR #15 4b: "Ready to apply" shows only for a row Apply would write. Text or failure-mode evidence without a rating,
// a model answer copied and then set back to "Keep model answer", and blank core-operation text are not ready.
test('4b: a character read without a rating, or a model answer kept, is not ready to apply', async ({workbench, page}) => {
  await modelRun(workbench, page);
  const x = workbench.exparsed, before = await judgments(workbench, page);
  const ch = characterRow(workbench), applyBtn = x.getByRole('button', {name:'Apply answers'}), state = ch.locator('.uwqstate');
  const risk = ch.getByRole('combobox', {name:'character risk'}), mode = ch.getByRole('combobox', {name:'failure-mode evidence'});
  const read = ch.getByRole('textbox', {name:/^Strongest fact/});
  const notReady = async (row: Locator) => {
    await expect(row).not.toHaveClass(/\bready\b/);
    await expect(row.locator('.uwqstate')).not.toHaveText('Ready to apply');
    await expect(applyBtn).toBeDisabled();
    await expect(x.locator('#uwProgress')).not.toContainText('ready to apply');
  };

  // 4b-4. Text only, then failure-mode evidence only: not ready, and the typed draft stays.
  await read.fill('Debits cleared, one return.');
  await notReady(ch);
  await expect(read).toHaveValue('Debits cleared, one return.');
  await read.fill('');
  await mode.selectOption({index:1});
  await notReady(ch);
  await expect(mode).not.toHaveValue('');
  await mode.selectOption('');

  // 4b-5. "Use model answer" is ready; setting the rating back to "Keep model answer" writes nothing, so it is not.
  await ch.getByRole('button', {name:'Use model answer'}).click();
  await expect(state).toHaveText('Ready to apply');
  await expect(applyBtn).toBeEnabled();
  await risk.selectOption('');
  await expect(risk.locator('option:checked')).toHaveText('Keep model answer');
  await notReady(ch);
  await expect(ch.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
  await expect(read).toHaveValue(CHARACTER_TEXT);

  // Whitespace in the core-operation answer is not an answer.
  await mode.selectOption(''); await read.fill('');
  const core = coreRow(workbench);
  await core.locator('textarea').fill('   ');
  await notReady(core);
  await expect(core.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
  expect([...(await judgments(workbench, page)).entries()]).toEqual([...before.entries()]);
});

// PR #15 4b-7: "Unsure: let the engine decide" is a reviewer answer; it needs no failure mode or read.
test('4b: "Unsure" on a model character read is ready and applies as the reviewer\'s', async ({workbench, page}) => {
  await modelRun(workbench, page);
  const x = workbench.exparsed, ch = characterRow(workbench);
  const id = await ch.getAttribute('data-question-id');
  const risk = ch.getByRole('combobox', {name:'character risk'}), mode = ch.getByRole('combobox', {name:'failure-mode evidence'});
  const read = ch.getByRole('textbox', {name:/^Strongest fact/});
  await risk.selectOption('unsure');
  await expect(risk.locator('option:checked')).toHaveText('Unsure: let the engine decide');
  await expect(ch.locator('.uwqstate')).toHaveText('Ready to apply');
  await expect(x.getByRole('button', {name:'Apply answers'})).toBeEnabled();
  expect(await mode.evaluate((s: HTMLSelectElement) => s.required)).toBe(false);
  expect(await read.evaluate((t: HTMLTextAreaElement) => t.required)).toBe(false);
  await apply(workbench);
  expect((await judgments(workbench, page)).get(id!)).toMatchObject({answered_by:'reviewer', tag:'unsure', failure_mode:'', reason:'underwriter'});
  await expect(characterRow(workbench).locator('.uwbadge')).toHaveText('REVIEWER DECISION');
  await expect(x.locator('.uwq.rejected')).toHaveCount(0);
});
