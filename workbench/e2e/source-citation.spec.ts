import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import type {Workbench} from './workbench';

// Critique issue #2, first slice: an engine ID cited in a Desk report note opens the cited row's source evidence with
// that exact line marked. A citation that does not resolve to one row says so and marks nothing. The classifications
// list shows date, direction and signed amount. The HTML export is unchanged.

// One January statement with no account number: card settlements, ten daily ACME FUNDING debits that stop on 01/15
// (Table 4: a WATCH position with a STOPPED event) and one R01 return credit on 01/08 (Table 7).
function statement(): string {
  const days: string[] = [];
  for (let d = 2; d <= 30; d++) {
    const w = new Date(Date.UTC(2026, 0, d)).getUTCDay();
    if (w && w < 6 && d !== 19) days.push(`01/${String(d).padStart(2, '0')}/2026`);
  }
  const rows: [string, string, number][] = [];
  days.forEach((day, i) => {
    rows.push([day, 'CARD SETTLEMENT SQUARE INC', 1200]);
    if (i < 10) rows.push([day, 'ACH DEBIT ACME FUNDING LLC', -250]);
    if (i === 4) rows.push([day, 'ACH RETURN R01 ACME FUNDING LLC', 250]);
  });
  let balance = 5000;
  const out = rows.map(([d, desc, amt]) => {
    balance += amt;
    return `${amt > 0 ? 'CREDIT' : 'DEBIT'},${d},"${desc}",${amt.toFixed(2)},${amt > 0 ? 'ACH_CREDIT' : 'ACH_DEBIT'},${balance.toFixed(2)},`;
  });
  return ['Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #', ...out.reverse(), ''].join('\n');
}

async function reportInDesk(workbench: Workbench, page: Page, file: string) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  await writeFile(file, statement());
  await workbench.loadStatements([file]);
  const {exparsed} = workbench;
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  const send = exparsed.locator('#uwDeskReport');
  await expect(send).toBeEnabled({timeout:30000});
  await send.click();
  if (/^Send with/.test(await send.innerText())) await send.click();
  await expect(workbench.inbox).toBeVisible();
  await workbench.importAll();
  await workbench.openView('Underwriting report');
}

const table = (workbench: Workbench, n: string) => workbench.desk.locator(`#engine-table-${n} + .table-scroll`);
const dialog = (workbench: Workbench) => workbench.desk.getByRole('dialog', {name: 'Source evidence'});
const ID = /^file acme-stack\.csv-[0-9a-f]{12}$/;

