import {readFile} from 'node:fs/promises';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import type {Workbench} from './workbench';
import {reportInDesk} from './desk-report';

// Critique issue #5a: in the Desk report, figure columns are right-aligned in tabular figures, each fixed gap label has
// its own treatment, $0 stays a standard Harbor figure, and no label breaks mid-word. The HTML export is unchanged.

const HARBOR = 'rgb(16, 46, 56)', MUTED = 'rgb(82, 101, 107)', REVIEW = 'rgb(133, 80, 0)', REVIEW_TINT = 'rgb(255, 244, 214)';
const FIGURES: Record<string, string[]> = {'2':['Days Counted','Gross Credits','Stripped Inflows','True Revenue'], '3':['Total Inflow Amount [CV]'],
  '4':['Funding Amount','Monthly Cost'], '4b':['Monthly','Weekly','Daily'], '5':['Monthly Avg'], '6':['Monthly','Weekly','Daily','% of Basis'],
  '7':['Amount'], '8':['Max Monthly Payment','Max Weekly Payment','Max Daily Payment'], '9':['Value']};
const TABLES = ['1','2','3','4','4b','5','6','7','8','9'];
const region = (w: Workbench, n: string) => w.desk.locator(`#engine-table-${n} + .table-scroll`);

// Synthetic gap labels planted in the saved report: [table, row, column, text]. The engine itself prints none of them
// for this statement, so the spec writes them into the Desk's saved workspace and reloads.
const PLANTED: [string, number, string, string][] = [
  ['9', 0, 'Value', 'UNAVAILABLE'], ['9', 1, 'Value', 'NONE OBSERVED'],
  ['7', 0, 'Amount', 'UNVERIFIED (Fee: $35.00)'], ['7', 0, 'Cured (≤2bd)?', 'N/A (OD-only)'],
  ['8', 0, 'Max Monthly Payment', 'UNAVAILABLE'],
  ['5', 0, 'Monthly Avg', '$0.00'],
  ['5', 0, 'Basis (Counterparty/Evidence)', 'UNAVAILABLE; worst Jun-26 because the opening checkpoint for the primary account is missing from every statement'],
  ['4b', 0, 'Detail', 'N/A'],
];
async function plantGapLabels(workbench: Workbench) {
  await workbench.desk.locator('body').evaluate(async (_body, planted) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
    const get = (k: string) => new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get(k); q.onsuccess = () => resolve(q.result); });
    const state = await get('state'), revision = await get('revision');
    const report = state.reviews.find((r: any) => r.engineReport).engineReport;
    for (const [n, row, column, text] of planted) {
      const t = report.tables.find((x: any) => x.title.startsWith(`Table ${n} `));
      t.rows[row][t.columns.indexOf(column)] = text;
    }
    await new Promise(resolve => { const tx = db.transaction('workspace', 'readwrite'); tx.objectStore('workspace').put(state, 'state');
      tx.objectStore('workspace').put((revision ?? 0) + 1, 'revision'); tx.oncomplete = resolve; });
    db.close();
  }, PLANTED);
  await workbench.page.goto('/#desk');
  await workbench.page.reload();
  await expect(workbench.desk.locator('#page-title')).toBeAttached();
  await workbench.openView('Underwriting report');
}

// Every report cell with its column, its classes and its computed alignment.
async function reportCells(w: Workbench) {
  return w.desk.locator('.report-section td').evaluateAll(tds => tds.map(td => ({
    table: td.closest('section')!.querySelector('h3')!.id.replace('engine-table-', ''), column: td.dataset.label!,
    text: td.textContent!, num: td.classList.contains('num'), align: getComputedStyle(td).textAlign,
    figures: getComputedStyle(td).fontVariantNumeric, gap: td.querySelector('.gap')?.className ?? ''})));
}

// Line boxes of each label's text, counted from its text range, so a mid-word or mid-phrase break shows as two.
const lineBoxes = (w: Workbench) => w.desk.locator('.report-section .gap, .report-section .nobr, .engine-answers .gap, .engine-answers .nobr').evaluateAll(els => els.map(el => {
  const range = document.createRange(); range.selectNodeContents(el);
  return {text: el.textContent!, lines: new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size};
}));

