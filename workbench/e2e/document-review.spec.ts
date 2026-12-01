import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import {textPdf, type Run} from './mac-ocr-stub';
import {sample, type Workbench} from './workbench';

// PR #23: the engine's document questions (funding contracts, payoff letters, processor statements) are listed in the
// exparsed review queue. A reviewer reads the document there and enters or replaces CONTRACT, PAYOFF, HOLDBACK or
// UNRELATED terms, written with answered_by 'reviewer' in the shape uw.py read_document_answer checks.
// The two documents are synthetic one-page text PDFs; the statement is exparsed's own synthetic CSV.

const CONTRACT = ['REVENUE PURCHASE AGREEMENT', 'Purchase and Sale of Future Receivables', 'Funder: Bluefin Capital',
  'Daily payment amount: 310.00', 'Payoff amount 9,800.00 good through January 30, 2026'];
const PROCESSOR = ['MERCHANT STATEMENT', 'Merchant ID: 000000', 'Statement month: January 2026',
  'Holdback withheld for Northwind Advance: 125.00 weekly'];
const CONTRACT_PDF = 'synthetic-contract.pdf', PROCESSOR_PDF = 'synthetic-processor.pdf';
const PAY_QUOTE = 'Daily payment amount: 310.00', PAYOFF_QUOTE = 'Payoff amount 9,800.00', DATE_QUOTE = 'good through January 30, 2026';
const HOLD_QUOTE = 'Northwind Advance: 125.00 weekly';
const REASON = {payoff:'The letter states the payoff balance and its date.', holdback:'The statement shows a weekly holdback.',
  character:'Debits cleared through the window.'};

test.use({expectedErrors:[/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});

const at = (lines: string[]): Run[] => lines.map((t, i) => [t, 72, 720 - i * 16]);

function routePyodide(page: Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  return page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!, name), headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
  });
}

// Nothing listens on 8091 in CI, and the live helper is never contacted: its health check is answered here and any
// other request to it is recorded, so each test can assert there was none.
async function stubOcr(page: Page) {
  const calls: string[] = [];
  await page.route('http://127.0.0.1:8091/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/health') return route.fulfill({json:{status:'healthy', engine:'mac-vision', pdf:true}});
    calls.push(url.pathname);
    return route.fulfill({json:{}});
  });
  return calls;
}

// A synthetic model: PAYOFF with a date on the contract, HOLDBACK on the processor statement (claiming to be the
// reviewer, which exparsed strips), and a character read so the second round completes.
async function routeModel(page: Page) {
  await page.route('https://api.anthropic.com/**', async route => {
    const cors = {'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*', 'Content-Type':'application/json'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204, headers:cors});
    if (route.request().url().includes('/v1/models'))
      return route.fulfill({headers:cors, body:JSON.stringify({data:[{id:'synthetic-model', max_tokens:8192}], has_more:false})});
    const body = JSON.parse(route.request().postData() || '{}');
    let qs: any = null; try { qs = JSON.parse(body.messages.at(-1).content); } catch {}
    const answers: any[] = [];
    for (const q of qs?.questions ?? []) {
      if (q.type === 'document' && q.kind === 'funding_contract')
        answers.push({question_id:q.question_id, tag:'PAYOFF', funder:'Bluefin Capital',
          terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}, reason:REASON.payoff});
      else if (q.type === 'document')
        answers.push({question_id:q.question_id, answered_by:'reviewer', tag:'HOLDBACK', funder:'Northwind Advance',
          terms:{amount:'125.00', frequency:'weekly', quote:HOLD_QUOTE}, reason:REASON.holdback});
      else if (q.type === 'character')
        answers.push({question_id:q.question_id, tag:q.allowed.character[0], failure_mode:q.allowed.failure_mode[0],
          text:'Debits cleared in the window. Coverage is one month.', reason:REASON.character});
    }
    return route.fulfill({headers:cors, body:JSON.stringify({content:[{type:'text', text:JSON.stringify({ledger_sha256:qs?.ledger_sha256, answers})}], stop_reason:'end_turn'})});
  });
}

