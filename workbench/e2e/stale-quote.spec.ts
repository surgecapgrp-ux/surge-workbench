import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Locator, Page} from '@playwright/test';
import {expect, test} from './fixtures';
import {sample, type Workbench} from './workbench';

// A quote typed for a draft classification is discarded when that classification is cleared. It must not come back
// when "Use for N similar" later gives the row a classification that needs a quote, and it must never be exported.
test('a cleared draft quote does not return through "Use for similar" or reach the judgments', async ({workbench, page}, testInfo) => {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const csv = testInfo.outputPath('shared-branch.csv');
  await writeFile(csv, [
    'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
    'CREDIT,01/05/2026,"Deposit Shared Branch 202",750.00,DEPOSIT,2750.00,',
    'CREDIT,01/05/2026,"Deposit Shared Branch 101",750.00,DEPOSIT,2000.00,',
    'DEBIT,01/02/2026,"POS PURCHASE STARBUCKS",-25.00,DEBIT_CARD,1250.00,',
    '',
  ].join('\n'));
  const {exparsed} = workbench;
  await workbench.loadStatements([csv]);
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout:30000});

  const question = (text: string) => exparsed.locator('.uwq').filter({has:exparsed.getByRole('combobox',{name:/tag for Q-credit/})}).filter({hasText:text});
  const draft = question('Deposit Shared Branch 202'), other = question('Deposit Shared Branch 101');
  await expect(draft).toHaveCount(1);
  await expect(other).toHaveCount(1);
  const tag = (q: typeof draft) => q.getByRole('combobox',{name:/tag for Q-credit/});
  const quote = (q: typeof draft) => q.getByRole('textbox',{name:/Words from the transaction description/});

  // 1–2. A draft STRIP_OWNER answer with quote "202", then the classification is cleared.
  await tag(draft).selectOption('STRIP_OWNER');
  await quote(draft).fill('202');
  await tag(draft).selectOption('');
  await expect(quote(draft)).toBeHidden();

  // 3. The other credit gets STRIP_TRANSFER with its own quote and is copied to the cleared row.
  await tag(other).selectOption('STRIP_TRANSFER');
  await quote(other).fill('101');
  await other.getByRole('button',{name:'Use for 1 similar credit'}).click();
  await expect(tag(draft)).toHaveValue('STRIP_TRANSFER');

  // 4. The discarded quote does not reappear, the other row keeps its own, and nothing applies on the old quote.
  await expect(quote(draft)).toBeVisible();
  await expect(quote(draft)).toHaveValue('');
  await expect(quote(other)).toHaveValue('101');
  await exparsed.getByRole('button',{name:'Apply answers'}).click();
  await expect(exparsed.locator('#uwStatus')).not.toHaveText('Underwriter answers applied.');
  expect(await quote(draft).evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);

  // Leaving the cleared row unanswered, the other answer applies and the exported judgments carry only its quote.
  await tag(draft).selectOption('');
  await exparsed.getByRole('button',{name:'Apply answers'}).click();
  await expect(exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  await exparsed.getByText('Technical details',{exact:true}).click();
  const download = page.waitForEvent('download');
  await exparsed.locator('#uwDlJudg').click();
  const judgments = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  const mine = judgments.answers.filter((a: {answered_by?: string}) => a.answered_by === 'reviewer');
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({tag:'STRIP_TRANSFER', evidence:{kind:'bank_text', quote:'101'}});
  expect(JSON.stringify(judgments)).not.toContain('"202"');

  // An applied answer keeps its own quote: clearing and choosing its classification again shows it as before.
  await tag(other).selectOption('');
  await expect(quote(other)).toBeHidden();
  await tag(other).selectOption('STRIP_TRANSFER');
  await expect(quote(other)).toHaveValue('101');
  await expect(other).not.toContainText('Ready to apply');
});

