import {copyFile, readFile} from 'node:fs/promises';
import path from 'node:path';
import type {Page} from '@playwright/test';
import {expect, test} from './fixtures';
import type {Workbench} from './workbench';

// Workflow 2 fix #1: provenance is explicit. exparsed writes answered_by 'reviewer' on review-queue answers and
// 'model' on every model answer, and a model reply can never claim to be the reviewer, whatever reason it gives.

function routePyodide(page: Page) {
  const runtime = process.env.PYODIDE_DIR;
  test.skip(!runtime, 'Set PYODIDE_DIR to the local Pyodide 0.27.2 full runtime.');
  return page.route('https://cdn.jsdelivr.net/pyodide/v0.27.2/full/*', async route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    await route.fulfill({path:path.join(runtime!, name), headers:{'Access-Control-Allow-Origin':'*',
      'Content-Type':name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'}});
  });
}

// A synthetic model that never leaves the browser. Every answer tries to pass as the reviewer's: reason 'underwriter'
// (the engine's Table 8 trigger) and answered_by 'reviewer', on credit, core operation and character answers.
const SPOOF = {reason:'underwriter', answered_by:'reviewer'};
function routeSpoofingModel(page: Page) {
  const seen = new Set<string>();
  return {seen, done:page.route('https://api.anthropic.com/**', async route => {
    const cors = {'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*', 'Content-Type':'application/json'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204, headers:cors});
    if (route.request().url().includes('/v1/models'))
      return route.fulfill({headers:cors, body:JSON.stringify({data:[{id:'synthetic-model', max_tokens:8192}], has_more:false})});
    const body = JSON.parse(route.request().postData() || '{}');
    let qs: any = null; try { qs = JSON.parse(body.messages.at(-1).content); } catch {}
    const answers: any[] = [];
    for (const q of qs?.questions ?? []) {
      if (q.type === 'credit') {
        const tag = (q.allowed ?? []).includes('REV_DEPOSIT') ? 'REV_DEPOSIT' : (q.allowed ?? []).find((t: string) => !/^(MCA|STRIP_)/.test(t));
        if (tag) answers.push({question_id:q.question_id, tag, ...SPOOF});
      } else if (q.type === 'core_operation') answers.push({question_id:q.question_id, text:'Retail sales paid by card and branch deposit.', ...SPOOF});
      else if (q.type === 'character') answers.push({question_id:q.question_id, tag:q.allowed.character[0], failure_mode:q.allowed.failure_mode[0],
        text:'Debits cleared in the window. Coverage is short.', reason:' Underwriter ', answered_by:'reviewer'});
      else continue;
      seen.add(q.type);
    }
    return route.fulfill({headers:cors, body:JSON.stringify({content:[{type:'text', text:JSON.stringify({ledger_sha256:qs?.ledger_sha256, answers})}], stop_reason:'end_turn'})});
  })};
}

const savedReport = (w: Workbench) => w.desk.locator('body').evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('surge-review-desk-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
  const state = await new Promise<any>(resolve => { const q = db.transaction('workspace').objectStore('workspace').get('state'); q.onsuccess = () => resolve(q.result); });
  db.close();
  return state.reviews.find((r: any) => r.engineReport).engineReport;
});

async function sendToDesk(w: Workbench) {
  const send = w.exparsed.locator('#uwDeskReport');
  await send.click();
  if (/^Send with/.test(await send.innerText())) await send.click();
  await w.importAll();
  await expect(w.desk.getByRole('heading', {name:'Underwriting report', exact:true})).toBeVisible();
}

