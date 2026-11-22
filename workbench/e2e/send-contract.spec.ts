import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {expect, test} from './fixtures';
import {sample, type Workbench} from './workbench';

// The two exparsed Send controls send different packages:
// - the header "Send to Desk" sends the ledger and original files only, even when a current report exists;
// - the panel "Send report" sends the report with its ledger and originals, after a confirming click when questions
//   are open, and never falls back to a ledger-only send.
// Every case reads the packages actually written to the exparsed outbox, not labels or status text.

type Pkg = {format: string; files: number; originals: number; report: boolean; open: number | null};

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
    return all.sort((a, b) => a.sentAt.localeCompare(b.sentAt)).map(p => ({
      format: p.format, files: p.ledger.files.length, originals: p.originals.length, report: 'engineReport' in p,
      open: p.engineReport ? (p.engineReport.audit.questions_open || []).length : null,
    }));
  });
}

async function underwrite(workbench: Workbench, page: import('@playwright/test').Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  return async (files?: string[]) => {
    await workbench.loadStatements(files);
    await workbench.exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
    await workbench.exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
    await expect(workbench.exparsed.locator('#uwDeskReport')).toBeEnabled({timeout:30000});
  };
}

test('with open questions, the header sends no report and the panel sends exactly one after confirming', async ({workbench, page}) => {
  const run = await underwrite(workbench, page);
  await run();
  const {exparsed} = workbench;
  const report = exparsed.locator('#uwDeskReport');
  await expect(report).toHaveText(/^Send report · \d+ open questions?$/);
  const open = Number(/(\d+) open/.exec(await report.innerText())![1]);
  expect(await outbox(workbench)).toEqual([]);

  // Header, while a current report exists: ledger and originals only.
  await workbench.sendButton.click();
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  expect((await outbox(workbench))[0]).toEqual({format:'exparsed-handoff-v1', files:4, originals:4, report:false, open:null});
  await expect(workbench.sendStatus).toContainText('Sent 4 statements to the Review Desk.');
  await expect(workbench.sendStatus).toContainText('The underwriting report was not included');

  // Panel, first click: asks to confirm and writes nothing. (The shell opened the Desk for the arriving package.)
  await workbench.exparsedTab.click();
  await report.click();
  await expect(report).toHaveText(`Send with ${open} on engine defaults`);
  await expect(exparsed.locator('#uwSendNote')).toContainText('Select again to send.');
  await page.waitForTimeout(500);
  expect(await outbox(workbench)).toHaveLength(1);

  // Confirmation: exactly one report package, with its ledger and originals.
  await report.click();
  await expect.poll(() => outbox(workbench)).toHaveLength(2);
  await page.waitForTimeout(500);
  const sent = await outbox(workbench);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual({format:'exparsed-handoff-v1', files:4, originals:4, report:true, open});
});

test('with no open questions, one panel click sends one report package', async ({workbench, page}, testInfo) => {
  const csv = testInfo.outputPath('debits-only.csv');
  await writeFile(csv, [
    'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
    'DEBIT,01/06/2026,"POS PURCHASE STARBUCKS",-25.00,DEBIT_CARD,975.00,',
    'DEBIT,01/02/2026,"POS PURCHASE OFFICE DEPOT",-100.00,DEBIT_CARD,1000.00,',
    '',
  ].join('\n'));
  const run = await underwrite(workbench, page);
  await run([csv]);
  const {exparsed} = workbench;
  await exparsed.getByRole('textbox',{name:/How the business earns money/}).fill('Synthetic retail sales paid by card.');
  await exparsed.getByRole('button',{name:'Apply answers'}).click();
  await expect(exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  // Applying the business answer opens the character question; answering it leaves no open questions.
  await exparsed.getByRole('combobox',{name:'character risk'}).selectOption('INDETERMINATE');
  const mode = exparsed.getByRole('combobox',{name:'failure-mode evidence'});
  await mode.selectOption({index:1});
  await exparsed.getByRole('textbox',{name:/Strongest fact/}).fill('Two small card purchases and no credits. No payment history to read. The statement covers one week.');
  await exparsed.getByRole('button',{name:'Apply answers'}).click();
  await expect(exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  const report = exparsed.locator('#uwDeskReport');
  await expect(report).toHaveText('Send report to Desk');

  await report.click();
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  await page.waitForTimeout(500);
  expect(await outbox(workbench)).toEqual([{format:'exparsed-handoff-v1', files:1, originals:1, report:true, open:0}]);
});

test('a stale report cannot be sent, and the header still sends the ledger only', async ({workbench, page}) => {
  const run = await underwrite(workbench, page);
  await run([sample('chase-style.pdf')]);
  const {exparsed} = workbench;
  const report = exparsed.locator('#uwDeskReport');

  // Adding a statement after the run makes the report stale.
  await exparsed.locator('#file').setInputFiles([sample('chase-export.csv')]);
  await expect(exparsed.getByText(/reconciled · \d+ rows?/)).toHaveCount(2,{timeout:30000});
  await expect(exparsed.locator('#uwStatus')).toHaveClass(/\bstale\b/);
  await expect(report).toBeDisabled();
  await page.waitForTimeout(500);
  expect(await outbox(workbench)).toEqual([]);

  await workbench.sendButton.click();
  await expect.poll(() => outbox(workbench)).toHaveLength(1);
  expect(await outbox(workbench)).toEqual([{format:'exparsed-handoff-v1', files:2, originals:2, report:false, open:null}]);
});
