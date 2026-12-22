// exparsed opened from mac_ocr_server.py uses that server for Mac OCR, whatever its port; a page from any other
// server (or disk) keeps the default 8091, and an address saved in Settings beats both.
// Starts the real server on a free port. macOS only: the server compiles the Swift helper on first run.
// Every OCR request is answered by Playwright routing, so the helper reads nothing.
// Usage: node tests/browser/mac-own-server.js. Exit 1 on failure.
const { chromium } = require("playwright"), { spawn } = require("child_process"), http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", ".."), PAGE = path.join(ROOT, "exparsed.html");
const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s.address().port)));
async function freePort() { const s = http.createServer(), port = await listen(s); await new Promise((ok) => s.close(ok)); return port; }
async function addressUsed(browser, url, saved) {
  const p = await browser.newPage(), asked = [];
  try {
    await p.route(/^http:\/\/127\.0\.0\.1:\d+\/health$/, (r) => { asked.push(new URL(r.request().url()).origin);
      r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"status":"healthy","engine":"mac-vision","pdf":true}' }); });
    if (saved) await p.addInitScript((m) => localStorage.setItem("mdx.macUrl", m), saved);
    await p.goto(url);
    await p.locator("#settingsBtn").click();   // opening Settings checks the Mac OCR server
    await p.waitForTimeout(1500);
    return { field: await p.locator("#macUrl").inputValue(), asked: [...new Set(asked)] };
  } finally { await p.close(); }
}
(async () => {
  const port = await freePort(), own = "http://127.0.0.1:" + port, dflt = "http://127.0.0.1:8091", saved = "http://127.0.0.1:9";
  const server = spawn("python3", [path.join(ROOT, "mac_ocr_server.py"), "--port", String(port)], { stdio: "ignore" });
  const plain = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(fs.readFileSync(PAGE)); });
  let browser, ok = false;
  try {
    const plainPort = await listen(plain);
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { up = await fetch(own + "/health").then((r) => r.ok, () => false); if (!up) await new Promise((r) => setTimeout(r, 1000)); }
    if (!up) throw new Error("mac_ocr_server.py did not start");
    browser = await chromium.launch();
    const cases = [["own server", own + "/exparsed.html", null, own], ["own server as localhost", `http://localhost:${port}/exparsed.html`, null, own],
      ["other server", `http://127.0.0.1:${plainPort}/exparsed.html`, null, dflt], ["saved address", own + "/exparsed.html", saved, saved]];
    ok = true;
    for (const [name, url, save, want] of cases) {
      const got = await addressUsed(browser, url, save), pass = got.field === want && got.asked.length === 1 && got.asked[0] === want;
      console.log(pass ? "ok  " : "FAIL", name, JSON.stringify(got), "want", want);
      ok = ok && pass;
    }
  } finally { if (browser) await browser.close(); plain.close(); server.kill(); }
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
