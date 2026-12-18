// run.js --node: the page's file readers headless (cli/batch-node.mjs), no browser. Synthetic inputs only.
// 1. XML/QFX: Chrome's DOMParser reports malformed XML as a <parsererror>; the xmldom stand-in must send
//    the same files down the same "could not be parsed" path. Expected values are Chrome's (run 2026-12-06).
// 2. The 7 sample statements read with --node match samples-baseline.jsonl (status, rows, totals).
// 3. Intake bounds on zips and merged cells (below).
// 4-6. Full pack: one read, browser/CLI parity with parseFiles + parsePacket, OCR notes by record, unique names, redaction state, CLI; account identity
//    apart from file names; an 11-case evidence-preservation matrix checked through the frozen Python adapter.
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
  // 4. Full pack (cli/parse-ledger.mjs parseFullPack, src/read-file.js lgFullPackExport). Synthetic documents only;
  //    failures print counts, types and booleans, never a document value.
  const PL = await import("../../cli/parse-ledger.mjs"), S = require("../synthetic-docs.js"), C = PL.batchContext();
  const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
  // Zero only the four export timestamps, each required and ISO-8601 (a full pack's, or a standalone export's exportedAt).
  const norm = (o) => { o = JSON.parse(JSON.stringify(o)); const z = (x, k) => { if (!x || typeof x[k] !== "string" || !ISO.test(x[k])) throw new Error("missing or not ISO: " + k); x[k] = 0; };
    if (o.schema === "exparsed-full-pack-v1") { z(o, "generatedAt"); z(o.ledger, "exportedAt"); z(o.dealPacket, "exportedAt"); if (o.converted !== null) z(o.converted, "exportedAt"); }
    else z(o, "exportedAt");
    return JSON.stringify(o); };
  const buf = (s) => Buffer.from(s, "latin1"), rej = (p) => p.then(() => "resolved", (e) => e.message);
  const csvText = "Date,Description,Amount,Balance\n01/07/2026,ACH DEBIT SYNTHETIC SUPPLY Trace# 123456789,-1500.00,1975.00\n01/06/2026,POS SYNTHETIC CAFE,-25.00,3475.00\n01/05/2026,DEPOSIT,2500.00,3500.00\n";
  const xlsx = book(X.utils.aoa_to_sheet([["Date", "Description", "Amount", "Balance"], ["02/06/2026", "POS SYNTHETIC CAFE", -25, 3475], ["02/05/2026", "DEPOSIT", 2500, 3500]]));
  const sep = S.statementPdf(2026, 9, 500000), oct = S.statementPdf(2026, 10, sep.close), nov = S.statementPdf(2026, 11, oct.close);
  const bad1 = sep.cells.findIndex((c) => c[0] === "8,200.00"), broken = S.textPdf(sep.cells.map((c, i) => (i === bad1 ? ["8,300.00", c[1], c[2]] : c)), 9);   // one running balance off: reads, breaks
  const multi = S.pagesPdf([[...oct.cells, ["Page 1 of 1", 450, 30]], [...nov.cells, ["Page 1 of 1", 450, 30]]], 9);
  const appPdf = S.textPdf([...S.APP, ["Email", 40, 500], ["owner@example.com", 220, 500]]), scan = S.textPdf([]);
  const D = Object.fromEntries(S.deal().map(([n, b]) => [n, { name: n, data: buf(b) }]));
  const IN = { csv: { name: "a.csv", data: Buffer.from(csvText) }, xlsx: { name: "b.xlsx", data: xlsx }, stmt: { name: "statement.pdf", data: buf(sep.pdf) },
    app: { name: "application.pdf", data: buf(appPdf) }, scan: { name: "scan.pdf", data: buf(scan) }, multi: { name: "multi.pdf", data: buf(multi) }, broken: { name: "broken.pdf", data: buf(broken) } };
  const mixed = [IN.csv, IN.xlsx, IN.stmt, IN.app, IN.scan], asOf = "2026-12-01";
  // 4a. one read gives the same ledger and deal packet as parseFiles and parsePacket; the scan is in the ledger, not in converted
  const F = await PL.parseFullPack(mixed, { asOf }), L = await PL.parseFiles(mixed), P = await PL.parsePacket(mixed, { asOf });
  t("full pack: mixed batch matches parseFiles and parsePacket; the unread scan stays in the ledger only",
    F.schema === "exparsed-full-pack-v1" && F.converted.fileCount === 4 && F.ledger.files.length === 5 && F.ledger.files[4].status === "needs-ocr"
    && norm(F.ledger) === norm(L) && norm(F.dealPacket) === norm(P), [F.converted && F.converted.fileCount, F.ledger.files.length, norm(F.ledger) === norm(L), norm(F.dealPacket) === norm(P)]);
  const F0 = await PL.parseFullPack([IN.scan]);
  t("full pack: a scan-only batch has converted null and one needs-ocr ledger file", F0.converted === null && F0.ledger.files.length === 1 && F0.ledger.files[0].status === "needs-ocr", [F0.converted === null, F0.ledger.files.length]);
  // 4b. single pass: every input read once, each PDF opened once, OCR asked only for the scan and the unreconciled text layer
  const batch = [IN.csv, IN.xlsx, IN.stmt, IN.app, IN.scan, IN.multi, IN.broken], pdfs = 5;
  const count = async (fn) => { const n = { read: 0, open: 0, ocr: 0 }, rfc = C.readFileContent, lib = C.pdfjsLib;
    C.readFileContent = (f) => { n.read++; return rfc(f); };
    C.pdfjsLib = Object.create(lib, { getDocument: { value: (...a) => { n.open++; return lib.getDocument(...a); } } });
    const ocr = async () => { n.ocr++; return { ok: false, message: "synthetic OCR off" }; };
    try { const t0 = process.hrtime.bigint(), out = await fn(ocr); return { n, ms: Number(process.hrtime.bigint() - t0) / 1e6, bytes: Buffer.byteLength(JSON.stringify(out), "utf8"), out }; }
    finally { C.readFileContent = rfc; C.pdfjsLib = lib; } };
  const one = await count((ocr) => PL.parseFullPack(batch, { ocr })), two = await count(async (ocr) => [await PL.parseFiles(batch, { ocr }), await PL.parsePacket(batch, { ocr })]);
  const split = one.out.ledger.files.filter((f) => /^multi\.pdf · /.test(f.name));
  t("full pack: one pass (1 read per input, 1 open per PDF, OCR only for the scan and the unreconciled PDF), a combined PDF splits",
    one.n.read === batch.length && one.n.open === pdfs && one.n.ocr === 2 && split.length === 2 && one.out.ledger.files.length === batch.length + 1
    && two.n.read === 2 * batch.length && two.n.open === 2 * pdfs && two.n.ocr === 4, JSON.stringify([one.n, two.n, split.length]));
  console.log(`INFO node: single pass on ${batch.length} inputs -> ${one.out.ledger.files.length} records: parseFullPack reads ${one.n.read}, opens ${one.n.open} PDFs, OCR ${one.n.ocr}, ${one.ms.toFixed(0)} ms, ${one.bytes} UTF-8 bytes (includes converted); parseFiles+parsePacket reads ${two.n.read}, opens ${two.n.open}, OCR ${two.n.ocr}, ${two.ms.toFixed(0)} ms, ${two.bytes} UTF-8 bytes`);
  // 4c. OCR: success, failure, a throwing hook, a failed fallback, and notes by record (Finding B)
  const OCR_MD = "| Date | Description | Amount |\n|---|---|---|\n| 01/05/2026 | DEPOSIT | 100.00 |";
  let calls = 0; const okF = await PL.parseFullPack([IN.scan], { ocr: async () => { calls++; return { ok: true, text: OCR_MD, pages: null, secs: 1 }; } });
  t("ocr: a scan read by the hook is sourced ocr:Mac OCR", calls === 1 && okF.ledger.files[0].source === "ocr:Mac OCR" && okF.converted.files[0].source === "ocr:Mac OCR", [calls, okF.ledger.files[0].source]);
  const noF = await PL.parseFullPack([IN.scan], { ocr: async () => ({ ok: false, message: "synthetic failure" }) });
  const thF = await PL.parseFullPack([IN.scan], { ocr: async () => { throw new Error("synthetic throw"); } });
  t("ocr: a failing or throwing hook leaves a needs-ocr record with its reason", [noF, thF].every((x, i) => x.ledger.files[0].status === "needs-ocr" && new RegExp("OCR failed: synthetic " + ["failure", "throw"][i] + "$").test(x.ledger.files[0].note)), [noF.ledger.files[0].status, thF.ledger.files[0].status]);
  const fbF = await PL.parseFullPack([IN.broken], { ocr: async () => ({ ok: false, message: "x" }) });
  let fbCalls = 0; await PL.parseFullPack([IN.broken], { ocr: async () => { fbCalls++; return { ok: false, message: "x" }; } });
  t("ocr: a failed fallback keeps its text reading", fbCalls === 1 && fbF.ledger.files[0].status === "breaks" && fbF.ledger.files[0].source === "pdf" && fbF.ledger.files[0].rows.length > 20 && !/OCR failed/.test(fbF.ledger.files[0].note || ""), [fbF.ledger.files[0].source, fbF.ledger.files[0].rows.length]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fullpack-")), at = (sub, name, data) => { fs.mkdirSync(path.join(tmp, sub), { recursive: true }); fs.writeFileSync(path.join(tmp, sub, name), data); return path.join(tmp, sub, name); };
  const scans = [at("d1", "scan.pdf", buf(scan)), at("d2", "scan.pdf", buf(scan))];
  let k = 0; const B2 = await PL.parseFiles(scans, { ocr: async () => (++k === 1 ? { ok: true, text: OCR_MD, pages: null, secs: 1 } : { ok: false, message: "second only" }) });
  t("ocr: two files named alike get their own OCR notes (by record, not name)", !/OCR failed/.test(B2.files[0].note || "") && /OCR failed: second only$/.test(B2.files[1].note), [B2.files.map((f) => /OCR failed/.test(f.note || ""))]);
  // 4d. document identity: a full pack refuses two inputs (or records) with one name, before any OCR, and never names them
  const dups = [at("e1", "statement.pdf", buf(scan)), at("e2", "statement.pdf", buf(scan))];
  let dupOcr = 0; const dupMsg = await rej(PL.parseFullPack(dups, { ocr: async () => { dupOcr++; return { ok: false }; } }));
  t("identity: duplicate input names are refused before OCR, by count only", dupOcr === 0 && /1 duplicate basename\(s\)/.test(dupMsg) && !/statement\.pdf/.test(dupMsg), [dupOcr, /duplicate/.test(dupMsg), /statement\.pdf/.test(dupMsg)]);
  const rec1 = (await C.readRecords("same.csv", new File([csvText], "same.csv"), {})).recs[0][0], rec2 = (await C.readRecords("same.csv", new File([csvText], "same.csv"), {})).recs[0][0];
  let recMsg = "resolved"; try { C.lgFullPackExport([rec1, rec2], {}); } catch (e) { recMsg = e.message; }
  t("identity: lgFullPackExport refuses two records with one name, by count only", /1 duplicate name\(s\)/.test(recMsg) && !/same\.csv/.test(recMsg), [/duplicate/.test(recMsg), /same\.csv/.test(recMsg)]);
  const twins = await PL.parseFullPack([{ name: "twins.csv", data: Buffer.from("Date,Description,Amount,Balance\n01/05/2026,DEPOSIT SYNTHETIC,100.00,1100.00\n01/05/2026,DEPOSIT SYNTHETIC,100.00,1200.00\n") }]);
  t("identity: two identical postings in one statement are both kept", twins.ledger.files[0].rows.length === 2, twins.ledger.files[0].rows.length);
  // 4e. redaction: the export's own setting, the page's state left alone (both checkbox states), clean files, repeats, exceptions
  const R = PL.loadRegions({ options: () => ({ hf: true, hyph: true, head: false, page: false }) });   // the checkbox off
  const readStmt = async () => (await C.readRecords("statement.pdf", new File([buf(sep.pdf)], "statement.pdf"), {})).recs[0][0];
  const EMAIL = /ap@example\.com/, state = (f) => JSON.stringify([f.redactHits, f.redactHeaderLines, f.redactBoundaryFound]);
  const s1 = await readStmt(), ui = C.lgFileToJson(s1);   // checkbox on (loadBatch)
  s1.redactHeaderLines[0].redact = !s1.redactHeaderLines[0].redact;   // a reviewer's choice
  const before = state(s1), off = C.lgFileToJson(s1, { redact: false });
  t("redact: checkbox on + {redact:false} is plain, leaves the checkbox and the reviewer's choices", ui.redacted === true && off.redacted === false && EMAIL.test(off.markdown) && !EMAIL.test(ui.markdown)
    && C.$optRedact.checked === true && state(s1) === before, [ui.redacted, off.redacted, C.$optRedact.checked, state(s1) === before]);
  const s2 = await readStmt(), before2 = state(s2), on = R.lgFileToJson(s2, { redact: true });
  t("redact: checkbox off + {redact:true} masks, reports it, and restores the record", on.redacted === true && !EMAIL.test(on.markdown) && /\[EMAIL\]/.test(on.markdown) && /\[REDACTED\]/.test(on.markdown)
    && R.$optRedact.checked === false && state(s2) === before2, [on.redacted, /\[EMAIL\]/.test(on.markdown), state(s2) === before2]);
  const clean = await PL.parseFullPack([IN.csv], { redact: true });
  t("redact: a clean CSV under redact:true is not marked redacted, the packet is", clean.converted.files[0].redacted === false && clean.dealPacket.redacted === true, [clean.converted.files[0].redacted, clean.dealPacket.redacted]);
  const o1 = JSON.stringify(C.lgFileToJson(s1, { redact: false })), n1 = JSON.stringify(C.lgFileToJson(s1, { redact: true })), o2 = JSON.stringify(C.lgFileToJson(s1, { redact: false })), n2 = JSON.stringify(C.lgFileToJson(s1, { redact: true }));
  t("redact: off -> on -> off repeats exactly, nothing accumulates", o1 === o2 && n1 === n2 && o1 !== n1, [o1 === o2, n1 === n2]);
  const s3 = await readStmt(), before3 = state(s3); let exMsg = "resolved"; try { R.lgFullPackExport([s3], { redact: true, trueRevenueMonthlyCents: -5 }); } catch (e) { exMsg = e.message; }
  const after3 = state(s3), ok3 = R.lgFullPackExport([s3], { redact: true });
  t("redact: an export that throws still restores the record, and the next export works", /trueRevenueMonthlyCents/.test(exMsg) && after3 === before3 && ok3.schema === "exparsed-full-pack-v1" && ok3.converted.files[0].redacted === true, [/trueRevenue/.test(exMsg), after3 === before3]);
  // 4f. privacy boundary (Finding A): what redact:true masks in each section
  const priv = await PL.parseFullPack([IN.stmt, IN.app, D["license.pdf"], D["voided-check.pdf"]], { redact: true, asOf });
  const raw = { ssn: "123-45-6789", ein: "12-3456789", email: "owner@example.com", acct: "123456789012", routing: "011000015", dl: "D1234567" };
  const has = (o, v) => JSON.stringify(o).includes(v), dp = priv.dealPacket, a0 = dp.applications[0].fields, vc = dp.voidedChecks[0].fields, id0 = dp.idDocs[0].fields;
  t("privacy: the deal packet masks SSN, EIN, email, DOB, check and ID numbers",
    a0.ein.value === "[REDACTED]" && dp.applications[0].owners[0].ssnLast4.value === "[REDACTED]" && dp.applications[0].owners[0].dob.value === "[REDACTED]" && a0.email.value === "[REDACTED]"
    && vc.routingNumber.value === "[REDACTED]" && vc.accountLast4.value === "[REDACTED]" && id0.documentNumberLast4.value === "[REDACTED]" && Object.values(raw).every((v) => !has(dp, v)),
    Object.keys(raw).filter((k) => has(dp, raw[k])));
  const stmtMd = priv.converted.files[0].markdown;
  t("privacy: converted and ledger Markdown mask emails and statement header lines", !has(priv.converted, raw.email) && !has(priv.ledger, raw.email) && !has(priv, "ap@example.com")
    && /\[EMAIL\]/.test(stmtMd) && /\[REDACTED\]/.test(stmtMd) && !/Lakeside Example Credit Union/.test(stmtMd), [has(priv.converted, raw.email), /\[REDACTED\]/.test(stmtMd)]);
  console.log("INFO node: v1 Markdown redaction scope (outside it, not asserted): application SSN in converted Markdown " + has(priv.converted, raw.ssn) + ", EIN " + has(priv.converted, raw.ein) + ", check account " + has(priv.converted, raw.acct));
  // 4g. concurrency: two calls in flight at once with opposite redact settings, then a third, match calls made one at a time
  // (barriers, no timers: A stops inside its OCR, B runs start to finish, then A resumes)
  const OCR_OK = { ok: true, text: OCR_MD, pages: null, secs: 1 }, conc = [IN.stmt, IN.scan, IN.app];
  const seqOn = norm(await PL.parseFullPack(conc, { redact: true, asOf, ocr: async () => OCR_OK })), seqOff = norm(await PL.parseFullPack(conc, { redact: false, asOf, ocr: async () => OCR_OK }));
  const log = []; let enterA, releaseA; const aEntered = new Promise((r) => (enterA = r)), bDone = new Promise((r) => (releaseA = r));
  const pA = PL.parseFullPack(conc, { redact: true, asOf, ocr: async () => { log.push("A+"); enterA(); await bDone; log.push("A-"); return OCR_OK; } });
  const pB = aEntered.then(() => PL.parseFullPack(conc, { redact: false, asOf, ocr: async () => { log.push("B+"); log.push("B-"); return OCR_OK; } })).then((r) => { releaseA(); return r; });
  const [cOn, cOff] = await Promise.all([pA, pB]), third = norm(await PL.parseFullPack(conc, { redact: true, asOf, ocr: async () => OCR_OK }));
  t("concurrency: interleaved calls with opposite redact settings stay isolated", log.join() === "A+,B+,B-,A-" && norm(cOn) === seqOn && norm(cOff) === seqOff && third === seqOn && seqOn !== seqOff, [log.join(), norm(cOn) === seqOn, norm(cOff) === seqOff, third === seqOn]);
  // 4h. options reach the pack: asOf, compact (row descriptions only), trueRevenueMonthlyCents
  const exp = (x) => x.dealPacket.crossDocChecks.find((c) => c.check === "ID expiry");
  const e1 = await PL.parseFullPack([D["license.pdf"]], { asOf: "2031-01-01" }), e2 = await PL.parseFullPack([D["license.pdf"]], { asOf });
  t("options: asOf judges ID expiry", e1.dealPacket.asOf === "2031-01-01" && exp(e1).result === "break" && exp(e2).result === "pass", [exp(e1).result, exp(e2).result]);
  const cp1 = await PL.parseFullPack([IN.csv], { compact: true }), cp0 = await PL.parseFullPack([IN.csv], { compact: false });
  t("options: compact strips reference IDs from row descriptions only", !/Trace#/.test(cp1.ledger.files[0].rows.join()) && /Trace#/.test(cp0.ledger.files[0].rows.join()) && /Trace#/.test(cp1.converted.files[0].markdown), [/Trace#/.test(cp1.ledger.files[0].rows.join())]);
  const deal = Object.values(D), rev = (x) => x.dealPacket.crossDocChecks.find((c) => c.check === "stated revenue vs bank inflows").detail;
  const tr = await PL.parseFullPack(deal, { trueRevenueMonthlyCents: 6933333 }), trBad = await rej(PL.parseFullPack(deal, { trueRevenueMonthlyCents: -5 }));
  t("options: trueRevenueMonthlyCents replaces gross inflows; an invalid one is refused", /true monthly revenue supplied/.test(rev(tr)) && /mean gross inflows/.test(rev(await PL.parseFullPack(deal, {}))) && /trueRevenueMonthlyCents/.test(trBad), [/true monthly/.test(rev(tr)), /trueRevenue/.test(trBad)]);
  // 4i. CLI contract
  const CLI = path.join(__dirname, "..", "..", "cli", "parse-ledger.mjs"), run1 = (...a) => cp.spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
  const fa = at("cli", "a.csv", csvText), fs1 = at("cli", "statement.pdf", buf(sep.pdf)), fd = at("cli", "bad.docx", "x");
  const full = run1("--full-pack", fa, fs1), led = run1(fa), pk = run1("--packet", fs1);
  const cliFull = full.status === 0 ? JSON.parse(full.stdout) : null, apiFull = cliFull && norm(await PL.parseFullPack([fa, fs1], { asOf: cliFull.dealPacket.asOf }));
  t("cli: --full-pack prints one exparsed-full-pack-v1 document equal to parseFullPack; ledger and --packet modes unchanged",
    full.status === 0 && full.stderr === "" && cliFull.schema === "exparsed-full-pack-v1" && norm(cliFull) === apiFull && led.status === 0 && JSON.parse(led.stdout).format === "ledger-v1" && pk.status === 0 && JSON.parse(pk.stdout).schema === "deal-packet-v1", [full.status, led.status, pk.status]);
  const usage = [["--nope", fa], ["--full-pack", "--full-pack", fa], ["--packet", "--full-pack", fa], [fa, "--full-pack"], [], ["--full-pack"]].map((a) => run1(...a));
  t("cli: unknown, repeated, combined or misplaced flags and missing files exit 2 with usage", usage.every((r) => r.status === 2 && /^usage:/.test(r.stderr) && r.stdout === ""), usage.map((r) => r.status));
  const bad = [run1("--full-pack", path.join(tmp, "missing.csv")), run1("--full-pack", fd), run1("--full-pack", ...dups)];
  t("cli: missing, unsupported and duplicate-name inputs exit 1, stdout empty, duplicates unnamed", bad.every((r) => r.status === 1 && r.stdout === "" && /^parse-ledger: /.test(r.stderr)) && !/statement\.pdf/.test(bad[2].stderr), bad.map((r) => r.status));
  // 4j. A Glacier-family statement (S.wheatlandPdf, the layout of tests/edge.js E-WHEAT) verifies, so its ledger carries no Markdown,
  //     and the CLI agrees with the API. Unverified, its ledger Markdown leaves out the bank's boilerplate pages (a balancing worksheet,
  //     a privacy notice, a blank page) but keeps one with a dated amount; converted keeps every page.
  const wp = (o) => ({ name: "w.pdf", data: buf(S.wheatlandPdf(o)) }), fw = at("cli", "wheat.pdf", buf(S.wheatlandPdf()));
  const wcli = run1("--full-pack", fw), wcliF = wcli.status === 0 ? JSON.parse(wcli.stdout) : null, wapi = wcliF && await PL.parseFullPack([fw], { asOf: wcliF.dealPacket.asOf });
  t("wheatland: a Glacier-family statement verifies with no ledger Markdown; CLI --full-pack equals parseFullPack",
    wcli.status === 0 && wapi.ledger.files[0].status === "verified" && wapi.ledger.files[0].markdown === undefined && norm(wcliF) === norm(wapi), [wcli.status, wapi && wapi.ledger.files[0].status]);
  const wmd = async (o, redact) => { const F = await PL.parseFullPack([wp(o)], { redact }); return { status: F.ledger.files[0].status, led: F.ledger.files[0].markdown, conv: F.converted.files[0].markdown }; };
  const BOILER = /How to Balance|PERSONAL\s+INFORMATION|INTENTIONALLY LEFT BLANK/;
  const wrec = (await C.readRecords("w.pdf", new File([buf(S.wheatlandPdf({ broken: true }))], "w.pdf"), {})).recs[0][0];
  for (const redact of [false, true]) {
    const w = await wmd({ broken: true }, redact), bare = await wmd({ broken: true, boilerplate: false }, redact);
    t(`fallback Markdown (redact ${redact}): boilerplate pages left out, the rest equal to the same statement printed without them; converted keeps every page`,
      w.status === "breaks" && w.led === bare.conv && !BOILER.test(w.led) && /How to Balance/.test(w.conv) && /PERSONAL\s+INFORMATION/.test(w.conv) && /INTENTIONALLY LEFT BLANK/.test(w.conv)
      && (redact ? /\[REDACTED\]/.test(w.led) && w.conv.split("\n")[0] === w.led.split("\n")[0] : w.conv === C.fileMarkdown(wrec)),
      [w.status, w.led === bare.conv, BOILER.test(w.led), BOILER.test(w.conv), redact ? /\[REDACTED\]/.test(w.led) : w.conv === C.fileMarkdown(wrec)]);
  }
  const wd = await wmd({ broken: true, datedNotice: true }, false);
  t("fallback Markdown: a notice page with a dated amount on it is kept", /PERSONAL\s+INFORMATION/.test(wd.led) && !/How to Balance/.test(wd.led), [/PERSONAL/.test(wd.led), /How to Balance/.test(wd.led)]);
  // 5. Account identity is not the display name; names are checked prototype-safe and bare (S1 amendment). Synthetic only.
  const stmtIn = (name, m, open, member) => ({ name, data: buf(S.statementPdf(2026, m, open, { member }).pdf) });
  const rowsOf = (L) => L.files.reduce((n, f) => n + (f.rows || []).length, 0);
  const twoUnnum = await PL.parseFiles([stmtIn("statement.pdf", 9, 500000, null), stmtIn("statement.pdf", 9, 900000, null)]);
  t("identity: two different unnumbered statements named alike keep all 52 rows, 2 groups", rowsOf(twoUnnum) === 52 && twoUnnum.computed.length === 2, [rowsOf(twoUnnum), twoUnnum.computed.length]);
  const csvB = "Date,Description,Amount,Balance\n01/07/2026,ACH DEBIT SYNTHETIC OTHER,-700.00,800.00\n01/06/2026,POS SYNTHETIC SHOP,-500.00,1500.00\n01/05/2026,DEPOSIT,1000.00,2000.00\n";
  const twoCsv = await PL.parseFiles([{ name: "export.csv", data: Buffer.from(csvText) }, { name: "export.csv", data: Buffer.from(csvB) }]);
  t("identity: two different unnumbered CSVs named alike keep all 6 rows, 2 groups", rowsOf(twoCsv) === 6 && twoCsv.computed.length === 2, [rowsOf(twoCsv), twoCsv.computed.length]);
  const four = await PL.parseFiles([stmtIn("full-a.pdf", 9, 500000, "Account Number: 0000113456"), stmtIn("full-b.pdf", 9, 600000, "Account Number: 0000993456"),
    stmtIn("statement.pdf", 9, 700000, "Account Number: ****3456"), stmtIn("statement.pdf", 9, 800000, "Account Number: ****3456")]);
  t("identity: two unresolved ...3456 statements named alike beside two full numbers stay 4 groups, 104 rows", rowsOf(four) === 104 && four.computed.length === 4, [rowsOf(four), four.computed.length]);
  const wrap = (inner) => Buffer.from(JSON.stringify({ ...L, files: [{ ...L.files[0], name: inner }] }));
  for (const inner of ["constructor", "toString", "__proto__"]) {
    const m = await rej(PL.parseFullPack([{ name: "w1.json", data: wrap(inner) }, { name: "w2.json", data: wrap(inner) }]));
    t(`names: two imported records named ${inner} are refused, unnamed`, /1 duplicate name\(s\)/.test(m) && !m.includes(inner), [/duplicate/.test(m), m.includes(inner)]);
  }
  let pathOcr = 0; const pm = await rej(PL.parseFullPack([{ name: "a/test.csv", data: Buffer.from(csvText) }, { name: "b/test.csv", data: Buffer.from(csvText) }], { ocr: async () => { pathOcr++; return { ok: false }; } }));
  t("names: object inputs with directory parts are refused before reading, unnamed", pathOcr === 0 && /2 invalid name\(s\); bare filename required/.test(pm) && !/test\.csv/.test(pm), [pathOcr, /bare/.test(pm)]);
  const badNames = ["a/test.csv", "a\\test.csv", "", "   ", ".."], badMsgs = [];
  for (const name of badNames) badMsgs.push(await rej(PL.parseFullPack([{ name, data: buf(scan) }], { ocr: async () => { pathOcr++; return { ok: false }; } })));
  t("names: POSIX and Windows paths, empty, blank and .. are refused before reading or OCR, unnamed", pathOcr === 0 && badMsgs.every((m) => /^Invalid input filename \(1 invalid name\(s\); bare filename required\)$/.test(m)), [pathOcr, badMsgs.map((m) => /bare/.test(m))]);
  for (const inner of ["", "sub/a.csv"]) {
    const m = await rej(PL.parseFullPack([{ name: "w.json", data: wrap(inner) }]));
    t(`names: an imported record named ${JSON.stringify(inner ? "<dir>/<name>" : "")} is refused, unnamed`, /valid bare document names \(1 invalid name\(s\)\)/.test(m) && !(inner && m.includes(inner)), /invalid/.test(m));
  }
  const aug = S.statementPdf(2026, 8, 300000), multiA = S.pagesPdf([[...aug.cells, ["Page 1 of 1", 450, 30]], [...sep.cells, ["Page 1 of 1", 450, 30]]], 9);
  const twoMulti = [{ name: "multi.pdf", data: buf(multiA) }, { name: "multi.pdf", data: buf(multi) }];
  const mm = await rej(PL.parseFullPack(twoMulti)), recs = [];
  for (const x of twoMulti) recs.push(...(await C.readRecords(x.name, new File([x.data], x.name), {})).recs.map((r) => r[0]));
  let srcMsg = "resolved"; try { C.lgFullPackExport(recs, {}); } catch (e) { srcMsg = e.message; }
  const oneMulti = await PL.parseFullPack([twoMulti[0]]);
  t("names: two combined PDFs named alike are refused (inputs, and split records by source); one splits fine",
    /1 duplicate basename\(s\)/.test(mm) && recs.length === 4 && C.lgDuplicateNameCount(recs.map((r) => r.name)) === 0 && /1 duplicate source name\(s\)/.test(srcMsg) && !/multi\.pdf/.test(mm + srcMsg)
    && oneMulti.ledger.files.filter((f) => /^multi\.pdf · /.test(f.name)).length === 2, [/duplicate/.test(mm), recs.length, /source/.test(srcMsg)]);
  const copies = await PL.parseFullPack([{ name: "stmt-a.pdf", data: buf(sep.pdf) }, { name: "stmt-b.pdf", data: buf(sep.pdf) }]), cf = copies.ledger.files;
  t("names: two identical statements with different names are accepted; the copy's rows are omitted, both documents kept",
    cf.length === 2 && cf[0].rows.length === 26 && cf[1].rows.length === 0 && /26 rows on dates covered by stmt-a\.pdf/.test(cf[1].rowsOmitted) && copies.converted.files.map((f) => f.name).join() === "stmt-a.pdf,stmt-b.pdf", [cf.map((f) => f.rows.length)]);
  // 6. Evidence preservation: one change at a time, facts from ledger-v1 and from the frozen Python adapter
  //    (exparsed_adapter.py, as the engine reads it). Expected cents computed by hand from statementPdf: September 2026
  //    is 22 weekday credits of 320000 = 7040000 and 4 debits (days 3, 10, 17, 24) of 180000 = 720000, 26 rows; October
  //    2026 is 22 credits = 7040000 and 5 debits (3, 10, 17, 24, 31) = 900000, 27 rows. Sept + Oct: 53 rows, 14080000 / 1620000.
  const ADAPTER = path.join(__dirname, "..", "..", "underwriting", "adapter", "exparsed_adapter.py");
  const facts = (L) => {
    const rows = L.files.flatMap((f) => f.rows || []).map((r) => r.split("|")).filter((r) => r[0] !== "PENDING"), c = rows.map((r) => Math.round(Number(r[2]) * 100));
    const fp = path.join(tmp, "facts.json"); fs.writeFileSync(fp, JSON.stringify(L));
    const py = cp.spawnSync("python3", [ADAPTER, fp], { encoding: "utf8" });
    if (py.error) throw new Error("Could not start python3 for exparsed_adapter.py: " + py.error.code);
    if (py.status !== 0) throw new Error("exparsed_adapter.py exited " + py.status);   // (its stderr may quote a row: not printed)
    const U = JSON.parse(py.stdout);
    return { files: L.files.length, activeRows: L.files.reduce((n, f) => n + (f.rows || []).length, 0),
      omittedRows: L.files.reduce((n, f) => n + [...String(f.rowsOmitted || "").matchAll(/(\d+) rows on dates covered/g)].reduce((m, x) => m + +x[1], 0), 0),
      acctGroups: L.computed.length, creditsCents: c.filter((x) => x > 0).reduce((a, b) => a + b, 0), debitsCents: -c.filter((x) => x < 0).reduce((a, b) => a + b, 0),
      pyAccounts: U.accounts.length, pyTxns: U.transactions.length, pyTxnIds: U.transactions.map((x) => x.txn_id).sort().join(), pyDup: U.duplicate_crosswalk.length };
  };
  const brief = (F) => JSON.stringify({ ...F, pyTxnIds: undefined }), is = (F, want) => Object.keys(want).every((k) => F[k] === want[k]);
  const pf = async (inputs, o) => facts(await PL.parseFiles(inputs, o)), MON = { activeRows: 26, creditsCents: 7040000, debitsCents: 720000 };
  const sepIn = (name) => ({ name, data: buf(sep.pdf) }), octU = S.statementPdf(2026, 10, 6820000, { member: null });
  // 1. rename a numbered statement
  const m1a = await pf([sepIn("statement.pdf")]), m1b = await pf([sepIn("renamed.pdf")]);
  t("evidence 1: renaming a numbered statement changes nothing (rows, cents, groups, engine txn ids)", is(m1a, { ...MON, acctGroups: 1, pyTxns: 26 }) && m1a.pyTxnIds === m1b.pyTxnIds && is(m1b, MON), [brief(m1a), brief(m1b)]);
  // 2. reverse unrelated document order: two different unnumbered statements named alike (Sept, Oct) and an application
  const ord = [stmtIn("statement.pdf", 9, 500000, null), { name: "statement.pdf", data: buf(octU.pdf) }, IN.app];
  const m2a = await pf(ord), m2b = await pf([...ord].reverse()), want2 = { activeRows: 53, omittedRows: 0, acctGroups: 2, pyAccounts: 2, pyTxns: 53, creditsCents: 14080000, debitsCents: 1620000 };
  // (not txn ids: namesakes' ' #n' keys follow load order, and the adapter hashes the account key into each id)
  t("evidence 2: reversing document order keeps 53 rows in 2 groups, the same cents and engine txn count", is(m2a, want2) && is(m2b, want2), [brief(m2a), brief(m2b)]);
  // 3. a genuine duplicate numbered statement, same name and different name
  const dupWant = { activeRows: 26, omittedRows: 26, acctGroups: 1, creditsCents: 7040000, pyAccounts: 1, pyTxns: 26 };
  const m3a = await pf([sepIn("statement.pdf"), sepIn("statement.pdf")]), m3b = await pf([sepIn("statement.pdf"), sepIn("copy.pdf")]);
  t("evidence 3: a true duplicate statement (same or other name) counts once", is(m3a, dupWant) && is(m3b, dupWant), [brief(m3a), brief(m3b)]);
  // 4. an unrelated unnumbered document with the same name: PDFs, CSVs, and a balance-chained printout beside an unrelated namesake
  const m4a = await pf([stmtIn("statement.pdf", 9, 500000, null), stmtIn("statement.pdf", 9, 900000, null)]);
  const m4b = await pf([{ name: "export.csv", data: Buffer.from(csvText) }, { name: "export.csv", data: Buffer.from(csvB) }]);
  const chain = "Date,Description,Amount,Balance\n10/02/2026,DEPOSIT SYNTHETIC,100.00,68250.00\n10/01/2026,POS SYNTHETIC,-50.00,68150.00\n";
  const L4c = await PL.parseFiles([sepIn("statement.pdf"), { name: "export.csv", data: Buffer.from(chain) }, { name: "export.csv", data: Buffer.from(csvB) }]), m4c = facts(L4c);
  t("evidence 4: unrelated unnumbered namesakes keep all rows in their own groups; a chained printout still joins its account",
    is(m4a, { activeRows: 52, omittedRows: 0, acctGroups: 2, pyTxns: 52 }) && is(m4b, { activeRows: 6, omittedRows: 0, acctGroups: 2, pyTxns: 6 })
    && L4c.files[1].accountKey === "3456" && L4c.files[2].accountKey === null && L4c.files[2].rows.length === 3 && is(m4c, { activeRows: 31, omittedRows: 0, acctGroups: 2, pyTxns: 31 }),
    [brief(m4a), brief(m4b), brief(m4c), L4c.files.map((f) => f.accountKey)]);
  // 5. two unresolved ...3456 statements with one name beside two full numbers ending 3456
  const m5 = facts(four);
  t("evidence 5: two unresolved namesakes beside two full numbers stay 4 accounts, 104 rows", is(m5, { acctGroups: 4, activeRows: 104, omittedRows: 0, pyAccounts: 4, pyTxns: 104 }), brief(m5));
  // 6. two identical legitimate postings in one statement
  const m6 = await pf([{ name: "twins.csv", data: Buffer.from("Date,Description,Amount\n01/05/2026,DEPOSIT SYNTHETIC,100.00\n01/05/2026,DEPOSIT SYNTHETIC,100.00\n") }]);
  t("evidence 6: two identical postings both reach the engine, crosswalked as distinct", is(m6, { activeRows: 2, creditsCents: 20000, pyTxns: 2, pyDup: 1 }), brief(m6));
  // 7. one deposit +$100.00 (balances follow): credits +10000 cents exactly, the next month unchanged
  const octIn = { name: "oct.pdf", data: buf(oct.pdf) };   // (oct opens at sep.close, 6820000)
  const L7a = await PL.parseFiles([sepIn("sep.pdf"), octIn]), L7b = await PL.parseFiles([{ name: "sep.pdf", data: buf(S.statementPdf(2026, 9, 500000, { bump: 10000 }).pdf) }, octIn]);
  const m7a = facts(L7a), m7b = facts(L7b), octIn7 = (L) => L.computed[0].months.find((m) => m.month === "2026-10").grossInflows;
  t("evidence 7: one deposit +$100.00 adds exactly 10000 cents; debits and October stay", m7b.creditsCents - m7a.creditsCents === 10000 && m7b.debitsCents === m7a.debitsCents && m7a.creditsCents === 14080000
    && octIn7(L7a) === octIn7(L7b) && m7a.activeRows === m7b.activeRows, [brief(m7a), brief(m7b)]);
  // 8, 9. redact and compact change no fact
  const base8 = [sepIn("statement.pdf"), IN.csv], keys = ["activeRows", "creditsCents", "debitsCents", "pyAccounts", "pyTxns"];
  const pick = (F) => keys.map((k) => F[k]).join();
  const m8 = [await pf(base8, { redact: false }), await pf(base8, { redact: true })], m9 = [await pf(base8, { compact: false }), await pf(base8, { compact: true })];
  t("evidence 8: redact changes no row, cent or engine count", pick(m8[0]) === pick(m8[1]), m8.map(pick));
  t("evidence 9: compact changes no row, cent or engine count", pick(m9[0]) === pick(m9[1]), m9.map(pick));
  // 10. OCR failing on a scan beside a statement
  const L10 = await PL.parseFiles([sepIn("statement.pdf"), IN.scan], { ocr: async () => ({ ok: false, message: "synthetic failure" }) }), m10 = facts(L10);
  t("evidence 10: a failed OCR scan stays needs-ocr with its note; the statement's facts stay", L10.files[1].status === "needs-ocr" && /OCR failed: synthetic failure$/.test(L10.files[1].note)
    && pick(m10) === pick(m1a), [pick(m10), pick(m1a)]);
  // 11. a combined two-month PDF splits into two records
  const sepOct = S.pagesPdf([[...sep.cells, ["Page 1 of 1", 450, 30]], [...oct.cells, ["Page 1 of 1", 450, 30]]], 9);
  const kids = (await C.readRecords("combined.pdf", new File([buf(sepOct)], "combined.pdf"), {})).recs.map((r) => r[0]);
  const m11 = await pf([{ name: "combined.pdf", data: buf(sepOct) }]);
  t("evidence 11: a combined Sept+Oct PDF splits into 2 records, 53 rows, both months' cents", kids.length === 2 && kids.every((k) => k.splitFrom === "combined.pdf")
    && is(m11, { files: 2, activeRows: 53, creditsCents: 14080000, debitsCents: 1620000, pyTxns: 53 }), [kids.length, brief(m11)]);
  fs.rmSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "node-")), out = path.join(dir, "samples.jsonl"), run = path.join(__dirname, "run.js");
  const r1 = cp.spawnSync(process.execPath, [run, path.join(__dirname, "..", "samples"), out, "--node"], { encoding: "utf8" });
  const r2 = cp.spawnSync(process.execPath, [run, "compare", path.join(__dirname, "samples-baseline.jsonl"), out, "--counts"], { encoding: "utf8" });
  t("samples read with --node match samples-baseline.jsonl", r1.status === 0 && r2.status === 0 && /^7\/7$/m.test(r1.stdout), (r1.stderr || r2.stdout).slice(0, 300));
  fs.rmSync(dir, { recursive: true });
  console.log(fails ? `${fails} failed` : "node: all pass");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL node: " + e.message); process.exit(1); });
