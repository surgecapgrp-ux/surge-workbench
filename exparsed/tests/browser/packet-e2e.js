// Standalone ship gate (Slice 2E): a synthetic deal packet end to end in headless Chromium.
//  1. Packet panel: cross-document checks render, ownership shows "%", a citation opens its file in #output.
//  2. Underwrite: the Pyodide engine runs, and the stated revenue check switches to the engine's true revenue.
//  3. Review queue: a document question takes a reviewer answer with a reason; judgments.json records both.
//  4. Exports: deal-packet.json (deal-packet-v1) and underwriting-report.html (tables, checks, no script); with Redact on,
//     the synthetic email in the statements reaches neither the engine's ledger input nor the report.
//  5. New Batch closes the Packet panel (after a second file named like the first makes Full pack refuse, naming no file).
//  0/4. Full pack parity: the page's full-pack.json equals Node's parseFullPack on the same files (Redact on and off before
//     underwriting; with the engine's true revenue after), and matches facts computed by hand from the synthetic deal.
//  6. Served from a remote HTTPS host: OCR defaults to Claude, the App block is hidden, and nothing goes to localhost.
// Every file is synthetic (three monthly statements, an application, a voided check, an ID, an MCA contract, an AR aging), written to a temp dir and removed at the end. PYODIDE_DIR (optional) serves
// Pyodide's runtime files from a local copy instead of the pinned CDN; the page still checks their hashes.
// Usage: node tests/browser/packet-e2e.js <page URL>. Exit 1 on failure.
const { chromium } = require("playwright"), fs = require("fs"), os = require("os"), path = require("path");
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/";

const { deal } = require("../synthetic-docs.js");

const fails = [];
const expect = (name, ok, got) => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "   got " + JSON.stringify(got))); if (!ok) fails.push(name); };
const local = (u) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/)/.test(u);
// Zero only the four export timestamps, each required and ISO-8601: dates, periods, asOf and ID expiry stay as they are.
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
const norm = (o) => { o = JSON.parse(JSON.stringify(o)); const z = (x, k) => { if (!x || typeof x[k] !== "string" || !ISO.test(x[k])) throw new Error("missing or not ISO-8601: " + k); x[k] = 0; };
  if (o.schema === "exparsed-full-pack-v1") { z(o, "generatedAt"); z(o.ledger, "exportedAt"); z(o.dealPacket, "exportedAt"); if (o.converted !== null) z(o.converted, "exportedAt"); }
  else z(o, "exportedAt");
  return o; };
// The first place two JSON values differ, as path, types and lengths only (never a value: no amounts or names in the log).
const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v), len = (v) => (v != null && typeof v === "object" ? Object.keys(v).length : typeof v === "string" ? v.length : null);
function diffShape(a, b, at = "$") {
  if (kind(a) !== kind(b) || (typeof a !== "object" && a !== b) || (a && typeof a === "object" && len(a) !== len(b))) return { path: at, expectedType: kind(a), actualType: kind(b), expectedLen: len(a), actualLen: len(b) };
  if (a && typeof a === "object") for (const k of Object.keys(a)) { const d = diffShape(a[k], b[k], at + "." + k); if (d) return d; }
  return null;
}
const same = (name, expected, actual) => { const d = diffShape(norm(expected), norm(actual)); expect(name, !d, d); };

