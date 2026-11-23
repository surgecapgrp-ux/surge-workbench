import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {expect, test} from './fixtures';
import {scanA11y} from './a11y';

// axe loads its own font check, which exparsed's policy blocks; that one console error is expected.
test.use({expectedErrors:[/^console: Connecting to 'https:\/\/fonts\.googleapis\.com\/.*violates the following Content Security Policy directive: "connect-src /]});

test('a reviewed judgment reaches all ten report tables and its original evidence', async ({workbench, page}) => {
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
  // With open questions the label carries the count and sending takes a confirming second click.
  const send = exparsed.locator('#uwDeskReport');
  await expect(send).toHaveText(/^Send report/,{timeout:30000});
  await expect(send).toBeEnabled({timeout:30000});
  const question = exparsed.locator('.uwq').filter({hasText:'Deposit Shared Branch'}).getByRole('combobox',{name:/tag for Q-credit/});
  const credit = exparsed.locator('.uwq').filter({hasText:'Deposit Shared Branch',has:exparsed.getByRole('combobox',{name:/tag for Q-credit/})});
  // The source rows show inside the question; each opens the statement with that row marked.
  await credit.getByRole('button',{name:/cu-combined\.pdf p\d+ r\d+/}).click();
  await expect(exparsed.getByRole('table',{name:/Extracted transactions/})).toBeVisible();
  await expect(exparsed.locator('#statementPreview tr.hit')).toHaveCount(1);
  await exparsed.getByRole('button',{name:'Underwrite',exact:true}).click();
  await page.setViewportSize({width:375,height:812});
  await expect(question).toBeVisible();
  await page.setViewportSize({width:1280,height:800});
  await question.selectOption('REV_DEPOSIT');
  await exparsed.getByRole('button',{name:'Apply answers'}).click();
  await expect(exparsed.locator('#uwStatus')).toHaveText('Underwriter answers applied.');
  const result = exparsed.getByRole('region',{name:'Insufficient data'});
  await expect(result).toContainText('1 underwriter');
  await exparsed.getByText('Technical details',{exact:true}).click();
  const engineText = await exparsed.locator('#uwReport').innerText();
  // PR #12 M2: the engine report scrolls, so it takes keyboard focus (WCAG 2.1.1) with the shared focus ring.
  const uwReport = exparsed.getByRole('region',{name:'Engine report text'});
  await expect(uwReport).toHaveAttribute('id','uwReport');
  await page.keyboard.press('Tab');
  await expect(uwReport).toBeFocused();
  expect(await uwReport.evaluate(el => [el.matches(':focus-visible'), getComputedStyle(el).outlineStyle, getComputedStyle(el).outlineWidth])).toEqual([true,'solid','2px']);
  expect(await uwReport.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('PageDown');
  await expect.poll(() => uwReport.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await scanA11y(page)).toEqual([]);
  await expect(send).toHaveText(/open questions?$/);
  await send.click();
  await expect(exparsed.locator('#uwSendNote')).toContainText('engine defaults');
  await expect(send).toHaveText(/^Send with \d+ on engine defaults$/);
  await send.click();
  await expect(workbench.inbox).toContainText('completed ten-table');
  await workbench.importAll();
  await expect(desk.getByRole('heading',{name:'Underwriting report',exact:true})).toBeVisible();
  const judgments=desk.locator('#engine-judgments');
  await expect(judgments.locator('table')).toHaveCount(0);
  await judgments.locator('summary').click();
  // Issue #4: the reviewer's answer shows in the answers table as a reviewer decision, not raw JSON.
  await expect(judgments.locator('pre')).toHaveCount(0);
  await expect(judgments.getByRole('row').filter({hasText:'REV_DEPOSIT'})).toContainText('REVIEWER DECISION');
  await judgments.locator('summary').click();
  const verdict = desk.getByRole('region', {name:'Underwriting decision'});
  await expect(verdict.getByRole('heading', {name:'Insufficient data'})).toBeVisible();
  await expect(verdict).toContainText('No full statement month qualifies.');
  const source = desk.getByRole('region', {name:'Source statements'}).getByRole('button', {name:'chase-style.pdf'});
  await source.click();
  await expect(desk.getByRole('dialog', {name:'Source evidence'})).toContainText('chase-style.pdf');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:375,height:812});
  // The decision block now holds the answer strip, so at 375px it is taller than the screen: bring its heading back.
  await verdict.getByRole('heading').scrollIntoViewIfNeeded();
  await expect(verdict.getByRole('heading')).toBeInViewport();
  expect((await verdict.boundingBox())!.width).toBeLessThanOrEqual(375);
  await page.setViewportSize({width:1280,height:800});
  const json = await workbench.download(desk.getByRole('button',{name:'Export report JSON'}));
  const report = JSON.parse(await readFile(await json.path(),'utf8'));
  expect(report.judgments.answers[0].tag).toBe('REV_DEPOSIT');
  expect(report.audit.months[0]).toMatchObject({gross:'6362.40',stripped:'2850.00',true:'3512.40',counted:false});
  expect(report.judgments.ledger_sha256).toBe(report.audit.ledger_sha256);
  expect(report.tables).toHaveLength(10);
  for(const t of report.tables) {
    expect(engineText).toContain(t.title);
    for(const row of t.rows) expect(engineText).toContain('| '+row.join(' | ')+' |');
  }
  const html = await workbench.download(desk.getByRole('button',{name:'Export HTML report'}));
  const exported = await readFile(await html.path(),'utf8');
  // The ten report tables (Tables 1–9 and 4b) keep a bare <table> under their own heading; the open questions, answers
  // and cited-rows tables the export adds (issue #5b) are class="supplement" and are not counted.
  expect(exported.match(/<table>/g)).toHaveLength(10);
  expect(exported.match(/<h3 id="engine-table-[^"]+">Table /g)).toHaveLength(10);
  expect(exported.match(/<table(?: class="supplement")?>/g)!.length - exported.match(/<table class="supplement">/g)!.length).toBe(10);
  expect(exported).toContain('name="viewport"');
  expect(exported.match(/<nav aria-label="Report tables">(.*?)<\/nav>/)![1].match(/href="#engine-table-/g)).toHaveLength(10);
  expect(JSON.parse(exported.match(/<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/)![1])).toEqual(report);
  await desk.getByText('Transaction classifications and source references').click();
  await desk.getByRole('button',{name:'chase-style.pdf p1 r1',exact:true}).click();
  await expect(desk.getByRole('dialog',{name:'Transaction evidence'})).toContainText('chase-style.pdf');
  await page.keyboard.press('Escape');
  await page.reload();
  await workbench.openView('Underwriting report');
  await expect(desk.getByRole('heading',{name:'Table 4b — Peak MCA Load'})).toBeVisible();
  await workbench.openView('Ledger explorer');
  const reviewedRow=desk.getByRole('row').filter({hasText:'Deposit Shared Branch'});
  await expect(reviewedRow.getByText('UNVERIFIED',{exact:true}).first()).toBeVisible();
  await expect(reviewedRow).toContainText('REV_DEPOSIT');
  await expect(reviewedRow.getByText('Basis: judgment')).toBeVisible();
  const txExport=await workbench.download(desk.getByRole('button',{name:'Export rows'}));
  const csv=await readFile(await txExport.path(),'utf8');
  const deposit=csv.split('\r\n').find(row=>row.includes('"Deposit Shared Branch"'));
  expect(deposit).toContain('"UNVERIFIED"');
  expect(deposit).toContain('"REV_DEPOSIT","judgment","cu-combined.pdf p1 r1"');
  await desk.locator('#search').fill('不存在');
  await expect(desk.locator('[data-tx]')).toHaveCount(0);
  await desk.locator('#search').fill('');
  await desk.locator('[data-tx]').first().click();
  await desk.locator('#tx-tag').selectOption('STRIP_TRANSFER');
  await desk.locator('#tx-note').fill('Synthetic ledger correction');
  await desk.locator('[data-action=save-tx]').click();
  await expect(desk.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await workbench.openView('Underwriting report');
  await expect(desk.getByText(/run underwriting again/)).toBeVisible();
  await expect(desk.getByRole('button',{name:'Export report JSON'})).toHaveCount(0);
});
