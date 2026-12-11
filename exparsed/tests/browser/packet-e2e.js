// Standalone ship gate (Slice 2E): a synthetic deal packet end to end in headless Chromium.
//  1. Packet panel: cross-document checks render, ownership shows "%", a citation opens its file in #output.
//  2. Underwrite: the Pyodide engine runs, and the stated revenue check switches to the engine's true revenue.
//  3. Review queue: a document question takes a reviewer answer with a reason; judgments.json records both.
//  4. Exports: deal-packet.json (deal-packet-v1) and underwriting-report.html (tables, checks, no script); with Redact on,
//     the synthetic email in the statements reaches neither the engine's ledger input nor the report.
//  5. New Batch closes the Packet panel.
//  6. Served from a remote HTTPS host: OCR defaults to Claude, the App block is hidden, and nothing goes to localhost.
// Every file is synthetic (three monthly statements, an application, a voided check, an ID, an MCA contract, an AR aging), written to a temp dir and removed at the end. PYODIDE_DIR (optional) serves
// Pyodide's runtime files from a local copy instead of the pinned CDN; the page still checks their hashes.
// Usage: node tests/browser/packet-e2e.js <page URL>. Exit 1 on failure.
const { chromium } = require("playwright"), fs = require("fs"), os = require("os"), path = require("path");
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/";

