import {copyFile, readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import type {Workbench} from './workbench';
import {plantGapLabels, reportInDesk} from './desk-report';

// Critique issue #5b: the HTML export is a committee-ready file. Opened offline by someone who never used the workbench,
// it shows the Surge header with only real metadata, the Desk's answer strip, provenance and typography, the open
// questions, the ten tables, the answers table and the statement rows behind each cited engine ID. It prints cleanly.

const HARBOR = 'rgb(16, 46, 56)', MUTED = 'rgb(82, 101, 107)', REVIEW = 'rgb(133, 80, 0)', REVIEW_TINT = 'rgb(255, 244, 214)';

// The Desk's saved review name and report, read from its workspace.
const saved = (w: Workbench) => w.desk.locator('body').evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
  const state = await new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get('state'); q.onsuccess = () => resolve(q.result); });
  db.close();
  const r = state.reviews.find((x: any) => x.engineReport);
  return {name: r.name as string, report: r.engineReport};
});

// Exports the report, then opens the file in its own tab the way a committee reader would, recording every request.
async function openExport(w: Workbench, page: Page, {plant = false} = {}) {
  await reportInDesk(w, page, test.info().outputPath('acme-stack.csv'));
  if (plant) await plantGapLabels(w);
  // Saved under its .html name, as the reader would receive it (the download's temporary path has no extension).
  const file = test.info().outputPath('export.html');
  await copyFile((await (await w.download(w.desk.getByRole('button', {name: 'Export HTML report'}))).path())!, file);
  const viewer = await page.context().newPage();
  const requests: string[] = [];
  viewer.on('request', r => requests.push(r.url()));
  await viewer.goto(pathToFileURL(file).href);
  return {viewer, html: await readFile(file, 'utf8'), requests, ...(await saved(w))};
}
const lineBoxes = (p: Page) => p.locator('.gap, .nobr').evaluateAll(els => els.map(el => {
  const range = document.createRange(); range.selectNodeContents(el);
  return {text: el.textContent!, lines: new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size};
}));

