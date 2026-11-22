import path from 'node:path';
import {expect, test} from './fixtures';

// A Desk ledger edit discards the engine report. The edit dialog says so before the save,
// Cancel keeps the report, and after the save the Desk says what happened and how to get a new report.
test('a save that discards the engine report warns first and names the real recovery', async ({workbench, page}) => {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const {exparsed,desk} = workbench;
  await workbench.loadStatements();
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  const send = exparsed.locator('#uwDeskReport');
  await expect(send).toHaveText(/^Send report/,{timeout:30000});
  await expect(send).toBeEnabled({timeout:30000});
  await send.click();
  await expect(send).toHaveText(/^Send with \d+ on engine defaults$/);
  await send.click();
  await expect(workbench.inbox).toContainText('completed ten-table');
  await workbench.importAll();
  const decision = desk.getByRole('region',{name:'Underwriting decision'});
  await expect(decision).toBeVisible();

  const nav = (name: string) => desk.getByRole('button',{name,exact:true}).first().click();
  const modal = desk.getByRole('dialog',{name:'Transaction evidence'});
  const warning = 'Saving any change to this transaction discards that report.';
  const openRow = async () => { await nav('Ledger explorer'); await desk.locator('[data-tx]').first().click(); await expect(modal).toBeVisible(); };

  // Before saving: the warning, the explicit action label, and a way out.
  await openRow();
  await expect(modal).toContainText(warning);
  const save = modal.getByRole('button',{name:'Save and discard report'});
  await expect(save).toHaveAttribute('aria-describedby','tx-discard-warning');
  await expect(modal.getByRole('button',{name:'Save review'})).toHaveCount(0);
  await modal.locator('#tx-note').fill('Synthetic reviewer note.');
  await modal.getByRole('button',{name:'Cancel'}).click();
  await expect(modal).toBeHidden();
  await nav('Underwriting report');
  await expect(decision).toBeVisible();
  await expect(desk.getByRole('button',{name:'Export HTML report'})).toBeVisible();

  // The save discards the report, and the feedback says so and names the rerun.
  await openRow();
  await modal.locator('#tx-note').fill('Synthetic reviewer note.');
  await modal.getByRole('button',{name:'Save and discard report'}).click();
  await expect(modal).toBeHidden();
  const toast = desk.locator('#toast');
  await expect(toast).toContainText('Saved. The underwriting report was discarded because the ledger changed in the Desk.');
  await expect(toast).toContainText('run underwriting again, and select Send report to Desk');
  await expect(toast).not.toContainText('recompute');
  await nav('Underwriting report');
  await expect(decision).toHaveCount(0);
  await expect(desk.getByRole('button',{name:'Export HTML report'})).toHaveCount(0);
  const main = desk.locator('main');
  await expect(main).toContainText('The underwriting report was discarded because the ledger changed in the Desk.');
  await expect(main).not.toContainText('Saved. The underwriting report');
  await expect(main).toContainText('apply the same correction in exparsed, run underwriting again');
  await expect(main).toContainText('Separate option, not a rerun');

  // Once the report is gone the dialog no longer warns about discarding it.
  await openRow();
  await expect(modal).not.toContainText(warning);
  await expect(modal.getByRole('button',{name:'Save review'})).toBeVisible();
});
