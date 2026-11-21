async (page) => {
  // Run with Playwright's browser_run_code tool against the local Site.
  const context = await page.context().browser().newContext({ viewport: { width: 1280, height: 900 } });
  const qa = await context.newPage();
  const errors = [];
  qa.on('pageerror', error => errors.push(error.message));
  const check = (condition, message) => { if (!condition) throw Error(message); };
  try {
    await qa.goto(new URL(page.url()).origin);
    await qa.getByRole('button', { name: 'Open sample review', exact: true }).click();
    await qa.waitForFunction(() => document.querySelector('#review-switch option:checked')?.textContent.includes('synthetic'));
    await qa.locator('[data-filter="direction"]').focus();
    await qa.locator('[data-filter="direction"]').selectOption('credit');
    check(await qa.evaluate(() => document.activeElement.dataset.filter === 'direction'), 'Filter focus was lost.');
    const search = qa.getByRole('searchbox', { name: 'Search a funder or entity' });
    await search.fill('Northstar');
    check(await qa.evaluate(() => document.activeElement.id === 'search'), 'Search focus was lost.');
    await qa.locator('#search-status').filter({ hasText: 'matching transactions' }).waitFor({ state: 'attached' });
    await qa.getByRole('button', { name: 'Add source', exact: true }).click();
    check(await qa.evaluate(() => document.activeElement.id === 'source-file'), 'Import initial focus is wrong.');
    await qa.getByLabel('Paste ledger or statement text').fill('date,description,amount\n2026-01-01,Sample,10.00');
    await qa.getByRole('button', { name: 'Map columns', exact: true }).click();
    check(await qa.evaluate(() => document.activeElement.dataset.map === 'date'), 'Import step focus was lost.');
    await qa.keyboard.press('Escape');
    await qa.waitForFunction(() => document.querySelector('#modal').childElementCount === 0);
    check(await qa.evaluate(() => document.activeElement.dataset.action === 'import'), 'Native dialog did not restore focus.');
    await qa.getByRole('button', { name: 'New review', exact: true }).click();
    await qa.getByRole('button', { name: 'Save', exact: true }).click();
    check(await qa.evaluate(() => document.activeElement.id === 'modal-error'), 'Validation error has no focus.');
    await qa.keyboard.press('Escape');
    await qa.locator('nav [data-view="sources"]').click();
    check(await qa.evaluate(() => document.activeElement.id === 'page-title'), 'View navigation has no heading focus.');
    await qa.getByRole('button', { name: 'Delete this review', exact: true }).click();
    check(await qa.evaluate(() => document.activeElement.textContent === 'Keep review'), 'Destructive confirmation does not focus the safe action.');
    await qa.keyboard.press('Escape');
    await qa.locator('nav [data-view="ledger"]').click();
    const sizes = [];
    for (const width of [320, 390, 768, 1440]) {
      await qa.setViewportSize({ width, height: 900 });
      const size = await qa.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
      check(size.content <= size.width, `Viewport overflow at ${width}px.`);
      sizes.push(size);
    }
    check(errors.length === 0, errors.join('\n'));
    return { result: 'PASS', checks: ['filter focus', 'search focus and status', 'dialog initial and step focus', 'Escape cleanup and native focus return', 'error focus', 'view heading focus', 'safe destructive action', 'responsive layout', 'no page errors'], sizes };
  } finally {
    await context.close();
  }
}
