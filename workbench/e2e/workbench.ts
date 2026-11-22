import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Synthetic statements from exparsed's own test set (no merchant data).
const SAMPLES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-samples');
export const SAMPLE_NAMES = ['chase-style.pdf', 'cu-combined.pdf', 'line-printer.pdf', 'chase-export.csv'] as const;
export const sample = (name: string) => path.join(SAMPLES_DIR, name);
export const SAMPLES = SAMPLE_NAMES.map(sample);

// What those four files must produce in the desk (checked against the statements by hand).
export const EXPECTED = {
  rows: 13,
  credits: '$6,362.40',
  debits: '$3,425.00',
  accounts: ['••6789', '••3456'],
};

/** The workbench page: the shell's two tabs and the two tools inside their frames. */
export class Workbench {
  readonly exparsed: FrameLocator;
  readonly desk: FrameLocator;
  readonly exparsedTab: Locator;
  readonly deskTab: Locator;
  readonly sendButton: Locator;
  readonly sendStatus: Locator;
  /** The desk's preview of statements sent from exparsed. */
  readonly inbox: Locator;
  readonly addButton: Locator;

  constructor(readonly page: Page) {
    this.exparsed = page.frameLocator('#pane-exparsed');
    this.desk = page.frameLocator('#pane-desk');
    this.exparsedTab = page.getByRole('tab', { name: /exparsed/ });
    this.deskTab = page.getByRole('tab', { name: /Review Desk/ });
    this.sendButton = this.exparsed.getByRole('button', { name: 'Send to Desk' });
    this.sendStatus = this.exparsed.locator('#sendDeskStatus');
    this.inbox = this.desk.getByRole('dialog', { name: 'Statements from exparsed' });
    this.addButton = this.inbox.getByRole('button', { name: /^Add \d+ transactions?$/ });
  }

  async open(hash = '') {
    await this.page.goto('/' + hash);
    if(hash==='#desk') await expect(this.desk.locator('#page-title')).toBeAttached();
    else await expect(this.exparsed.getByRole('button',{name:/^Add statements/})).toBeAttached();
    await expect(this.page.locator(hash==='#desk'?'#pane-exparsed':'#pane-desk')).not.toHaveAttribute('src',/.+/);
  }

  /** Loads statements through exparsed's file input and waits until every file reconciles. */
  async loadStatements(files: string[] = SAMPLES) {
    await this.exparsed.locator('#file').setInputFiles(files);
    await this.expectParsed(files.length);
  }

  /** Same, through the file chooser a person gets by clicking the drop zone. */
  async chooseStatements(files: string[] = SAMPLES) {
    const chooser = this.page.waitForEvent('filechooser');
    await this.exparsed.getByRole('button',{name:/^Add statements/}).click();
    await (await chooser).setFiles(files);
    await this.expectParsed(files.length);
  }

  private async expectParsed(count: number) {
    await expect(this.exparsed.getByText(/reconciled · \d+ rows?/)).toHaveCount(count, { timeout: 30_000 });
    await expect(this.sendButton).toBeEnabled();
  }

  async send() {
    await this.sendButton.click();
    await expect(this.inbox).toBeVisible();
  }

  /** Fills the preview, confirms and imports. */
  async importAll({ accounts = {}, newReview }: { accounts?: Record<string, string>; newReview?: string } = {}) {
    for (const [file, label] of Object.entries(accounts))
      await this.inbox.getByRole('textbox', { name: `Account label for ${file}` }).fill(label);
    if (newReview !== undefined) {
      await this.inbox.getByRole('checkbox', { name: 'Start a new review for these statements' }).check();
      await this.inbox.getByRole('textbox', { name: 'New review name' }).fill(newReview);
    }
    await this.inbox.getByRole('checkbox', { name: /I checked the files/ }).check();
    await this.addButton.click();
    await expect(this.inbox).toBeHidden();
  }

  /** Parse, send and import the sample statements in one go. */
  async importSamples(options?: Parameters<Workbench['importAll']>[0]) {
    await this.loadStatements();
    await this.send();
    await this.importAll(options);
  }

  stat(label: string) {
    return this.desk.locator('.stat').filter({ hasText: label }).locator('.value');
  }

  async openView(name: string | RegExp) {
    await this.desk.getByRole('navigation', { name: 'Review views' }).getByRole('button', { name }).click();
  }

  /** Clicks a desk control that starts a download and returns the download. */
  async download(control: Locator) {
    const download = this.page.waitForEvent('download');
    await control.click();
    return download;
  }

  sourceCount() {
    return this.desk.getByRole('navigation', { name: 'Review views' }).getByRole('button', { name: /^Source library/ }).locator('.count');
  }
}
