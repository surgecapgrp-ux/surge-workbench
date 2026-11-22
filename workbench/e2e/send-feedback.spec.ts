import path from 'node:path';
import {expect, test} from './fixtures';
import type {Workbench} from './workbench';

// What the underwriter sees after "Send report", at phone and desktop widths. At ≤820px the exparsed header (and its
// status line) is hidden while the underwriting panel is open, so the result must show next to the report action.

async function outboxCount(workbench: Workbench): Promise<number> {
  return workbench.exparsed.locator('body').evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('surge-workbench-handoff'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
    });
    if (!db.objectStoreNames.contains('outbox')) { db.close(); return 0; }
    const n = await new Promise<number>((resolve, reject) => {
      const q = db.transaction('outbox').objectStore('outbox').count(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
    });
    db.close();
    return n;
  });
}

for (const [width, height] of [[375, 812], [1280, 800]] as const) {
  test.describe(`at ${width}px`, () => {
    test.beforeEach(async ({page, workbench}) => {
      const runtime = process.env.PYODIDE_DIR;
      test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
      await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
        const name = path.basename(new URL(route.request().url()).pathname);
        await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
          'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
      });
      await page.setViewportSize({width, height});
      await workbench.loadStatements();
      await workbench.exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
      await workbench.exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
      await expect(workbench.exparsed.locator('#uwDeskReport')).toBeEnabled({timeout:30000});
    });

    test('a sent report opens the Desk preview, and exparsed says it awaits review there', async ({workbench, page}) => {
      const {exparsed, desk} = workbench;
      const report = exparsed.locator('#uwDeskReport'), note = exparsed.locator('#uwSendNote'), result = exparsed.locator('#uwSendResult');
      await report.click();
      await expect(note).toBeVisible();
      await expect(result).toBeHidden();   // the confirmation is not send feedback
      await report.click();

      // The active view is the Desk preview, which says what arrived and that it still needs import.
      await expect(workbench.deskTab).toHaveAttribute('aria-selected','true');
      await expect(workbench.inbox).toBeVisible();
      await expect(workbench.inbox).toContainText('Includes the completed ten-table exparsed report.');
      await expect(workbench.addButton).toBeVisible();
      expect(await outboxCount(workbench)).toBe(1);

      // Back in exparsed, the result sits beside the action, once, and does not claim an import.
      await workbench.exparsedTab.click();
      await expect(result).toBeVisible();
      await expect(result).toHaveText('Report sent to Review Desk with 4 statements (8 open questions). Review it there and add it to a review; it has not been imported yet.');
      await expect(result).toHaveAttribute('role','status');
      await expect(note).toBeHidden();
      await expect(workbench.sendStatus).toBeEmpty();
      expect(await outboxCount(workbench)).toBe(1);
    });

    test.describe(() => {
      test.use({expectedErrors:[/outbox\.js|Failed to fetch|ERR_FAILED|dynamically imported module/]});
      test('a failed send stays in exparsed, says so beside the action, and writes nothing', async ({workbench, page}) => {
        const {exparsed} = workbench;
        await page.route('**/outbox.js', route => route.abort());   // controlled failure: the outbox cannot load
        const report = exparsed.locator('#uwDeskReport'), result = exparsed.locator('#uwSendResult');
        await report.click();
        await report.click();

        await expect(result).toBeVisible();
        await expect(result).toContainText('Report not sent. Nothing was added to Review Desk.');
        await expect(result).toContainText('Select Send report to try again.');
        await expect(result).toHaveAttribute('role','status');
        await expect(result).not.toContainText('Report sent');
        await expect(workbench.exparsedTab).toHaveAttribute('aria-selected','true');
        await expect(workbench.sendStatus).toBeEmpty();
        await expect(report).toBeEnabled();
        await page.waitForTimeout(500);
        expect(await outboxCount(workbench)).toBe(0);
      });
    });
  });
}
