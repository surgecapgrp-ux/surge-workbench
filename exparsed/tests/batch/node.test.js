// run.js --node: the page's file readers headless (cli/batch-node.mjs), no browser. Synthetic inputs only.
// 1. XML/QFX: Chrome's DOMParser reports malformed XML as a <parsererror>; the xmldom stand-in must send
//    the same files down the same "could not be parsed" path. Expected values are Chrome's (run 2026-12-06).
// 2. The 7 sample statements read with --node match samples-baseline.jsonl (status, rows, totals).
// 3. Intake bounds on zips and merged cells (below).
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
let fails = 0;
const t = (name, ok, info) => { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + "node: " + name + (ok ? "" : "   " + info)); };
const OFX = "OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>";
// name: [text, Chrome's xmlError, nodeCount, [status, rows, credits, debits]]
const CASES = {
  "good.xml": ['<?xml version="1.0"?>\n<Statement><Note kind="x">Hello</Note><Note>World &amp; co</Note></Statement>', false, 2, ["unparsed", 0, 0, 0]],
  "unclosed.xml": ['<?xml version="1.0"?>\n<Document><Stmt><Id>1</Id></Stmt>', true, 0, ["unparsed", 0, 0, 0]],
  "mismatched.xml": ["<a><b>x</a></b>", true, 0, ["unparsed", 0, 0, 0]],
  "undefined-entity.xml": ["<a>&nbsp;</a>", true, 0, ["unparsed", 0, 0, 0]],
  "two-roots.xml": ["<a/><b/>", true, 0, ["unparsed", 0, 0, 0]],
  "empty.xml": ["", true, 0, ["unparsed", 0, 0, 0]],
  "broken.qfx": [OFX + "<BANKTRANLIST><STMTTRN><TRNAMT>-5.00</STMTTRN></BANKMSGSRSV1></OFX>", true, 0, ["unparsed", 0, 0, 0]],
  "sgml.qfx": [OFX + "<CURDEF>USD<BANKTRANLIST><DTSTART>20260101<DTEND>20260131<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260105<TRNAMT>100.00<NAME>Deposit & Co</STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>1100.00<DTASOF>20260131</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>", false, 15, ["untestable", 1, 10000, 0]],
  // Known difference: Chrome expands an entity declared in an internal DTD (xmlError false); xmldom rejects it.
  // The ledger line is the same (unparsed); bank XML exports carry no DTD. Pinned so a change is seen.
  "internal-entity.xml": ['<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', true, 0, ["unparsed", 0, 0, 0]],
};

(async () => {
  const ctx = (await import("../../cli/batch-node.mjs")).loadBatch();
  for (const [name, [text, xmlError, nodeCount, line]] of Object.entries(CASES)) {
    const f = new File([text], name), c = await ctx.readFileContent(f), out = await ctx.batchReport(name, f, {});
    const got = JSON.stringify([!!c.xmlError, c.nodeCount, out.map((o) => [o.status, o.rows, o.credits, o.debits])]);
    t(`${name} reads as Chrome does`, got === JSON.stringify([xmlError, nodeCount, [line]]), got);
  }
  // 3. Intake bounds: a zip claiming a huge unpacked size is refused before it inflates, and the next file still reads;
  //    a sparse sheet with a hostile !merges list (2000 merges over the whole grid) reads in well under 100 ms.
  const X = require("../../vendor/xlsx.full.min.js"), book = (ws) => { const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "S"); return X.write(wb, { type: "buffer", bookType: "xlsx" }); };
  const ws = { "!ref": "A1:B2", A1: { t: "s", v: "Date" }, B1: { t: "s", v: "Amount" }, A2: { t: "s", v: "01/05/2026" }, B2: { t: "n", v: 5 } };
  const bomb = Buffer.from(book(ws)), cd = bomb.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  bomb.writeUInt32LE(0xFFFFFF00, cd + 24);
  const refused = await ctx.readFileContent(new File([bomb], "bomb.xlsx")).then(() => "read", (e) => e.message);
  const next = await ctx.batchReport("chase-export.xlsx", new File([fs.readFileSync(path.join(__dirname, "..", "samples", "chase-export.xlsx"))], "chase-export.xlsx"), {});
  const big = { name: "big.pdf", size: 200 * 1048576, type: "application/pdf", arrayBuffer: () => { throw new Error("read"); } };
  const c1 = await ctx.memoryCopy(big).then(() => "copied", (e) => e.message), c2 = await ctx.readFileContent(big).then(() => "read", (e) => e.message);
  const after = await ctx.batchReport("chase-export.xlsx", new File([fs.readFileSync(path.join(__dirname, "..", "samples", "chase-export.xlsx"))], "chase-export.xlsx"), {});
  t("an over-size file is refused unread, and the next file still reads", /file too large/.test(c1) && /file too large/.test(c2) && after.length && after[0].rows > 0, JSON.stringify([c1, c2]));
  t("an over-large zip is refused, and the next file still reads", /too large once unpacked/.test(refused) && next.length && next[0].rows > 0, JSON.stringify([refused, next]));
  ws["!merges"] = Array.from({ length: 2000 }, () => ({ s: { r: 0, c: 0 }, e: { r: 1048575, c: 16383 } }));
  const t0 = Date.now(), mc = await ctx.readFileContent(new File([book(ws)], "merges.xlsx")), ms = Date.now() - t0;
  t("hostile !merges are clamped to the sheet and read fast", ms < 100 && /Date/.test(mc.markdown || ""), ms + "ms");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "node-")), out = path.join(dir, "samples.jsonl"), run = path.join(__dirname, "run.js");
  const r1 = cp.spawnSync(process.execPath, [run, path.join(__dirname, "..", "samples"), out, "--node"], { encoding: "utf8" });
  const r2 = cp.spawnSync(process.execPath, [run, "compare", path.join(__dirname, "samples-baseline.jsonl"), out, "--counts"], { encoding: "utf8" });
  t("samples read with --node match samples-baseline.jsonl", r1.status === 0 && r2.status === 0 && /^7\/7$/m.test(r1.stdout), (r1.stderr || r2.stdout).slice(0, 300));
  fs.rmSync(dir, { recursive: true });
  console.log(fails ? `${fails} failed` : "node: all pass");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL node: " + e.message); process.exit(1); });