// One synthetic statement and the two documents, run through the engine (with the synthetic model when asked).
async function runWithDocuments(w: Workbench, page: Page, testInfo: TestInfo, {model = false} = {}) {
  await routePyodide(page);
  if (model) await routeModel(page);
  const x = w.exparsed;
  const contract = testInfo.outputPath(CONTRACT_PDF), processor = testInfo.outputPath(PROCESSOR_PDF);
  await writeFile(contract, textPdf(at(CONTRACT)));
  await writeFile(processor, textPdf(at(PROCESSOR)));
  await x.locator('#file').setInputFiles([sample('chase-export.csv'), contract, processor]);
  await expect(x.getByText(/reconciled · \d+ rows?/)).toHaveCount(1, {timeout:30000});
  await expect(x.getByText('not a bank statement · funding contract', {exact:true})).toHaveCount(1);
  await expect(x.getByText('not a bank statement · merchant processing statement', {exact:true})).toHaveCount(1);
  if (model) {
    await x.locator('#settingsBtn').click();
    await x.locator('#apiKey').fill('sk-ant-synthetic-test-key-000000000000');
    await expect(x.locator('#model')).toHaveValue('synthetic-model');
    await x.getByRole('dialog', {name:'Settings'}).getByRole('button', {name:'Close'}).click();
    await expect(x.locator('#settingsPanel')).toHaveAttribute('inert', '');
  }
  await x.getByRole('button', {name:'Underwrite', exact:true}).click();
  await x.getByRole('button', {name:'Run underwriting', exact:true}).click();
  await expect(x.locator('#uwDeskReport')).toBeEnabled({timeout:90000});
  if (model) await expect(x.locator('#uwStatus')).toHaveText('Underwriting finished.');
}

// The judgments file exparsed holds now, read through its own download.
async function judgments(w: Workbench, page: Page) {
  const tools = w.exparsed.locator('details.uwtools').filter({has:w.exparsed.locator('#uwDlJudg')});
  if (!(await tools.evaluate((d: HTMLDetailsElement) => d.open))) await tools.locator('summary').click();
  const download = page.waitForEvent('download');
  await w.exparsed.locator('#uwDlJudg').click();
  const j = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  return j.answers as any[];
}

