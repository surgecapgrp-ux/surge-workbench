import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import {right, stubMacOcr, textPdf, vision, type Run} from './mac-ocr-stub';

// A statement whose table titles the columnar reader does not recognise ("Post | Narrative | Outflows |
// Inflows | Ending Bal"): its figures are placed in columns by their right edges, and the reading is
// taken only when the bank's running balance and summary reconcile it and no other way of reading the
// columns does. $1,000.00 + $750.00 - $425.00 = $1,325.00. The Mac OCR helper on 127.0.0.1:8091 is
// stubbed in every test (nothing listens there in CI).
const NAME = 'post-narrative.pdf';

type Row = [date: string, desc: string, out: string | null, inn: string | null, bal: string | null];
const ROWS: Row[] = [
  ['04/02', 'Mobile Deposit 102', null, '500.00', '1,500.00'],
  ['04/03', 'ACH Credit Stripe', null, '250.00', '1,750.00'],
  ['04/09', 'Card Purchase Office Depot', '100.00', null, '1,650.00'],
  ['04/12', '#1045', '250.00', null, '1,400.00'],
  ['04/15', 'ACH Debit Utility Co', '50.00', null, '1,350.00'],
  ['04/28', 'Wire Transfer Out', '25.00', null, '1,325.00'],
];

function runs(rows: Row[] = ROWS, summary: [string, string][] = [['Beginning Balance', '$1,000.00'], ['Ending Balance', '$1,325.00']]): Run[] {
  const out: Run[] = [
    ['Statement Period April 1, 2026 through April 30, 2026', 300, 740], ['Account Number: 000000555666777', 300, 726],
  ];
  summary.forEach(([label, fig], i) => { out.push([label, 50, 700 - i * 14], [fig, right(fig, 560), 700 - i * 14]); });
  const top = 700 - summary.length * 14 - 12;
  out.push(['Post', 50, top], ['Narrative', 100, top], ['Outflows', right('Outflows', 420), top], ['Inflows', right('Inflows', 480), top], ['Ending Bal', right('Ending Bal', 560), top]);
  rows.forEach(([d, desc, o, i, b], k) => {
    const y = top - 14 * (k + 1);
    out.push([d, 50, y], [desc, 100, y]);
    if (o) out.push([o, right(o, 420), y]);
    if (i) out.push([i, right(i, 480), y]);
    if (b) out.push([b, right(b, 560), y]);
  });
  out.push(['Please examine this statement promptly and report any difference to the bank within thirty days.', 50, 420]);
  return out;
}

async function writePdf(testInfo: {outputPath: (...p: string[]) => string}, lines: Run[]) {
  const file = testInfo.outputPath(NAME);
  await writeFile(file, textPdf(lines));
  return file;
}

