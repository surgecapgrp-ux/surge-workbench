// run.js counts: the counts-only summary of a statement folder, checked without a browser. Synthetic rows only.
// Ticket 25 (uw-planning): sizes OCR and storage costs without filenames, paths or content in the output.
const { summarize } = require("./run.js");
let fails = 0;
const t = (name, ok, info) => { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + "counts: " + name + (ok ? "" : "   " + info)); };
const pdf = (file, pages, scanned, extra = {}) => ({ file, ledger: file, status: "verified", type: "pdf", pages, scanned, ...extra });
const s = summarize([
  pdf("a.pdf", 4, 0),                                   // text
  pdf("b.pdf", 3, 3, { status: "needs-ocr" }),          // scan
  pdf("c.pdf", 6, 2),                                   // mixed
  pdf("d.pdf", 2, 0, { suspect: true }),                // garbled text layer: uncertain
  { file: "e.pdf", ledger: "e.pdf", status: "error" },  // unreadable: uncertain
  pdf("f.pdf", 10, 0, { ledger: "f.pdf · 1" }),         // one file split into two account ledgers
  pdf("f.pdf", 10, 0, { ledger: "f.pdf · 2" }),
  { file: "g.csv", ledger: "g.csv", status: "verified", type: "csv", pages: 0, scanned: 0 },
]);
t("counts files, not ledgers", s.files === 7, JSON.stringify(s));
t("splits PDFs by text layer", JSON.stringify(s.pdf) === JSON.stringify({ text: 2, scan: 1, mixed: 1, uncertain: 2 }), JSON.stringify(s.pdf));
t("non-PDF files counted apart", s.other === 1, s.other);
t("pages over PDFs with a known page count", s.pages.total === 25 && s.pages.scanned === 5, JSON.stringify(s.pages));
t("pages per file", JSON.stringify(s.pages.perFile) === JSON.stringify({ files: 5, min: 2, median: 4, mean: 5, p90: 10, max: 10 }), JSON.stringify(s.pages.perFile));
const out = JSON.stringify(s);
t("no filename in the summary", !/[a-g]\.(pdf|csv)/.test(out), out);
t("labelled an estimate", /estimate/.test(s.note), s.note);
t("empty folder", summarize([]).files === 0 && summarize([]).pages.perFile.files === 0, JSON.stringify(summarize([])));
console.log(fails ? `${fails} failed` : "counts: all pass");
process.exit(fails ? 1 : 0);
