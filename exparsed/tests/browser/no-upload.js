// Data boundary: dropping statements must send nothing off the machine. "Nothing is uploaded except model
// calls" (HANDOFF), and model calls need a key and a click. Drops every file in tests/samples with default
// settings and records every request and websocket. Fails on any request that is not a GET, or that goes to
// a host other than the page's own server and the script/font CDNs the page loads its libraries from.
// Usage: node tests/browser/no-upload.js <page URL>. Exit 1 on failure.
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const CDNS = ["cdnjs.cloudflare.com", "cdn.sheetjs.com", "unpkg.com", "cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"];
const dir = path.join(__dirname, "..", "samples");
const files = fs.readdirSync(dir).filter((f) => !/\.(py|js)$/.test(f)).map((f) => path.join(dir, f));

(async () => {
  const page = new URL(process.argv[2]), bad = [];
  const b = await chromium.launch(), p = await b.newPage();
  try {
    p.on("request", (r) => {
      const u = new URL(r.url());
      if (u.protocol === "data:" || u.protocol === "blob:") return;
      const local = u.host === page.host;
      if (r.method() !== "GET" || !(local || CDNS.includes(u.hostname))) bad.push(`${r.method()} ${u.origin}${u.pathname}`);
    });
    p.on("websocket", (w) => bad.push("websocket " + w.url()));
    await p.goto(page.href);
    await p.locator("input[type=file]").first().setInputFiles(files);
    await p.waitForFunction(() => /reconciled/.test(document.body.innerText), null, { timeout: 60000 });
    await p.waitForTimeout(3000);   // reads still finishing, and anything they schedule, land here
  } finally { await b.close(); }
  console.log(`no-upload: ${files.length} sample files dropped, ${bad.length} requests off the boundary`);
  bad.forEach((x) => console.log("FAIL " + x));
  process.exit(bad.length ? 1 : 0);
})();