test('a real run: figure columns are right-aligned tabular figures, sentences and text columns stay left', async ({workbench, page}, testInfo) => {
  await page.setViewportSize({width: 1280, height: 800});
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const cells = await reportCells(workbench);
  expect(new Set(cells.map(c => c.table))).toEqual(new Set(TABLES));
  const leads = (s: string) => s === '—' || /^-?\$?\d/.test(s) || /^(UNAVAILABLE|UNVERIFIED|N\/A|NONE OBSERVED)(?=$|[\s(;:,])/.test(s);
  for (const c of cells) {
    const right = (FIGURES[c.table] ?? []).includes(c.column) && leads(c.text);
    expect(c.num, `Table ${c.table} ${c.column}: ${c.text}`).toBe(right);
    expect(c.align, `Table ${c.table} ${c.column}`).toBe(right ? 'right' : 'left');
    expect(c.figures).toContain('tabular-nums');
  }
  // Something real is right-aligned in every table that has figure columns.
  for (const n of Object.keys(FIGURES)) expect(cells.some(c => c.table === n && c.num), `Table ${n}`).toBe(true);
  // Headers follow their columns.
  for (const n of TABLES) {
    const heads = await region(workbench, n).locator('th').evaluateAll(ths => ths.map(th => [th.textContent, getComputedStyle(th).textAlign]));
    for (const [name, align] of heads) expect(align, `Table ${n} ${name}`).toBe((FIGURES[n] ?? []).includes(name!) ? 'right' : 'left');
  }
  // Zero dollars are plain Harbor figures, never a gap treatment.
  const zeros = workbench.desk.locator('.report-section td.num').filter({hasText: /^\$0(\.00)?$/});
  expect(await zeros.count()).toBeGreaterThan(0);
  for (const z of await zeros.all()) {
    expect(await z.evaluate(el => getComputedStyle(el).color)).toBe(HARBOR);
    await expect(z.locator('.gap')).toHaveCount(0);
  }
  // The engine's lowercase text is shown verbatim and unstyled.
  for (const c of cells.filter(c => /^(n\/a|none observed)/.test(c.text))) expect(c.gap, c.text).toBe('');
  await expect(workbench.desk.locator('.report-section .gap-dash').first()).toHaveText('—');
  await page.screenshot({path: testInfo.outputPath('typeset-1280.png'), fullPage: true});
});

test('each gap label has its own treatment, keeps its words, and never breaks mid-word at 1280px or 375px', async ({workbench, page}, testInfo) => {
  await page.setViewportSize({width: 1280, height: 800});
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  await plantGapLabels(workbench);
  const cell = (n: string, column: string, text: string) => region(workbench, n).locator(`td[data-label="${column}"]`).filter({hasText: text}).first();
  const style = (l: ReturnType<typeof cell>) => l.evaluate(el => { const s = getComputedStyle(el);
    return {color: s.color, background: s.backgroundColor, size: s.fontSize, weight: s.fontWeight, spacing: s.letterSpacing, border: s.borderTopStyle}; });

  // UNAVAILABLE and UNVERIFIED: the Review badge.
  for (const [n, column, text] of [['9', 'Value', 'UNAVAILABLE'], ['7', 'Amount', 'UNVERIFIED']] as const) {
    const label = cell(n, column, text).locator('.gap-review');
    await expect(label).toHaveText(text);
    expect(await style(label)).toMatchObject({color: REVIEW, background: REVIEW_TINT, weight: '700'});
  }
  await expect(cell('7', 'Amount', 'UNVERIFIED')).toHaveText('UNVERIFIED (Fee: $35.00)');   // the qualifier stays, word for word
  // N/A and NONE OBSERVED: muted small caps, no box.
  for (const [n, column, text] of [['9', 'Value', 'NONE OBSERVED'], ['7', 'Cured (≤2bd)?', 'N/A'], ['4b', 'Detail', 'N/A']] as const) {
    const label = cell(n, column, text).locator('.gap-muted');
    await expect(label).toHaveText(text);
    expect(await style(label)).toMatchObject({color: MUTED, background: 'rgba(0, 0, 0, 0)', size: '11px', weight: '400', spacing: '0.66px', border: 'none'});
  }
  await expect(cell('7', 'Cured (≤2bd)?', 'N/A')).toHaveText('N/A (OD-only)');
  // —: a plain muted dash. $0.00: a standard Harbor figure, right-aligned.
  const dash = region(workbench, '2').locator('.gap-dash').first();
  expect(await style(dash)).toMatchObject({color: MUTED, background: 'rgba(0, 0, 0, 0)', border: 'none'});
  const zero = cell('5', 'Monthly Avg', '$0.00');
  await expect(zero).toHaveText('$0.00');
  await expect(zero.locator('.gap')).toHaveCount(0);
  expect(await zero.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).textAlign, getComputedStyle(el).fontWeight])).toEqual([HARBOR, 'right', '400']);
  // The answer strip repeats Table 8 with the same treatment.
  const strip = workbench.desk.locator('.engine-answers .engine-answer-figure').filter({hasText: 'Max Monthly Payment'});
  await expect(strip.locator('.gap-review')).toHaveText('UNAVAILABLE');

  for (const [width, height] of [[1280, 800], [375, 812]] as const) {
    await page.setViewportSize({width, height});
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
    const boxes = await lineBoxes(workbench);
    expect(boxes.map(b => b.text)).toEqual(expect.arrayContaining(['UNAVAILABLE', 'UNVERIFIED', 'NONE OBSERVED', 'N/A', 'INSUFFICIENT DATA']));
    for (const b of boxes) expect(b.lines, `${b.text} at ${width}px`).toBe(1);
    // A long qualifier still wraps after its label.
    const long = cell('5', 'Basis (Counterparty/Evidence)', 'UNAVAILABLE; worst');
    expect(await long.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(30);
    for (const n of ['2', '4', '5', '7', '9']) await region(workbench, n).screenshot({path: testInfo.outputPath(`typeset-table-${n}-${width}.png`)});
  }
});

