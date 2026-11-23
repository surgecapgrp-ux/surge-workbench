import { test, expect } from './fixtures';
import { Workbench, sample } from './workbench';

test.describe('workbench shell', () => {
  test('tabs follow the arrow, Home and End keys and the URL', async ({ workbench, page }) => {
    const { exparsedTab, deskTab } = workbench;
    await exparsedTab.focus();

    await page.keyboard.press('ArrowRight');
    await expect(deskTab).toBeFocused();
    await expect(deskTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#pane-desk')).toBeVisible();
    await expect(page.locator('#pane-exparsed')).toBeHidden();
    await expect(page).toHaveURL(/#desk$/);

    await page.keyboard.press('Home');
    await expect(exparsedTab).toBeFocused();
    await expect(page).toHaveURL(/#exparsed$/);

    await page.keyboard.press('End');
    await expect(deskTab).toBeFocused();

    await page.keyboard.press('ArrowLeft');
    await expect(exparsedTab).toHaveAttribute('aria-selected', 'true');
    await expect(deskTab).toHaveAttribute('tabindex', '-1');
  });

  // PR #12 M-C: in forced colours the selected tab keeps its marker (Highlight) and the other tab shows none (Canvas).
  test('in forced colours the selected tab is marked and the other is not; the arrow keys move the marker', async ({ workbench, page }) => {
    const { exparsedTab, deskTab } = workbench;
    const marker = (tab: typeof deskTab) => tab.evaluate(el => [getComputedStyle(el).borderBottomStyle, getComputedStyle(el).borderBottomWidth, getComputedStyle(el).borderBottomColor]);
    const system = (name: string) => page.evaluate(n => { const d = document.createElement('div'); d.style.color = n; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }, name);
    const normal = { selected: await marker(exparsedTab), other: await marker(deskTab) };
    expect(normal).toEqual({ selected: ['solid', '3px', 'rgb(124, 230, 195)'], other: ['solid', '3px', 'rgba(0, 0, 0, 0)'] });
    await page.emulateMedia({ forcedColors: 'active' });
    const [highlight, canvas] = [await system('Highlight'), await system('Canvas')];
    expect(highlight).not.toEqual(canvas);
    expect(await marker(exparsedTab)).toEqual(['solid', '3px', highlight]);
    expect(await marker(deskTab)).toEqual(['solid', '3px', canvas]);
    await exparsedTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(deskTab).toHaveAttribute('aria-selected', 'true');
    expect(await marker(deskTab)).toEqual(['solid', '3px', highlight]);
    expect(await marker(exparsedTab)).toEqual(['solid', '3px', canvas]);
    await page.emulateMedia({ forcedColors: 'none' });
    await page.mouse.move(0, 400);
    expect({ selected: await marker(deskTab), other: await marker(exparsedTab) }).toEqual(normal);
  });

  // PR #13 P7: the shell's type is written in rem; the computed sizes are unchanged.
  test('the shell sizes its type in rem with the same computed sizes', async ({ workbench, page }) => {
    const sizes = await page.evaluate(() => ['.brand', '#tab-exparsed', '#tab-desk', '#note'].map(s => getComputedStyle(document.querySelector(s)!).fontSize));
    expect(sizes).toEqual(['14px', '13px', '13px', '11.5px']);
    const px = await page.evaluate(() => [...document.styleSheets].flatMap(sh => [...sh.cssRules]).flatMap(r => 'cssRules' in r && !('selectorText' in r) ? [...(r as CSSGroupingRule).cssRules] : [r])
      .filter(r => 'style' in r && /px$/.test((r as CSSStyleRule).style.fontSize)).map(r => (r as CSSStyleRule).selectorText));
    expect(px).toEqual([]);
    await expect(workbench.deskTab).toBeVisible();
  });

  test('a #desk link opens on the Review Desk tab', async ({ page }) => {
    const workbench = new Workbench(page);
    await workbench.open('#desk');
    await expect(workbench.deskTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#pane-desk')).toBeVisible();
  });

  test('the empty screen hides Send to Desk until a batch is available', async ({ workbench }) => {
    await expect(workbench.exparsed.locator('#sendDesk')).toBeHidden();
    await workbench.loadStatements([sample('chase-export.csv')]);
    await expect(workbench.sendButton).toHaveAccessibleName('Send to Desk');
    await expect(workbench.sendButton).toBeEnabled();
  });

  for (const width of [320, 375, 768, 1440]) {
    test(`no horizontal overflow at ${width}px`, async ({ workbench, page }) => {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth > window.innerWidth,
        bar: (() => { const bar = document.querySelector('.bar')!; return bar.scrollWidth > bar.clientWidth; })(),
      }));
      expect(overflow).toEqual({ page: false, bar: false });
      await expect(workbench.deskTab).toBeInViewport();
      if (width <= 420) await expect(page.locator('.hint')).toBeHidden();
      else await expect(page.locator('.hint')).toBeVisible();
    });
  }
});

test('a parsed batch keeps Export visible at phone width and confirms before clearing', async ({workbench,page})=>{
  await page.setViewportSize({width:320,height:800});
  await workbench.loadStatements([sample('chase-export.csv')]);
  const {exparsed}=workbench;
  const exportButton=exparsed.getByRole('button',{name:'Export',exact:true});
  await expect(exportButton).toBeInViewport({ratio:1});
  await exportButton.click();
  await expect(exparsed.getByRole('button',{name:'Ledger JSON',exact:true})).toBeVisible();
  page.once('dialog',dialog=>dialog.dismiss());
  await exparsed.getByRole('button',{name:'New batch'}).click();
  await expect(exparsed.getByRole('button',{name:'chase-export.csv',exact:true})).toBeVisible();
});

test('an image awaiting OCR stays visible in the batch', async ({workbench})=>{
  const {exparsed}=workbench;
  await exparsed.locator('#file').setInputFiles('desk/brand/app-icon-180.png');
  const row=exparsed.locator('.frow').filter({hasText:'app-icon-180.png'});
  await expect(row).toContainText('needs OCR');
  await expect(row.getByRole('button',{name:/Run OCR/})).toBeVisible();
});

test('a stale Desk warns before save and both reviews survive a retry', async ({page,context})=>{
  const other=await context.newPage();
  for(const tab of [page,other]){
    await tab.goto('/desk/index.html');
    await expect(tab.locator('#review-switch option:checked')).toHaveText('Untitled review');
  }
  async function create(tab:typeof page,name:string){
    await tab.locator('[data-action="new-review"]').first().click();
    await tab.locator('#text-value').fill(name);
    await tab.locator('[data-action="confirm-text"]').click();
  }
  await create(page,'First');
  await expect(page.locator('#review-switch option:checked')).toHaveText('First');
  await create(other,'Second');
  await expect(other.getByRole('dialog')).toContainText('Another tab saved changes');
  await other.reload();
  await expect(other.locator('#review-switch option:checked')).toHaveText('First');
  await create(other,'Second');
  await expect(other.locator('#review-switch option:checked')).toHaveText('Second');
  await page.reload();
  await expect(page.locator('#review-switch option')).toHaveText(['Untitled review','First','Second']);
});