test('the export opens offline with the header, the strip, open questions, ten tables, answers and cited rows', async ({workbench, page}) => {
  const {viewer, html, requests, name, report} = await openExport(workbench, page);
  expect(requests.every(u => /^(file|data):/.test(u)), requests.join('\n')).toBe(true);
  expect(html).not.toMatch(/(?:src|href)="(?!#)/);
  await expect(viewer).toHaveTitle(`${name} · Underwriting report`);
  const head = viewer.getByRole('banner');
  await expect(head.getByRole('img', {name: 'Surge Capital'})).toBeVisible();
  await expect(head.getByRole('heading', {level: 1})).toHaveText(name);
  const meta = await head.locator('dl > div').evaluateAll(ds => ds.map(d => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent]));
  expect(meta.map(([dt]) => dt)).toEqual(['Source statements', 'Ledger exported', 'Report exported', 'Engine', 'Policy', 'Ledger SHA-256']);
  expect(Object.fromEntries(meta)).toMatchObject({'Engine': `exparsed engine ${report.audit.engine_version}`, 'Policy': report.audit.policy_version,
    'Ledger SHA-256': report.audit.ledger_sha256, 'Source statements': report.ledger.files.map((f: any) => f.name).join(' · ')});
  expect(Object.fromEntries(meta)['Ledger exported']).toBe(`${new Date(report.ledger.exportedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  expect(Object.fromEntries(meta)['Report exported']).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  await expect(viewer.locator('body')).not.toContainText(/built|rerun|approve|decline/i);

  // Ten report tables, then the answers table and the appendix as separate supplement tables.
  await expect(viewer.locator('table:not(.supplement)')).toHaveCount(10);
  await expect(viewer.locator('h3[id^="engine-table-"]')).toHaveText(report.tables.map((t: any) => t.title));
  // The strip: three answers with links that move within the file.
  const strip = viewer.getByRole('region', {name: 'Underwriting decision'}).locator('.engine-answers');
  for (const [link, target] of [[/^Can they pay · Table 8/, '#engine-table-8'], [/^Stack · Table 4/, '#engine-table-4'], [/^Will-pay · Table 8/, '#engine-will-pay']] as const) {
    await strip.getByRole('link', {name: link}).click();
    await expect(viewer.locator(target)).toBeInViewport();
  }
  await expect(viewer.getByRole('heading', {name: /^Answers to the engine's questions \(\d+ answered · \d+ open\)$/})).toBeVisible();
  // Each cited ID links to its row in the appendix, numbered by first citation; the amount is a signed figure.
  const links = viewer.locator('a.cite-link');
  expect(await links.count()).toBeGreaterThan(0);
  const ids = [...new Set(await links.allTextContents())];
  const rows = viewer.locator('.cited-rows tbody tr');
  await expect(rows).toHaveCount(ids.length);
  await expect(rows.locator('td:nth-child(2)')).toHaveText(ids);
  await links.first().click();
  await expect(viewer.locator('#cited-1')).toBeInViewport();
  for (const cell of await rows.locator('td[data-label="Amount"]').all()) {
    await expect(cell).toHaveText(/^[+-]\$[\d,]+\.\d\d$/);
    expect(await cell.evaluate(el => [getComputedStyle(el).textAlign, getComputedStyle(el).fontVariantNumeric])).toEqual(['right', 'lining-nums tabular-nums']);
  }
  await viewer.screenshot({path: test.info().outputPath('export-1280.png'), fullPage: true});
});

for (const width of [1280, 375] as const) {
  test(`at ${width}px the exported gap labels keep their treatments on one line and the file passes axe`, async ({workbench, page}) => {
    const {viewer} = await openExport(workbench, page, {plant: true});
    await viewer.setViewportSize({width, height: width === 375 ? 812 : 800});
    // PR #13 P8: the exported strip says the live stack counts Y positions only, beside its figure, without overflow.
    const live = viewer.locator('.engine-answers dd.engine-answer-figure').filter({hasText:'Total Live Stack'});
    await expect(live).toHaveText(/^Total Live Stack · Y positions only \$/);
    expect(await live.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const style = (sel: string) => viewer.locator(sel).first().evaluate(el => { const s = getComputedStyle(el);
      return {color: s.color, background: s.backgroundColor, size: s.fontSize, spacing: s.letterSpacing, weight: s.fontWeight}; });
    expect(await style('#engine-table-9 + .table-scroll .gap-review')).toMatchObject({color: REVIEW, background: REVIEW_TINT, weight: '700'});
    expect(await style('#engine-table-9 + .table-scroll .gap-muted')).toMatchObject({color: MUTED, size: '11px', weight: '400'});
    expect(await style('.gap-dash')).toMatchObject({color: MUTED});
    const zero = viewer.locator('#engine-table-5 + .table-scroll td[data-label="Monthly Avg"]').first();
    await expect(zero).toHaveText('$0.00');
    expect(await zero.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).textAlign, el.querySelector('.gap')])).toEqual([HARBOR, 'right', null]);
    const boxes = await lineBoxes(viewer);
    expect(boxes.length).toBeGreaterThan(5);
    expect(boxes.filter(b => b.lines !== 1)).toEqual([]);
    await viewer.screenshot({path: test.info().outputPath(`export-gaps-${width}.png`), fullPage: true});
    expect(await scanA11y(viewer)).toEqual([]);
  });
}

test('in forced colours the exported badges keep a box and the muted labels stay plain', async ({workbench, page}) => {
  const {viewer} = await openExport(workbench, page, {plant: true});
  await viewer.emulateMedia({forcedColors: 'active'});
  const border = (sel: string) => viewer.locator(sel).first().evaluate(el => [getComputedStyle(el).borderTopStyle, getComputedStyle(el).borderTopWidth]);
  expect(await border('.gap-review')).toEqual(['solid', '1px']);
  expect(await border('.provenance-engine')).toEqual(['solid', '1px']);
  expect((await border('.gap-muted'))[0]).toBe('none');
  expect((await border('.gap-dash'))[0]).toBe('none');
  expect(await scanA11y(viewer)).toEqual([]);
});

test('the export prints: no index, no inner scroll, repeated headers, exact badge colours, a multi-page PDF', async ({workbench, page}) => {
  const {viewer} = await openExport(workbench, page, {plant: true});
  // Letter paper less the 12mm side margins is about 7.6in, roughly 730 CSS px.
  await viewer.setViewportSize({width: 730, height: 1000});
  await viewer.emulateMedia({media: 'print'});
  expect(await viewer.locator('nav').evaluate(el => getComputedStyle(el).display)).toBe('none');
  const scroll = await viewer.locator('.table-scroll').evaluateAll(els => els.map(el => getComputedStyle(el).overflowX));
  expect(new Set(scroll)).toEqual(new Set(['visible']));
  expect(await viewer.locator('thead').first().evaluate(el => getComputedStyle(el).display)).toBe('table-header-group');
  expect(await viewer.locator('.gap-review').first().evaluate(el => getComputedStyle(el).printColorAdjust)).toBe('exact');
  expect(await viewer.locator('tbody tr').first().evaluate(el => getComputedStyle(el).breakInside)).toBe('avoid');
  // PR #13 P8: the qualified live-stack line fits the Letter width too.
  const live = viewer.locator('.engine-answers dd.engine-answer-figure').filter({hasText:'Total Live Stack · Y positions only'});
  expect(await live.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  // Nothing runs off the page edge.
  expect(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await viewer.screenshot({path: test.info().outputPath('export-print.png'), fullPage: true});
  const pdf = await viewer.pdf({format: 'Letter', printBackground: true, path: test.info().outputPath('export.pdf')});
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length).toBeGreaterThan(1);
});
