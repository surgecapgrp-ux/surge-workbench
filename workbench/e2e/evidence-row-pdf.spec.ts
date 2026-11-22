import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {expect, test} from './fixtures';

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-samples');

// A one-page text PDF with content lines in `ops`, xref offsets recomputed.
function textPdf(ops: string[]): Buffer {
  const stream = 'BT /F1 9 Tf\n' + ops.join('\n') + '\nET';
  const objs = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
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

// The chase-style sample's page, with its two deposits replaced by two $150.00 credits on 01/12 (same page, date
// and amount, distinct descriptions). Totals still hold: 1,000 + 300 - 50 = 1,250.
async function sharedRowPdf(): Promise<Buffer> {
  const src = (await readFile(path.join(SAMPLES, 'chase-style.pdf'), 'latin1'));
  const ops = src.slice(src.indexOf('BT /F1 9 Tf\n') + 12, src.indexOf('\nET\n')).split('\n');
  const swap: Record<string, string> = {
    '(01/05) Tj@614': '(01/12) Tj', '(Deposit) Tj': '(Deposit Shared Branch 202) Tj', '(100.00) Tj': '(150.00) Tj',
    '(ACH Credit Stripe Transfer) Tj': '(Deposit Shared Branch 101) Tj', '(200.00) Tj': '(150.00) Tj',
  };
  return textPdf(ops.flatMap(op => {
    const y = /Tm/.test(op) ? op.split(' ')[5] : '';
    if (y === '488.00' && /50\.00 488|120\.00 488/.test(op)) return [];            // daily balance 01/05 (no activity now)
    for (const [k, v] of Object.entries(swap)) {
      const [text, at] = k.split('@');
      if (op.endsWith(text) && (!at || y === at + '.00')) return [op.slice(0, op.length - text.length) + v];
    }
    return [op];
  }));
}

test('PDF: a question source button marks the cited row when two rows share page, date and amount', async ({workbench, page}, testInfo) => {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const pdf = testInfo.outputPath('shared-page.pdf');
  await writeFile(pdf, await sharedRowPdf());
  const {exparsed} = workbench;
  await workbench.loadStatements([pdf]);
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout:30000});

  const preview = exparsed.locator('#statementPreview');
  const marked = preview.locator('tr.hit');
  const evidenceRow = (text: string) => exparsed.locator('.uwq table.uwev tbody tr').filter({hasText:text}).first();
  const open = async (text: string) => {
    const button = evidenceRow(text).getByRole('button',{name:/^shared-page\.pdf p1 r\d+$/});
    await expect(button).toBeVisible();
    const ref = await button.textContent();
    await button.click();
    await expect(preview.getByRole('table')).toBeVisible();
    return ref;
  };

  // Both rows are on page 1 with date 01/12 and amount 150.00; each citation must mark its own row.
  const ref101 = await open('Deposit Shared Branch 101');
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText('Deposit Shared Branch 101');
  await expect(marked).toHaveAttribute('aria-current','true');
  await expect(preview.locator('.row-note')).toHaveCount(0);

  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  const ref202 = await open('Deposit Shared Branch 202');
  expect(ref202).not.toBe(ref101);
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText('Deposit Shared Branch 202');
  await expect(preview.locator('.row-note')).toHaveCount(0);
});

// Filtered printout: a JSON printout for the statement's account covers 12/29-01/02. Its 01/02 row falls on a date
// the January statement owns, so the export leaves it out and every later row moves up one place ("r2" in the export
// is the third row in the file). Two retained credits share date and amount, and the printout has no page token.
// Running balances let the printout reconcile on its own.
test('filtered printout: a citation of a later retained row marks that row after an overlapping row is omitted', async ({workbench, page}, testInfo) => {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const json = testInfo.outputPath('overlap-printout.json');
  await writeFile(json, JSON.stringify({account:'000000123456789', transactions:[
    {date:'2025-12-29', description:'POS PURCHASE STARBUCKS', amount:-25.00, balance:975.00},
    {date:'2025-12-30', description:'Deposit Shared Branch 101', amount:500.00, balance:1475.00},
    {date:'2025-12-30', description:'Deposit Shared Branch 202', amount:500.00, balance:1975.00},
    {date:'2026-01-02', description:'Deposit Overlap Branch 303', amount:500.00, balance:2475.00},
  ]}, null, 2));
  const {exparsed} = workbench;
  await workbench.loadStatements([path.join(SAMPLES, 'chase-style.pdf'), json]);
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  await expect(exparsed.locator('#uwDeskReport')).toBeEnabled({timeout:30000});

  // The overlapping row is not in the ledger the engine ran on, so no question cites it.
  await expect(exparsed.locator('.uwq table.uwev tbody tr').filter({hasText:'Deposit Overlap Branch 303'})).toHaveCount(0);

  const preview = exparsed.locator('#statementPreview');
  const marked = preview.locator('tr.hit');
  const open = async (text: string, ref: string) => {
    const button = exparsed.locator('.uwq table.uwev tbody tr').filter({hasText:text}).first().getByRole('button',{name:ref,exact:true});
    await expect(button).toBeVisible();
    await button.click();
    await expect(preview.getByRole('table')).toBeVisible();
  };

  // Newest first: file rows are 303 (omitted), 202, 101, Starbucks; export rows are 202 = r1, 101 = r2.
  await open('Deposit Shared Branch 101', 'overlap-printout.json r2');
  await expect(preview.locator('tbody tr')).toHaveCount(4);   // the preview shows the whole file, omitted row included
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText('Deposit Shared Branch 101');
  await expect(marked).toHaveAttribute('aria-current','true');
  await expect(preview.locator('.row-note')).toHaveCount(0);

  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await open('Deposit Shared Branch 202', 'overlap-printout.json r1');
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText('Deposit Shared Branch 202');
  await expect(preview.locator('.row-note')).toHaveCount(0);
});
