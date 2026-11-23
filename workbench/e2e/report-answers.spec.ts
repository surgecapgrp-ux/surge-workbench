import {readFile} from 'node:fs/promises';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import type {Workbench} from './workbench';
import {reportInDesk} from './desk-report';

// Critique issue #3: the Desk report answers "can they pay", "what is the stack" and "will-pay" inside the decision
// block, word for word from Table 8, Table 4 and the Will-pay read, with links to those tables; a table index jumps to
// any table; report tables are no longer clipped to a 340px inner scroll. The HTML export carries the strip (issue #5b).

const strip = (w: Workbench) => w.desk.getByRole('region', {name: 'Underwriting decision'}).locator('.engine-answers');
const region = (w: Workbench, n: string) => w.desk.locator(`#engine-table-${n} + .table-scroll`);
const tablesNav = (w: Workbench) => w.desk.getByRole('navigation', {name: 'Report tables'});
const item = (w: Workbench, link: RegExp) => strip(w).locator('> div').filter({has: w.desk.getByRole('link', {name: link})});
const TOTALS = ['Total Live Stack', 'Holdback % of Basis'];

// What the rendered report itself says, read from its tables and the Will-pay paragraph.
async function reportValues(w: Workbench) {
  const t8 = region(w, '8').locator('tbody tr').first();
  const cell = (label: string) => t8.locator(`td[data-label="${label}"]`).innerText();
  const t4 = await region(w, '4').locator('tbody tr').evaluateAll((rows, totals) => rows.map(r =>
    [r.querySelector('td')!.textContent!, r.querySelector('td[data-label="Live?"]')!.textContent!, r.querySelector('td[data-label="Monthly Cost"]')!.textContent!]), TOTALS);
  const positions = t4.filter(([first]) => !first.startsWith('↳') && !TOTALS.includes(first));
  const count = (s: string) => positions.filter(([, live]) => live === s).length;
  const will = await w.desk.locator('#engine-will-pay').innerText();
  return {
    status: await cell('CAN THEY PAY'), monthly: await cell('Max Monthly Payment'),
    weekly: await cell('Max Weekly Payment'), daily: await cell('Max Daily Payment'),
    counts: `Y ${count('Y')} · U ${count('U')} · N ${count('N')}`,
    liveStack: t4.find(([first]) => first === 'Total Live Stack')![2],
    character: /^Will-pay read (?:[A-Z ]+ )?(Character [^;]+);/.exec(will)![1],   // after the Desk's provenance badge (issue #4)
  };
}

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`at ${width}x${height} the answer strip is above the fold and repeats the report word for word`, async ({workbench, page}, testInfo) => {
    await page.setViewportSize({width, height});
    await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
    const v = await reportValues(workbench);
    const s = strip(workbench);
    await expect(s).toBeVisible();
    // Unscrolled, the whole strip is inside the Desk's viewport.
    const fold = await s.evaluate(el => ({bottom: el.getBoundingClientRect().bottom, height: innerHeight, scrolled: scrollY + (document.querySelector('main')?.scrollTop ?? 0)}));
    expect(fold.scrolled).toBe(0);
    expect(fold.bottom).toBeLessThanOrEqual(fold.height);
    await expect(s).toBeInViewport({ratio: 1});

    await expect(item(workbench, /^Can they pay · Table 8$/).locator('dd')).toHaveText([v.status,
      `Max Monthly Payment ${v.monthly}`, `Max Weekly Payment ${v.weekly}`, `Max Daily Payment ${v.daily}`]);
    await expect(item(workbench, /^Stack · Table 4$/).locator('dd')).toHaveText([v.counts, `Total Live Stack · Y positions only ${v.liveStack}`]);
    // PR #13 P8: the qualifier fits beside its figure; nothing in the strip or the Desk scrolls sideways.
    const live = item(workbench, /^Stack · Table 4$/).locator('dd.engine-answer-figure');
    expect(await live.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await s.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await workbench.desk.locator('body').evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(item(workbench, /^Will-pay · Table 8$/).locator('dd')).toHaveText([v.character]);
    // Figures right-aligned in tabular numerals.
    const figure = item(workbench, /^Stack/).locator('.num');
    expect(await figure.evaluate(el => [getComputedStyle(el).textAlign, getComputedStyle(el).fontVariantNumeric])).toEqual(['right', 'lining-nums tabular-nums']);
    // A repeat of the report, not a verdict.
    await expect(s).not.toContainText(/approve|decline|recommend|fund this/i);
    await page.screenshot({path: testInfo.outputPath(`answers-${width}.png`)});
  });
}

