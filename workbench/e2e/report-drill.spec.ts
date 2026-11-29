import {readFile} from 'node:fs/promises';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import type {Workbench} from './workbench';
import {reportInDesk} from './desk-report';

// PR #24 (slice 4a). #1 / 5e: the report heading says whether the report shown is the current snapshot.
// #2: a Table 2 month figure opens exactly its ledger rows as a filter with a chip. The export carries neither.
const t2 = (w: Workbench) => w.desk.locator('#engine-table-2 + .table-scroll');
const chip = (w: Workbench) => w.desk.getByRole('group', {name: 'Active Table 2 filter'});
const monthRow = (w: Workbench, m: string) => t2(w).locator('tbody tr').filter({has: w.desk.locator('td[data-label="Month"]', {hasText: new RegExp(`^${m}$`)})});
const cents = (s: string) => Math.round(Number(s.replace(/[$,+]/g, '')) * 100);
// The workbench engine prints Table 2 figures in exact cents ("$24,250.00 (STRIP_RECREDIT)"): the rows must add up exactly.
const printedCents = (s: string) => cents(/^\$[\d,]+\.\d{2}(?=$| \()/.exec(s.trim())![0]);
const postedCredits = async (w: Workbench) => cents(await w.desk.locator('.stat').filter({hasText: 'Posted credits'}).locator('.value').innerText());
const reloadOnReport = async (w: Workbench) => {
  await w.page.goto('/#desk');
  await w.page.reload();   // a hash-only navigation keeps the page; the Desk must read the saved workspace
  await expect(w.desk.locator('#page-title')).toBeAttached();
  await w.openView('Underwriting report');
};

test('the report heading says Current snapshot, then No current snapshot after a Desk save; the export says neither', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const {desk} = workbench, line = desk.locator('.heading .snapshot-stamp');
  await expect(line).toHaveText(/^Current snapshot · Ledger exported \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  await expect(line.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  expect(await scanA11y(page)).toEqual([]);
  const html = await readFile((await (await workbench.download(desk.getByRole('button', {name: 'Export HTML report'}))).path())!, 'utf8');
  expect(html).not.toMatch(/snapshot-stamp|Current snapshot|No current snapshot|t2-drill|data-drill|drill-chip/);

  await workbench.openView('Ledger explorer');
  await expect(desk.locator('.snapshot-stamp')).toHaveCount(0);
  await desk.locator('[data-tx]').first().click();
  await desk.getByRole('dialog', {name: 'Transaction evidence'}).getByRole('button', {name: 'Save and discard report'}).click();
  await workbench.openView('Underwriting report');
  await expect(line).toHaveText('No current snapshot · discarded after a Desk change');
  await reloadOnReport(workbench);
  await expect(line).toHaveText('No current snapshot · discarded after a Desk change');
  expect(await scanA11y(page)).toEqual([]);
  await page.emulateMedia({forcedColors: 'active'});
  await expect(line).toBeVisible();
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px, a Table 2 figure opens exactly its ledger rows and the filter clears three ways`, async ({workbench, page}, testInfo) => {
    await page.setViewportSize({width, height});
    await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
    const {desk} = workbench, jan = monthRow(workbench, 'Jan-26');
    // Only the month rows' three figure columns: never Month, Days Counted, Counted?, TOR, Last-3 Avg or BASIS.
    for (const label of ['Month', 'Days Counted', 'Counted?']) await expect(t2(workbench).locator(`td[data-label="${label}"] button`)).toHaveCount(0);
    for (const m of ['TOR', 'Last-3 Avg', 'BASIS']) await expect(monthRow(workbench, m).getByRole('button')).toHaveCount(0);
    expect(await scanA11y(page)).toEqual([]);

    const counts: Record<string, number> = {};
    for (const [i, column] of ['Gross Credits', 'Stripped Inflows', 'True Revenue'].entries()) {
      await workbench.openView('Underwriting report');
      const cell = jan.locator(`td[data-label="${column}"]`), text = (await cell.innerText()).trim(), b = cell.getByRole('button');
      if (!(await b.count())) { expect(text).toMatch(/^\$0(\.00)?$/); counts[column] = 0; continue; }
      const label = (await b.getAttribute('aria-label'))!;
      expect(label).toMatch(new RegExp(`^Show the \\d+ ledger rows? behind Jan-26 ${column}: `));
      expect(label.endsWith(text)).toBe(true);
      const n = counts[column] = Number(/Show the (\d+)/.exec(label)![1]);
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(24);
      if (i === 1) { await b.focus(); await page.keyboard.press('Enter'); } else await b.click();

      await expect(desk.locator('#page-title')).toHaveText('Ledger explorer');
      await expect(desk.locator('#page-title')).toBeFocused();
      await expect(chip(workbench).locator(':scope > span')).toHaveText(`Table 2 · Jan-26 · ${column} (${n} ${n === 1 ? 'row' : 'rows'})`);
      const rows = desk.locator('#search-results tbody tr');
      await expect(rows).toHaveCount(n);
      for (const r of await rows.all()) {
        await expect(r.locator('td').first()).toHaveText(/^2026-01-/);
        await expect(r).toContainText('CREDIT');
      }
      expect(await postedCredits(workbench)).toBe(printedCents(text));
      const box = (await chip(workbench).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await scanA11y(page)).toEqual([]);
    }
    expect(counts['Gross Credits']).toBe(counts['Stripped Inflows'] + counts['True Revenue']);

    // Clear 1: the chip's button; focus moves to search.
    const rows = desk.locator('#search-results tbody tr');
    await chip(workbench).getByRole('button', {name: 'Clear filter'}).click();
    await expect(chip(workbench)).toHaveCount(0);
    await expect(desk.locator('#search')).toBeFocused();
    expect(await rows.count()).toBeGreaterThan(counts['Gross Credits']);
    // Clear 2: Reset filters.
    await workbench.openView('Underwriting report');
    await jan.locator('td[data-label="Gross Credits"]').getByRole('button').click();
    await expect(chip(workbench)).toBeVisible();
    await desk.getByRole('button', {name: 'Reset filters', exact: true}).click();
    await expect(chip(workbench)).toHaveCount(0);
    // Clear 3: switching reviews.
    await workbench.openView('Underwriting report');
    await jan.locator('td[data-label="Gross Credits"]').getByRole('button').click();
    await expect(chip(workbench)).toBeVisible();
    const original = await desk.locator('#review-switch').inputValue();
    await desk.getByRole('button', {name: 'New review', exact: true}).click();
    const dialog = desk.getByRole('dialog');
    await dialog.getByLabel('Merchant / review name').fill('Second synthetic review');
    await dialog.getByRole('button', {name: 'Save', exact: true}).click();
    await desk.locator('#review-switch').selectOption(original);
    await workbench.openView('Ledger explorer');
    await expect(chip(workbench)).toHaveCount(0);
  });
}

// Two statements with no printed account number: exparsed keeps each file as its own engine account ("file <name>"),
// with no primary account, so January Gross Credits sums both. The Desk labels both files' rows with the same masked
// UNVERIFIED account, so the files, not the Account column, tell the two engine accounts apart.
test('two statements on two accounts: a January figure opens rows from both', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, [testInfo.outputPath('acme-a.csv'), testInfo.outputPath('acme-b.csv')]);
  const {desk} = workbench;
  await expect(desk.locator('#engine-table-1 + .table-scroll tbody tr')).toHaveCount(2);
  await expect(desk.locator('#engine-table-1 + .table-scroll tbody')).not.toContainText('(Primary)');
  const cell = monthRow(workbench, 'Jan-26').locator('td[data-label="Gross Credits"]');
  const text = (await cell.innerText()).trim();
  await cell.getByRole('button').click();
  await expect(chip(workbench)).toBeVisible();
  const sources = await desk.locator('#search-results tbody tr td:last-child').allInnerTexts();
  const files = sources.map(s => s.split(' · ')[0]);
  expect(new Set(files)).toEqual(new Set(['acme-a.csv', 'acme-b.csv']));
  expect(files.filter(f => f === 'acme-a.csv').length).toBe(files.length / 2);
  expect(await postedCredits(workbench)).toBe(printedCents(text));
});

test('a discard removes an open Table 2 filter and says so once', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const {desk} = workbench;
  await monthRow(workbench, 'Jan-26').locator('td[data-label="Gross Credits"]').getByRole('button').click();
  await expect(chip(workbench)).toBeVisible();
  await desk.locator('#search-results [data-tx]').first().click();
  await desk.getByRole('dialog', {name: 'Transaction evidence'}).getByRole('button', {name: 'Save and discard report'}).click();
  await expect(chip(workbench)).toHaveCount(0);
  const notice = desk.locator('#search-results [role="status"]');
  await expect(notice).toHaveText('The Table 2 filter was removed because the report it came from is no longer on screen.');
  await desk.locator('#search').fill('a');
  await expect(notice).toHaveCount(0);
});

test('one Desk row that no longer matches its engine reference turns every Table 2 link off, with the reason', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  await expect(t2(workbench).getByRole('button').first()).toBeVisible();
  // Rewrites the saved Desk workspace (the Desk's policy forbids eval), then reloads on the Desk.
  await workbench.desk.locator('body').evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
    const get = (k: string) => new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get(k); q.onsuccess = () => resolve(q.result); });
    const state = await get('state'), revision = await get('revision');
    state.reviews.find((r: any) => r.engineReport).transactions[0].engineSourceRef = 'no such reference';
    await new Promise(resolve => { const tx = db.transaction('workspace', 'readwrite'); tx.objectStore('workspace').put(state, 'state');
      tx.objectStore('workspace').put((revision ?? 0) + 1, 'revision'); tx.oncomplete = resolve; });
    db.close();
  });
  await reloadOnReport(workbench);
  await expect(t2(workbench).getByRole('button')).toHaveCount(0);
  await expect(workbench.desk.locator('.engine-t2-note'))
    .toHaveText('Table 2 figures do not open ledger rows: 1 engine classification could not be matched to exactly one ledger row.');
  expect(await scanA11y(page)).toEqual([]);
});
