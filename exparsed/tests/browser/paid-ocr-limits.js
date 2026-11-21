// Regression for the 2026-11-09 security review, finding 5: nothing capped how many files one batch sent to a
// paid OCR provider. With OpenRouter selected and a fake key, drops 27 synthetic images and a 101-page scanned
// PDF; the paid endpoint is answered locally and counted. Expects the default limits (25 files per batch,
// 100 pages per file): 25 requests, 3 files held, and a held file sent after its Retry OCR click.
// Usage: node tests/browser/paid-ocr-limits.js <page URL>. Exit 1 on failure. Nothing leaves the machine.
const { chromium } = require("playwright"), zlib = require("zlib");
function png() { // 1x1 grey PNG, built here so the test needs no binary fixtures
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.from([0, 128]))), chunk("IEND", Buffer.alloc(0))]);
}
function scannedPdf(pages) { // image-only pages, no text layer
  const objs = [], img = zlib.deflateSync(Buffer.from([128]));
  const add = (s) => objs.push(s);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(`<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`);
  add(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.length} >>\nstream\n`), img, Buffer.from("\nendstream")]));
  for (let i = 0; i < pages; i++) {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    const cs = "q 612 0 0 792 0 0 cm /Im Do Q"; add(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
  }
  const parts = [Buffer.from("%PDF-1.4\n")], offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.concat(parts).length); parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o), Buffer.from("\nendobj\n")); });
  const x = Buffer.concat(parts).length;
  parts.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`));
  return Buffer.concat(parts);
}
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  let calls = 0;
  try {
    await p.route("https://openrouter.ai/api/v1/chat/completions", (r) => { calls++; r.fulfill({ status: 200, contentType: "text/event-stream",
      headers: { "access-control-allow-origin": "*" },
      body: 'data: {"choices":[{"delta":{"content":"SYNTHETIC TRANSCRIPT"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' }); });
    await p.route("https://openrouter.ai/api/v1/models**", (r) => r.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" }, body: '{"data":[{"id":"test/ocr-model"}]}' }));
    await p.addInitScript(() => { localStorage.setItem("mdx.ocrProvider", "openrouter"); localStorage.setItem("mdx.ocr", "1"); localStorage.setItem("mdx.orModel", "test/ocr-model"); });
    await p.goto(process.argv[2]);
    await p.click("#settingsBtn");   // the key field is in the settings panel, which is inert while closed
    await p.fill("#orApiKey", "sk-or-SYNTHETIC-TEST");
    await p.keyboard.press("Escape");
    // Auto-OCR only runs once OpenRouter is ready: the page fills #orModel from the models list 600 ms after
    // the key is typed. Dropping files before that skipped auto-OCR (0 requests) on a slow CI runner.
    await p.waitForFunction(() => document.getElementById("orModel").value === "test/ocr-model", null, { timeout: 30000 });
    const files = Array.from({ length: 27 }, (_, i) => ({ name: `scan-${String(i + 1).padStart(2, "0")}.png`, mimeType: "image/png", buffer: png() }));
    files.push({ name: "merged-year.pdf", mimeType: "application/pdf", buffer: scannedPdf(101) });
    await p.locator("input[type=file]").first().setInputFiles(files);
    // Wait for the outcome itself (every file sent or held), not a fixed delay: a slow CI runner had not
    // finished reading the 28 files when a 3 s wait ran out.
    const heldCount = () => p.evaluate(() => (document.body.innerText.match(/held by paid OCR limit/g) || []).length);
    for (const t0 = Date.now(); Date.now() - t0 < 90000; await p.waitForTimeout(500))
      if (calls + (await heldCount()) >= files.length) break;
    await p.waitForTimeout(1000); // a request beyond the limit would show up here
    const sentBeforeRetry = calls;
    const held = await p.evaluate(() => (document.body.innerText.match(/held by paid OCR limit/g) || []).length);
    const pageHeld = await p.evaluate(() => /merged-year\.pdf[\s\S]{0,400}?101 pages/.test(document.body.innerText));
    const retry = p.getByRole("button", { name: "Retry OCR" }).first();
    if (await retry.count()) { await retry.click(); await p.waitForTimeout(3000); }
    console.log(`paid requests before any click: ${sentBeforeRetry}; held files shown: ${held}; 101-page file held: ${pageHeld}; requests after one Retry click: ${calls}`);
    process.exit(sentBeforeRetry === 25 && held === 3 && pageHeld && calls === 26 ? 0 : 1);
  } finally { await b.close(); }
})();
