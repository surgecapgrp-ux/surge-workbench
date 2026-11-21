// Regression for the 2026-11-09 security review, finding 4: CDN scripts loaded with no Subresource
// Integrity, so a tampered CDN copy would run with access to the API key fields. Serves a tampered
// pdf.js and SheetJS through Playwright routing and checks the page refuses both; then checks the
// genuine files still load. Usage: node tests/browser/cdn-integrity.js <page URL>. Exit 1 on failure.
const { chromium } = require("playwright"), path = require("path");
const XLSX_SAMPLE = path.join(__dirname, "../samples/chase-export.xlsx");
async function run(url, libs) {
  const b = await chromium.launch(), p = await b.newPage();
  try {
    for (const lib of libs)
      await p.route(lib, (r) => r.fulfill({ status: 200, contentType: "application/javascript",
        headers: { "access-control-allow-origin": "*" }, body: "window.__tampered=(window.__tampered||0)+1;" }));
    await p.goto(url);
    await p.locator("input[type=file]").first().setInputFiles([XLSX_SAMPLE,path.join(__dirname,"../samples/chase-style.pdf")]);
    await p.waitForTimeout(4000);
    return await p.evaluate(() => ({ tamperedRan: window.__tampered || 0,
      pdfjs: typeof pdfjsLib !== "undefined", xlsx: !!(window.XLSX && window.XLSX.version) }));
  } finally { await b.close(); }
}
(async () => {
  const u = process.argv[2];
  const pdf = await run(u, ["**/pdf.min.js"]), xlsx = await run(u, ["**/xlsx.full.min.js"]), good = await run(u, []);
  console.log("tampered pdf.js:", JSON.stringify(pdf), "| tampered SheetJS:", JSON.stringify(xlsx), "| genuine:", JSON.stringify(good));
  // with SheetJS tampered, pdf.js must still load (so the page did request SheetJS) and the fake must not run
  process.exit(pdf.tamperedRan === 0 && !pdf.pdfjs && pdf.xlsx && xlsx.tamperedRan === 0 && xlsx.pdfjs && !xlsx.xlsx && good.pdfjs && good.xlsx ? 0 : 1);
})();