// PR #15 (7a, 4b): the funder follows the quote rule, a row shows "Ready to apply" only when Apply would write it, and a
// rejected Apply never leaves the previous confirmation up. One debit to ACME FUNDING, no model.
async function runWithoutModel(workbench: Workbench, page: Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const x = workbench.exparsed;
  await workbench.loadStatements([sample('chase-export.csv')]);
  await x.getByRole('button',{name:'Underwrite',exact:true}).click();
  await x.getByRole('button',{name:'Run underwriting',exact:true}).click();
  await expect(x.locator('#uwDeskReport')).toBeEnabled({timeout:30000});
  const row = x.locator('.uwq').filter({has:x.locator('.uwqt',{hasText:/^Review debits to ACME FUNDING/})});
  await expect(row).toHaveCount(1);
  return {
    x, row,
    tag: row.getByRole('combobox',{name:/^tag for Q-debit-/}),
    funder: row.getByRole('textbox',{name:'Funder name',includeHidden:true}),
    quote: row.getByRole('textbox',{name:/Words from the transaction description/,includeHidden:true}),
    state: row.locator('.uwqstate'),
    applyBtn: x.getByRole('button',{name:'Apply answers'}),
    status: x.locator('#uwStatus'),
    progress: x.locator('#uwProgress'),
    id: (await row.getByRole('combobox',{name:/^tag for Q-debit-/}).getAttribute('aria-label'))!.replace('tag for ',''),
  };
}
async function exported(x: Workbench['exparsed'], page: Page) {
  const tools = x.locator('details.uwtools').filter({has:x.locator('#uwDlJudg')});
  if (!(await tools.evaluate((d: HTMLDetailsElement) => d.open))) await tools.locator('summary').click();
  const download = page.waitForEvent('download');
  await x.locator('#uwDlJudg').click();
  return JSON.parse(await readFile((await (await download).path())!, 'utf8'));
}
const missing = (l: Locator) => l.evaluate((i: HTMLInputElement) => i.validity.valueMissing);

test('7a: a funder typed under MCA is discarded with it, never exported, and an applied MCA brings back its own', async ({workbench, page}) => {
  const {x, tag, funder, quote, state, applyBtn, status, id} = await runWithoutModel(workbench, page);

  // 7a-1. MCA with a funder, then PAYROLL: the funder goes with MCA and stays gone when MCA is chosen again.
  await tag.selectOption('MCA');
  await funder.fill('ACME CAPITAL');
  await tag.selectOption('PAYROLL');
  await expect(funder).toBeHidden();
  await expect(funder).toHaveValue('');
  await tag.selectOption('MCA');
  await expect(funder).toBeVisible();
  await expect(funder).toHaveValue('');
  expect(await missing(funder)).toBe(true);

  // 7a-2. MCA with a funder, then PAYROLL, applied: the judgment carries no funder, and MCA again shows none.
  await funder.fill('ACME CAPITAL');
  await tag.selectOption('PAYROLL');
  await applyBtn.click();
  await expect(status).toHaveText('Underwriter answers applied.');
  const j = await exported(x, page);
  const mine = j.answers.find((a: any) => a.question_id === id);
  expect(mine).toEqual({question_id:id, answered_by:'reviewer', tag:'PAYROLL', reason:'underwriter'});
  expect(JSON.stringify(j)).not.toContain('ACME CAPITAL');
  await tag.selectOption('MCA');
  await expect(funder).toHaveValue('');
  expect(await missing(funder)).toBe(true);

  // 7a-3. An applied MCA answer: PAYROLL and back to MCA shows its own funder and quote, and the row is still "Applied".
  await funder.fill('ACME CAPITAL');
  await quote.fill('ACME');
  await applyBtn.click();
  await expect(status).toHaveText('Underwriter answers applied.');
  expect((await exported(x, page)).answers.find((a: any) => a.question_id === id))
    .toMatchObject({tag:'MCA', funder:'ACME CAPITAL', evidence:{kind:'bank_text', quote:'ACME'}});
  await expect(state).toHaveText('Applied');
  await tag.selectOption('PAYROLL');
  await expect(funder).toBeHidden();
  await expect(funder).toHaveValue('');
  await expect(state).toHaveText('Ready to apply');
  await tag.selectOption('MCA');
  await expect(funder).toHaveValue('ACME CAPITAL');
  await expect(quote).toHaveValue('ACME');
  await expect(state).toHaveText('Applied');
  await expect(applyBtn).toBeDisabled();
});

