import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import {textPdf, type Run} from './mac-ocr-stub';
import {sample, type Workbench} from './workbench';

// PR #25 (M-A): every review-queue question takes an optional reason, written as reviewer_reason with the decision, and a
// model answer the reviewer replaces is kept beside the decision as prior_model. The queue, the Desk and the HTML export
// show it as a superseded model answer under the REVIEWER DECISION, with no MODEL JUDGMENT badge of its own.
// The model is synthetic and never leaves the browser; the Mac OCR helper on 8091 is stubbed and never reached.

test.use({expectedErrors:[/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});

function routePyodide(page: Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  return page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!, name), headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
  });
}

// Every request to 8091 is answered here: the health check as healthy, anything else recorded so a test can assert there was none.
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

const REASON = {credit:'Branch deposit wording in the description.', core:'Card settlements and deposits are the revenue streams.',
  character:'Debits cleared through the window.', payoff:'The letter states the payoff balance and its date.', holdback:'The statement shows a weekly holdback.'};
const CORE_TEXT = 'Retail sales paid by card and branch deposit.';
const CHARACTER_TEXT = 'Debits cleared in the window. One return was cured. Coverage is one month.';
const MY_CORE = 'Restaurant with card and cash sales.';
const CONTRACT = ['REVENUE PURCHASE AGREEMENT', 'Purchase and Sale of Future Receivables', 'Funder: Bluefin Capital',
  'Daily payment amount: 310.00', 'Payoff amount 9,800.00 good through January 30, 2026'];
const PROCESSOR = ['MERCHANT STATEMENT', 'Merchant ID: 000000', 'Statement month: January 2026',
  'Holdback withheld for Northwind Advance: 125.00 weekly'];
const CONTRACT_PDF = 'synthetic-contract.pdf', PROCESSOR_PDF = 'synthetic-processor.pdf';
const PAYOFF_QUOTE = 'Payoff amount 9,800.00', DATE_QUOTE = 'good through January 30, 2026', HOLD_QUOTE = 'Northwind Advance: 125.00 weekly';
const at = (lines: string[]): Run[] => lines.map((t, i) => [t, 72, 720 - i * 16]);

// A synthetic model. Statements: the first credit STRIP_TRANSFER with a quote, the rest REV_DEPOSIT, the core operation and
// the character read. Documents: PAYOFF with a date on the contract, HOLDBACK on the processor statement.
async function routeModel(page: Page) {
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
      if (q.type === 'credit') {
        if (first) answers.push({question_id:q.question_id, tag:'STRIP_TRANSFER', reason:REASON.credit,
          evidence:{kind:'bank_text', quote:String(q.transactions[0].description).split(' ')[0]}});
        else answers.push({question_id:q.question_id, tag:'REV_DEPOSIT', reason:REASON.credit});
        first = false;
      } else if (q.type === 'core_operation') answers.push({question_id:q.question_id, text:CORE_TEXT, reason:REASON.core,
        reviewer_reason:'A model cannot write this.', prior_model:{text:'Nor this.'}});
      else if (q.type === 'character') answers.push({question_id:q.question_id, tag:q.allowed.character[0], failure_mode:q.allowed.failure_mode[0],
        text:CHARACTER_TEXT, reason:REASON.character});
      else if (q.type === 'document' && q.kind === 'funding_contract')
        answers.push({question_id:q.question_id, tag:'PAYOFF', funder:'Bluefin Capital',
          terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}, reason:REASON.payoff});
      else if (q.type === 'document')
        answers.push({question_id:q.question_id, tag:'HOLDBACK', funder:'Northwind Advance',
          terms:{amount:'125.00', frequency:'weekly', quote:HOLD_QUOTE}, reason:REASON.holdback});
    }
    return route.fulfill({headers:cors, body:JSON.stringify({content:[{type:'text', text:JSON.stringify({ledger_sha256:qs?.ledger_sha256, answers})}], stop_reason:'end_turn'})});
  });
}

