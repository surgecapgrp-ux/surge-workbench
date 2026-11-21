import { test, expect } from './fixtures';
import { EXPECTED } from './workbench';

// The desk's waiting list for statements sent from exparsed: re-sends, later, discard.
test.describe('statements waiting in the desk', () => {
  test('sending the same files again is caught, and a new review can take them', async ({ workbench }) => {
    await workbench.importSamples();
    await workbench.exparsedTab.click();
    await workbench.send();
    const { inbox, desk } = workbench;

    await expect(inbox.getByRole('table', { name: 'Files from exparsed' }).getByText('ALREADY IN REVIEW')).toHaveCount(4);
    await expect(inbox).toContainText('skipped unless you start a new review');
    await expect(workbench.addButton).toHaveText('Add 0 transactions');

    await inbox.getByRole('checkbox', { name: /I checked the files/ }).check();
    await workbench.addButton.click();
    await expect(desk.locator('#modal-error')).toContainText('Tick “Start a new review” to import them again');

    await inbox.getByRole('checkbox', { name: 'Start a new review for these statements' }).check();
    await expect(workbench.addButton).toHaveText(`Add ${EXPECTED.rows} transactions`);
    await inbox.getByRole('textbox', { name: 'New review name' }).fill('Synthetic Jan 2026');
    await workbench.addButton.click();
    await expect(inbox).toBeHidden();

    const reviews = desk.getByRole('combobox', { name: 'Select review' });
    await expect(reviews).toHaveValue(await reviews.getByRole('option', { name: 'Synthetic Jan 2026' }).getAttribute('value') ?? '');
    await expect(workbench.stat('Matching transactions')).toHaveText(String(EXPECTED.rows));
  });

  test('discarding asks first and starts on the safe choice', async ({ workbench }) => {
    await workbench.loadStatements();
    await workbench.send();
    const { desk } = workbench;

    await workbench.inbox.getByRole('button', { name: 'Discard…' }).click();
    const confirm = desk.getByRole('dialog', { name: 'Discard these statements?' });
    await expect(confirm.getByRole('button', { name: 'Keep for later' })).toBeFocused();

    await confirm.getByRole('button', { name: 'Back to preview' }).click();
    await expect(workbench.inbox).toBeVisible();

    await workbench.inbox.getByRole('button', { name: 'Discard…' }).click();
    await confirm.getByRole('button', { name: 'Discard statements' }).click();
    await expect(confirm).toBeHidden();
    await expect(desk.locator('#toast')).toHaveText('Statements from exparsed discarded.');
    await expect(desk.getByRole('button', { name: /From exparsed/ })).toHaveCount(0);
    await expect(workbench.sourceCount()).toHaveText('0');
  });

  test('“Keep for later” leaves a button to reopen the statements', async ({ workbench }) => {
    await workbench.loadStatements();
    await workbench.send();
    await workbench.inbox.getByRole('button', { name: 'Keep for later' }).click();
    await expect(workbench.inbox).toBeHidden();

    const waiting = workbench.desk.getByRole('button', { name: 'From exparsed (1)' });
    await expect(waiting).toBeVisible();
    await waiting.click();
    await expect(workbench.inbox).toBeVisible();
    await workbench.importAll();
    await expect(waiting).toHaveCount(0);
  });

  test('statements that arrive while another dialog is open wait for it to close', async ({ workbench }) => {
    await workbench.loadStatements();
    await workbench.deskTab.click();
    await workbench.desk.getByRole('button', { name: 'Add source' }).click();
    const addSource = workbench.desk.getByRole('dialog', { name: 'Add a source' });
    await expect(addSource).toBeVisible();

    await workbench.exparsedTab.click();
    await workbench.sendButton.click();
    await expect(workbench.deskTab).toHaveAttribute('aria-selected', 'true');
    await expect(addSource).toBeVisible(); // the analyst's open dialog is not replaced

    await addSource.getByRole('button', { name: 'Close' }).click();
    await expect(workbench.desk.getByRole('button', { name: 'From exparsed (1)' })).toBeVisible();
  });
});

test('a cold Desk opens a legacy waiting package and restores the selected review', async ({page,workbench})=>{
  const {readFile}=await import('node:fs/promises');
  const ledger=JSON.parse(await readFile(new URL('../tests/fixtures/sample-ledger.json',import.meta.url),'utf8'));
  await page.evaluate(async ledger=>{
    await new Promise<void>((resolve,reject)=>{
      const r=indexedDB.open('surge-workbench-handoff',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('outbox',{keyPath:'id'});
      r.onsuccess=()=>{
        const tx=r.result.transaction('outbox','readwrite');
        tx.objectStore('outbox').put({id:'legacy',sentAt:new Date().toISOString(),format:'exparsed-handoff-v1',ledger,originals:[]});
        tx.oncomplete=()=>{r.result.close();resolve();};
        tx.onerror=()=>reject(tx.error);
      };
    });
  },ledger);
  await page.goto('about:blank');
  await workbench.open('#desk');
  await expect(workbench.inbox).toBeVisible();
  await workbench.inbox.getByRole('button',{name:'Keep for later'}).click();
  const desk=workbench.desk;
  const initial=await desk.locator('#review-switch').inputValue();
  await desk.locator('[data-action="new-review"]').first().click();
  await desk.locator('#text-value').fill('Second synthetic review');
  await desk.locator('[data-action="confirm-text"]').click();
  await expect(desk.locator('#review-switch')).not.toHaveValue(initial);
  await desk.locator('#review-switch').selectOption(initial);
  await expect(desk.locator('.local-badge')).toContainText('Saved');
  await page.reload();
  await expect(desk.locator('#review-switch')).toHaveValue(initial);
});
