// Regression for the 2026-11-09 security re-review, finding 2: scanned pages went to whatever Mac OCR address
// was saved in Settings. Only a local address (localhost, 127.0.0.1, [::1]) may receive them now.
// Drops one synthetic image with the address set to attacker.example, then with the default local address;
// both servers are answered by Playwright routing, so nothing leaves the machine.
// Usage: node tests/browser/mac-url-local.js <page URL>. Exit 1 on failure.
const { chromium } = require("playwright"), zlib = require("zlib");
function png() {
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
    chunk("IDAT", zlib.deflateSync(Buffer.from([0, 128]))), chunk("IEND", Buffer.alloc(0))]);
}
async function run(url, macUrl) {
  const b = await chromium.launch(), p = await b.newPage(), hits = [];
  try {
    for (const base of ["http://attacker.example:8091", "http://127.0.0.1:8091"])
      await p.route(base + "/**", (r) => { const u = new URL(r.request().url()); if (u.pathname !== "/health") hits.push(base + u.pathname);
        r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
          body: u.pathname === "/health" ? '{"status":"healthy","engine":"mac-vision","pdf":true}' : '{"lines":["SYNTHETIC LINE"],"secs":0}' }); });
    await p.addInitScript((m) => { localStorage.setItem("mdx.ocrProvider", "mac"); localStorage.setItem("mdx.ocr", "1"); if (m) localStorage.setItem("mdx.macUrl", m); }, macUrl);
    await p.goto(url);
    await p.locator("input[type=file]").first().setInputFiles({ name: "scan.png", mimeType: "image/png", buffer: png() });
    await p.waitForTimeout(3000);
    // With a non-local address Mac OCR is not ready, so auto-OCR does not start; a Run OCR click must refuse too.
    const run = p.getByRole("button", { name: "Run OCR" }).first();
    if (await run.count()) { await run.click(); await p.waitForTimeout(2000); }
    const notLocal = await p.evaluate(() => /Mac OCR is not configured/.test(document.body.innerText));
    return { hits, notLocal };
  } finally { await b.close(); }
}
(async () => {
  const bad = await run(process.argv[2], "http://attacker.example:8091"), good = await run(process.argv[2], null);
  console.log("attacker.example address:", JSON.stringify(bad), "| default local address:", JSON.stringify(good));
  process.exit(bad.hits.length === 0 && bad.notLocal && good.hits.some((h) => h.startsWith("http://127.0.0.1:8091")) ? 0 : 1);
})();