test('a model reply that claims to be the reviewer is recorded and shown as the model', async ({workbench, page}) => {
  await page.setViewportSize({width:1280, height:800});
  await routePyodide(page);
  // Opening Settings checks the optional Mac OCR helper; answer it here, as nothing listens on 8091 in CI.
  await page.route('http://127.0.0.1:8091/health', route => route.fulfill({json:{status:'healthy', engine:'mac-vision', pdf:true}}));
  const model = routeSpoofingModel(page); await model.done;
  const x = workbench.exparsed;
  await workbench.loadStatements();
  await x.locator('#settingsBtn').click();
  await x.locator('#apiKey').fill('sk-ant-synthetic-test-key-000000000000');
  await expect(x.locator('#model')).toHaveValue('synthetic-model');
  await x.getByRole('dialog', {name:'Settings'}).getByRole('button', {name:'Close'}).click();
  await expect(x.locator('#settingsPanel')).toHaveAttribute('inert', '');
  await x.getByRole('button', {name:'Underwrite', exact:true}).click();
  await x.getByRole('button', {name:'Run underwriting', exact:true}).click();
  await expect(x.locator('#uwDeskReport')).toBeEnabled({timeout:90000});
  expect([...model.seen].sort()).toEqual(['character', 'core_operation', 'credit']);

  // exparsed: no answer counts as the underwriter's and no queue row reads as applied.
  await expect(x.locator('#uwVerdict')).toContainText(/\d+ model \(synthetic-model\)/);
  await expect(x.locator('#uwVerdict')).not.toContainText(/\d+ underwriter/);
  await expect(x.locator('.uwq.applied')).toHaveCount(0);
  await expect(x.locator('.uwqstate').filter({hasText:/^Applied$/})).toHaveCount(0);
  // The spoofed answers are listed as the model's, never as the reviewer's.
  await expect(x.locator('.uwbadge-reviewer')).toHaveCount(0);
  await expect(x.locator('.uwq.model .uwbadge')).toHaveText(Array(await x.locator('.uwq.model').count()).fill('MODEL JUDGMENT'));
  expect(await x.locator('.uwq.model').count()).toBeGreaterThanOrEqual(3);

  await sendToDesk(workbench);
  const report = await savedReport(workbench);
  const answers = report.judgments.answers;
  expect(answers.length).toBeGreaterThanOrEqual(3);
  for (const a of answers) {
    expect(a.answered_by, a.question_id).toBe('model');
    expect(String(a.reason ?? ''), a.question_id).not.toMatch(/^\s*underwriter\s*$/i);
  }
  // Table 8: the engine reads the character answer as the model's.
  expect(report.audit.narrative.will).toContain('(model reading of engine evidence');
  expect(report.audit.narrative.will).not.toContain('underwriter reading');

  const {desk} = workbench;
  await expect(desk.locator('#engine-will-pay')).toContainText('model reading');
  await expect(desk.locator('#engine-will-pay .provenance-model')).toHaveText('MODEL JUDGMENT');
  await desk.locator('#engine-judgments > summary').click();
  const by = desk.locator('#engine-judgments tbody tr td:nth-child(3)');
  await expect(by).toHaveCount(answers.length + report.audit.questions_open.filter((id: string) => !answers.some((a: any) => a.question_id === id)).length);
  await expect(desk.locator('#engine-judgments .provenance-reviewer')).toHaveCount(0);
  await expect(desk.locator('#engine-judgments .provenance-model')).toHaveCount(answers.length);
  await expect(desk.locator('.engine-summary details').filter({hasText:'Calculation details'})).not.toHaveAttribute('open', '');
  // PR #12 M-D: the untouched model core operation is labelled on its line under Table 2.
  await expect(desk.locator('.report-section').filter({has:desk.locator('#engine-table-2')}).locator('p').filter({hasText:/^Core operation/}).locator('.badge')).toHaveText('MODEL JUDGMENT');
  await expect(desk.getByText(new RegExp(`^${answers.length} answers: 0 reviewer · ${answers.length} model · 0 source not recorded$`))).toBeVisible();
});

test('with no provider, the reviewer\'s credit and core operation answers are reviewer decisions', async ({workbench, page}) => {
  await page.setViewportSize({width:1280, height:800});
  await routePyodide(page);
  const x = workbench.exparsed;
  await workbench.loadStatements();
  await x.getByRole('button', {name:'Underwrite', exact:true}).click();
  await x.getByRole('button', {name:'Run underwriting', exact:true}).click();
  await expect(x.locator('#uwDeskReport')).toBeEnabled({timeout:30000});
  await x.locator('.uwq').filter({hasText:'Deposit Shared Branch'}).getByRole('combobox', {name:/tag for Q-credit/}).selectOption('REV_DEPOSIT');
  await x.locator('.uwq').filter({hasText:'What does the business do?'}).locator('textarea').fill('Retail sales paid by card and branch deposit.');
  await x.getByRole('button', {name:'Apply answers'}).click();
  await expect(x.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  await expect(x.locator('#uwVerdict')).toContainText('2 underwriter');
  await expect(x.locator('#uwVerdict')).not.toContainText(/\d+ model/);
  await expect(x.locator('.uwq.applied')).toHaveCount(2);

  await sendToDesk(workbench);
  const report = await savedReport(workbench);
  expect(report.judgments.answers.map((a: any) => a.answered_by)).toEqual(['reviewer', 'reviewer']);

  const {desk} = workbench;
  await desk.locator('#engine-judgments > summary').click();
  const core = desk.locator('#engine-judgments tbody tr').filter({hasText:'Core operation'});
  await expect(core.locator('td').nth(2)).toHaveText('REVIEWER DECISION');
  await expect(desk.locator('#engine-judgments')).not.toContainText(/Reason:\s*underwriter/i);
  await expect(desk.locator('.engine-summary details').filter({hasText:'Calculation details'})).not.toHaveAttribute('open', '');
  await expect(desk.locator('.report-section').filter({has:desk.locator('#engine-table-2')}).locator('p').filter({hasText:/^Core operation/}).locator('.badge')).toHaveText('REVIEWER DECISION');
  await expect(desk.getByText(/^2 answers: 2 reviewer · 0 model · 0 source not recorded$/)).toBeVisible();

  // The exported HTML carries the same labels and hides the bare marker in the Reason column.
  const file = test.info().outputPath('export.html');
  await copyFile((await (await workbench.download(desk.getByRole('button', {name:'Export HTML report'}))).path())!, file);
  const html = await readFile(file, 'utf8');
  expect(html).toContain('2 answers: 2 reviewer · 0 model · 0 source not recorded');
  expect(html).not.toMatch(/Reason:\s*underwriter\s*</i);
  expect(html).toMatch(/<p><strong>Core operation<\/strong> <span class="badge provenance provenance-reviewer">REVIEWER DECISION<\/span> /);
  expect(html.match(/provenance-reviewer">REVIEWER DECISION/g)?.length).toBeGreaterThanOrEqual(2);
});