(async () => {
  const url = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), "packet-e2e-"));
  const { parseFullPack } = await import("../../cli/parse-ledger.mjs");
  const b = await chromium.launch();
  try {
    const files = [];
    for (const [name, body] of deal()) { fs.writeFileSync(path.join(dir, name), body); files.push(path.join(dir, name)); }
    const ctx = await b.newContext({ acceptDownloads: true }), p = await ctx.newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    const dialogs = []; p.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });
    if (process.env.PYODIDE_DIR) await p.route(PYODIDE + "*", (r) => r.fulfill({ path: path.join(process.env.PYODIDE_DIR, r.request().url().slice(PYODIDE.length)) }));
    const download = async (sel) => { const [d] = await Promise.all([p.waitForEvent("download"), p.click(sel)]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), "utf8") }; };
    await p.goto(url);
    await p.locator("#file").setInputFiles(files);
    await p.waitForFunction(() => document.querySelectorAll("#files li .dot.ok, #files li .dot.warn, #files li .dot.err").length >= 8, null, { timeout: 60000 }).catch(() => {});
    await p.locator("#packetBtn:not([disabled])").waitFor({ timeout: 60000 });
    await p.waitForTimeout(1000);

    // 0. Full pack before underwriting: browser = Node, Redact on and off; then facts computed by hand
    const pack = async () => { await p.click("#exportBtn"); return JSON.parse((await download("#downloadFullPack")).text); };
    const setRedact = (v) => p.evaluate((on) => { const c = document.getElementById("optRedact"); if (c.checked !== on) { c.checked = on; c.dispatchEvent(new Event("change")); } }, v);
    const Fpre = await pack();
    same("parity: full pack = Node parseFullPack, Redact on, before underwriting", Fpre, await parseFullPack(files, { redact: true, asOf: Fpre.dealPacket.asOf }));
    await setRedact(false); const Fplain = await pack(); await setRedact(true);
    same("parity: full pack = Node parseFullPack, Redact off, before underwriting", Fplain, await parseFullPack(files, { redact: false, asOf: Fplain.dealPacket.asOf }));
    const kinds = Fpre.ledger.files.map((f) => f.class === "statement" ? `${f.status} statement ${f.period.start.slice(0, 7)}` : f.docKind).join(", ");
    expect("oracle: 8 files, classified", Fpre.converted.fileCount === 8 && Fpre.ledger.files.length === 8 && kinds === "application, voided check, ID document, funding contract, receivables / invoice report, verified statement 2026-09, verified statement 2026-10, verified statement 2026-11", kinds);
    const sept = Fpre.ledger.files[5], amt = sept.rows.map((r) => r.split("|")), deb = amt.filter((r) => r[2] === "-1800.00").map((r) => +r[0].slice(8));
    expect("oracle: September has 22 weekday $3,200.00 credits and 4 $1,800.00 debits (days 3, 10, 17, 24), closing $68,200.00",
      sept.rows.length === 26 && amt.filter((r) => r[2] === "3200.00").length === 22 && deb.join() === "3,10,17,24" && sept.summary.beginning === 5000 && sept.summary.ending === 68200, [sept.rows.length, deb.length]);
    const app = Fpre.dealPacket.applications[0], plainApp = Fplain.dealPacket.applications[0];
    expect("oracle: Redact on masks the EIN, SSN and date of birth; stated revenue and its page-1 quote stay",
      app.fields.ein.value === "[REDACTED]" && app.owners[0].ssnLast4.value === "[REDACTED]" && app.owners[0].dob.value === "[REDACTED]" && app.fields.statedMonthlyRevenueCents.value === 8000000
      && plainApp.fields.statedMonthlyRevenueCents.page === 1 && plainApp.fields.statedMonthlyRevenueCents.quote === "Monthly Revenue $80,000.00", [app.fields.ein.value === "[REDACTED]", app.fields.statedMonthlyRevenueCents.value]);
    const revCheck = (F) => F.dealPacket.crossDocChecks.find((c) => c.check === "stated revenue vs bank inflows").detail;
    expect("oracle: before underwriting, stated revenue compares with gross inflows; coverage has no break or gap",
      /mean gross inflows of 3 full verified months/.test(revCheck(Fpre)) && /0 break, no period gaps/.test(Fpre.ledger.coverageStamp), [/gross inflows/.test(revCheck(Fpre))]);

    // 1. Packet panel
    await p.click("#packetBtn");
    const pk = await p.evaluate(() => ({ results: [...document.querySelectorAll("#packetBody .pkpill")].map((x) => x.textContent),
      body: document.getElementById("packetBody").innerText }));
    expect("packet: cross-document checks render with pass and review", pk.results.includes("pass") && pk.results.some((r) => r === "review" || r === "break"), pk.results);
    expect("packet: ownership shows with %", /ownershipPct\s+100%/.test(pk.body), pk.body.slice(0, 400));
    const cite = p.locator("#packetBody .pkcite", { hasText: "application.pdf p1 · “Monthly Revenue" }).first();
    const quote = (await cite.textContent()).split("“")[1].replace(/”$/, "");
    await cite.click();
    const opened = await p.evaluate((q) => { const o = document.getElementById("output");
      return { panel: document.getElementById("packetPanel").hidden, name: document.getElementById("outname").textContent, sel: o.value.slice(o.selectionStart, o.selectionEnd).replace(/\s+/g, " ") === q }; }, quote);
    expect("packet: a citation opens its file in #output at the quote", opened.panel && /application\.pdf/.test(opened.name) && opened.sel, opened);

    // 2. Underwrite
    await p.click("#uwBtn"); await p.click("#uwRun");
    await p.waitForFunction(() => /HEADLINE|Engine stopped|integrity|failed/i.test(document.getElementById("uwStatus").textContent), null, { timeout: 300000 });
    const st = await p.locator("#uwStatus").textContent();
    expect("underwrite: the engine report renders", /HEADLINE/.test(st) && (await p.locator("#uwReport").textContent()).length > 500, st);
    await p.click("#packetBtn");
    const badge = await p.locator("#packetBody .pkbadge").allTextContents();
    expect("packet: stated revenue now compares against the engine's true revenue", badge.includes("vs underwriting true revenue (engine 4.1)"), badge);
    await p.click("#uwBtn");

    // 3. Review queue: the contract's document question
    const q = p.locator("#uwQueue .uwq", { hasText: "Read the funding contract" }).first();
    expect("queue: the MCA contract asks a document question", await q.count() === 1, await p.locator("#uwQueue .uwqt").allTextContents());
    if (await q.count()) {
      await q.locator("details summary").first().click();
      const docText = await q.locator("details p").first().textContent();
      // (Redact before export is on: the contract's header lines reach the engine masked, its body as read)
      expect("queue: the document text opens, header masked", /\[REDACTED\]/.test(docText) && /Purchased Amount/.test(docText) && !/PURCHASE AND SALE/.test(docText), docText.slice(0, 300));
      await q.locator("select").first().selectOption("UNRELATED");
      await q.locator('input[placeholder="Reason (optional)"]').fill("  synthetic   reviewer reason ");
      await p.click("#uwQueue .uwbar button");
      await p.waitForFunction(() => /underwriter answers applied|rejected/i.test(document.getElementById("uwStatus").textContent), null, { timeout: 120000 });
      expect("queue: Apply confirms", /underwriter answers applied/.test(await p.locator("#uwStatus").textContent()), await p.locator("#uwStatus").textContent());
      const j = JSON.parse((await download("#uwDlJudg")).text), a = (j.answers || []).find((x) => /^Q-doc/.test(x.question_id) && x.answered_by === "reviewer");
      expect("judgments.json: the document answer is the reviewer's, with the reason", a && a.tag === "UNRELATED" && a.reviewer_reason === "synthetic reviewer reason", a);
    }

    // 4. Exports
    await p.click("#exportBtn");
    const dp = await download("#downloadPacket"), P = JSON.parse(dp.text);
    expect("export: deal-packet.json is deal-packet-v1", dp.name === "deal-packet.json" && P.schema === "deal-packet-v1" && P.crossDocChecks.length > 0, [dp.name, P.schema]);
    await p.click("#exportBtn"); const aj = await download("#downloadAllJson");
    await p.click("#exportBtn"); const lj = await download("#downloadLedger");
    await p.click("#exportBtn"); expect("export: Full pack is enabled", await p.locator("#downloadFullPack").isEnabled());
    const fp = await download("#downloadFullPack"), F = JSON.parse(fp.text);
    expect("export: full-pack.json is exparsed-full-pack-v1", fp.name === "full-pack.json" && F.schema === "exparsed-full-pack-v1", [fp.name, F.schema]);
    same("export: full pack converted = All JSON", JSON.parse(aj.text), F.converted);
    same("export: full pack ledger = Ledger JSON", JSON.parse(lj.text), F.ledger);
    same("export: full pack dealPacket = deal-packet.json", P, F.dealPacket);
    const hr = await download("#uwDlHtml");
    const leak = /ap@example\.com/, au = await download("#uwDlAudit");
    const trueRevenueMonthlyCents = Math.round(+JSON.parse(au.text).capacity.basis * 100);   // as the page's uwTrueRevCents
    same("parity: full pack = Node parseFullPack after underwriting (engine true revenue)", F, await parseFullPack(files, { redact: true, asOf: F.dealPacket.asOf, trueRevenueMonthlyCents }));
    expect("oracle: after underwriting, stated revenue compares with the true monthly revenue supplied", /the true monthly revenue supplied/.test(revCheck(F)), /true monthly/.test(revCheck(F)));
    expect("redact: the engine's audit (its ledger input) and underwriting-report.html carry no unredacted email", /EXAMPLE SUPPLY/i.test(au.text) && !leak.test(au.text) && !leak.test(hr.text) && /Statement data<\/th><td>redacted/.test(hr.text), [leak.test(au.text), leak.test(hr.text)]);
    expect("export: underwriting-report.html has tables and checks, no script", hr.name === "underwriting-report.html" && /<table/.test(hr.text) && /Cross-document checks/.test(hr.text) && !/<script/i.test(hr.text), hr.name);

    // 4b. An unexpected error inside the export is not echoed: the alert is generic (a refusal's message is shown as is)
    await p.evaluate(() => { window.__iso = Date.prototype.toISOString; Date.prototype.toISOString = function () { throw new Error("synthetic internal detail"); }; });
    dialogs.length = 0; await p.click("#exportBtn");
    const odd = await Promise.all([p.waitForEvent("download", { timeout: 2000 }).then(() => true, () => false), p.click("#downloadFullPack")]);
    await p.evaluate(() => { Date.prototype.toISOString = window.__iso; });
    expect("full pack: an unexpected error shows a generic alert, never its own text", !odd[0] && dialogs.length === 1 && dialogs[0] === "Full pack export failed due to an unexpected internal error.", [odd[0], dialogs.length, /synthetic/.test(dialogs.join())]);

    // 5. Two documents named alike: Full pack refuses (a count, no name) and downloads nothing; then New Batch
    const twin = path.join(dir, "twin", "application.pdf"); fs.mkdirSync(path.dirname(twin)); fs.writeFileSync(twin, fs.readFileSync(files[1]));
    await p.locator("#file").setInputFiles([twin]);
    await p.waitForFunction(() => document.querySelectorAll("#files li .dot.ok, #files li .dot.warn, #files li .dot.err").length >= 9, null, { timeout: 60000 });
    dialogs.length = 0; await p.click("#exportBtn");
    const got = await Promise.all([p.waitForEvent("download", { timeout: 2000 }).then(() => true, () => false), p.click("#downloadFullPack")]);
    expect("full pack: two documents with one name are refused, naming no file", !got[0] && dialogs.length === 1 && /1 duplicate name\(s\)/.test(dialogs[0]) && !/application\.pdf/.test(dialogs[0]), [got[0], dialogs.length]);
    await p.click("#packetBtn"); await p.click("#clear");
    expect("new batch: the Packet panel closes", await p.locator("#packetPanel").isHidden());
    expect("no page errors", errs.length === 0, errs);

    // 6. Remote HTTPS
    const html = fs.readFileSync(new URL(url).protocol === "file:" ? new URL(url) : path.join(__dirname, "..", "..", "exparsed.html"));
    const hctx = await b.newContext(), h = await hctx.newPage(), reqs = [];
    hctx.on("request", (r) => reqs.push(r.url()));
    await hctx.route("https://preview.example.test/**", (r) => r.fulfill({ body: html, contentType: "text/html; charset=utf-8" }));
    await h.goto("https://preview.example.test/");
    await h.click("#settingsBtn"); await h.waitForTimeout(500); await h.keyboard.press("Escape");
    await h.locator("#file").setInputFiles(files);
    await h.locator("#packetBtn:not([disabled])").waitFor({ timeout: 60000 });
    await h.waitForTimeout(2000);
    const hs = await h.evaluate(() => ({ ocr: localStorage.getItem("mdx.ocrProvider"), app: document.getElementById("appBlock").hidden }));
    expect("https: OCR defaults to claude and the App block is hidden", hs.ocr === "claude" && hs.app, hs);
    expect("https: no request to localhost across load, Settings and a drop", !reqs.some(local), reqs.filter(local));
  } finally { await b.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log("packet-e2e:", fails.length ? "FAILED " + fails.join(", ") : "all checks pass");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
