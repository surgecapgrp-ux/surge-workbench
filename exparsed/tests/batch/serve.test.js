// run.js servePage: the page server --ocr runs use, checked without a browser. Synthetic page only.
// PR #19: an idle keep-alive socket left by Chromium held served.server.close(), and so the process, open.
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { servePage } = require("./run.js");
let fails = 0;
const t = (name, ok, info) => { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + "serve: " + name + (ok ? "" : "   " + info)); };
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "serve-")), "exparsed.html");
fs.writeFileSync(file, "<!doctype html><title>t</title>");

// one raw request; resolves with the status line, headers and body once the server ends the reply
function get(port, p, headers = "Connection: keep-alive\r\n") {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1"); let buf = "";
    s.on("data", (d) => { buf += d; });
    s.on("end", () => resolve(buf));
    s.on("error", reject);
    s.write(`GET ${p} HTTP/1.1\r\nHost: 127.0.0.1\r\n${headers}\r\n`);
  });
}

(async () => {
  const served = await servePage(file);
  const port = served.server.address().port;
  t("url is loopback /exparsed.html", served.url === `http://127.0.0.1:${port}/exparsed.html`, served.url);

  const ok = await get(port, "/exparsed.html?x=1");
  t("200 for /exparsed.html", /^HTTP\/1\.1 200 /.test(ok), ok.split("\r\n")[0]);
  t("200 says Connection: close", /\r\nconnection: close\r\n/i.test(ok), ok);
  t("200 serves the page", ok.includes("\r\n\r\n") && ok.split("\r\n\r\n").slice(1).join("").includes("<!doctype html><title>t</title>"), ok);
  const nf = await get(port, "/other.html");
  t("404 for any other path", /^HTTP\/1\.1 404 /.test(nf), nf.split("\r\n")[0]);
  t("404 says Connection: close", /\r\nconnection: close\r\n/i.test(nf), nf);

  // a keep-alive socket left mid-request (headers not finished): close() must not wait for it
  const idle = net.connect(port, "127.0.0.1");
  await new Promise((r) => idle.once("connect", r));
  idle.write("GET /exparsed.html HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n");
  const ended = new Promise((r) => { idle.on("close", r); idle.on("error", () => {}); });
  await new Promise((r) => setTimeout(r, 50));
  const t0 = Date.now();
  const res = await Promise.race([served.close().then(() => "closed"), new Promise((r) => setTimeout(() => r("timeout"), 1000))]);
  const ms = Date.now() - t0;
  t("close() resolves within 1s with a keep-alive socket open", res === "closed" && ms < 1000, `${res} after ${ms} ms`);
  t("the open socket is dropped", await Promise.race([ended.then(() => true), new Promise((r) => setTimeout(() => r(false), 1000))]), "socket still open");
  t("no longer listening", !served.server.listening, "still listening");
  idle.destroy();
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : "serve: all pass");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
