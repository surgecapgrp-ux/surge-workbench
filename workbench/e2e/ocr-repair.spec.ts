import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Workbench} from './workbench';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import {right, stubMacOcr, textPdf, vision, type Run} from './mac-ocr-stub';

// Mac OCR's other readings of an amount, settled by the bank's own figures. A one-page statement
// ($1,000.00 + $500.00 - $200.00 = $1,300.00) whose text layer does not reconcile; the stubbed helper
// misreads the $500.00 deposit as $506.00 at 200 dpi. The repair takes a reading only when it alone
// reconciles the statement: Vision's own runner-up for that word, or the page read again at 360 dpi.
const NAME = 'ocr-repair.pdf';

function runs(o: {summary?: string, deposit?: string, deposits?: [string, string], total?: string, ending?: string} = {}): Run[] {
  const summary = o.summary ?? '500.00', total = o.total ?? '$500.00', ending = o.ending ?? '$1,300.00';
  const rows: Run[] = o.deposits
    ? [['01/05', 50, 600], ['Deposit Shared Branch 101', 100, 600], [o.deposits[0], right(o.deposits[0], 510), 600],
       ['01/06', 50, 590], ['Mobile Deposit 102', 100, 590], [o.deposits[1], right(o.deposits[1], 510), 590]]
    : [['01/05', 50, 600], ['Deposit Shared Branch 101', 100, 600], [o.deposit ?? '500.00', right(o.deposit ?? '500.00', 510), 600]];
  return [
    ['January 01, 2026 through January 31, 2026', 300, 740], ['Account Number: 000000987654321', 300, 726],
    ['CHECKING SUMMARY', 50, 712],
    ['Beginning Balance', 50, 698], ['$1,000.00', right('$1,000.00', 510), 698],
    ['Deposits and Additions', 50, 684], [o.deposits ? '2' : '1', 300, 684], [summary, right(summary, 510), 684],
    ['Electronic Withdrawals', 50, 670], ['1', 300, 670], ['200.00', right('200.00', 510), 670],
    ['Ending Balance', 50, 656], [ending, right(ending, 510), 656],
    ['DEPOSITS AND ADDITIONS', 50, 628], ['DATE', 50, 614], ['DESCRIPTION', 100, 614], ['AMOUNT', right('AMOUNT', 510), 614],
    ...rows,
    ['Total Deposits and Additions', 50, 576], [total, right(total, 510), 576],
    ['ELECTRONIC WITHDRAWALS', 50, 558], ['DATE', 50, 544], ['DESCRIPTION', 100, 544], ['AMOUNT', right('AMOUNT', 510), 544],
    ['01/20', 50, 530], ['ACH Debit Acme Funding LLC', 100, 530], ['200.00', right('200.00', 510), 530],
    ['Total Electronic Withdrawals', 50, 516], ['$200.00', right('$200.00', 510), 516],
    ['Please examine this statement promptly and report any difference to the bank within thirty days.', 50, 480],
    ['Thank you for banking with us. Questions about your account can be answered at any branch office.', 50, 466],
  ];
}

async function writePdf(testInfo: {outputPath: (...p: string[]) => string}, lines: Run[]) {
  const file = testInfo.outputPath(NAME);
  await writeFile(file, textPdf(lines));
  return file;
}

const DPI = {id: 'fb1', pages: 1, dpi: [150, 450]};

async function tryOcr(workbench: Workbench, file: string) {
  const row = workbench.exparsed.locator('li.frow').filter({hasText: NAME});
  await workbench.exparsed.locator('#file').setInputFiles(file);
  await expect(row).toContainText('text did not reconcile');
  await row.getByRole('button', {name: 'Try OCR'}).click();
  return row;
}

