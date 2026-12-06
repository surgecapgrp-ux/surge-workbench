// run.js --node: the page's file readers headless (cli/batch-node.mjs), no browser. Synthetic inputs only.
// 1. XML/QFX: Chrome's DOMParser reports malformed XML as a <parsererror>; the xmldom stand-in must send
//    the same files down the same "could not be parsed" path. Expected values are Chrome's (run 2026-12-06).
// 2. The 7 sample statements read with --node match samples-baseline.jsonl (status, rows, totals).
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "node-")), out = path.join(dir, "samples.jsonl"), run = path.join(__dirname, "run.js");
  const r1 = cp.spawnSync(process.execPath, [run, path.join(__dirname, "..", "samples"), out, "--node"], { encoding: "utf8" });
  const r2 = cp.spawnSync(process.execPath, [run, "compare", path.join(__dirname, "samples-baseline.jsonl"), out, "--counts"], { encoding: "utf8" });
  t("samples read with --node match samples-baseline.jsonl", r1.status === 0 && r2.status === 0 && /^7\/7$/m.test(r1.stdout), (r1.stderr || r2.stdout).slice(0, 300));
  fs.rmSync(dir, { recursive: true });
  console.log(fails ? `${fails} failed` : "node: all pass");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL node: " + e.message); process.exit(1); });
