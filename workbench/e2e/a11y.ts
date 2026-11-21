import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

// WCAG 2.0–2.2, levels A and AA: the rules axe can check automatically.
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/**
 * Runs axe on the whole workbench, frames included, and returns one readable line per failing
 * element (empty when clean). Only what is rendered is checked: the hidden tab's frame is
 * skipped, so switch tabs before scanning a tool.
 */
export async function scanA11y(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return violations.flatMap(v => v.nodes.map(node =>
    `${v.id} (${v.impact}) ${v.help} — ${node.target.map(String).join(' >>> ')} — ${node.html.slice(0, 160)}`));
}