test.describe('Mac OCR repair of a misread amount', () => {
  // axe reads cross-origin stylesheets with a request that exparsed's policy refuses (see a11y.spec.ts)
  test.use({expectedErrors: [/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});

  test('Vision\'s other reading of the word alone reconciles the statement; no page is read again', async ({workbench, page}, testInfo) => {
    // the text layer misprints the summary's deposits ($400.00); Vision reads the deposit as 506.00, 500.00 its runner-up
    const calls = await stubMacOcr(page, {upload: DPI, pages: {'': vision(runs({deposit: '506.00'}), {'506.00': ['500.00']})}});
    const row = await tryOcr(workbench, await writePdf(testInfo, runs({summary: '400.00'})));
    await expect(row).toContainText(/✓ reconciled · 2 rows/, {timeout: 20_000});
    await expect(row.locator('.dot')).toHaveClass(/\bok\b/);
    await expect.poll(() => calls).toEqual(expect.arrayContaining(['POST /pdf', 'GET /pdf/fb1/0', 'DELETE /pdf/fb1']));
    expect(calls.filter(c => /\?dpi=/.test(c)), 'a reading that reconciles costs no 360 dpi request').toEqual([]);
  });

  test('a page that still breaks is read again at 360 dpi before the upload is released', async ({workbench, page}, testInfo) => {
    // the text layer misprints the deposit (501.00); Vision reads 506.00 at 200 dpi and 500.00 at 360
    const calls = await stubMacOcr(page, {upload: DPI, pages: {'': vision(runs({deposit: '506.00'})), '?dpi=360': vision(runs())}});
    const row = await tryOcr(workbench, await writePdf(testInfo, runs({deposit: '501.00'})));
    await expect(row).toContainText(/✓ reconciled · 2 rows/, {timeout: 20_000});
    await expect.poll(() => calls).toContain('DELETE /pdf/fb1');
    const pdf = calls.filter(c => c.startsWith('GET /pdf/') || c.startsWith('DELETE'));
    expect(pdf).toEqual(['GET /pdf/fb1/0', 'GET /pdf/fb1/0?dpi=360', 'DELETE /pdf/fb1']);
  });

  test('two readings that each reconcile it: none is taken and the statement still breaks', async ({workbench, page}, testInfo) => {
    // two $250.00 deposits, each also read as 256.00; the summary and total print $506.00
    const two = {deposits: ['250.00', '250.00'] as [string, string], summary: '506.00', total: '$506.00', ending: '$1,306.00'};
    const calls = await stubMacOcr(page, {pages: {'': vision(runs(two), {'250.00': ['256.00']})}});
    const row = await tryOcr(workbench, await writePdf(testInfo, runs(two)));
    await expect.poll(() => calls).toContain('DELETE /pdf/fb1');
    await expect(row).toContainText(/✗ \d+ breaks?/, {timeout: 20_000});
    await expect(row).not.toContainText('reconciled');
  });

  test('the repaired row\'s citation marks its 500.00 line in exparsed and in the Desk, and both pass axe', async ({workbench, page}, testInfo) => {
    const runtime = process.env.PYODIDE_DIR;
    test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
    await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
      const name = path.basename(new URL(route.request().url()).pathname);
      await route.fulfill({path: path.join(runtime!, name), headers: {'Access-Control-Allow-Origin': '*',
        'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
    });
    await stubMacOcr(page, {upload: DPI, pages: {'': vision(runs({deposit: '506.00'}), {'506.00': ['500.00']})}});
    const row = await tryOcr(workbench, await writePdf(testInfo, runs({summary: '400.00'})));
    await expect(row).toContainText(/✓ reconciled · 2 rows/, {timeout: 20_000});

    const {exparsed, desk} = workbench;
    await exparsed.getByRole('button', {name: 'Underwrite', exact: true}).click();
    await exparsed.getByRole('button', {name: 'Run underwriting', exact: true}).click();
    await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout: 30_000});

    // exparsed: the deposit's citation opens the statement with that row marked, at its repaired amount
    const cite = exparsed.locator('.uwq table.uwev tbody tr').filter({hasText: 'Deposit Shared Branch 101'}).first().getByRole('button', {name: /^ocr-repair\.pdf p1 r\d+$/});
    await expect(cite).toBeVisible();
    await cite.click();
    const marked = exparsed.locator('#statementPreview tr.hit');
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText('Deposit Shared Branch 101');
    await expect(marked).toContainText('500.00');
    await expect(marked).not.toContainText('506.00');
    await expect(marked).toHaveAttribute('aria-current', 'true');
    expect(await scanA11y(page)).toEqual([]);

    // the Desk: the same row, sent and imported, opens its source line marked
    await exparsed.getByRole('button', {name: 'Underwrite', exact: true}).click();
    const send = exparsed.locator('#uwDeskReport');
    await send.click();
    if (/^Send with/.test(await send.innerText())) await send.click();
    await expect(workbench.inbox).toBeVisible();
    await workbench.importAll();
    await workbench.openView('Underwriting report');
    await desk.getByText('Transaction classifications and source references').click();
    const list = desk.getByRole('region', {name: 'Engine classifications'});
    const deposit = list.getByRole('row').filter({hasText: '2026-01-05'}).filter({hasText: 'Credit'});
    await expect(deposit).toHaveCount(1);
    await expect(deposit.locator('td').nth(3)).toHaveText('$500.00');
    await deposit.locator('td').nth(6).getByRole('button').click();
    await desk.getByRole('dialog', {name: 'Transaction evidence'}).getByRole('button', {name: 'View original source'}).click();
    const line = desk.getByRole('dialog', {name: 'Source evidence'}).locator('[aria-current="true"]');
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('500.00');
    await expect(line).toContainText('Deposit Shared Branch 101');
    expect(await scanA11y(page)).toEqual([]);
  });
});