async function settingsAndRun(w: Workbench) {
  const x = w.exparsed;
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

// The sample statements, with the synthetic model answering.
async function modelRun(w: Workbench, page: Page) {
  await routePyodide(page);
  const ocr = await stubOcr(page);
  await routeModel(page);
  await w.loadStatements();
  await settingsAndRun(w);
  return ocr;
}

// One synthetic statement and the two synthetic documents, with the synthetic model answering.
async function documentRun(w: Workbench, page: Page, testInfo: TestInfo) {
  await routePyodide(page);
  const ocr = await stubOcr(page);
  await routeModel(page);
  const x = w.exparsed;
  const contract = testInfo.outputPath(CONTRACT_PDF), processor = testInfo.outputPath(PROCESSOR_PDF);
  await writeFile(contract, textPdf(at(CONTRACT)));
  await writeFile(processor, textPdf(at(PROCESSOR)));
  await x.locator('#file').setInputFiles([sample('chase-export.csv'), contract, processor]);
  await expect(x.getByText(/reconciled · \d+ rows?/)).toHaveCount(1, {timeout:30000});
  await expect(x.getByText('not a bank statement · funding contract', {exact:true})).toHaveCount(1);
  await settingsAndRun(w);
  return ocr;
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
const byType = (w: Workbench, prefix: string) => w.exparsed.locator(`.uwq[data-question-id^="Q-${prefix}-"]`);
const coreRow = (w: Workbench) => rows(w).filter({hasText:'What does the business do?'});
const characterRow = (w: Workbench) => rows(w).filter({hasText:'Character read'});
const contractRow = (w: Workbench) => rows(w).filter({hasText:'Read the funding contract'});
const reason = (row: Locator) => row.getByRole('textbox', {name:/^Reason \(optional\)/});
const state = (row: Locator) => row.locator('.uwqstate');
const idOf = (row: Locator) => row.getAttribute('data-question-id').then(s => s!);
const apply = async (w: Workbench) => {
  await w.exparsed.getByRole('button', {name:'Apply answers'}).click();
  await expect(w.exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
};
// Replace the model's core operation sentence with the reviewer's own, with a reason.
async function overrideCore(w: Workbench, why = 'Owner interview confirms cash sales.') {
  await coreRow(w).locator('textarea').fill(MY_CORE);
  await reason(coreRow(w)).fill(why);
  await apply(w);
}

test('every queue type takes an optional reason; spaces alone leave an applied row as it was', async ({workbench, page}) => {
  const ocr = await modelRun(workbench, page);
  const x = workbench.exparsed;
  for (const prefix of ['credit', 'debit', 'core', 'character']) {
    const row = byType(workbench, prefix).first();
    await expect(reason(row), prefix).toHaveAttribute('maxlength', '300');
    await expect(reason(row), prefix).toHaveValue('');
  }
  await expect(rows(workbench).getByRole('textbox', {name:/^Reason \(optional\)/})).toHaveCount(await rows(workbench).count());
  // A reason alone on a model answer is not an answer: nothing is ready.
  const credit = byType(workbench, 'credit').first();
  await reason(credit).fill('Looks right.');
  await expect(state(credit)).toHaveText('');
  await reason(credit).fill('');
  // An open debit, the core operation and the character read, each with a reason.
  const debit = byType(workbench, 'debit').first(), debitId = await idOf(debit);
  await debit.getByRole('combobox', {name:/^tag for /}).selectOption('OTHER');
  await reason(debit).fill('  Supplier   invoices\n on file. ');
  await coreRow(workbench).locator('textarea').fill(MY_CORE);
  await reason(coreRow(workbench)).fill('Owner interview.');
  const ch = characterRow(workbench);
  await ch.getByRole('button', {name:'Use model answer'}).click();
  await reason(ch).fill('Returns were bank errors.');
  await apply(workbench);
  const j = await judgments(workbench, page);
  const coreId = [...j.keys()].find(id => id.startsWith('Q-core-'))!, charId = [...j.keys()].find(id => id.startsWith('Q-character-'))!;
  expect(j.get(debitId)).toEqual({question_id:debitId, answered_by:'reviewer', tag:'OTHER', reason:'underwriter', reviewer_reason:'Supplier invoices on file.'});
  expect(j.get(coreId)).toEqual({question_id:coreId, answered_by:'reviewer', text:MY_CORE, reviewer_reason:'Owner interview.', prior_model:{text:CORE_TEXT, reason:REASON.core}});
  expect(j.get(charId)).toMatchObject({answered_by:'reviewer', text:CHARACTER_TEXT, reason:'underwriter', reviewer_reason:'Returns were bank errors.'});
  await expect(x.locator('#uwVerdict')).toContainText('3 underwriter · 4 model (synthetic-model)');

  // The applied reason is filled back in. Spaces around it, or spaces alone, are not a change.
  const applied = rows(workbench).filter({has:x.locator(`[aria-label="tag for ${debitId}"]`)});
  await expect(reason(applied)).toHaveValue('Supplier invoices on file.');
  await expect(state(applied)).toHaveText('Applied');
  await reason(applied).fill('  Supplier invoices   on file.  ');
  await expect(state(applied)).toHaveText('Applied');
  await expect(x.getByRole('button', {name:'Apply answers'})).toBeDisabled();
  // Clearing it is a change: applied again, the answer has no reviewer_reason.
  await reason(applied).fill('   ');
  await expect(state(applied)).toHaveText('Ready to apply');
  await apply(workbench);
  expect(j.size).toBe((await judgments(workbench, page)).size);
  expect((await judgments(workbench, page)).get(debitId)).toEqual({question_id:debitId, answered_by:'reviewer', tag:'OTHER', reason:'underwriter'});
  await expect(reason(rows(workbench).filter({has:x.locator(`[aria-label="tag for ${debitId}"]`)}))).toHaveValue('');
  expect(ocr).toEqual([]);
});

test('a replaced model answer is kept as prior_model, shown as superseded, reusable, and kept across re-edits', async ({workbench, page}) => {
  const ocr = await modelRun(workbench, page);
  const x = workbench.exparsed;
  // The model's spoofed reviewer_reason and prior_model never reach the judgments.
  const coreId = await idOf(coreRow(workbench));
  expect((await judgments(workbench, page)).get(coreId)).toEqual({question_id:coreId, text:CORE_TEXT, reason:REASON.core, answered_by:'model'});
  await overrideCore(workbench);
  const prior = {text:CORE_TEXT, reason:REASON.core};
  expect((await judgments(workbench, page)).get(coreId)).toEqual({question_id:coreId, answered_by:'reviewer', text:MY_CORE,
    reviewer_reason:'Owner interview confirms cash sales.', prior_model:prior});
  // The queue: one badge, the reviewer's; the model answer below it, headed as superseded, with no badge of its own.
  const row = coreRow(workbench);
  await expect(row.locator('.uwbadge')).toHaveCount(1);
  await expect(row.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
  const block = row.locator('.uwmodel.uwsuperseded');
  await expect(block.locator('.uwmodelh')).toHaveText('Superseded model answer');
  await expect(block).toContainText(`Answer${CORE_TEXT}`);
  await expect(block).toContainText(`Reason${REASON.core}`);
  await expect(block).not.toContainText('MODEL JUDGMENT');
  await expect(row.locator('textarea')).toHaveValue(MY_CORE);
  await expect(reason(row)).toHaveValue('Owner interview confirms cash sales.');
  // "Use model answer" copies the superseded answer into the draft; nothing applies by itself.
  await block.getByRole('button', {name:'Use model answer'}).click();
  await expect(row.locator('textarea')).toHaveValue(CORE_TEXT);
  await expect(row.locator('textarea')).toBeFocused();
  await expect(state(row)).toHaveText('Ready to apply');
  await expect(x.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  await apply(workbench);
  expect((await judgments(workbench, page)).get(coreId)).toEqual({question_id:coreId, answered_by:'reviewer', text:CORE_TEXT,
    reviewer_reason:'Owner interview confirms cash sales.', prior_model:prior});
  // Changed again, the decision still carries the model answer it replaced, not the reviewer's earlier one.
  await coreRow(workbench).locator('textarea').fill('Cafe with card sales.');
  await reason(coreRow(workbench)).fill('');
  await apply(workbench);
  expect((await judgments(workbench, page)).get(coreId)).toEqual({question_id:coreId, answered_by:'reviewer', text:'Cafe with card sales.', prior_model:prior});
  await expect(coreRow(workbench).locator('.uwsuperseded .uwmodelh')).toHaveText('Superseded model answer');
  // Rows nobody replaced keep the plain Model answer block.
  await expect(characterRow(workbench).locator('.uwmodel:not(.uwsuperseded) .uwmodelh')).toHaveText('Model answer');
  expect(ocr).toEqual([]);
});

test('a document answer keeps its reason and the superseded payoff terms, date quote included', async ({workbench, page}, testInfo) => {
  const ocr = await documentRun(workbench, page, testInfo);
  const c = contractRow(workbench), id = await idOf(c);
  await expect(reason(c)).toHaveAttribute('maxlength', '300');
  await c.getByRole('button', {name:'Use model answer'}).click();
  await c.getByRole('textbox', {name:/^Funder name/}).fill('Bluefin');
  await reason(c).fill('Funder name as on the wire.');
  await apply(workbench);
  const prior = {tag:'PAYOFF', funder:'Bluefin Capital', reason:REASON.payoff,
    terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}};
  expect((await judgments(workbench, page)).get(id)).toEqual({question_id:id, answered_by:'reviewer', tag:'PAYOFF', funder:'Bluefin',
    terms:{amount:'9,800.00', quote:PAYOFF_QUOTE, good_through:'2026-01-30', date_quote:DATE_QUOTE}, reason:'underwriter',
    reviewer_reason:'Funder name as on the wire.', prior_model:prior});
  const row = contractRow(workbench), block = row.locator('.uwsuperseded');
  await expect(row.locator('.uwbadge')).toHaveText('REVIEWER DECISION');
  await expect(block.locator('.uwmodelh')).toHaveText('Superseded model answer');
  await expect(block).toContainText('FunderBluefin Capital');
  await expect(block.locator('.uwquote')).toHaveText([PAYOFF_QUOTE, DATE_QUOTE]);
  await expect(reason(row)).toHaveValue('Funder name as on the wire.');
  // On the applied row "Use model answer" reads prior_model: the model's funder and both quotes come back.
  await block.getByRole('button', {name:'Use model answer'}).click();
  await expect(row.getByRole('textbox', {name:/^Funder name/})).toHaveValue('Bluefin Capital');
  await expect(row.getByRole('textbox', {name:/^Words from the document that print the amount/})).toHaveValue(PAYOFF_QUOTE);
  await expect(row.getByRole('textbox', {name:/^Words from the document that print the date/})).toHaveValue(DATE_QUOTE);
  await expect(state(row)).toHaveText('Ready to apply');
  expect(ocr).toEqual([]);
});

test('the Desk and the export show the reviewer reason and the superseded answer, and count no extra model answer', async ({workbench, page}) => {
  const ocr = await modelRun(workbench, page);
  await overrideCore(workbench, 'Owner <interview> confirms cash sales.');
  const coreId = await idOf(coreRow(workbench));
  const send = workbench.exparsed.locator('#uwDeskReport');
  await send.click();
  if (/^Send with/.test(await send.innerText())) await send.click();
  await workbench.importAll();
  const {desk} = workbench;
  await expect(desk.getByRole('heading', {name:'Underwriting report', exact:true})).toBeVisible();
  await expect(desk.getByText(/^6 answers: 1 reviewer · 5 model · 0 source not recorded$/)).toBeVisible();
  await desk.locator('#engine-judgments > summary').click();
  const deskRow = desk.locator('#engine-judgments tbody tr').filter({hasText:coreId}), cells = deskRow.locator('td');
  await expect(cells.nth(2)).toHaveText('REVIEWER DECISION');
  await expect(cells.nth(1).locator('.judgment-text').first()).toHaveText(MY_CORE);
  const superseded = cells.nth(1).locator('.judgment-superseded');
  await expect(superseded).toContainText('Superseded model answer');
  await expect(superseded).toContainText(CORE_TEXT);
  await expect(superseded).toContainText(`Reason: ${REASON.core}`);
  await expect(deskRow.locator('.provenance-model')).toHaveCount(0);
  await expect(cells.nth(3)).toHaveText('Reviewer reason: Owner <interview> confirms cash sales.');
  await expect(desk.locator('#engine-judgments .provenance-model')).toHaveCount(5);
  await expect(desk.locator('#engine-judgments .provenance-reviewer')).toHaveCount(1);
  const html = await readFile((await (await workbench.download(desk.getByRole('button', {name:'Export HTML report'}))).path())!, 'utf8');
  expect(html).toContain('<span class="judgment-quote">Reviewer reason: Owner &lt;interview&gt; confirms cash sales.</span>');
  expect(html).toContain('<div class="judgment-superseded"><span class="judgment-superseded-label">Superseded model answer</span>');
  expect(html).toMatch(/\.judgment-superseded\{[^}]+\}/);
  expect(html).toContain('6 answers: 1 reviewer · 5 model · 0 source not recorded');
  const table = html.slice(html.indexOf('id="engine-judgments"'), html.indexOf('</section>', html.indexOf('id="engine-judgments"')));
  expect((table.match(/provenance-model">MODEL JUDGMENT/g) || []).length).toBe(5);
  expect((table.match(/provenance-reviewer">REVIEWER DECISION/g) || []).length).toBe(1);
  expect(ocr).toEqual([]);
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the reason field and superseded block pass axe, fit, and keep a solid rule in forced colours`, async ({workbench, page}) => {
    await page.setViewportSize({width, height});
    const ocr = await modelRun(workbench, page);
    await overrideCore(workbench);
    const x = workbench.exparsed, row = coreRow(workbench), block = row.locator('.uwsuperseded');
    await row.scrollIntoViewIfNeeded();
    await expect(block).toBeVisible();
    await row.screenshot({path:test.info().outputPath(`superseded-${width}.png`)});
    expect(await scanA11y(page)).toEqual([]);
    // Flat and rem-sized: a hairline rule, no shadow or fill, no px font size in its rules; nothing overflows the panel.
    expect(await block.evaluate(e => { const c = getComputedStyle(e); return [c.borderLeftStyle, c.borderLeftWidth, c.boxShadow, c.backgroundColor]; }))
      .toEqual(['solid', '1px', 'none', 'rgba(0, 0, 0, 0)']);
    expect(await block.evaluate(() => [...document.styleSheets].filter(sh => !sh.href).flatMap(sh => [...sh.cssRules])
      .flatMap(r => 'cssRules' in r && !('selectorText' in r) ? [...(r as CSSGroupingRule).cssRules] : [r])
      .filter(r => 'selectorText' in r && /uwsuperseded/.test((r as CSSStyleRule).selectorText) && /px/.test((r as CSSStyleRule).cssText)).length)).toBe(0);
    expect(await x.locator('#uwPanel').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(await reason(row).evaluate(e => e.getBoundingClientRect().right <= e.closest('.uwq')!.getBoundingClientRect().right + 0.5)).toBe(true);
    await page.emulateMedia({forcedColors:'active'});
    expect(await block.evaluate(e => { const c = getComputedStyle(e); return [c.borderLeftStyle, c.borderLeftWidth]; })).toEqual(['solid', '1px']);
    await page.emulateMedia({forcedColors:'none'});
    expect(ocr).toEqual([]);
  });
}
