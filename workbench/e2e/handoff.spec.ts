import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures';
import { EXPECTED, SAMPLES, sample } from './workbench';

test.describe('exparsed → Review Desk handoff', () => {
  test('a person can parse, send and import statements @smoke', async ({ workbench, page }) => {
    const { desk, inbox } = workbench;

    await test.step('load statements through the file chooser', async () => {
      await workbench.chooseStatements();
    });

    await test.step('send switches to the desk and moves focus into the preview', async () => {
      await workbench.send();
      await expect(workbench.deskTab).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(/#desk$/);
      await expect(workbench.sendStatus).toHaveText('Sent 4 statements to the Review Desk.');
      await expect(inbox.getByRole('textbox', { name: 'Account label for line-printer.pdf' })).toBeFocused();
    });

    await test.step('preview lists every file with its account, period and status', async () => {
      await expect(inbox).toContainText('4 files · 13 valid rows');
      const files = inbox.getByRole('table', { name: 'Files from exparsed' });
      for (const [file, account, period] of [
        ['chase-style.pdf', '••6789', '2026-01-01 – 2026-01-31'],
        ['cu-combined.pdf', '••3456', '2026-01-01 – 2026-01-31'],
      ]) {
        const row = files.getByRole('row').filter({ hasText: file });
        await expect(row).toContainText(account);
        await expect(row).toContainText(period);
        await expect(row).toContainText('VERIFIED');
      }
      await expect(files.getByRole('row')).toHaveCount(5); // header + 4 files
    });

    await test.step('Add is refused until the analyst confirms', async () => {
      await workbench.addButton.click();
      await expect(desk.locator('#modal-error')).toHaveText('Confirm the files before you add transactions.');
      await expect(desk.locator('#modal-error')).toBeFocused();
    });

    await test.step('import with account labels for the printouts', async () => {
      await workbench.importAll({ accounts: { 'line-printer.pdf': 'Operating 4821', 'chase-export.csv': 'Payroll 7710' } });
      await expect(desk.locator('#page-title')).toHaveText('Ledger explorer');
      await expect(desk.locator('#page-title')).toBeFocused();
      await expect(desk.locator('#toast')).toHaveText(`${EXPECTED.rows} transactions from exparsed added to Untitled review.`);
    });

    await test.step('the ledger has every row, all unverified', async () => {
      await expect(workbench.stat('Matching transactions')).toHaveText(String(EXPECTED.rows));
      await expect(workbench.stat('Posted credits')).toHaveText(EXPECTED.credits);
      await expect(workbench.stat('Posted debits')).toHaveText(EXPECTED.debits);
      await expect(workbench.stat('Unverified categories')).toHaveText(String(EXPECTED.rows));
      await expect(workbench.sourceCount()).toHaveText('4');
      const accounts = desk.getByRole('combobox', { name: 'Account' });
      for (const label of [...EXPECTED.accounts, 'Operating 4821', 'Payroll 7710'])
        await expect(accounts.getByRole('option', { name: label })).toBeAttached();
    });
  });

  test('funder search finds the Acme debits', async ({ workbench }) => {
    await workbench.importSamples();
    await workbench.desk.getByRole('searchbox').fill('acme');
    const rows = workbench.desk.getByRole('table', { name: 'Matching transactions' }).getByRole('row').filter({ hasText: /acme/i });
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('-$1,500.00');
  });

  test('statement periods reconcile to $0.00 but stay unverified', async ({ workbench }) => {
    await workbench.importSamples();
    await workbench.openView('Reconciliation');
    const checks = workbench.desk.getByRole('table', { name: 'Reconciliation checks' });
    await expect(checks.getByRole('row')).toHaveCount(3); // header + the two statements with balances
    for (const [account, ending] of [['••6789', '$1,250.00'], ['••3456', '$2,487.40']]) {
      const row = checks.getByRole('row').filter({ hasText: account });
      await expect(row.getByRole('cell').nth(4)).toHaveText(ending);
      await expect(row.getByRole('cell').nth(5)).toHaveText('$0.00');
      await expect(row.getByRole('cell').nth(6)).toHaveText('UNVERIFIED');
    }
  });

  test('source references name the page and row once', async ({ workbench }) => {
    await workbench.importSamples();
    const table = workbench.desk.getByRole('table', { name: 'Matching transactions' });
    await expect(table.getByRole('button', { name: 'chase-style.pdf · p.1 · row 1', exact: true })).toBeVisible();
    await expect(table.getByRole('button', { name: 'chase-export.csv · row 3', exact: true })).toBeVisible();
    await expect(table.getByText(/chase-style\.pdf · chase-style\.pdf/)).toHaveCount(0);
  });

  test('the original PDF comes back byte for byte from the source library', async ({ workbench }) => {
    await workbench.importSamples();
    await workbench.openView(/^Source library/);
    await workbench.desk.locator('.source-card').filter({ hasText: 'chase-style.pdf' }).getByRole('button', { name: 'Inspect source' }).click();
    const evidence = workbench.desk.getByRole('dialog', { name: 'Source evidence' });
    await expect(evidence).toContainText('Cross-file BREAK');
    const download = await workbench.download(evidence.getByRole('button', { name: 'Download original' }));
    expect(download.suggestedFilename()).toBe('chase-style.pdf');
    const got = await readFile(await download.path());
    expect(got.equals(await readFile(sample('chase-style.pdf')))).toBe(true);
  });

  test('the report exports with ten tables and matching embedded data', async ({ workbench }) => {
    await workbench.importSamples();
    await workbench.openView('Underwriting report');
    const html = await workbench.download(workbench.desk.getByRole('button', { name: 'Export HTML report' }));
    const json = await workbench.download(workbench.desk.getByRole('button', { name: 'Export report JSON' }));
    const page = await readFile(await html.path(), 'utf8');
    const data = JSON.parse(await readFile(await json.path(), 'utf8'));
    expect(page.match(/<table/g)).toHaveLength(10);
    const embedded = page.match(/<script[^>]*id="report-data"[^>]*>([\s\S]*?)<\/script>/);
    expect(embedded, 'report-data script').not.toBeNull();
    expect(JSON.parse(embedded![1])).toEqual(data);
    expect(page).not.toMatch(/(?:src|href)="https?:/);
    for (const file of ['chase-style.pdf', 'cu-combined.pdf']) expect(JSON.stringify(data)).toContain(file);
  });

  test('pressing Add repeatedly imports once', async ({ workbench }) => {
    await workbench.loadStatements();
    await workbench.send();
    await workbench.inbox.getByRole('checkbox', { name: /I checked the files/ }).check();
    await workbench.addButton.evaluate(button => { button.click(); button.click(); button.click(); });
    await expect(workbench.inbox).toBeHidden();
    await expect(workbench.sourceCount()).toHaveText('4');
    await expect(workbench.stat('Matching transactions')).toHaveText(String(EXPECTED.rows));
  });

  test('exparsed keeps its files when you switch tabs', async ({ workbench }) => {
    await workbench.loadStatements(SAMPLES.slice(0, 2));
    await workbench.deskTab.click();
    await workbench.exparsedTab.click();
    await expect(workbench.exparsed.getByText(/reconciled · \d+ rows?/)).toHaveCount(2);
    await expect(workbench.sendButton).toBeEnabled();
  });
});

test('the transaction CSV imports all 13 signed amounts in order', async ({workbench})=>{
  const {desk}=workbench;
  await workbench.loadStatements();
  await workbench.send();
  await workbench.importAll();
  await workbench.openView('Ledger explorer');
  const amounts=await desk.locator('tbody tr td.num').allTextContents();
  expect(amounts).toHaveLength(13);
  const csv=await workbench.download(desk.getByRole('button',{name:'Export rows'}));
  await desk.getByRole('button',{name:'Add source',exact:true}).click();
  await desk.locator('#source-file').setInputFiles({
    name:'transactions.csv',mimeType:'text/csv',buffer:await readFile(await csv.path())
  });
  await expect(desk.locator('#source-name')).toHaveValue('transactions.csv');
  await desk.locator('[data-action=parse-source]').click();
  await desk.locator('[data-action=preview-import]').click();
  const preview=desk.getByRole('dialog');
  await expect(preview).toContainText('0 UNRESOLVED ROWS');
  await expect(preview.locator('tbody tr td:nth-child(3)')).toHaveText(amounts.map(s=>s.replace(/^\+/,'')));
  await preview.locator('#confirm-import').check();
  await preview.locator('[data-action=commit-import]').click();
  await expect(preview).toHaveCount(0);
  // The original ledger and the explicitly confirmed import now contain two copies.
  const saved=await desk.locator('tbody tr td.num').allTextContents();
  expect(saved.sort()).toEqual([...amounts,...amounts].sort());
});