test('4b: "Ready to apply" shows only for a row Apply would write', async ({workbench, page}) => {
  const {x, row, tag, funder, quote, state, applyBtn, status, progress} = await runWithoutModel(workbench, page);
  const notReady = async () => {
    await expect(row).not.toHaveClass(/\bready\b/);
    await expect(state).not.toHaveText('Ready to apply');
    await expect(applyBtn).toBeDisabled();
    await expect(progress).not.toContainText('ready to apply');
  };

  // 4b-1. An open row: MCA with a funder, then back to the blank.
  await tag.selectOption('MCA');
  await funder.fill('ACME CAPITAL');
  await expect(state).toHaveText('Ready to apply');
  await tag.selectOption('');
  await notReady();
  await expect(state).toHaveText('');

  // 4b-2. An applied PAYROLL row: MCA with a funder, then PAYROLL again is the applied answer.
  await tag.selectOption('PAYROLL');
  await applyBtn.click();
  await expect(status).toHaveText('Underwriter answers applied.');
  await expect(state).toHaveText('Applied');
  await tag.selectOption('MCA');
  await funder.fill('ACME CAPITAL');
  await tag.selectOption('PAYROLL');
  await notReady();
  await expect(state).toHaveText('Applied');

  // 4b-3. "Keep current treatment" on an applied row writes nothing, so it is not ready.
  await tag.selectOption('');
  await expect(tag.locator('option:checked')).toHaveText('Keep current treatment');
  await notReady();

  // 4b-6. MCA with no funder or quote is a real change: ready, and Apply is blocked by the empty funder. The previous
  // Apply's confirmation does not stay up.
  await tag.selectOption('MCA');
  await expect(state).toHaveText('Ready to apply');
  await expect(applyBtn).toBeEnabled();
  await applyBtn.click();
  expect(await missing(funder)).toBe(true);
  expect(await missing(quote)).toBe(true);
  await expect(status).toHaveText('');
  await expect(state).toHaveText('Ready to apply');
  await expect(x.locator('.uwq.rejected')).toHaveCount(0);
});

test('4b: a rejected Apply says so, and changing the row back clears the rejection', async ({workbench, page}) => {
  const {x, row, tag, funder, quote, state, applyBtn, status} = await runWithoutModel(workbench, page);
  const note = x.locator('.uwqnote'), err = row.locator('.uwqerr');
  await tag.selectOption('PAYROLL');
  await applyBtn.click();
  await expect(status).toHaveText('Underwriter answers applied.');

  // 4b-8. A quote the statement does not print is rejected: the status line no longer says "applied".
  await tag.selectOption('MCA');
  await funder.fill('ACME CAPITAL');
  await quote.fill('ZZZNOTPRINTED');
  await applyBtn.click();
  await expect(status).toHaveText('Answers not applied. The report is unchanged.');
  await expect(note).toBeVisible();
  await expect(note).toHaveText('1 answer was not applied. The report is unchanged.');
  await expect(err).toBeVisible();
  await expect(err).toContainText('Not applied:');
  await expect(row).toHaveClass(/\brejected\b/);
  await expect(quote).toHaveAttribute('aria-invalid', 'true');

  // Editing the bad quote in place keeps the rejection in view while the row is still ready.
  await quote.fill('ZZZNOTPRINTE');
  await expect(state).toHaveText('Ready to apply');
  await expect(row).toHaveClass(/\brejected\b/);
  await expect(err).toBeVisible();
  await expect(note).toBeVisible();

  // Changing the row back to its applied answer clears every part of the rejection.
  await tag.selectOption('PAYROLL');
  await expect(state).toHaveText('Applied');
  await expect(row).not.toHaveClass(/\brejected\b/);
  await expect(err).toBeHidden();
  await expect(note).toBeHidden();
  await expect(quote).not.toHaveAttribute('aria-invalid');
  await expect(tag).not.toHaveAttribute('aria-invalid');
  await expect(applyBtn).toBeDisabled();
  await expect(status).toHaveText('Answers not applied. The report is unchanged.');
});
