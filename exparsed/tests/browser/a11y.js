// Accessibility regressions from an axe-core scan (WCAG 2.2 AA), 2026-11-19:
//  1. Text colours reach 4.5:1. Checks each text colour token against the page backgrounds, in the light and
//     dark themes, and the status pills (.ana, .flag) against their 11% tint of their own colour.
//  2. The closed settings panel takes no keyboard focus: it is inert, Tab never lands inside it, opening it
//     moves focus to Close, and Escape closes it and returns focus to Settings.
//  3. The drop zone is named by its own visible text (no separate label), so voice control users can say what they see.
// Usage: node tests/browser/a11y.js <page URL>. Exit 1 on failure. Nothing leaves the machine.
const { chromium } = require("playwright");
const TEXT = ["--fg", "--muted", "--subtle-fg", "--pos", "--neg", "--warn"];
const BACKS = ["--bg", "--elev", "--paper", "--hover"];
const PILLS = ["--pos", "--neg", "--warn"];   // .fmeta .ana/.flag: currentColor at 11% over the card
const fails = [];
const expect = (name, ok, got) => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "   got " + JSON.stringify(got))); if (!ok) fails.push(name); };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tint = (fg, bg, p) => fg.map((v, i) => Math.round(v * p + bg[i] * (1 - p)));

async function contrast(p, theme) {
  await p.emulateMedia({ colorScheme: theme });
  const tokens = await p.evaluate((names) => { const s = getComputedStyle(document.documentElement); return Object.fromEntries(names.map((n) => [n, s.getPropertyValue(n).trim()])); }, [...TEXT, ...BACKS]);
  const low = [];
  for (const t of TEXT) for (const b of BACKS) { const r = ratio(rgb(tokens[t]), rgb(tokens[b])); if (r < 4.5) low.push(`${t} on ${b} ${r.toFixed(2)}`); }
  for (const t of PILLS) for (const b of BACKS) {
    const fg = rgb(tokens[t]), r = ratio(fg, tint(fg, rgb(tokens[b]), 0.11));
    if (r < 4.5) low.push(`${t} pill on ${b} ${r.toFixed(2)}`);
  }
  expect(`${theme} theme: text colours reach 4.5:1`, low.length === 0, low);
}

(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  try {
    await p.goto(process.argv[2]);
    await contrast(p, "light");
    await contrast(p, "dark");
    await p.emulateMedia({ colorScheme: "light" });

    const override = await p.locator("#drop").evaluate((e) => e.getAttribute("aria-label") || e.getAttribute("aria-labelledby"));
    const drop = p.getByRole("button", { name: /^Drop statements or click to browse PDF/ });
    expect("drop zone is named by its visible text", !override && (await drop.count()) === 1, override);

    const panel = p.locator("#settingsPanel");
    expect("closed settings panel is inert", await panel.evaluate((e) => e.inert), false);
    const landed = [];
    await p.locator("body").focus();
    for (let i = 0; i < 60; i++) {
      await p.keyboard.press("Tab");
      const inside = await p.evaluate(() => { const a = document.activeElement; return a && a.closest("#settingsPanel") ? a.id || a.tagName : null; });
      if (inside) landed.push(inside);
    }
    expect("Tab never lands in the closed settings panel", landed.length === 0, landed.slice(0, 5));

    await p.locator("#settingsBtn").click();
    const focused = await p.evaluate(() => document.activeElement.id || document.activeElement.tagName);
    expect("opening settings moves focus to Close", focused === "settingsClose", focused);
    expect("open settings panel is not inert", !(await panel.evaluate((e) => e.inert)), true);
    await p.keyboard.press("Escape");
    expect("Escape closes settings and returns focus to Settings", (await p.evaluate(() => document.activeElement.id)) === "settingsBtn" && (await panel.evaluate((e) => e.inert)), await p.evaluate(() => document.activeElement.id || document.activeElement.tagName));
  } finally { await b.close(); }
  console.log(`a11y: ${fails.length} failing`);
  process.exit(fails.length ? 1 : 0);
})();
