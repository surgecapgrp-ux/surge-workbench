import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { Workbench } from './workbench';

// Desk messages: a toast is never the only place a message appears, and an error stays on screen
// until the reviewer closes it.
test.describe('Desk messages', () => {
  test('a confirmation closes on its own, an error stays until closed, and both stay listed', async ({ page }) => {
    await page.clock.install();
    const workbench = new Workbench(page);
    await workbench.open('#desk');
    const { desk } = workbench;
    const box = desk.locator('#toast-box');
    const notices = desk.getByRole('region', { name: 'Notifications' });

    await desk.getByRole('button', { name: 'Open sample review' }).click();
    await expect(notices.getByText('Separate synthetic sample opened.')).toBeVisible();
    await page.clock.runFor(7_000);
    await expect(box).toBeHidden();

    // The browser refuses to save: switching reviews fails, and the reason must stay readable.
    const frame = page.frames().find(f => f.url().includes('/desk/index.html'))!;
    await frame.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('Storage is full.', 'QuotaExceededError'); }; });
    const validate = desk.getByRole('combobox', { name: 'Select review' });
    await validate.selectOption({ label: 'Untitled review' });
    await expect(desk.locator('#toast')).toHaveText('Storage is full.');
    await expect(box).toHaveAttribute('data-kind', 'error');
    await page.clock.runFor(60_000);
    await expect(box).toBeVisible();

    // Closing a toast that has focus returns focus to where the reviewer was.
    await validate.focus();
    await desk.getByRole('button', { name: 'Close notification' }).focus();
    await page.keyboard.press('Enter');
    await expect(box).toBeHidden();
    await expect(validate).toBeFocused();

    const log = desk.locator('.message-log');
    await log.getByText('Messages').click();
    const items = log.getByRole('listitem');
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText('Storage is full.');
    await expect(items.last()).toContainText('Separate synthetic sample opened.');
  });

  test('text sizes follow the browser text-size setting', async ({ page }) => {
    const workbench = new Workbench(page);
    await workbench.open('#desk');
    const frame = page.frames().find(f => f.url().includes('/desk/index.html'))!;
    const size = (selector: string) => frame.evaluate(s => parseFloat(getComputedStyle(document.querySelector(s)!).fontSize), selector);
    const before = { body: await size('body'), title: await size('#page-title'), nav: await size('.nav-btn') };
    expect(before.body).toBe(14);
    await frame.evaluate(() => { document.documentElement.style.fontSize = '20px'; });
    expect({ body: await size('body'), title: await size('#page-title'), nav: await size('.nav-btn') })
      .toEqual({ body: before.body * 1.25, title: before.title * 1.25, nav: before.nav * 1.25 });
  });
});

test.describe('Desk fields on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('every text field is at least 16px', async ({ page }) => {
    const workbench = new Workbench(page);
    await workbench.open('#desk');
    const frame = page.frames().find(f => f.url().includes('/desk/index.html'))!;
    const sizes = await frame.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox],[type=radio],[type=file]),select,textarea')]
      .map(el => parseFloat(getComputedStyle(el).fontSize)));
    expect(sizes.length).toBeGreaterThan(0);
    for (const s of sizes) expect(s).toBeGreaterThanOrEqual(16);
  });
});

test('each tool sits inside a tab panel, and the frames keep their own role', async ({ page }) => {
  const workbench = new Workbench(page);
  await workbench.open();
  await expect(page.getByRole('tabpanel', { name: /exparsed/ }).locator('#pane-exparsed')).toBeAttached();
  await expect(page.locator('iframe[role]')).toHaveCount(0);
  await expect(page.locator('[role=tab][aria-controls]')).toHaveCount(0);
  await workbench.deskTab.click();
  await expect(page.getByRole('tabpanel', { name: /Review Desk/ }).locator('#pane-desk')).toBeVisible();
  await expect(page.locator('#panel-exparsed')).toBeHidden();
});

// The shell's header and main sit beside the same landmarks inside each tool, so they carry their own names.
test('every landmark can be told apart, on both tabs', async ({ page, workbench }) => {
  const landmarks = () => new AxeBuilder({ page }).withRules(['landmark-unique']).analyze().then(r => r.violations.flatMap(v => v.nodes.map(n => n.target.map(String).join(' >>> '))));
  await expect(workbench.exparsed.getByRole('main')).toBeAttached();
  expect(await landmarks()).toEqual([]);
  await workbench.deskTab.click();
  await expect(workbench.desk.locator('#page-title')).toBeVisible();
  expect(await landmarks()).toEqual([]);
});
