// Regression for the 2026-11-09 security review, finding 3: the page loaded SheetJS 0.18.5, which has
// published advisories for reading crafted files (GHSA-4r6h-8v6p-xvw6, fixed 0.19.3; GHSA-5pgg-2g8v-p4x9,
// fixed 0.20.2). Reads the synthetic sample workbook and checks the library the page actually loaded.
// Usage: node tests/browser/sheetjs-version.js <page URL>. Exit 1 if older than 0.20.2 or the read fails.
const { chromium } = require("playwright"), path = require("path");
const atLeast = (v, min) => { const a = v.split(".").map(Number), b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return true; };
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  try {
    await p.goto(process.argv[2]);
    await p.locator("input[type=file]").first().setInputFiles(path.join(__dirname, "../samples/chase-export.xlsx"));
    await p.waitForFunction(() => window.XLSX && window.XLSX.version, null, { timeout: 30000 });
    await p.waitForTimeout(1500);
    const v = await p.evaluate(() => window.XLSX.version);
    const rows = await p.evaluate(() => /\d+ sheet/.test(document.body.innerText));
    console.log(`SheetJS loaded by the page: ${v}; workbook read: ${rows}`);
    process.exit(atLeast(v, "0.20.2") && rows ? 0 : 1);
  } finally { await b.close(); }
})();
