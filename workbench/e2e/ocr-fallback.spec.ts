import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';

// A text PDF whose words read cleanly but whose figures do not reconcile: the summary prints
// Deposits and Additions as $400.00 while the one deposit and its section total print $500.00.
// The Mac OCR helper (stubbed here; nothing listens on 8091 in CI) reads the rendered page with
// the true $500.00, and that reading reconciles: $1,000.00 + $500.00 - $200.00 = $1,300.00.
const NAME = 'ocr-fallback.pdf';
const CW = 5.4;   // Courier advance at 9 pt (600/1000 em)
const right = (s: string, x: number) => x - s.length * CW;

type Run = [text: string, x: number, y: number];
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

// One Letter page in Courier (a base font: nothing embedded, WinAnsi), xref offsets computed.
function textPdf(lines: Run[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, m => '\\' + m);
  const stream = 'BT /F1 9 Tf\n' + lines.map(([t, x, y]) => `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc(t)}) Tj`).join('\n') + '\nET';
  const objs = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 1 0 R >> >> /Contents 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Catalog /Pages 4 0 R >>',
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// What mac_ocr_server.py returns for a page (visionToPage input): pixel boxes, top-left origin.
const PX = 2;
const vision = () => ({
  w: 612 * PX, h: 792 * PX, pxPerPt: PX, heightPt: 792,
  lines: runs('500.00').map(([t, x, y]) => ({t, x: x * PX, y: (792 - y - 7) * PX, w: t.length * CW * PX, h: 10 * PX})),
});

// Stubs every request to the Mac OCR helper and records them ("GET /health", "POST /pdf", ...).
async function stubMacOcr(page: Page) {
  const calls: string[] = [];
  const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type'};
  await page.route('http://127.0.0.1:8091/**', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (method === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    calls.push(`${method} ${url.pathname}`);
    const json = (body: unknown) => route.fulfill({status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body)});
    if (method === 'GET' && url.pathname === '/health') return json({status: 'healthy', engine: 'mac-vision', pdf: true});
    if (method === 'POST' && url.pathname === '/pdf') return json({id: 'fb1', pages: 1});
    if (method === 'GET' && url.pathname === '/pdf/fb1/0') return json(vision());
    if (method === 'DELETE' && url.pathname === '/pdf/fb1') return json({});
    return route.fulfill({status: 404, headers: cors, body: ''});
  });
  return calls;
}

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
