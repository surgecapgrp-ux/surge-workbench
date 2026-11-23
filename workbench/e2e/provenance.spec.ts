import {readFile} from 'node:fs/promises';
import path from 'node:path';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';
import type {Workbench} from './workbench';

// Critique issue #4: the Desk report tells engine output, model judgments and reviewer decisions apart. Labels come from
// the report's own fields: tag_source on each classification, and the judgments file, where exparsed writes
// answered_by 'reviewer' on the underwriter's review-queue answers and 'model' on the model's. The HTML export carries the same labels (issue #5b).

const LABEL: Record<string, string> = {rule:'ENGINE RULE', default:'ENGINE DEFAULT'};
const HARBOR = 'rgb(16, 46, 56)', CONTROL = 'rgb(112, 130, 138)';

// The sample statements, run in exparsed with one reviewer answer (REV_DEPOSIT), sent to the Desk.
async function reviewedReport(workbench: Workbench, page: Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  await page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!,name),headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'application/octet-stream'}});
  });
  const {exparsed} = workbench;
  await workbench.loadStatements();
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await exparsed.getByRole('button',{name:'Run underwriting',exact:true}).click();
  const send = exparsed.locator('#uwDeskReport');
  await expect(send).toBeEnabled({timeout:30000});
  await exparsed.locator('.uwq').filter({hasText:'Deposit Shared Branch'}).getByRole('combobox',{name:/tag for Q-credit/}).selectOption('REV_DEPOSIT');
  await exparsed.getByRole('button',{name:'Apply answers'}).click();
  await expect(exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  await send.click();
  await expect(send).toHaveText(/^Send with \d+ on engine defaults$/);
  await send.click();
  await workbench.importAll();
  await expect(workbench.desk.getByRole('heading',{name:'Underwriting report',exact:true})).toBeVisible();
}

// The report as the Desk holds it, read from the Desk's saved workspace.
async function savedReport(workbench: Workbench) {
  return workbench.desk.locator('body').evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
    const state = await new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get('state'); q.onsuccess = () => resolve(q.result); });
    db.close();
    return state.reviews.find((r: any) => r.engineReport).engineReport;
  });
}

// Marks every saved answer as the model's (answered_by 'model', no reason), so the same answers read as model answers.
async function answersWithoutMarker(workbench: Workbench) {
  await workbench.desk.locator('body').evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
    const get = (k: string) => new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get(k); q.onsuccess = () => resolve(q.result); });
    const state = await get('state'), revision = await get('revision');
    for (const a of state.reviews.find((r: any) => r.engineReport).engineReport.judgments.answers) { delete a.reason; a.answered_by = 'model'; }
    await new Promise(resolve => { const tx = db.transaction('workspace', 'readwrite'); tx.objectStore('workspace').put(state, 'state');
      tx.objectStore('workspace').put((revision ?? 0) + 1, 'revision'); tx.oncomplete = resolve; });
    db.close();
  });
  await workbench.page.goto('/#desk');
  await workbench.page.reload();
  await expect(workbench.desk.locator('#page-title')).toBeAttached();
  await workbench.openView('Underwriting report');
}

const classifications = (w: Workbench) => w.desk.getByRole('region', {name:'Engine classifications'});
const answers = (w: Workbench) => w.desk.locator('#engine-judgments');
const borders = (el: import('@playwright/test').Locator) => el.evaluate(e => { const s = getComputedStyle(e); return [s.borderTopStyle, s.borderTopWidth, s.borderTopColor]; });

