import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import {right, stubMacOcr as macOcr, textPdf, vision, type Run} from './mac-ocr-stub';

// A text PDF whose words read cleanly but whose figures do not reconcile: the summary prints
// Deposits and Additions as $400.00 while the one deposit and its section total print $500.00.
// The Mac OCR helper (stubbed here; nothing listens on 8091 in CI) reads the rendered page with
// the true $500.00, and that reading reconciles: $1,000.00 + $500.00 - $200.00 = $1,300.00.
const NAME = 'ocr-fallback.pdf';
function runs(summaryDeposits: string): Run[] {
  return [
    ['January 01, 2026 through January 31, 2026', 300, 740], ['Account Number: 000000987654321', 300, 726],
    ['CHECKING SUMMARY', 50, 712],
    ['Beginning Balance', 50, 698], ['$1,000.00', right('$1,000.00', 510), 698],
    ['Deposits and Additions', 50, 684], ['1', 300, 684], [summaryDeposits, right(summaryDeposits, 510), 684],
    ['Electronic Withdrawals', 50, 670], ['1', 300, 670], ['200.00', right('200.00', 510), 670],
    ['Ending Balance', 50, 656], ['$1,300.00', right('$1,300.00', 510), 656],
    ['DEPOSITS AND ADDITIONS', 50, 628], ['DATE', 50, 614], ['DESCRIPTION', 100, 614], ['AMOUNT', right('AMOUNT', 510), 614],
    ['01/05', 50, 600], ['Deposit Shared Branch 101', 100, 600], ['500.00', right('500.00', 510), 600],
    ['Total Deposits and Additions', 50, 586], ['$500.00', right('$500.00', 510), 586],
    ['ELECTRONIC WITHDRAWALS', 50, 558], ['DATE', 50, 544], ['DESCRIPTION', 100, 544], ['AMOUNT', right('AMOUNT', 510), 544],
    ['01/20', 50, 530], ['ACH Debit Acme Funding LLC', 100, 530], ['200.00', right('200.00', 510), 530],
    ['Total Electronic Withdrawals', 50, 516], ['$200.00', right('$200.00', 510), 516],
    ['Please examine this statement promptly and report any difference to the bank within thirty days.', 50, 480],
    ['Thank you for banking with us. Questions about your account can be answered at any branch office.', 50, 466],
  ];
}

// The page JSON the stubbed helper returns: the same runs, with the true $500.00 in the summary.
const stubMacOcr = (page: Page) => macOcr(page, {pages: {'': vision(runs('500.00'))}});

async function writePdf(testInfo: {outputPath: (...p: string[]) => string}) {
  const file = testInfo.outputPath(NAME);
  await writeFile(file, textPdf(runs('400.00')));
  return file;
}

test.describe('OCR fallback for a text layer that does not reconcile', () => {
  // axe reads cross-origin stylesheets with a request that exparsed's policy refuses (see a11y.spec.ts)
  test.use({expectedErrors: [/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});

  test('Try OCR re-reads the pages with Mac OCR and the statement reconciles', async ({workbench, page}, testInfo) => {
    const calls = await stubMacOcr(page);
    const {exparsed} = workbench;
    await exparsed.locator('#file').setInputFiles(await writePdf(testInfo));
    const row = exparsed.locator('li.frow').filter({hasText: NAME});
    await expect(row).toContainText('text did not reconcile');
    await expect(row).toContainText('✗ 1 break');
    await expect(row.locator('.dot')).toHaveClass(/\bwarn\b/);
    expect(calls, 'auto-OCR is off: nothing is sent').toEqual([]);

    await row.getByRole('button', {name: 'Try OCR'}).click();
    await expect(row).toContainText(/✓ reconciled · 2 rows/, {timeout: 20_000});
    await expect(row.locator('.dot')).toHaveClass(/\bok\b/);
    await expect(row).not.toContainText('text did not reconcile');
    // every page was asked for: the text layer was not kept (recognized > 0)
    await expect.poll(() => calls).toEqual(expect.arrayContaining(['POST /pdf', 'GET /pdf/fb1/0', 'DELETE /pdf/fb1']));
  });

  test('with auto-OCR on and the Mac helper healthy, the broken-math PDF goes to Mac OCR on its own', async ({workbench, page}, testInfo) => {
    const calls = await stubMacOcr(page);
    const {exparsed} = workbench;
    await exparsed.getByRole('button', {name: 'Settings'}).click();
    const auto = exparsed.getByRole('checkbox', {name: 'Auto-OCR scanned files'});
    await exparsed.locator('label.toggle').filter({hasText: 'Auto-OCR scanned files'}).click();   // the switch covers the input
    await expect(auto).toBeChecked();
    await exparsed.locator('#settingsClose').click();

    await exparsed.locator('#file').setInputFiles(await writePdf(testInfo));
    const row = exparsed.locator('li.frow').filter({hasText: NAME});
    await expect(row).toContainText(/✓ reconciled · 2 rows/, {timeout: 20_000});
    await expect(row.locator('.dot')).toHaveClass(/\bok\b/);
    await expect(row.getByRole('button', {name: 'Try OCR'})).toHaveCount(0);
    await expect.poll(() => calls).toEqual(expect.arrayContaining(['GET /health', 'POST /pdf', 'GET /pdf/fb1/0', 'DELETE /pdf/fb1']));
  });

  test('a citation from the OCR-reconciled statement marks its row, and the page passes axe', async ({workbench, page}, testInfo) => {
    const runtime = process.env.PYODIDE_DIR;
    test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
    await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
      const name = path.basename(new URL(route.request().url()).pathname);
      await route.fulfill({path: path.join(runtime!, name), headers: {'Access-Control-Allow-Origin': '*',
        'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
    });
    await stubMacOcr(page);
    const {exparsed} = workbench;
    await exparsed.locator('#file').setInputFiles(await writePdf(testInfo));
    const row = exparsed.locator('li.frow').filter({hasText: NAME});
    await row.getByRole('button', {name: 'Try OCR'}).click();
    await expect(row).toContainText(/✓ reconciled · 2 rows/, {timeout: 20_000});

    await exparsed.getByRole('button', {name: 'Underwrite', exact: true}).click();
    await exparsed.getByRole('button', {name: 'Run underwriting', exact: true}).click();
    await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout: 30_000});

    // the deposit is the row the text layer's summary misprinted; OCR's reading is the ledger now
    const preview = exparsed.locator('#statementPreview');
    const marked = preview.locator('tr.hit');
    for (const [i, text] of ['Deposit Shared Branch 101', 'ACH Debit Acme Funding LLC'].entries()) {
      if (i) await exparsed.getByRole('button', {name: 'Underwrite', exact: true}).click();   // back from the preview
      const cite = exparsed.locator('.uwq table.uwev tbody tr').filter({hasText: text}).first().getByRole('button', {name: /^ocr-fallback\.pdf p1 r\d+$/});
      await expect(cite).toBeVisible();
      await cite.click();
      await expect(preview.getByRole('table')).toBeVisible();
      await expect(marked).toHaveCount(1);
      await expect(marked).toContainText(text);
      await expect(marked).toHaveAttribute('aria-current', 'true');
      await expect(preview.locator('.row-note')).toHaveCount(0);
    }

    expect(await scanA11y(page)).toEqual([]);
  });
});