test('under forced colors the Review badge keeps its box and the muted labels and dash stay plain', async ({workbench, page}, testInfo) => {
  await page.setViewportSize({width: 1280, height: 800});
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  await plantGapLabels(workbench);
  await page.emulateMedia({forcedColors: 'active'});
  const border = (sel: string) => workbench.desk.locator(`.report-section ${sel}`).first().evaluate(el => [getComputedStyle(el).borderTopStyle, getComputedStyle(el).borderTopWidth]);
  expect(await border('.gap-review')).toEqual(['solid', '1px']);
  expect((await border('.gap-muted'))[0]).toBe('none');
  expect((await border('.gap-dash'))[0]).toBe('none');
  expect(await workbench.desk.locator('.report-section .gap-muted').first().evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(el).letterSpacing])).toEqual(['11px', '0.66px']);
  await page.screenshot({path: testInfo.outputPath('typeset-forced.png')});
  await page.emulateMedia({forcedColors: 'none'});
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the report with every gap label passes axe`, async ({workbench, page}, testInfo) => {
    await page.setViewportSize({width, height});
    await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
    await plantGapLabels(workbench);
    await expect(workbench.desk.locator('.report-section .gap-review').first()).toBeVisible();
    expect(await scanA11y(page)).toEqual([]);
  });
}

test('the HTML export carries none of the Desk typography', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  await plantGapLabels(workbench);
  const file = await (await workbench.download(workbench.desk.getByRole('button', {name: 'Export HTML report'}))).path();
  const html = await readFile(file!, 'utf8');
  expect(html).toContain('<td data-label="Value">UNAVAILABLE</td>');
  expect(html).not.toMatch(/<t[dh][^>]*class="num"|class="[^"]*\bgap\b|class="nobr"/);
});