test('engine output, engine defaults and the reviewer decision are labelled from the report fields', async ({workbench, page}) => {
  await page.setViewportSize({width:1280, height:800});
  await reviewedReport(workbench, page);
  const {desk} = workbench;
  const report = await savedReport(workbench);
  const answered = report.judgments.answers.length, open = report.audit.questions_open.length;
  expect(report.judgments.answers.map((a: any) => a.reason)).toEqual(['underwriter']);

  // Decision block: the strip's figures are engine output; no character answer was given, so Will-pay is the default.
  const strip = desk.getByRole('region', {name:'Underwriting decision'}).locator('.engine-answers');
  for (const [item, label] of [[/^Can they pay/, 'ENGINE CALCULATED'], [/^Stack/, 'ENGINE CALCULATED'], [/^Will-pay/, 'ENGINE DEFAULT']] as const)
    await expect(strip.locator('dt').filter({has:desk.getByRole('link', {name:item})}).locator('.badge')).toHaveText(label);
  await expect(desk.locator('#engine-will-pay .badge')).toHaveText('ENGINE DEFAULT');
  await expect(desk.locator('.engine-provenance-note')).toHaveText('ENGINE CALCULATED Tables are engine calculated from the classifications. Each classification shows whether a rule, an engine default, the model or the reviewer set it.');
  // PR #12 M-B: the answer count is visible while Calculation details stays closed.
  await expect(desk.locator('.engine-summary details').filter({hasText:'Calculation details'})).not.toHaveAttribute('open', '');
  await expect(desk.getByText(/^1 answer: 1 reviewer · 0 model · 0 source not recorded$/)).toBeVisible();
  // PR #12 M-D: nobody answered the core operation, so its line under Table 2 is the engine default.
  await expect(desk.locator('.report-section').filter({has:desk.locator('#engine-table-2')}).locator('p').filter({hasText:/^Core operation/}).locator('.badge')).toHaveText('ENGINE DEFAULT');

  // Classifications: every row's "Classified by" matches its tag_source; the one judgment is the reviewer's.
  await desk.getByText('Transaction classifications and source references').click();
  await expect(classifications(workbench).locator('th')).toHaveText(['Engine ID','Date','Direction','Amount','Engine category','Classified by','Source']);
  const shown = await classifications(workbench).locator('tbody tr').evaluateAll(rows => rows.map(r => [r.children[0].textContent, r.children[5].textContent]));
  const bySource = new Map(report.audit.transactions.map((t: any) => [t.txn_id, t.tag_source]));
  expect(shown.length).toBeGreaterThan(0);
  for (const [id, label] of shown) expect(label, id!).toBe(bySource.get(id) === 'judgment' ? 'REVIEWER DECISION' : LABEL[bySource.get(id) as string]);
  expect(new Set(shown.map(([, l]) => l))).toEqual(new Set(['ENGINE RULE', 'ENGINE DEFAULT', 'REVIEWER DECISION']));
  const reviewer = classifications(workbench).locator('.provenance-reviewer').first();
  expect(await borders(reviewer)).toEqual(['solid', '1px', HARBOR]);
  expect(await borders(classifications(workbench).locator('.provenance-engine').first())).toEqual(['none', '0px', expect.any(String)]);
  // The transaction dialog says the same.
  await classifications(workbench).getByRole('row').filter({has:desk.locator('.provenance-reviewer')}).first().getByRole('button').click();
  const tx = desk.getByRole('dialog', {name:'Transaction evidence'});
  await expect(tx.locator('dt', {hasText:'Classified by'}).locator('+ dd')).toHaveText('REVIEWER DECISION');
  await tx.getByRole('button', {name:/^Cancel$|^Close/}).first().click();

  // Answers table, opened by keyboard: no raw JSON, the reviewer's answer and each open question with its default.
  const summary = answers(workbench).locator('summary');
  await expect(summary).toHaveText(`Answers to the engine's questions (${answered} answered · ${open} open)`);
  await summary.focus();
  await page.keyboard.press('Enter');
  const table = answers(workbench).getByRole('region', {name:"Answers to the engine's questions"});
  await expect(table.locator('th')).toHaveText(['Question','Answer','Answered by','Evidence','Status']);
  await expect(answers(workbench).locator('pre')).toHaveCount(0);
  const mine = table.locator('tbody tr').filter({hasText:'REV_DEPOSIT'});
  await expect(mine).toHaveCount(1);
  await expect(mine.locator('td').nth(0)).toContainText('Credit classification');
  await expect(mine.locator('td').nth(2)).toHaveText('REVIEWER DECISION');
  const rows = await table.locator('tbody tr').evaluateAll(rs => rs.map(r => [...r.children].map(c => c.textContent)));
  const openRows = rows.filter(r => r[4] === 'Open');
  expect(openRows.length).toBe(open);
  for (const r of openRows.filter(r => !r[1]!.includes('REV_DEPOSIT'))) { expect(r[1]).toMatch(/^No answer\. Default: /); expect(r[2]).toBe('ENGINE DEFAULT'); }
  await expect(answers(workbench)).not.toContainText(/approve|decline|recommend/i);

  // Forced colours: the reviewer rule thickens so it still differs from the engine badge without colour.
  await page.emulateMedia({forcedColors:'active'});
  expect((await borders(reviewer)).slice(0, 2)).toEqual(['solid', '2px']);
  await page.emulateMedia({forcedColors:'none'});

  // Export (issue #5b): the same labels and the answers table, without the Desk's classification list.
  const html = await readFile((await (await workbench.download(desk.getByRole('button', {name:'Export HTML report'}))).path())!, 'utf8');
  // (The embedded ledger has its own PDF "provenance" field, so match the Desk's markup, not the word.)
  expect(html).toMatch(/<span class="badge provenance provenance-engine">ENGINE CALCULATED<\/span>/);
  expect(html).toMatch(/<h2 id="engine-judgments">Answers to the engine's questions \(\d+ answered · \d+ open\)<\/h2>/);
  expect(html).toMatch(/<td data-label="Answered by"><span class="badge provenance provenance-reviewer">REVIEWER DECISION<\/span><\/td>/);
  expect(html).not.toMatch(/Classified by|data-jump|<button/);
});

test('an answer without the reviewer marker reads as a model judgment, dashed even in forced colours', async ({workbench, page}) => {
  await page.setViewportSize({width:1280, height:800});
  await reviewedReport(workbench, page);
  await answersWithoutMarker(workbench);
  const {desk} = workbench;
  await desk.getByText('Transaction classifications and source references').click();
  const model = classifications(workbench).locator('.provenance-model');
  await expect(model.first()).toHaveText('MODEL JUDGMENT');
  await expect(classifications(workbench).locator('.provenance-reviewer')).toHaveCount(0);
  expect(await borders(model.first())).toEqual(['dashed', '1px', CONTROL]);
  await page.emulateMedia({forcedColors:'active'});
  expect((await borders(model.first())).slice(0, 2)).toEqual(['dashed', '1px']);
  await page.emulateMedia({forcedColors:'none'});
  await answers(workbench).locator('summary').click();
  await expect(answers(workbench).locator('tbody tr').filter({hasText:'REV_DEPOSIT'}).locator('td').nth(2)).toHaveText('MODEL JUDGMENT');
  await expect(desk.locator('.engine-summary details').filter({hasText:'Calculation details'})).not.toHaveAttribute('open', '');
  await expect(desk.getByText(/^1 answer: 0 reviewer · 1 model · 0 source not recorded$/)).toBeVisible();
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px the labelled report, classifications and answers pass axe`, async ({workbench, page}) => {
    await page.setViewportSize({width, height});
    await reviewedReport(workbench, page);
    const {desk} = workbench;
    await desk.getByText('Transaction classifications and source references').click();
    await expect(classifications(workbench)).toBeVisible();
    await answers(workbench).locator('summary').click();
    await expect(answers(workbench).locator('table')).toBeVisible();
    expect(await scanA11y(page)).toEqual([]);
    await desk.locator('.engine-summary').screenshot({path:test.info().outputPath(`strip-${width}.png`)});
    await classifications(workbench).screenshot({path:test.info().outputPath(`classifications-${width}.png`)});
    await answers(workbench).screenshot({path:test.info().outputPath(`answers-${width}.png`)});
    // Forced colours: every provenance badge keeps a visible rule, and the model and reviewer rules stay distinct.
    await page.emulateMedia({forcedColors:'active'});
    for (const [cls, style] of [['provenance-engine', 'solid'], ['provenance-reviewer', 'solid'], ['provenance-model', 'dashed']] as const)
      for (const b of await desk.locator(`.badge.${cls}`).all()) expect((await borders(b))[0], cls).toBe(style);
    await page.emulateMedia({forcedColors:'none'});
  });
}
