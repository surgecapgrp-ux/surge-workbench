// Regression for the 2026-11-09 security review, finding 1: an imported export's filename was inserted
// as HTML (re-imported-from label), so a crafted name ran script that could read the API key fields.
// Usage: node tests/browser/filename-injection.js <page URL>. Exit 1 if the injected script runs
// or the import itself stops working. Synthetic data and a synthetic key only.
const { chromium } = require("playwright");
(async () => {
  const url = process.argv[2];
  const b = await chromium.launch(), p = await b.newPage();
  try {
    await p.goto(url);
    await p.evaluate(() => { document.getElementById("apiKey").value = "sk-ant-SYNTHETIC-TEST"; });
    const name = 'stmt<img src=x onerror="window.__pwn=document.getElementById(`apiKey`).value">.json';
    const body = JSON.stringify({ name: "a.csv", markdown: "Date,Amount\n01/02/2026,10.00", ledger: {} });
    await p.locator("input[type=file]").first().setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(body) });
    await p.waitForTimeout(2000);
    const items = p.locator("li .fname-text"), n = await items.count();
    for (let i = 0; i < n; i++) { await items.nth(i).click(); await p.waitForTimeout(200); }
    const ran = await p.evaluate(() => window.__pwn !== undefined);
    const label = await p.evaluate(() => document.body.innerText.includes("re-imported from stmt<img"));
    console.log(`imported files: ${n}; injected script ran: ${ran}; label shown as text: ${label}`);
    process.exit(n >= 1 && !ran && label ? 0 : 1);
  } finally { await b.close(); }
})();
