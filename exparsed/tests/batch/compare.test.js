// The browser gate's baseline comparison (run.js compare), checked without a browser. Synthetic lines only.
// 2026-11-09 review, finding 4: a ledger that went from 100 rows to 1 and stayed "verified" passed.
const fs = require("fs"), os = require("os"), path = require("path");
const { compare } = require("./run.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmp-"));
const write = (name, rows) => { const f = path.join(dir, name); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join("\n") + "\n"); return f; };
const base = { file: "a.csv", ledger: "a.csv", status: "verified", rows: 100, credits: 500000, debits: 250000 };
const log = console.log; let fails = 0;
function check(name, now, want, old = base, opts) {
  console.log = () => {};
  const got = compare(write("old.jsonl", [old]), write("new.jsonl", [now]), opts);
  console.log = log;
  const ok = got === want; if (!ok) fails++;
  log((ok ? "PASS " : "FAIL ") + "compare: " + name + (ok ? "" : `   exit ${got}, want ${want}`));
}
check("same status and data passes", { ...base }, 0);
check("100 rows -> 1, still verified, fails", { ...base, rows: 1 }, 1);
check("a changed credit total fails", { ...base, credits: 499999 }, 1);
check("a changed debit total fails", { ...base, debits: 0 }, 1);
check("data missing from the run fails", { file: "a.csv", ledger: "a.csv", status: "verified" }, 1);
check("a worse status still fails", { ...base, status: "partial" }, 1);
check("a ledger missing from the run still fails", { ...base, ledger: "b.csv" }, 1);
check("verified -> unparsed fails", { ...base, status: "unparsed" }, 1);
check("a status not in RANK ranks lowest and fails", { ...base, status: "import" }, 1);
// promote (allowImproved): a ledger whose status went up may change its rows and totals.
const brk = { ...base, status: "breaks", rows: 90 }, up = { allowImproved: true };
check("promote: breaks -> verified with new rows passes", { ...base }, 0, brk, up);
check("promote: verified with changed rows still fails", { ...base, rows: 99 }, 1, base, up);
check("without promote: breaks -> verified with new rows fails", { ...base }, 1, brk);
// A statement that starts reading as another document hides its rows: worse, never promoted.
for (const from of ["breaks", "needs-ocr", "unparsed"])
  check(`promote: ${from} -> not-statement fails`, { ...base, status: "not-statement", rows: 0, docKind: "application" }, 1, { ...brk, status: from }, up);
// docKind and the failed-check names are pinned too; the order of the names is not.
const kb = { ...base, status: "breaks", docKind: "", failed: ["total debits vs summary", "running-balance chain (row level)"] };
check("failed checks in another order pass", { ...kb, failed: [...kb.failed].reverse() }, 0, kb);
check("a different failed check fails", { ...kb, failed: ["total debits vs summary"] }, 1, kb);
check("a changed docKind fails", { ...kb, docKind: "application" }, 1, kb);
// One file can print the same ledger name twice: each repeat is compared, none silently dropped.
// --counts prints tallies and counts, never a file or ledger name.
{
  const A = { ...base, ledger: "dup" }, B = { ...A, rows: 7 }, out = [];
  console.log = (...x) => out.push(x.join(" "));
  const got = [
    compare(write("old.jsonl", [A, B]), write("new.jsonl", [A, B]), { counts: true }),
    compare(write("old.jsonl", [A, B]), write("new.jsonl", [{ ...A, rows: 1 }, B]), { counts: true }),  // used to collapse to B and pass
    compare(write("old.jsonl", [A, B]), write("new.jsonl", [A]), { counts: true }),
  ];
  console.log = log;
  const text = out.join("\n"), want = [0, 1, 1];
  const ok = JSON.stringify(got) === JSON.stringify(want) && /1 ledgers with changed/.test(text) && /1 ledgers missing/.test(text) && !/a\.csv|dup/.test(text);
  if (!ok) fails++;
  log((ok ? "PASS " : "FAIL ") + "compare: repeated keys numbered, --counts names nothing" + (ok ? "" : `   exits ${got}, want ${want}\n${text}`));
}
fs.rmSync(dir, { recursive: true });
log(fails ? `${fails} failed` : "compare: all pass");
process.exit(fails ? 1 : 0);