test.describe('statements read by position when their column titles are not recognised', () => {
  // axe reads cross-origin stylesheets with a request that exparsed's policy refuses (see a11y.spec.ts)
  test.use({expectedErrors: [/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});

  test('the text layer reconciles by position on intake; Mac OCR is never asked', async ({workbench, page}, testInfo) => {
    const calls = await stubMacOcr(page, {pages: {}});
    const row = workbench.exparsed.locator('li.frow').filter({hasText: NAME});
    await workbench.exparsed.locator('#file').setInputFiles(await writePdf(testInfo, runs()));
    await expect(row).toContainText(/✓ reconciled · 6 rows/, {timeout: 20_000});
    await expect(row.locator('.dot')).toHaveClass(/\bok\b/);
    await expect(row.getByRole('button', {name: 'Try OCR'})).toHaveCount(0);
    expect(calls.filter(c => c.startsWith('POST /pdf') || c.startsWith('GET /pdf/')), 'no page goes to Mac OCR').toEqual([]);
  });

  test('Mac OCR pages with the same titles and one misread figure: Vision\'s other reading, confirmed, reconciles', async ({workbench, page}, testInfo) => {
    // the text layer misprints the deposit (501.00); Vision reads it as 506.00, 500.00 its runner-up
    const misprint = ROWS.map((r): Row => r[0] === '04/02' ? [r[0], r[1], r[2], '501.00', r[4]] : r);
    const misread = ROWS.map((r): Row => r[0] === '04/02' ? [r[0], r[1], r[2], '506.00', r[4]] : r);
    const calls = await stubMacOcr(page, {pages: {'': vision(runs(misread), {'506.00': ['500.00']})}});
    const row = workbench.exparsed.locator('li.frow').filter({hasText: NAME});
    await workbench.exparsed.locator('#file').setInputFiles(await writePdf(testInfo, runs(misprint)));
    await expect(row).toContainText('text did not reconcile');
    await row.getByRole('button', {name: 'Try OCR'}).click();
    await expect(row).toContainText(/✓ reconciled · 6 rows/, {timeout: 20_000});
    await expect.poll(() => calls).toEqual(expect.arrayContaining(['POST /pdf', 'GET /pdf/fb1/0', 'DELETE /pdf/fb1']));
  });

  test('deposits and withdrawals that both total $300.00: either column reading reconciles, so none is taken', async ({workbench, page}, testInfo) => {
    await stubMacOcr(page, {pages: {}});
    const sym: Row[] = [['04/02', 'Mobile Deposit', null, '100.00', null], ['04/03', 'Branch Deposit', null, '200.00', null], ['04/09', 'Card Purchase', '150.00', null, null], ['04/12', 'ACH Debit', '150.00', null, null]];
    const sum: [string, string][] = [['Beginning Balance', '$1,000.00'], ['Deposits and Additions', '300.00'], ['Checks and Withdrawals', '300.00'], ['Ending Balance', '$1,000.00']];
    const row = workbench.exparsed.locator('li.frow').filter({hasText: NAME});
    await workbench.exparsed.locator('#file').setInputFiles(await writePdf(testInfo, runs(sym, sum)));
    await expect(row).toContainText('text did not reconcile', {timeout: 20_000});
    await expect(row).not.toContainText('✓ reconciled');
  });

  test('a row read by position cites its line in exparsed and in the Desk, and both pass axe', async ({workbench, page}, testInfo) => {
    const runtime = process.env.PYODIDE_DIR;
    test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
    await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
      const name = path.basename(new URL(route.request().url()).pathname);
      await route.fulfill({path: path.join(runtime!, name), headers: {'Access-Control-Allow-Origin': '*',
        'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
    });
    await stubMacOcr(page, {pages: {}});
    const {exparsed, desk} = workbench;
    const row = exparsed.locator('li.frow').filter({hasText: NAME});
    await exparsed.locator('#file').setInputFiles(await writePdf(testInfo, runs()));
    await expect(row).toContainText(/✓ reconciled · 6 rows/, {timeout: 20_000});

    await exparsed.getByRole('button', {name: 'Underwrite', exact: true}).click();
    await exparsed.getByRole('button', {name: 'Run underwriting', exact: true}).click();
    await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout: 30_000});

    // exparsed: the deposit's citation opens the statement with that row marked
    const cite = exparsed.locator('.uwq table.uwev tbody tr').filter({hasText: 'Mobile Deposit 102'}).first().getByRole('button', {name: /^post-narrative\.pdf p1 r1$/});
    await expect(cite).toBeVisible();
    await cite.click();
    const marked = exparsed.locator('#statementPreview tr.hit');
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText('Mobile Deposit 102');
    await expect(marked).toContainText('500.00');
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
    const deposit = list.getByRole('row').filter({hasText: '2026-04-02'}).filter({hasText: 'Credit'});
    await expect(deposit).toHaveCount(1);
    await expect(deposit.locator('td').nth(3)).toHaveText('$500.00');
    await deposit.locator('td').nth(6).getByRole('button').click();
    await desk.getByRole('dialog', {name: 'Transaction evidence'}).getByRole('button', {name: 'View original source'}).click();
    const line = desk.getByRole('dialog', {name: 'Source evidence'}).locator('[aria-current="true"]');
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('500.00');
    await expect(line).toContainText('Mobile Deposit 102');
    expect(await scanA11y(page)).toEqual([]);
  });
});