const rows = (w: Workbench) => w.exparsed.locator('.uwq');
const contractRow = (w: Workbench) => rows(w).filter({hasText:'Read the funding contract'});
const processorRow = (w: Workbench) => rows(w).filter({hasText:'Read the merchant processing statement'});
const docText = (row: Locator) => row.locator('details.uwwhy').filter({hasNotText:'Why the engine asks'});
const tagOf = (row: Locator) => row.getByRole('combobox', {name:/^tag for Q-document-/});
const funder = (row: Locator) => row.getByRole('textbox', {name:/^Funder name/});
const amount = (row: Locator) => row.getByRole('textbox', {name:/^Amount/});
const freq = (row: Locator) => row.getByRole('combobox', {name:/^Frequency/});
const through = (row: Locator) => row.getByRole('textbox', {name:/^Good through/});
const quote = (row: Locator) => row.getByRole('textbox', {name:/^Words from the document that print the amount/});
const dateQuote = (row: Locator) => row.getByRole('textbox', {name:/^Words from the document that print the date/});
const idOf = (row: Locator) => tagOf(row).getAttribute('aria-label').then(s => s!.replace('tag for ', ''));
const applied = async (w: Workbench) => {
  await w.exparsed.getByRole('button', {name:'Apply answers'}).click();
  await expect(w.exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
};
async function fillTerms(row: Locator, tag: string, t: {funder?: string, amount?: string, frequency?: string, through?: string, quote?: string, date?: string}) {
  await tagOf(row).selectOption(tag);
  if (t.funder !== undefined) await funder(row).fill(t.funder);
  if (t.amount !== undefined) await amount(row).fill(t.amount);
  if (t.frequency !== undefined) await freq(row).selectOption(t.frequency);
  if (t.through !== undefined) await through(row).fill(t.through);
  if (t.quote !== undefined) await quote(row).fill(t.quote);
  if (t.date !== undefined) await dateQuote(row).fill(t.date);
}

test('document questions show their file and text, and reviewer terms apply as the reviewer\'s', async ({workbench, page}, testInfo) => {
  const ocr = await stubOcr(page);
  await runWithDocuments(workbench, page, testInfo);
  const c = contractRow(workbench), p = processorRow(workbench);
  await expect(c).toHaveCount(1);
  await expect(p).toHaveCount(1);
  await expect(c.locator('.uwql').first()).toHaveText(`${CONTRACT_PDF} · Funding contract`);
  await expect(p.locator('.uwql').first()).toHaveText(`${PROCESSOR_PDF} · Merchant processing statement`);
  // The excerpt: collapsed, then the text the engine read, and a button that opens the file.
  const text = docText(c);
  await text.locator('summary').click();
  await expect(text.locator('.uwql')).toContainText(PAY_QUOTE);
  await expect(text.getByRole('button', {name:`Open ${CONTRACT_PDF}`})).toBeVisible();
  // Open: no answer yet, the engine default named, every term field hidden.
  await expect(c.locator('.uwhint').first()).toHaveText('Current treatment: No funder terms (UNRELATED).');
  for (const field of [funder, amount, freq, through, quote, dateQuote]) await expect(field(c)).toBeHidden();
  // A processor statement allows HOLDBACK and UNRELATED only.
  expect(await tagOf(p).locator('option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value))).toEqual(['', 'unsure', 'HOLDBACK', 'UNRELATED']);

  await tagOf(c).selectOption('CONTRACT');
  for (const field of [funder, amount, freq, quote]) {
    await expect(field(c)).toBeVisible();
    expect(await field(c).evaluate(e => (e as HTMLInputElement).required)).toBe(true);
  }
  await expect(through(c)).toBeHidden();
  await expect(dateQuote(c)).toBeHidden();
  await expect(amount(c)).toHaveAccessibleDescription('The payment per period, as printed.');
  await fillTerms(c, 'CONTRACT', {funder:'Bluefin Capital', amount:'310.00', frequency:'daily', quote:PAY_QUOTE});
  // Pasted values keep their spaces in the field; Apply trims them.
  await fillTerms(p, 'HOLDBACK', {funder:'Northwind Advance', amount:' 125.00 ', frequency:'weekly', quote:HOLD_QUOTE});
  await applied(workbench);

  const answers = new Map((await judgments(workbench, page)).map(a => [a.question_id, a]));
  expect(JSON.stringify(answers.get(await idOf(c)))).toBe(JSON.stringify({question_id:await idOf(c), answered_by:'reviewer', tag:'CONTRACT',
    funder:'Bluefin Capital', terms:{amount:'310.00', quote:PAY_QUOTE, frequency:'daily'}, reason:'underwriter'}));
  expect(answers.get(await idOf(p))).toEqual({question_id:await idOf(p), answered_by:'reviewer', tag:'HOLDBACK',
    funder:'Northwind Advance', terms:{amount:'125.00', quote:HOLD_QUOTE, frequency:'weekly'}, reason:'underwriter'});
  // The engine took the holdback as an off-bank position in Table 4.
  await expect(workbench.exparsed.locator('#uwReport')).toContainText('NORTHWIND ADVANCE (off-bank)');
  // Both rows are filled back in as reviewer decisions and are not ready to apply again.
  for (const row of [c, p]) {
    await expect(row.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
    await expect(row.locator('.uwqstate')).toHaveText('Applied');
  }
  await expect(tagOf(c)).toHaveValue('CONTRACT');
  await expect(amount(c)).toHaveValue('310.00');
  await expect(freq(c)).toHaveValue('daily');
  await expect(quote(c)).toHaveValue(PAY_QUOTE);
  expect(ocr).toEqual([]);
});

test('switching classification clears hidden and stale terms, restores applied ones, and ties the date quote to a date', async ({workbench, page}, testInfo) => {
  const ocr = await stubOcr(page);
  await runWithDocuments(workbench, page, testInfo);
  const c = contractRow(workbench), p = processorRow(workbench);
  await fillTerms(c, 'CONTRACT', {funder:'Bluefin Capital', amount:'310.00', frequency:'daily', quote:PAY_QUOTE});
  await applied(workbench);

  // CONTRACT -> PAYOFF: the funder stays; the contract's amount, frequency and quote do not carry over.
  await tagOf(c).selectOption('PAYOFF');
  await expect(funder(c)).toHaveValue('Bluefin Capital');
  await expect(amount(c)).toHaveValue('');
  await expect(quote(c)).toHaveValue('');
  await expect(freq(c)).toBeHidden();
  await expect(amount(c)).toHaveAccessibleDescription('The payoff balance, as printed.');
  await expect(through(c)).toBeVisible();
  expect(await through(c).evaluate(e => (e as HTMLInputElement).required)).toBe(false);
  await expect(dateQuote(c)).toBeHidden();
  // A good-through date asks for its quote; clearing the date hides and clears it; a new date starts it empty.
  await through(c).fill(' 2026-01-30 ');
  await expect(through(c)).toHaveValue(' 2026-01-30 ');
  expect(await through(c).evaluate(e => (e as HTMLInputElement).validity.valid)).toBe(true);
  await expect(dateQuote(c)).toBeVisible();
  expect(await dateQuote(c).evaluate(e => (e as HTMLInputElement).required)).toBe(true);
  await dateQuote(c).fill(DATE_QUOTE);
  await through(c).fill('');
  await expect(dateQuote(c)).toBeHidden();
  await through(c).fill('2026-01-30');
  await expect(dateQuote(c)).toHaveValue('');

  // UNRELATED and Unsure hide every term; back on the applied CONTRACT its own terms return and nothing is ready.
  for (const tag of ['UNRELATED', 'unsure']) {
    await tagOf(c).selectOption(tag);
    for (const field of [funder, amount, freq, through, quote, dateQuote]) await expect(field(c)).toBeHidden();
  }
  await tagOf(c).selectOption('CONTRACT');
  await expect(funder(c)).toHaveValue('Bluefin Capital');
  await expect(amount(c)).toHaveValue('310.00');
  await expect(freq(c)).toHaveValue('daily');
  await expect(quote(c)).toHaveValue(PAY_QUOTE);
  await expect(c.locator('.uwqstate')).toHaveText('Applied');

  // PAYOFF with a date, then the processor statement as UNRELATED: only the keys each classification uses are written.
  await fillTerms(c, 'PAYOFF', {amount:'9,800.00', quote:PAYOFF_QUOTE, through:' 2026-01-30 ', date:DATE_QUOTE});
  await expect(funder(c)).toHaveValue('Bluefin Capital');
  await tagOf(p).selectOption('UNRELATED');
  await applied(workbench);
  let answers = await judgments(workbench, page);
  const byId = async (row: Locator) => { const id = await idOf(row); return answers.find(a => a.question_id === id); };
  expect(JSON.stringify(await byId(c))).toBe(JSON.stringify({question_id:await idOf(c), answered_by:'reviewer', tag:'PAYOFF', funder:'Bluefin Capital',
    terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}, reason:'underwriter'}));
  expect(await byId(p)).toEqual({question_id:await idOf(p), answered_by:'reviewer', tag:'UNRELATED', reason:'underwriter'});
  expect(JSON.stringify(answers)).not.toContain(PAY_QUOTE);
  // The applied payoff comes back with its date and date quote.
  await expect(through(c)).toHaveValue('2026-01-30');
  await expect(dateQuote(c)).toHaveValue(DATE_QUOTE);

  // A payoff without a date carries neither good_through nor date_quote.
  await through(c).fill('');
  await expect(dateQuote(c)).toBeHidden();
  await applied(workbench);
  answers = await judgments(workbench, page);
  expect((await byId(c)).terms).toEqual({amount:'9,800.00', quote:PAYOFF_QUOTE});
  expect(ocr).toEqual([]);
});

test('an engine rejection focuses the document field it names and clears when the answer is withdrawn', async ({workbench, page}, testInfo) => {
  const ocr = await stubOcr(page);
  await runWithDocuments(workbench, page, testInfo);
  const x = workbench.exparsed, c = contractRow(workbench);
  const report = await x.locator('#uwReport').textContent();
  const contract = {funder:'Bluefin Capital', amount:'310.00', frequency:'daily', quote:PAY_QUOTE};
  const payoff = {funder:'Bluefin Capital', amount:'9,800.00', quote:PAYOFF_QUOTE, through:'2026-01-30', date:DATE_QUOTE};
  const cases: [string, object, (row: Locator) => Locator, RegExp][] = [
    ['CONTRACT', {...contract, funder:'Capital Funding LLC'}, funder, /needs a funder name/i],
    ['CONTRACT', {...contract, amount:'0'}, amount, /terms\.amount must be a positive number/i],
    ['CONTRACT', {...contract, quote:'Weekly payment amount: 310.00'}, quote, /quote not found in document/i],
    ['CONTRACT', {...contract, amount:'311.00'}, quote, /quote does not state amount 311\.00/i],
    ['PAYOFF', {...payoff, through:'2026-02-30'}, through, /terms\.good_through must be YYYY-MM-DD/i],
    ['PAYOFF', {...payoff, date:'good through February 30, 2026'}, dateQuote, /quote not found in document/i],
    ['PAYOFF', {...payoff, through:'2026-01-31'}, dateQuote, /date_quote does not state 2026-01-31/i],
  ];
  for (const [tag, terms, control, reason] of cases) {
    await fillTerms(c, tag, terms);
    await x.getByRole('button', {name:'Apply answers'}).click();
    await expect(x.locator('#uwStatus')).toHaveText('Answers not applied. The report is unchanged.');
    await expect(c.locator('.uwqerr')).toBeVisible();
    await expect(c.locator('.uwqerr')).toContainText(reason);
    await expect(control(c)).toBeFocused();
    await expect(control(c)).toHaveAttribute('aria-invalid', 'true');
    await expect(c.locator('[aria-invalid]')).toHaveCount(1);
    await expect(x.locator('#uwReport')).toHaveText(report!);
    // Withdrawing the answer clears the rejection and every term (PR #15 4b).
    await tagOf(c).selectOption('');
    await expect(c.locator('.uwqerr')).toBeHidden();
    await expect(c.locator('[aria-invalid]')).toHaveCount(0);
  }
  expect(ocr).toEqual([]);
});

test('"Use model answer" copies the model\'s document terms; only the edited row becomes the reviewer\'s, as the Desk shows', async ({workbench, page}, testInfo) => {
  const ocr = await stubOcr(page);
  await runWithDocuments(workbench, page, testInfo, {model:true});
  const c = contractRow(workbench), p = processorRow(workbench);
  for (const row of [c, p]) {
    await expect(row.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');
    await expect(tagOf(row)).toHaveValue('');
    await expect(tagOf(row).locator('option').first()).toHaveText('Keep model answer');
  }
  const box = c.locator('.uwmodel');
  await expect(box).toContainText('ClassificationPayoff balance · PAYOFF');
  await expect(box).toContainText('FunderBluefin Capital');
  await expect(box).toContainText('Amount9,800.00');
  await expect(box).toContainText('Good through2026-01-30');
  await expect(box.locator('.uwquote')).toHaveText([PAYOFF_QUOTE, DATE_QUOTE]);
  await expect(box).toContainText(`Reason${REASON.payoff}`);
  await expect(p.locator('.uwmodel')).toContainText('ClassificationProcessor holdback · HOLDBACK');
  await expect(p.locator('.uwmodel')).toContainText('FrequencyWeekly');
  await expect(c.locator('.uwhint').first()).toHaveText('Current treatment: the model answer, Payoff balance · PAYOFF.');

  await c.getByRole('button', {name:'Use model answer'}).click();
  await expect(tagOf(c)).toHaveValue('PAYOFF');
  await expect(tagOf(c)).toBeFocused();
  await expect(funder(c)).toHaveValue('Bluefin Capital');
  await expect(amount(c)).toHaveValue('9,800.00');
  await expect(through(c)).toHaveValue('2026-01-30');
  await expect(quote(c)).toHaveValue(PAYOFF_QUOTE);
  await expect(dateQuote(c)).toHaveValue(DATE_QUOTE);
  await expect(freq(c)).toBeHidden();
  await expect(c.locator('.uwqstate')).toHaveText('Ready to apply');
  await funder(c).fill('Bluefin');
  await applied(workbench);

  const answers = new Map((await judgments(workbench, page)).map(a => [a.question_id, a]));
  // PR #25: the model answer the reviewer replaced is kept beside the decision as prior_model.
  expect(answers.get(await idOf(c))).toEqual({question_id:await idOf(c), answered_by:'reviewer', tag:'PAYOFF', funder:'Bluefin',
    terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}, reason:'underwriter',
    prior_model:{tag:'PAYOFF', funder:'Bluefin Capital', reason:REASON.payoff,
      terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}}});
  // The untouched model answer stays the model's, its claim to be the reviewer's stripped.
  expect(answers.get(await idOf(p))).toMatchObject({answered_by:'model', tag:'HOLDBACK', funder:'Northwind Advance',
    terms:{amount:'125.00', frequency:'weekly', quote:HOLD_QUOTE}, reason:REASON.holdback});
  await expect(c.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
  await expect(p.locator('.uwbadge')).toHaveText('MODEL JUDGMENT');

  // The Desk: the reviewer's payoff and the model's holdback, each labelled, with their terms and quotes.
  const send = workbench.exparsed.locator('#uwDeskReport');
  await send.click();
  if (/^Send with/.test(await send.innerText())) await send.click();
  await expect(workbench.inbox).toBeVisible();
  await workbench.importAll();
  await workbench.openView('Underwriting report');
  const answersSection = workbench.desk.locator('#engine-judgments');
  await answersSection.locator('summary').click();
  const table = answersSection.getByRole('region', {name:"Answers to the engine's questions"});
  const deskContract = table.locator('tr').filter({hasText:CONTRACT_PDF}), deskProcessor = table.locator('tr').filter({hasText:PROCESSOR_PDF});
  await expect(deskContract).toContainText('REVIEWER DECISION');
  await expect(deskContract).toContainText('PAYOFF · Funder Bluefin · Amount 9,800.00 · Good through 2026-01-30');
  await expect(deskContract).toContainText(`Terms “${PAYOFF_QUOTE}”`);
  await expect(deskContract).toContainText(`Date “${DATE_QUOTE}”`);
  await expect(deskProcessor).toContainText('MODEL JUDGMENT');
  await expect(deskProcessor).toContainText('HOLDBACK · Funder Northwind Advance · Amount 125.00 · weekly');
  await expect(deskProcessor).toContainText(`Terms “${HOLD_QUOTE}”`);
  expect(ocr).toEqual([]);
});

test('the queue counts document questions as open, as the engine does', async ({workbench, page}, testInfo) => {
  const ocr = await stubOcr(page);
  await runWithDocuments(workbench, page, testInfo);
  const x = workbench.exparsed;
  await expect(rows(workbench).filter({has:x.getByRole('combobox', {name:/^tag for Q-document-/})})).toHaveCount(2);
  const listed = await rows(workbench).count();
  await expect(x.locator('#uwProgress')).toHaveText(new RegExp(`^${listed} open · `));
  // The Send button's count comes from the engine's questions_open.
  const send = x.locator('#uwDeskReport');
  await send.click();
  await expect(send).toHaveText(`Send with ${listed} on engine defaults`);
  expect(ocr).toEqual([]);
});

test('at 375px the document row fits, reads in order and passes the accessibility scan', async ({workbench, page}, testInfo) => {
  await page.setViewportSize({width:375, height:812});
  const ocr = await stubOcr(page);
  await runWithDocuments(workbench, page, testInfo);
  const x = workbench.exparsed, c = contractRow(workbench), panel = x.locator('#uwPanel');
  await docText(c).locator('summary').click();
  await fillTerms(c, 'PAYOFF', {funder:'Bluefin Capital', amount:'9,800.00', through:'2026-01-30', quote:PAYOFF_QUOTE, date:DATE_QUOTE});
  // Keyboard order follows the form: classification, funder, amount, date, amount quote, date quote.
  await tagOf(c).focus();
  for (const next of [funder, amount, through, quote, dateQuote]) {
    await page.keyboard.press('Tab');
    await expect(next(c)).toBeFocused();
  }
  expect(await panel.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect(await x.locator('body').evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // Fields stack one per line.
  const lefts = await Promise.all([funder, amount, through, quote, dateQuote].map(f => f(c).evaluate(e => Math.round(e.getBoundingClientRect().left))));
  expect(new Set(lefts).size).toBe(1);
  expect(await scanA11y(page)).toEqual([]);
  expect(ocr).toEqual([]);
});
