// Regression for the 2026-11-09 review, findings 1 and 2: New Batch must end everything from the cleared batch.
//  2. Files still being read when New Batch is clicked must never reach OCR. With auto-OCR on and OpenRouter
//     selected (fake key), drops 6 synthetic images and clicks New Batch at once; expects 0 OCR requests.
//  1. The previous merchant's report, audit and chat must not survive. Asks a chat question about one batch,
//     clicks New Batch, loads another, asks again with the same model; the second request must not carry the
//     first question or the old report, and the report download must be off.
// The page's closure is reached through one hook (window.__uwState) added to the served copy only.
// Usage: node tests/browser/new-batch-isolation.js <page URL>. Exit 1 on failure. Nothing leaves the machine.
const { chromium } = require("playwright"), zlib = require("zlib"), fs = require("fs"), path = require("path");
function png() { // 1x1 grey PNG, as in paid-ocr-limits.js
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.from([0, 128]))), chunk("IEND", Buffer.alloc(0))]);
}
const CLOSE = "\n  })();\n  </script>";
const HOOK = "\n    window.__uwState=function(){ return uw; };" + CLOSE;
const csv = fs.readFileSync(path.join(__dirname, "..", "samples", "chase-export.csv"));
const fails = [];
const expect = (name, ok, got) => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "   got " + JSON.stringify(got))); if (!ok) fails.push(name); };

(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  let ocrCalls = 0;
  const chatBodies = [];
  try {
    await p.route(process.argv[2], async (r) => {
      const res = await r.fetch(), html = await res.text(), at = html.lastIndexOf(CLOSE);
      if (at < 0) throw new Error("closing of the main script not found; update HOOK placement");
      r.fulfill({ response: res, body: html.slice(0, at) + HOOK + html.slice(at + CLOSE.length) });
    });
    await p.route("https://openrouter.ai/api/v1/chat/completions", (r) => {
      const body = r.request().postData() || "";
      if (/image_url|data:image|application\/pdf/.test(body)) { ocrCalls++;
        return r.fulfill({ status: 200, contentType: "text/event-stream", headers: { "access-control-allow-origin": "*" },
          body: 'data: {"choices":[{"delta":{"content":"SYNTHETIC TRANSCRIPT"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' }); }
      chatBodies.push(body);
      r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ choices: [{ message: { role: "assistant", content: "SYNTHETIC ANSWER" }, finish_reason: "stop" }] }) });
    });
    await p.route("https://openrouter.ai/api/v1/models**", (r) => r.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" }, body: '{"data":[{"id":"test/model"}]}' }));
    await p.addInitScript(() => { localStorage.setItem("mdx.ocrProvider", "openrouter"); localStorage.setItem("mdx.ocr", "1");
      localStorage.setItem("mdx.orModel", "test/model"); localStorage.setItem("mdx.aiProvider", "openrouter");
      // Slow every file read by 300 ms, so New Batch reliably lands while the batch is still being read.
      const ab = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () { return new Promise((ok) => setTimeout(ok, 300)).then(() => ab.call(this)); };
      const cib = window.createImageBitmap;   // images are read through createImageBitmap
      window.createImageBitmap = function (...a) { return new Promise((ok) => setTimeout(ok, 300)).then(() => cib.apply(window, a)); }; });
    await p.goto(process.argv[2]);
    await p.click("#settingsBtn");   // the key field is in the settings panel, which is inert while closed
    await p.fill("#orApiKey", "sk-or-SYNTHETIC-TEST");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => document.getElementById("orModel").value === "test/model", null, { timeout: 30000 });
    const input = p.locator("input[type=file]").first();

    // Finding 2: clear while the reads are in flight
    await input.setInputFiles(Array.from({ length: 6 }, (_, i) => ({ name: `scan-${i + 1}.png`, mimeType: "image/png", buffer: png() })));
    p.once("dialog", dialog => dialog.accept());
    await p.click("#clear");
    await p.waitForTimeout(5000);   // reads and any OCR the old batch scheduled would land here
    expect("no OCR request for files cleared while being read", ocrCalls === 0, ocrCalls);
    expect("the cleared files do not come back", !/scan-\d\.png/.test(await p.locator("#files").innerText()), await p.locator("#files").innerText());

    // Finding 1: chat and report from merchant A must not reach merchant B
    await input.setInputFiles([{ name: "merchant-a.csv", mimeType: "text/csv", buffer: csv }]);
    await p.waitForFunction(() => !document.getElementById("uwBtn").disabled, null, { timeout: 30000 });
    await p.click("#uwBtn");
    await p.fill("#uwInput", "QUESTION-ABOUT-MERCHANT-A");
    await p.click("#uwSend");
    await p.waitForFunction(() => /SYNTHETIC ANSWER/.test(document.getElementById("uwLog").innerText), null, { timeout: 15000 });
    // stand in for a finished engine run (Pyodide is not loaded in this check)
    await p.evaluate(() => { const uw = window.__uwState(); uw.result = { ok: true, report: "REPORT-FOR-MERCHANT-A", audit: { a: 1 } };
      document.getElementById("uwReport").textContent = "REPORT-FOR-MERCHANT-A"; document.getElementById("uwDlReport").disabled = false; });
    p.once("dialog", dialog => dialog.accept());
    await p.click("#clear");
    await input.setInputFiles([{ name: "merchant-b.csv", mimeType: "text/csv", buffer: csv }]);
    await p.waitForFunction(() => !document.getElementById("uwBtn").disabled, null, { timeout: 30000 });
    if (await p.locator("#uwPanel").isHidden()) await p.click("#uwBtn");
    await p.fill("#uwInput", "QUESTION-ABOUT-MERCHANT-B");
    await p.click("#uwSend");
    await p.waitForFunction((n) => document.querySelectorAll("#uwLog .uwmsg.bot").length >= 1 && n, chatBodies.length, { timeout: 15000 });
    await p.waitForTimeout(500);
    const last = chatBodies[chatBodies.length - 1] || "";
    expect("second chat request was sent", chatBodies.length === 2, chatBodies.length);
    expect("it does not carry merchant A's question", !/MERCHANT-A/.test(last) && /QUESTION-ABOUT-MERCHANT-B/.test(last), last.slice(0, 300));
    expect("it does not carry merchant A's file name", !/merchant-a\.csv/.test(last), last.match(/merchant-a\.csv/));
    const st = await p.evaluate(() => { const uw = window.__uwState(); return { result: uw.result, dl: document.getElementById("uwDlReport").disabled,
      report: document.getElementById("uwReport").textContent, log: document.getElementById("uwLog").innerText }; });
    expect("report, audit and download are cleared", st.result === null && st.dl === true && st.report === "", st);
    expect("chat log shows only merchant B", !/MERCHANT-A/.test(st.log), st.log);
  } finally { await b.close(); }
  console.log(fails.length ? `${fails.length} failed` : "new-batch isolation: all pass");
  process.exit(fails.length ? 1 : 0);
})();
