import path from 'node:path';
import {expect, test} from './fixtures';
import type {Workbench} from './workbench';

// Backlog 4a: sending the same batch twice must not put two identical packages in the Desk's waiting list.
// A second click while a send is in flight is ignored, and a package identical to one still waiting is not written
// again, even if the button guard is bypassed. A different package (ledger vs report) or a resend after the Desk
// removed the first one is still written. Every case reads the real outbox.

type Pkg = {id: string; report: boolean};

async function outbox(workbench: Workbench): Promise<Pkg[]> {
  return workbench.exparsed.locator('body').evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('surge-workbench-handoff'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
    });
    if (!db.objectStoreNames.contains('outbox')) { db.close(); return []; }
    const all = await new Promise<any[]>((resolve, reject) => {
      const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
    });
    db.close();
    return all.sort((a, b) => a.sentAt.localeCompare(b.sentAt)).map(p => ({id: p.id, report: 'engineReport' in p}));
  });
}

test('sending the same ledger twice leaves one package waiting, and a resend after discard is written', async ({workbench, page}) => {
  await workbench.loadStatements();
  await workbench.send();
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  const [first] = await outbox(workbench);

  // The user comes back to exparsed and selects Send to Desk again with the same batch.
  await workbench.exparsedTab.click();
  await expect(workbench.sendButton).toBeEnabled();
  await workbench.sendButton.click();
  await page.waitForTimeout(1000);
  expect(await outbox(workbench)).toEqual([first]);
  await workbench.exparsedTab.click();
  await expect(workbench.sendStatus).toContainText('already waiting in the Review Desk');

  // Once the Desk discards it, sending again is a real resend.
  await workbench.deskTab.click();
  await expect(workbench.inbox).toBeVisible();   // the preview of the first package is still open
  await workbench.inbox.getByRole('button', {name: 'Discard…'}).click();
  await workbench.desk.getByRole('button', {name: 'Discard statements'}).click();
  await expect.poll(() => outbox(workbench)).toHaveLength(0);
  await workbench.exparsedTab.click();
  await workbench.sendButton.click();
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  expect((await outbox(workbench))[0].id).not.toBe(first.id);
});

test('two clicks in one moment write one package, even with the button guard bypassed', async ({workbench, page}) => {
  await workbench.loadStatements();
  // Two clicks before the first send finishes; the second re-enables the button first, as other code paths can.
  await workbench.exparsed.locator('#sendDesk').evaluate((b: HTMLButtonElement) => { b.click(); b.disabled = false; b.click(); });
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  await page.waitForTimeout(1000);
  expect(await outbox(workbench)).toHaveLength(1);
});

test('sending the same report twice leaves one report package waiting', async ({workbench, page}) => {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  await workbench.loadStatements();
  const {exparsed} = workbench;
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  const report = exparsed.locator('#uwDeskReport'), result = exparsed.locator('#uwSendResult');
  await expect(report).toBeEnabled({timeout:30000});

  await report.click(); await report.click();   // open questions: confirm, then send
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  const [first] = await outbox(workbench);
  expect(first.report).toBe(true);

  await workbench.exparsedTab.click();
  await report.click(); await report.click();
  await expect(result).toContainText('already waiting in Review Desk');
  await page.waitForTimeout(500);
  expect(await outbox(workbench)).toEqual([first]);

  // The ledger-only package is a different package and is still written.
  await workbench.exparsedTab.click();
  await workbench.sendButton.click();
  await expect.poll(() => outbox(workbench)).toHaveLength(2);
  expect((await outbox(workbench)).map(p => p.report)).toEqual([true, false]);
});