// Rewrites the saved Desk workspace (the Desk's policy forbids eval, so the two edits are named), then reloads on the Desk.
// 'share-return-ref': another row on the return's date takes the return row's engine reference.
// 'change-stopped-line': the evidence line of the 01/15 ACME debit names a different payee.
async function editWorkspace(workbench: Workbench, edit: 'share-return-ref' | 'change-stopped-line') {
  await workbench.desk.locator('body').evaluate(async (_, edit) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
    });
    const get = (k: string) => new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get(k); q.onsuccess = () => resolve(q.result); });
    const state = await get('state'), revision = await get('revision');
    // The review that holds this statement (the selection may be saved under its own key).
    const r = state.reviews.find((x: any) => x.transactions.some((t: any) => t.exparsedFile === 'acme-stack.csv'));
    if (edit === 'share-return-ref') {
      const ret = r.transactions.find((t: any) => t.description.endsWith('ACH RETURN R01 ACME FUNDING LLC'));
      r.transactions.find((t: any) => t !== ret && t.date === ret.date).engineSourceRef = ret.engineSourceRef;
    } else {
      r.sources[0].text = r.sources[0].text.replace(/^(2026-01-15\|[^\n]*)ACME FUNDING LLC(\|ACH_DEBIT)$/m, '$1ACME FUNDING CORP$2');
    }
    await new Promise(resolve => { const tx = db.transaction('workspace', 'readwrite'); tx.objectStore('workspace').put(state, 'state');
      tx.objectStore('workspace').put((revision ?? 0) + 1, 'revision'); tx.oncomplete = resolve; });
    db.close();
  }, edit);
  await workbench.page.goto('/#desk');
  await workbench.page.reload();   // a hash-only navigation keeps the page; the Desk must read the edited workspace
  await expect(workbench.desk.locator('#page-title')).toBeAttached();
  await workbench.openView('Underwriting report');
}

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px, Table 4 and Table 7 IDs open the source with the cited line marked`, async ({workbench, page}, testInfo) => {
    await page.setViewportSize({width, height});
    await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));

    // Table 4: the STOPPED event cites the last ACME debit.
    const stopped = table(workbench, '4').getByRole('row').filter({hasText: 'STOPPED'});
    const t4 = stopped.getByRole('button', {name: /^Open source row for /});
    await expect(t4).toHaveCount(1);
    await expect(t4).toHaveText(ID);
    const t4id = await t4.innerText();
    await expect(t4).toHaveAccessibleName(`Open source row for ${t4id}: 2026-01-15, -$250.00, DEBIT ACH DEBIT ACME FUNDING LLC`);
    await t4.click();
    const d = dialog(workbench);
    await expect(d).toBeVisible();
    const line = d.locator('[aria-current="true"]');
    await expect(line).toHaveCount(1);
    await expect(line).toHaveText(/^2026-01-15\|[^|]*\|-250\.00\|[^|]*\|\|DEBIT ACH DEBIT ACME FUNDING LLC\|ACH_DEBIT$/);
    await expect(line).toBeInViewport();
    await expect(d.getByRole('status').filter({hasText: 'Marked row:'})).toContainText('2026-01-15 · -$250.00 · DEBIT ACH DEBIT ACME FUNDING LLC');
    await expect(d.locator('.callout[role="status"]')).toHaveCount(0);
    // The Current marker; the line keeps the source text's own font (no new family).
    const style = await line.evaluate(el => { const s = getComputedStyle(el); return [s.borderInlineStartWidth, s.borderInlineStartColor, s.fontFamily === getComputedStyle(el.parentElement!).fontFamily]; });
    expect(style).toEqual(['3px', 'rgb(0, 138, 121)', true]);
    expect(await scanA11y(page)).toEqual([]);
    await d.getByRole('button', {name: 'Done'}).click();

    // Table 7: the return credit.
    const t7 = table(workbench, '7').getByRole('button', {name: /^Open source row for /});
    await expect(t7).toHaveCount(1);
    await expect(t7).toHaveAccessibleName(/: 2026-01-08, \$250\.00, (CREDIT )?ACH RETURN R01 ACME FUNDING LLC$/);
    await t7.click();
    await expect(dialog(workbench).locator('[aria-current="true"]')).toHaveText(/^2026-01-08\|[^|]*\|250\.00\|[^|]*\|\|(CREDIT )?ACH RETURN R01 ACME FUNDING LLC\|ACH_CREDIT$/);
    await expect(dialog(workbench).locator('[aria-current="true"]')).toBeInViewport();
    await expect(dialog(workbench).locator('[aria-current="true"]')).toHaveCount(1);
  });
}

test('the classifications list shows date, direction and signed amount, and its row opens the same marked line', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const {desk} = workbench;
  await desk.getByText('Transaction classifications and source references').click();
  const list = desk.getByRole('region', {name: 'Engine classifications'});
  await expect(list.locator('th')).toHaveText(['Engine ID','Date','Direction','Amount','Engine category','Basis','Source']);
  const debit = list.getByRole('row').filter({hasText: '2026-01-15'}).filter({hasText: 'Debit'});
  await expect(debit).toHaveCount(1);
  const amount = debit.locator('td').nth(3);
  await expect(amount).toHaveText('-$250.00');
  expect(await amount.evaluate(el => [getComputedStyle(el).textAlign, getComputedStyle(el).fontVariantNumeric])).toEqual(['right', 'lining-nums tabular-nums']);
  await expect(list.getByRole('row').filter({hasText: '2026-01-08'}).filter({hasText: 'Credit'}).filter({hasText: '$250.00'})).toHaveCount(1);

  await debit.locator('td').nth(6).getByRole('button').click();
  const tx = desk.getByRole('dialog', {name: 'Transaction evidence'});
  await tx.getByRole('button', {name: 'View original source'}).click();
  await expect(dialog(workbench).locator('[aria-current="true"]')).toHaveText(/^2026-01-15\|.*ACH DEBIT ACME FUNDING LLC\|ACH_DEBIT$/);
});

test('an ID that matches two ledger rows shows only a notice; a line that no longer matches is not marked', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const returnRef = await table(workbench, '7').getByRole('button').innerText();
  expect(returnRef).toMatch(ID);

  // Two Desk rows now carry the return row's engine reference, so its ID cannot pick one of them.
  await editWorkspace(workbench, 'share-return-ref');
  const t7 = table(workbench, '7').getByRole('button');
  await expect(t7).toHaveAccessibleName(`Open source row for ${returnRef}: not matched to one ledger row`);
  await t7.click();
  const d = dialog(workbench);
  await expect(d.getByRole('status').filter({hasText: 'could not be matched'})).toHaveText(
    `${returnRef} could not be matched to exactly one ledger row, so no source row is marked. Find it under Transaction classifications and source references.`);
  await expect(d.locator('pre, h3, [aria-current]')).toHaveCount(0);   // no source file is shown
  expect(await scanA11y(page)).toEqual([]);
  await d.getByRole('button', {name: 'Done'}).click();

  // The STOPPED debit still resolves, but its evidence line now says something else: the source opens, unmarked.
  await editWorkspace(workbench, 'change-stopped-line');
  await table(workbench, '4').getByRole('row').filter({hasText: 'STOPPED'}).getByRole('button').click();
  await expect(d.locator('[aria-current]')).toHaveCount(0);
  await expect(d.locator('pre').first()).toContainText('ACH DEBIT ACME FUNDING CORP');
  await expect(d.locator('.callout[role="status"]')).toHaveText(/could not be found exactly in this source text, so no row is marked\.$/);
});

test('the HTML export carries no cite controls', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const file = await (await workbench.download(workbench.desk.getByRole('button', {name: 'Export HTML report'}))).path();
  const html = await import('node:fs/promises').then(fs => fs.readFile(file!, 'utf8'));
  expect(html).toContain('Table 7 — RETURN/OD/BOUNCE Log');
  expect(html).not.toMatch(/data-cite|cite-id|<button/);
});
