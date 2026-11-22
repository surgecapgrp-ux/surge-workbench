import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {expect, test} from './fixtures';

// Two synthetic credits share date, amount and page. A source button in an underwriting question must mark
// the row it cites (the file's Nth exported row), not the first row with the same date, amount and page.
test('a question source button marks the cited row when rows share date, amount and page', async ({workbench, page}, testInfo) => {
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

  const preview = exparsed.locator('#statementPreview');
  const marked = preview.locator('tr.hit');
  const evidenceRow = (text: string) => exparsed.locator('.uwq table.uwev tbody tr').filter({hasText:text}).first();
  const open = async (text: string, ref: string) => {
    const button = evidenceRow(text).getByRole('button',{name:ref,exact:true});
    await expect(button).toBeVisible();
    await button.click();
    await expect(preview.getByRole('table')).toBeVisible();
  };

  // 101 is the file's second exported row, after 202 with the same date, amount and page.
  await open('Deposit Shared Branch 101', 'shared-branch.csv r2');
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText('Deposit Shared Branch 101');
  await expect(marked).toHaveAttribute('aria-current','true');
  await expect(preview.locator('.row-note')).toHaveCount(0);

  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await open('Deposit Shared Branch 202', 'shared-branch.csv r1');
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText('Deposit Shared Branch 202');
});

// The evidence table shows each cited row's signed ledger amount: a debit is negative, a credit positive.
test('a question evidence row shows a cited debit as negative and a cited credit as positive', async ({workbench, page}, testInfo) => {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const csv = testInfo.outputPath('signed.csv');
  await writeFile(csv, [
    'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
    'DEBIT,01/07/2026,"ACH DEBIT ACME FUNDING",-1500.00,ACH_DEBIT,1975.00,',
    'CREDIT,01/05/2026,"Deposit Shared Branch 101",750.00,DEPOSIT,3475.00,',
    '',
  ].join('\n'));
  const {exparsed} = workbench;
  await workbench.loadStatements([csv]);
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout:30000});

  // The amount cell (third column) of the row whose source button cites that transaction.
  const amountFor = (ref: string) => exparsed.locator('.uwq table.uwev tbody tr')
    .filter({has:exparsed.getByRole('button',{name:ref,exact:true})}).locator('td.amount');
  await expect(amountFor('signed.csv r1')).toHaveCount(1);
  await expect(amountFor('signed.csv r1')).toHaveText('-$1,500.00');   // ACH DEBIT ACME FUNDING
  await expect(amountFor('signed.csv r2')).toHaveCount(1);
  await expect(amountFor('signed.csv r2')).toHaveText('$750.00');      // Deposit Shared Branch 101
});