test('the strip links and the table index jump to each table without leaving the report view', async ({workbench, page}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await reportInDesk(workbench, page, test.info().outputPath('acme-stack.csv'));
  const {desk} = workbench;
  const hash = () => desk.locator('body').evaluate(() => location.hash);
  await expect(tablesNav(workbench).getByRole('link')).toHaveText(['Table 1','Table 2','Table 3','Table 4','Table 4b','Table 5','Table 6','Table 7','Table 8','Table 9']);

  for (const [link, target] of [[/^Can they pay/, '#engine-table-8'], [/^Stack/, '#engine-table-4'], [/^Will-pay/, '#engine-will-pay']] as const) {
    await strip(workbench).getByRole('link', {name: link}).click();
    await expect(desk.locator(target)).toBeFocused();
    await expect(desk.locator(target)).toBeInViewport();
  }
  for (const n of ['1','2','3','4','4b','5','6','7','8','9']) {
    const a = tablesNav(workbench).getByRole('link', {name: `Table ${n}`, exact: true});
    // Keyboard on even tables, pointer on odd ones.
    if (Number.parseInt(n) % 2 === 0) { await a.focus(); await a.press('Enter'); } else await a.click();
    await expect(desk.locator(`#engine-table-${n}`)).toBeFocused();
    await expect(desk.locator(`#engine-table-${n}`)).toBeInViewport();
  }
  expect(await hash()).toBe('#report');
  await expect(desk.locator('#page-title')).toHaveText('Underwriting report');
});

test('Table 4 is not clipped by an inner vertical scroll; at 375px it still scrolls sideways', async ({workbench, page}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await reportInDesk(workbench, page, test.info().outputPath('acme-stack.csv'));
  const t4 = region(workbench, '4');
  const box = () => t4.evaluate(el => ({maxHeight: getComputedStyle(el).maxHeight, overflowX: getComputedStyle(el).overflowX,
    sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth}));
  for (const n of ['1','2','3','4','4b','5','6','7','8','9'])
    expect(await region(workbench, n).evaluate(el => el.scrollHeight <= el.clientHeight + 1), `Table ${n} has no inner vertical scroll`).toBe(true);
  expect((await box()).maxHeight).toBe('none');
  // The totals and every cited ID sit inside the region, not behind a nested scroll.
  const inside = (row: string) => t4.evaluate((el, row) => { const r = el.getBoundingClientRect();
    const t = [...el.querySelectorAll('tr')].find(tr => tr.textContent!.includes(row))!.getBoundingClientRect();
    return t.top >= r.top && t.bottom <= r.bottom; }, row);
  expect(await inside('Total Live Stack')).toBe(true);
  expect(await inside('Holdback % of Basis')).toBe(true);
  expect(await t4.getByRole('button', {name: /^Open source row for /}).evaluateAll(bs => bs.every(b => {
    const r = b.closest('.table-scroll')!.getBoundingClientRect(), x = b.getBoundingClientRect(); return x.top >= r.top && x.bottom <= r.bottom; }))).toBe(true);

  await page.setViewportSize({width: 375, height: 812});
  await expect.poll(async () => (await box()).cw).toBeLessThan(375);
  const narrow = await box();
  expect(narrow.overflowX).toBe('auto');
  expect(narrow.sw).toBeGreaterThan(narrow.cw);
  expect(narrow.sh).toBeLessThanOrEqual(narrow.ch + 1);
  expect(await t4.evaluate(el => { el.scrollLeft = 200; return el.scrollLeft; })).toBeGreaterThan(0);
  // The strip stacks to one column and stays readable.
  expect(await strip(workbench).evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(1);
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the report view with the strip and index passes axe`, async ({workbench, page}) => {
    await page.setViewportSize({width, height});
    await reportInDesk(workbench, page, test.info().outputPath('acme-stack.csv'));
    await expect(strip(workbench)).toBeVisible();
    expect(await scanA11y(page)).toEqual([]);
  });
}

test('the HTML export carries the answer strip with plain in-page links and no Desk jump hooks', async ({workbench, page}, testInfo) => {
  await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
  const file = await (await workbench.download(workbench.desk.getByRole('button', {name: 'Export HTML report'}))).path();
  const html = await readFile(file!, 'utf8');
  expect(html).toContain('<nav aria-label="Report tables"><a href="#engine-table-1">Table 1</a>');
  expect(html).toMatch(/<dl class="engine-answers">/);
  for (const [href, label] of [['#engine-table-8', 'Can they pay'], ['#engine-table-4', 'Stack'], ['#engine-will-pay', 'Will-pay']])
    expect(html).toContain(`<a href="${href}">${label}<span class="engine-answer-where">`);
  expect(html).toContain('<p id="engine-will-pay">');
  expect(html).not.toMatch(/data-jump|engine-index/);
});
