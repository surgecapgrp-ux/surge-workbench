import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import {reportInDesk} from './desk-report';

// PR #12 H1: in the Desk, Table 4's Notes column (cited IDs and the position reasoning) starts on screen at desktop width
// instead of being pushed off to the right at 150px wide. Short columns shrink to their content, as in the HTML export.
for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px Table 4 Notes is readable and the page does not overflow`, async ({workbench, page}, testInfo) => {
    await page.setViewportSize({width, height});
    await reportInDesk(workbench, page, testInfo.outputPath('acme-stack.csv'));
    const scroll = workbench.desk.locator('#engine-table-4 + .table-scroll');
    const notes = scroll.locator('th').filter({hasText:/^Notes$/});
    const acme = scroll.locator('tbody tr').filter({hasText:'ACME FUNDING'}).first();
    await expect(acme.getByRole('button', {name:/^Open source row for /}).first()).toBeAttached();
    const rem = await scroll.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const box = (await scroll.boundingBox())!, head = (await notes.boundingBox())!, row = (await acme.boundingBox())!;
    if (width === 1280) {
      // Notes starts inside the visible table area with at least 16rem of it showing, and the table needs no sideways
      // scroll. The ACME row carries ten cited IDs: it was 781px tall with every column pinned at 150px and is now ~323px.
      expect(head.x).toBeGreaterThanOrEqual(box.x);
      expect(box.x + box.width - head.x).toBeGreaterThanOrEqual(16 * rem);
      expect(head.width).toBeGreaterThanOrEqual(16 * rem);
      expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(row.height).toBeLessThanOrEqual(360);
    } else {
      // Narrow: the table scrolls inside its own focusable region; Notes keeps its 16rem.
      expect(head.width).toBeGreaterThanOrEqual(16 * rem);
      await expect(scroll).toHaveAttribute('tabindex', '0');
      expect(await scroll.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    }
    // Figures stay right-aligned, tabular and on one line.
    const cost = scroll.locator('td.num').first();
    expect(await cost.evaluate(el => [getComputedStyle(el).textAlign, getComputedStyle(el).fontVariantNumeric, getComputedStyle(el).whiteSpace]))
      .toEqual(['right', 'lining-nums tabular-nums', 'nowrap']);
    const overflow = await workbench.desk.locator('body').evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await workbench.desk.locator('#engine-table-4').scrollIntoViewIfNeeded();
    await page.screenshot({path: testInfo.outputPath(`table4-${width}.png`)});
    expect(await scanA11y(page)).toEqual([]);
  });
}
