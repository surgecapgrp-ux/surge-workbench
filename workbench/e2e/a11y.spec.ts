import { test, expect } from './fixtures';
import { scanA11y } from './a11y';

// Automated WCAG A/AA checks with axe-core, on every screen and dialog of the flow.
// The shell, exparsed and the Review Desk must all have no violations, in light and dark.
// Axe finds roughly a third of accessibility problems; keyboard and focus are in the other specs.
test.describe('accessibility @a11y', () => {
  // axe reads cross-origin stylesheets with a request. exparsed's policy only lets the page
  // load its font stylesheet, not fetch it, so that read is refused and axe carries on without it.
  test.use({ expectedErrors: [/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /] });

  // Settings checks the optional Mac helper. Give the accessibility scan a stable service state.
  test.beforeEach(async ({ page }) => {
    await page.route('http://127.0.0.1:8091/health', route => route.fulfill({
      json: { status: 'healthy', engine: 'mac-vision', pdf: true },
    }));
  });

  test('shell and exparsed start screen', async ({ workbench, page }) => {
    expect(await scanA11y(page)).toEqual([]);
  });

  test('exparsed settings panel, open', async ({ workbench, page }) => {
    await workbench.exparsed.getByRole('button', { name: 'Settings' }).click();
    await expect(workbench.exparsed.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(await scanA11y(page)).toEqual([]);
  });

  test('exparsed with parsed statements and the sent message', async ({ workbench, page }) => {
    await workbench.loadStatements();
    await workbench.send();
    await workbench.inbox.getByRole('button', { name: 'Keep for later' }).click();
    await workbench.exparsedTab.click();
    await expect(workbench.sendStatus).toHaveText('Sent 4 statements to the Review Desk.');

    expect(await scanA11y(page)).toEqual([]);
  });

  test('import preview and discard confirmation', async ({ workbench, page }) => {
    await workbench.loadStatements();
    await workbench.send();
    const { inbox, desk } = workbench;

    await test.step('preview with unlabeled accounts', async () => {
      await inbox.locator('details', { hasText: 'Source gaps' }).evaluate(d => { (d as HTMLDetailsElement).open = true; });
      expect(await scanA11y(page)).toEqual([]);
    });
    await test.step('new review fields shown', async () => {
      await inbox.getByRole('checkbox', { name: 'Start a new review for these statements' }).check();
      await expect(inbox.getByRole('textbox', { name: 'New review name' })).toBeVisible();
      expect(await scanA11y(page)).toEqual([]);
    });
    await test.step('discard confirmation', async () => {
      await inbox.getByRole('button', { name: 'Discard…' }).click();
      await expect(desk.getByRole('dialog', { name: 'Discard these statements?' })).toBeVisible();
      expect(await scanA11y(page)).toEqual([]);
    });
  });

  test('re-send preview with the duplicate error', async ({ workbench, page }) => {
    await workbench.importSamples();
    await workbench.exparsedTab.click();
    await workbench.send();
    await workbench.inbox.getByRole('checkbox', { name: /I checked the files/ }).check();
    await workbench.addButton.click();
    await expect(workbench.desk.locator('#modal-error')).toContainText('already exist in this review');
    expect(await scanA11y(page)).toEqual([]);
  });

  test('every desk view and dialog after an import', async ({ workbench, page }) => {
    await workbench.importSamples({ accounts: { 'line-printer.pdf': 'Operating 4821', 'chase-export.csv': 'Payroll 7710' } });
    const { desk } = workbench;

    const views: [string | RegExp, string][] = [
      ['Ledger explorer', 'Ledger explorer'], ['Funding events', 'Funding events'],
      ['7 days before remit', '7 days before remit'], ['Stripped inflows', 'Stripped inflows'],
      ['Reconciliation', 'Reconciliation'], ['Last day & changes', 'Last day & changes'],
      ['Payment chains', 'Payment chains'], ['Underwriting report', 'Underwriting report'],
      [/^Source library/, 'Source library'],
    ];
    for (const [button, title] of views) {
      await test.step(`view: ${title}`, async () => {
        await workbench.openView(button);
        await expect(desk.locator('#page-title')).toHaveText(title);
        expect.soft(await scanA11y(page), title).toEqual([]);
      });
    }

    const dialogs: [string, () => Promise<void>][] = [
      ['Source evidence', () => desk.locator('.source-card').filter({ hasText: 'chase-style.pdf' }).getByRole('button', { name: 'Inspect source' }).click()],
      ['Transaction evidence', async () => {
        await workbench.openView('Ledger explorer');
        await desk.getByRole('button', { name: 'chase-style.pdf · p.1 · row 1', exact: true }).click();
      }],
      ['Export review', () => desk.getByRole('button', { name: 'Export', exact: true }).click()],
      ['Add a source', () => desk.getByRole('button', { name: 'Add source', exact: true }).click()],
    ];
    for (const [name, open] of dialogs) {
      await test.step(`dialog: ${name}`, async () => {
        await open();
        const dialog = desk.getByRole('dialog', { name });
        await expect(dialog).toBeVisible();
        expect.soft(await scanA11y(page), name).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      });
    }
  });

  test('phone width', async ({ workbench, page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await scanA11y(page)).toEqual([]);
    await workbench.deskTab.click();
    expect(await scanA11y(page)).toEqual([]);
  });

  test('dark theme', async ({ workbench, page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await workbench.loadStatements();
    await test.step('exparsed with parsed statements', async () => {
      expect.soft(await scanA11y(page)).toEqual([]);
    });
    await test.step('exparsed settings panel', async () => {
      await workbench.exparsed.getByRole('button', { name: 'Settings' }).click();
      await expect(workbench.exparsed.getByRole('heading', { name: 'Settings' })).toBeVisible();
      expect.soft(await scanA11y(page)).toEqual([]);
      await page.keyboard.press('Escape');
    });
    await test.step('import preview', async () => {
      await workbench.send();
      expect.soft(await scanA11y(page)).toEqual([]);
    });
  });
});
