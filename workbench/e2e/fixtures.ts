import { test as base, expect } from '@playwright/test';
import { Workbench } from './workbench';

type Fixtures = {
  /** The workbench, opened on the exparsed tab with both tools loaded. */
  workbench: Workbench;
  /** Console errors a test causes on purpose (a refused download, a blocked request). */
  expectedErrors: RegExp[];
  /** Fails the test on any other console error or uncaught exception, in the shell or either frame. */
  failOnPageErrors: void;
};

export const test = base.extend<Fixtures>({
  expectedErrors: [[], { option: true }],
  failOnPageErrors: [
    async ({ page, expectedErrors }, use) => {
      const errors: string[] = [];
      page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
      page.on('pageerror', err => errors.push(`uncaught: ${err.message}`));
      await use();
      const unexpected = errors.filter(e => !expectedErrors.some(re => re.test(e)));
      expect(unexpected, 'no console errors or uncaught exceptions').toEqual([]);
    },
    { auto: true },
  ],
  workbench: async ({ page }, use) => {
    const workbench = new Workbench(page);
    await workbench.open();
    await use(workbench);
  },
});

export { expect };
