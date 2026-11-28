import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import type {Workbench} from './workbench';

// A Desk underwriting report built from one synthetic statement, shared by the report specs.
// One January statement with no account number: card settlements, ten daily ACME FUNDING debits that stop on 01/15
// (Table 4: a WATCH position with a STOPPED event) and one R01 return credit on 01/08 (Table 7).
export function statement(shift = 0): string {
  const days: string[] = [];
  for (let d = 2; d <= 30; d++) {
    const w = new Date(Date.UTC(2026, 0, d)).getUTCDay();
    if (w && w < 6 && d !== 19) days.push(`01/${String(d).padStart(2, '0')}/2026`);
  }
  const rows: [string, string, number][] = [];
  days.forEach((day, i) => {
    rows.push([day, 'CARD SETTLEMENT SQUARE INC', 1200 + shift]);
    if (i < 10) rows.push([day, 'ACH DEBIT ACME FUNDING LLC', -250]);
    if (i === 4) rows.push([day, 'ACH RETURN R01 ACME FUNDING LLC', 250]);
  });
  let balance = 5000;
  const out = rows.map(([d, desc, amt]) => {
    balance += amt;
    return `${amt > 0 ? 'CREDIT' : 'DEBIT'},${d},"${desc}",${amt.toFixed(2)},${amt > 0 ? 'ACH_CREDIT' : 'ACH_DEBIT'},${balance.toFixed(2)},`;
  });
  return ['Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #', ...out.reverse(), ''].join('\n');
}

export async function reportInDesk(workbench: Workbench, page: Page, file: string | string[]) {
  const files = Array.isArray(file) ? file : [file];
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  for (const [i, f] of files.entries()) await writeFile(f, statement(i * 100));
  await workbench.loadStatements(files);
  const {exparsed} = workbench;
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  const send = exparsed.locator('#uwDeskReport');
  await expect(send).toBeEnabled({timeout:30000});
  await send.click();
  if (/^Send with/.test(await send.innerText())) await send.click();
  await expect(workbench.inbox).toBeVisible();
  await workbench.importAll();
  await workbench.openView('Underwriting report');
}

// Synthetic gap labels planted in the saved report: [table, row, column, text]. The engine itself prints none of them
// for this statement, so the spec writes them into the Desk's saved workspace and reloads.
export const PLANTED: [string, number, string, string][] = [
  ['9', 0, 'Value', 'UNAVAILABLE'], ['9', 1, 'Value', 'NONE OBSERVED'],
  ['7', 0, 'Amount', 'UNVERIFIED (Fee: $35.00)'], ['7', 0, 'Cured (≤2bd)?', 'N/A (OD-only)'],
  ['8', 0, 'Max Monthly Payment', 'UNAVAILABLE'],
  ['5', 0, 'Monthly Avg', '$0.00'],
  ['5', 0, 'Basis (Counterparty/Evidence)', 'UNAVAILABLE; worst Jun-26 because the opening checkpoint for the primary account is missing from every statement'],
  ['4b', 0, 'Detail', 'N/A'],
];
export async function plantGapLabels(workbench: Workbench) {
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