// A one-page PDF with Helvetica text cells [text, x, y] (as in workbench/tests/parse-ledger.test.mjs).
const textPdf = (cells, size = 10) => { const esc = (t) => t.replace(/[\\()]/g, "\\$&");
  const body = cells.map(([t, x, y]) => `BT /F1 ${size} Tf ${x.toFixed(2)} ${y} Td (${esc(t)}) Tj ET`).join("\n");
  const o = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
    `<</Length ${body.length}>>\nstream\n${body}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let s = "%PDF-1.4\n"; const at = o.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; });
  const x = s.length; s += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + at.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("");
  return s + `trailer\n<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`; };
const APP = [["BUSINESS FUNDING APPLICATION", 200, 760], ["Business Legal Name:", 40, 730], ["Acme Widgets LLC", 220, 730], ["Federal Tax ID / EIN #", 40, 710], ["12-3456789", 220, 710],
  ["Business Start Date", 40, 690], ["03/15/2018", 220, 690], ["Requested Amount", 40, 670], ["$50,000", 220, 670], ["Applicant Information", 40, 640],
  ["Owner Name", 40, 620], ["Pat Example", 220, 620], ["Ownership %", 40, 600], ["100", 220, 600], ["Social Security Number", 40, 580], ["123-45-6789", 220, 580],
  ["Date of Birth", 40, 560], ["01/02/1980", 220, 560], ["Monthly Revenue", 40, 540], ["$80,000.00", 220, 540], ["Signature", 40, 520], ["Date", 300, 520]];
const CHECK = [["Acme Widgets LLC", 40, 740], ["First Example Bank", 40, 720], ["VOID", 260, 680], ["1001", 500, 740], [':011000015: 123456789012" 1001', 60, 620]];
const ID = [["CALIFORNIA", 40, 740], ["DRIVER LICENSE", 200, 740], ["DL D1234567", 40, 720], ["EXP 01/02/2030", 40, 700], ["LN EXAMPLE", 40, 680], ["FN PAT", 40, 660], ["DOB 01/02/1980", 40, 640]];
const MCA = [["PURCHASE AND SALE OF FUTURE RECEIPTS AGREEMENT", 100, 760], ["Funder Name: Example Funding LLC", 40, 740], ["Dated: 11/20/2026", 40, 720],
  ["Purchase Price:", 40, 700], ["The amount being paid to Seller", 160, 690], ["$50,000.00", 460, 690], ["Purchased Amount:", 40, 670], ["$67,500.00", 460, 660],
  ["Bank Name", 40, 620], ["Routing", 200, 620], ["Account", 360, 620], ["First Example Bank", 40, 605], ["011000015", 200, 605], ["123456789012", 360, 605]];
const AR = [["A/R Aging Summary", 200, 760], ["As of November 30, 2026", 200, 745], ["Current", 200, 720], ["1 - 30", 260, 720], ["31 - 60", 320, 720], ["61 - 90", 380, 720], ["91 and over", 440, 720], ["Total", 520, 720],
  ["Alpha Co", 40, 700], ["1,000.00", 200, 700], ["1,000.00", 520, 700], ["Beta Inc", 40, 685], ["250.00", 320, 685], ["250.00", 520, 685], ["TOTAL", 40, 670], ["1,000.00", 200, 670], ["250.00", 320, 670], ["1,250.00", 520, 670]];
// One month of a synthetic credit-union statement (the cu-combined layout of tests/samples/make-sample-pdfs.py):
// a printed period, beginning and ending balances, weekday card deposits and a few debits. Three of them give the
// engine three reconciled months, its revenue basis. Returns the PDF and the closing balance (integer cents).
const HW = (c) => ("0123456789$".includes(c) ? 556 : ",.".includes(c) ? 278 : c === "-" ? 333 : c === " " ? 278 : 600);
const money = (c) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
function statementPdf(y, m, open) {
  const mm = String(m).padStart(2, "0"), last = new Date(y, m, 0).getDate(), W = 400, Dp = 480, B = 560, rows = [];
  let bal = open;
  rows.push([[50, "Lakeside Example Credit Union"]], [[50, `Statement Period: ${mm}/01/${y} - ${mm}/${last}/${y}`]], [[50, "Member Number 0000123456"]], [],
    [[50, "Share Draft Checking"]], [[50, "Date"], [110, "Description"], [W, "Withdrawals", "r"], [Dp, "Deposits", "r"], [B, "Balance", "r"]],
    [[50, `${mm}/01/${y}`], [110, "Beginning Balance"], [B, money(bal), "r"]]);
  for (let d = 1; d <= last; d++) {
    const dt = `${mm}/${String(d).padStart(2, "0")}/${y}`, wd = new Date(y, m - 1, d).getDay();
    if (wd > 0 && wd < 6) { bal += 320000; rows.push([[50, dt], [110, "ACH Credit Example Payments Settlement"], [Dp, money(320000), "r"], [B, money(bal), "r"]]); }
    if (d % 7 === 3) { bal -= 180000; rows.push([[50, dt], [110, "ACH Debit Example Supply Co ap@example.com"], [W, money(180000), "r"], [B, money(bal), "r"]]); }
  }
  rows.push([[50, `${mm}/${last}/${y}`], [110, "Ending Balance"], [B, money(bal), "r"]]);
  const cells = []; rows.forEach((r, i) => r.forEach(([x, t, al]) => cells.push([t, al === "r" ? x - [...t].reduce((w, c) => w + HW(c), 0) * 9 / 1000 : x, 760 - i * 13])));
  return { pdf: textPdf(cells, 9), close: bal };
}

const fails = [];
const expect = (name, ok, got) => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "   got " + JSON.stringify(got))); if (!ok) fails.push(name); };
const local = (u) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/)/.test(u);

(async () => {
  const url = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), "packet-e2e-"));
  const b = await chromium.launch();
  try {
    const sep = statementPdf(2026, 9, 500000), oct = statementPdf(2026, 10, sep.close), nov = statementPdf(2026, 11, oct.close), files = [];
    for (const [name, body] of [["application.pdf", textPdf(APP)], ["voided-check.pdf", textPdf(CHECK)], ["license.pdf", textPdf(ID)],
      ["contract.pdf", textPdf(MCA)], ["ar-aging.pdf", textPdf(AR)], ["statement-2026-09.pdf", sep.pdf], ["statement-2026-10.pdf", oct.pdf], ["statement-2026-11.pdf", nov.pdf]]) {
      fs.writeFileSync(path.join(dir, name), body); files.push(path.join(dir, name));
    }
    const ctx = await b.newContext({ acceptDownloads: true }), p = await ctx.newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    p.on("dialog", (d) => d.accept());
    if (process.env.PYODIDE_DIR) await p.route(PYODIDE + "*", (r) => r.fulfill({ path: path.join(process.env.PYODIDE_DIR, r.request().url().slice(PYODIDE.length)) }));
    const download = async (sel) => { const [d] = await Promise.all([p.waitForEvent("download"), p.click(sel)]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), "utf8") }; };
    await p.goto(url);
    await p.locator("#file").setInputFiles(files);
    await p.waitForFunction(() => document.querySelectorAll("#files li .dot.ok, #files li .dot.warn, #files li .dot.err").length >= 8, null, { timeout: 60000 }).catch(() => {});
    await p.locator("#packetBtn:not([disabled])").waitFor({ timeout: 60000 });
    await p.waitForTimeout(1000);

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
    const noTs = (t) => JSON.stringify(JSON.parse(t, (k, v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) ? 0 : v)));
    await p.click("#exportBtn"); const aj = await download("#downloadAllJson");
    await p.click("#exportBtn"); const lj = await download("#downloadLedger");
    await p.click("#exportBtn"); expect("export: Full pack is enabled", await p.locator("#downloadFullPack").isEnabled());
    const fp = await download("#downloadFullPack"), F = JSON.parse(fp.text);
    expect("export: full-pack.json holds the three exports unchanged", fp.name === "full-pack.json" && F.schema === "exparsed-full-pack-v1" &&
      noTs(JSON.stringify(F.converted)) === noTs(aj.text) && noTs(JSON.stringify(F.ledger)) === noTs(lj.text) && noTs(JSON.stringify(F.dealPacket)) === noTs(dp.text), [fp.name, F.schema]);
    const hr = await download("#uwDlHtml");
    const leak = /ap@example\.com/, au = await download("#uwDlAudit");
    expect("redact: the engine's audit (its ledger input) and underwriting-report.html carry no unredacted email", /EXAMPLE SUPPLY/i.test(au.text) && !leak.test(au.text) && !leak.test(hr.text) && /Statement data<\/th><td>redacted/.test(hr.text), [leak.test(au.text), leak.test(hr.text)]);
    expect("export: underwriting-report.html has tables and checks, no script", hr.name === "underwriting-report.html" && /<table/.test(hr.text) && /Cross-document checks/.test(hr.text) && !/<script/i.test(hr.text), hr.name);

    // 5. New Batch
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
