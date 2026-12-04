// Batch run: reads every statement in a folder through the page's real path (readFileContent, the
// account/statement split, lgFileLedger) in headless Chrome and appends one JSON line per ledger.
//   node tests/batch/run.js <dir> <out.jsonl> [--ocr] [--workers 4] [--only list.txt]
//   node tests/batch/run.js compare <old.jsonl> <new.jsonl> [--counts]   (--counts: tallies only, no file names)
// --ocr sends needs-ocr PDFs to the Mac OCR server (python3 mac_ocr_server.py) first, and PDFs whose
// text layer reads but does not reconcile (fileOcrNeed().fallbackOcr) after their text reading. The
// page is then served from an ephemeral 127.0.0.1 port: the server refuses file:// (Origin: null).
// Reruns skip files already in out.jsonl, so a stopped run picks up where it left off.
// Needs Playwright: npm i playwright (uses the installed Chrome, else Playwright's Chromium).
//
// Weekly loop (results in tests/batch/results/, git-ignored: they hold customer file names):
//   node tests/batch/run.js inbox     test the inbox of new failing files; one FAIL line per ledger
//   node tests/batch/run.js corpus    test the permanent corpus against corpus-baseline.jsonl
//   node tests/batch/run.js promote   copy the inbox into the corpus's REGRESSION folder, test the
//                                     corpus, and save the baseline only if nothing got worse
//   Then empty the inbox. corpus also takes --resume (continue a stopped run), --save-baseline.
const fs = require("fs"),
  path = require("path");

const INBOX = process.env.EXPARSED_INBOX || path.resolve(".private-fixtures", "inbox");
// Every folder here except tests/ is corpus. Files are only ever added, never removed.
const CORPUS =
  process.env.EXPARSED_CORPUS ||
  path.resolve(".private-fixtures", "corpus");
const RESULTS = path.join(__dirname, "results");

const RANK = {
  verified: 6,
  partial: 5,
  untestable: 4,
  "not-statement": 3,
  "needs-ocr": 2,
  breaks: 1,
  unparsed: 0,
  error: 0,
  timeout: 0,
};
// A status missing from RANK ranks lowest, so verified -> anything new reads as worse.
const rank = (s) => RANK[s] ?? 0;

// The extracted data each baseline line pins, besides status: row count and the credit and debit
// totals in cents. A ledger that keeps its status but loses rows or changes amounts is a
// regression too (2026-11-09 review, finding 4: 100 rows -> 1, both "verified", used to pass).
const DATA = ["rows", "credits", "debits"];

function load(f) {
  const m = new Map();
  for (const l of fs.readFileSync(f, "utf8").split("\n"))
    if (l) {
      const r = JSON.parse(l), key = r.file + " | " + r.ledger;
      let k = key;  // a file can print the same ledger name twice; number the repeats so none is dropped
      for (let i = 2; m.has(k); i++) k = key + " #" + i;
      m.set(k, r);
    }
  return m;
}

// Returns the process exit code: 1 when any ledger is worse, missing, or its data changed.
// opts.allowImproved: a ledger whose status went up may change its rows and totals (promote).
// opts.counts: print tallies and counts only, never a file or ledger name.
function compare(a, b, opts = {}) {
  const old = load(a),
    now = load(b),
    tally = (m) =>
      [...m.values()].reduce((t, r) => ((t[r.status] = (t[r.status] || 0) + 1), t), {});
  console.log("old", tally(old));
  console.log("new", tally(now));
  const worse = [],
    better = [],
    changed = [];
  for (const [k, r] of now) {
    const o = old.get(k);
    if (o === undefined) continue;
    // Pinned in the baseline but missing from the run counts as a change, not a pass.
    const diff = DATA.filter((d) => d in o && r[d] !== o[d]);
    const improved = rank(r.status) > rank(o.status);
    if (diff.length && !(opts.allowImproved && improved))
      changed.push(`${k}: ` + diff.map((d) => `${d} ${o[d]} -> ${r[d]}`).join(", "));
    if (o.status === r.status) continue;
    (improved ? better : worse).push(`${k}: ${o.status} -> ${r.status}`);
  }
  const gone = [...old.keys()].filter((k) => !now.has(k));
  console.log(`\n${worse.length} worse`);
  if (!opts.counts) worse.forEach((l) => console.log("  " + l));
  console.log(`${better.length} better`);
  if (!opts.counts) better.forEach((l) => console.log("  " + l));
  console.log(`${gone.length} ledgers missing from the new run`);
  if (!opts.counts) gone.forEach((l) => console.log("  " + l));
  console.log(`${changed.length} ledgers with changed rows or totals (if intended, update the baseline)`);
  if (!opts.counts) changed.forEach((l) => console.log("  " + l));
  return worse.length || gone.length || changed.length ? 1 : 0; // a ledger that disappeared is a regression too
}

// The page keeps its functions inside one closure; this exposes the ones the run needs.
const HOOK = `
    window.__exparsed=async function(name, b64, ocr){
      var bytes=Uint8Array.from(atob(b64), function(ch){ return ch.charCodeAt(0); });
      var file=new File([bytes], name), out=[];
      function report(rec, ledger, via){
        var L=lgFileLedger(rec);
        var posted=(L.rows||[]).filter(function(r){ return r.date && r.date!=='PENDING'; });
        out.push({ ledger:ledger, status:L.status, note:L.note||'', docKind:L.docKind||'', type:c.type, pages:(c.pages||[]).length, scanned:c.scanned||0, suspect:!!c.suspectText, rows:(L.rows||[]).length,
          credits:posted.reduce(function(t,r){ return t+(r.signed>0?r.signed:0); },0), debits:posted.reduce(function(t,r){ return t+(r.signed<0?-r.signed:0); },0), via:via,
          failed:(L.checks||[]).filter(function(k){ return k.result==='break'; }).map(function(k){ return k.check; }) });
      }
      var c;
      try{ c=await readFileContent(file); }
      catch(e){ return [{ ledger:name, status:'error', note:String(e&&e.message||e), via:'text' }]; }
      var rec=recFromContent(name, file.size, c); rec.blob=file;
      var recs=c.children ? c.children.map(function(k){ return [recFromContent(k.name, file.size, k.content), k.name]; }) : [[rec, name]];
      var needsOcr=ocr && !c.children && lgFileLedger(rec).status==='needs-ocr';
      var fallback=ocr && !c.children && !needsOcr && !!fileOcrNeed(rec).fallbackOcr;
      if(needsOcr || fallback){
        var r=await doOcrMac(rec);
        if(!r || !r.ok){
          // a fallback keeps its text reading: OCR failing does not make a read file unread
          if(fallback){ report(rec, name, 'text'); out[0].note=(out[0].note?out[0].note+'; ':'')+'OCR failed: '+(r&&r.message||'no result'); return out; }
          return [{ ledger:name, status:'needs-ocr', note:'OCR failed: '+(r&&r.message||'no result'), via:'ocr' }];
        }
        Object.assign(rec, { ocrMarkdown:r.text, ocrPages:r.pages||null, ocrSecs:r.secs, ocrStatus:'done', ocrProvider:'Mac OCR' });
        var kids=r.pages && lgAccountChildren(c, name, r.pages, { ocrStatus:'done', ocrProvider:'Mac OCR', ocrSecs:r.secs });
        recs=kids ? kids.map(function(k){ return [recFromContent(k.name, file.size, k.content), k.name]; }) : [[rec, name]];
        recs.forEach(function(p){ report(p[0], p[1], 'ocr'); });
        return out;
      }
      recs.forEach(function(p){ report(p[0], p[1], 'text'); });
      return out;
    };
  })();
  </script>`;

const PAGE = path.join(__dirname, "..", "..", "exparsed.html");
// The page's own drop-zone list (ACCEPTED_EXT), so the runner reads every type the page reads.
// A copy kept here left out md and markdown and skipped 423 corpus files (2026-11-11).
const EXT = (() => {
  const m = /ACCEPTED_EXT='([^']+)'/.exec(fs.readFileSync(PAGE, "utf8"));
  if (!m) throw new Error("exparsed.html: ACCEPTED_EXT not found; update the pattern in run.js");
  return new RegExp("\\.(" + m[1] + ")$", "i");
})();
// Skips dot entries (.claude, .DS_Store) and any folder listed in skip.
const walk = (d, skip = []) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .filter((e) => !e.name.startsWith(".") && !skip.includes(path.join(d, e.name)))
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(d, e.name), skip)
        : EXT.test(e.name)
          ? [path.join(d, e.name)]
          : [],
    );

// Serves the hooked page at http://127.0.0.1:<port>/exparsed.html (ephemeral port, loopback only).
// Every response says Connection: close, and close() also drops any socket still open, so an idle
// keep-alive socket left by Chromium never holds server.close() (and the process) open after a run.
function servePage(file) {
  const http = require("http");
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && new URL(req.url, "http://127.0.0.1").pathname === "/exparsed.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Connection: "close" });
      res.end(fs.readFileSync(file));
    } else {
      res.writeHead(404, { Connection: "close" });
      res.end();
    }
  });
  const close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () =>
      resolve({ server, close, url: "http://127.0.0.1:" + server.address().port + "/exparsed.html" }),
    );
  });
}

async function run(dir, outFile, opts) {
  const { chromium } = require("playwright");
  const html = fs.readFileSync(PAGE, "utf8");
  const end = html.lastIndexOf("\n  })();\n  </script>");
  if (end < 0)
    throw new Error(
      'exparsed.html: closing "})();" of the main script not found; update HOOK placement',
    );
  const page = path.join(path.dirname(outFile), ".exparsed-hooked.html");
  fs.writeFileSync(
    page,
    html.slice(0, end) +
      HOOK +
      html.slice(end + "\n  })();\n  </script>".length),
  );

  const done = new Set(
    fs.existsSync(outFile)
      ? fs
          .readFileSync(outFile, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l).file)
      : [],
  );
  const only =
    opts.only &&
    new Set(
      fs
        .readFileSync(opts.only, "utf8")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    );
  const todo = walk(dir, opts.skip).filter((f) => {
    const rel = path.relative(dir, f);
    return (
      !done.has(rel) && (!only || only.has(rel) || only.has(path.basename(f)))
    );
  });
  console.log(
    `${todo.length} files to read (${done.size} already in ${outFile})`,
  );

  let browser, served = null;
  try {
    try {
      browser = await chromium.launch({ channel: "chrome" });
    } catch {
      browser = await chromium.launch();
    }
    // Mac OCR answers only a local Origin, so --ocr loads the page over loopback HTTP
    if (opts.ocr) served = await servePage(page);
    const url = served ? served.url : "file://" + path.resolve(page),
      limit = opts.ocr ? 600e3 : 120e3;
    const open = async () => {
      const p = await browser.newPage();
      await p.goto(url);
      await p.waitForFunction(() => window.__exparsed);
      return p;
    };
    let next = 0,
      n = 0;
    const worker = async () => {
      let p = await open();
      while (next < todo.length) {
        const f = todo[next++],
          rel = path.relative(dir, f);
        let res;
        const timer = new Promise((r) => setTimeout(() => r(null), limit));
        try {
          res = await Promise.race([
            p.evaluate(
              ([n, b, o]) => window.__exparsed(n, b, o),
              [
                path.basename(f),
                fs.readFileSync(f).toString("base64"),
                !!opts.ocr,
              ],
            ),
            timer,
          ]);
        } catch (e) {
          res = [
            {
              ledger: path.basename(f),
              status: "error",
              note: String(e.message).split("\n")[0],
            },
          ];
        }
        if (!res) {
          res = [
            {
              ledger: path.basename(f),
              status: "timeout",
              note: `over ${limit / 1000}s`,
            },
          ];
          await p.close().catch(() => {});
          p = await open();
        }
        fs.appendFileSync(
          outFile,
          res.map((r) => JSON.stringify({ file: rel, ...r })).join("\n") + "\n",
        );
        if (++n % 25 === 0 || n === todo.length)
          console.log(`${n}/${todo.length}`);
      }
      await p.close();
    };
    await Promise.all(
      Array.from({ length: Math.min(opts.workers, todo.length) || 1 }, worker),
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (served) await served.close();
    fs.rmSync(page, { force: true });
  }
}

// Copies inbox files into CORPUS/REGRESSION. An identical file already there is skipped; a
// different file with a taken name gets a " (n)" suffix. Returns the number copied.
function promote() {
  let n = 0;
  for (const src of walk(INBOX)) {
    let dst = path.join(CORPUS, "REGRESSION", path.relative(INBOX, src));
    const ext = path.extname(dst), stem = dst.slice(0, dst.length - ext.length);
    for (let i = 2; fs.existsSync(dst) && !fs.readFileSync(dst).equals(fs.readFileSync(src)); i++)
      dst = `${stem} (${i})${ext}`;
    if (fs.existsSync(dst)) continue;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    n++;
  }
  return n;
}

// Counts-only summary of one run (ticket 25 in uw-planning): file and page counts, text layer
// versus scan, and nothing that names a file. Rows are run() lines, one per ledger; a file split
// into several account ledgers counts once. Text versus scan is an estimate from the text layer.
function summarize(rows) {
  const files = new Map();
  for (const r of rows) if (!files.has(r.file)) files.set(r.file, r);
  const pdf = { text: 0, scan: 0, mixed: 0, uncertain: 0 }, pp = [];
  let other = 0, total = 0, scanned = 0;
  for (const r of files.values()) {
    const isPdf = r.type === "pdf" || (!r.type && /\.pdf$/i.test(r.file));
    if (!isPdf) { other++; continue; }
    if (!(r.pages > 0) || r.suspect) pdf.uncertain++;
    else if (!r.scanned) pdf.text++;
    else if (r.scanned >= r.pages) pdf.scan++;
    else pdf.mixed++;
    if (r.pages > 0) { pp.push(r.pages); total += r.pages; scanned += r.scanned || 0; }
  }
  pp.sort((a, b) => a - b);
  const at = (q) => (pp.length ? pp[Math.ceil(q * pp.length) - 1] : 0);
  return {
    note: "estimate from each PDF's text layer; mixed and uncertain files listed apart",
    files: files.size, other, pdf,
    pages: { total, scanned, perFile: { files: pp.length, min: pp[0] || 0, median: at(0.5), mean: pp.length ? +(total / pp.length).toFixed(1) : 0, p90: at(0.9), max: pp[pp.length - 1] || 0 } },
  };
}

// Reads a folder into a temporary file, prints only the summary, then deletes the temporary file.
async function counts(dir, opts) {
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "exparsed-counts-"));
  try {
    const out = path.join(tmp, "run.jsonl");
    await run(dir, out, opts);
    const rows = fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    console.log(JSON.stringify(summarize(rows), null, 2));
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const tally = (f) =>
  fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    .reduce((t, r) => ((t[r.status] = (t[r.status] || 0) + 1), t), {});
// Reconciled count over ledgers that are bank statements.
const score = (t) => {
  const all = Object.values(t).reduce((s, v) => s + v, 0);
  return `reconciled ${t.verified || 0}/${all - (t["not-statement"] || 0)} ledgers (not-statement excluded)`;
};

async function loop(mode, opts) {
  fs.mkdirSync(RESULTS, { recursive: true });
  const base = path.join(RESULTS, "corpus-baseline.jsonl");
  if (mode === "inbox") {
    const out = path.join(RESULTS, "inbox.jsonl");
    fs.rmSync(out, { force: true });
    await run(INBOX, out, opts);
    const rows = fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    rows.filter((r) => r.status !== "verified")
      .forEach((r) => console.log(`FAIL  ${r.ledger}: ${r.status}${r.note ? " (" + r.note.slice(0, 100) + ")" : ""}`));
    console.log(score(tally(out)), tally(out));
    return 0;
  }
  if (mode === "promote") console.log(`promoted ${promote()} inbox files into ${path.join(CORPUS, "REGRESSION")}`);
  const out = path.join(RESULTS, "corpus.jsonl");
  if (!opts.resume) fs.rmSync(out, { force: true });
  await run(CORPUS, out, { ...opts, skip: [path.join(CORPUS, "tests")] });
  console.log(score(tally(out)));
  if (!fs.existsSync(base)) {
    fs.copyFileSync(out, base);
    console.log("no baseline yet: this run saved as " + base);
    return 0;
  }
  console.log("baseline " + score(tally(base)));
  const code = compare(base, out, { allowImproved: mode === "promote" });
  if (opts.saveBaseline || (mode === "promote" && code === 0)) {
    fs.copyFileSync(out, base);
    console.log("baseline saved");
  } else if (mode === "promote") console.log("baseline NOT saved: fix the worse, missing or changed ledgers, then promote again");
  return code;
}

const a = process.argv.slice(2);
const opt = (k) => {
  const i = a.indexOf(k);
  return i < 0 ? null : a[i + 1];
};
const fail = (e) => {
  console.error(e);
  process.exit(1);
};
if (require.main !== module) module.exports = { compare, summarize, servePage };
else if (a[0] === "compare") process.exit(compare(a[1], a[2], { counts: a.includes("--counts") }));
else if (a[0] === "counts" && a[1])
  counts(a[1], { ocr: false, workers: +(opt("--workers") || 4) }).then((c) => process.exit(c), fail);
else if (["inbox", "corpus", "promote"].includes(a[0]))
  loop(a[0], {
    ocr: a.includes("--ocr"),
    workers: +(opt("--workers") || 8),
    resume: a.includes("--resume"),
    saveBaseline: a.includes("--save-baseline"),
  }).then((c) => process.exit(c), fail);
else if (a.length < 2) {
  console.error(
    "usage: node tests/batch/run.js inbox | corpus [--resume] [--save-baseline] | promote   [--ocr] [--workers 8]\n       node tests/batch/run.js <dir> <out.jsonl> [--ocr] [--workers 4] [--only list.txt]\n       node tests/batch/run.js compare <old.jsonl> <new.jsonl> [--counts]\n       node tests/batch/run.js counts <dir> [--workers 4]   (prints counts only, no file names)",
  );
  process.exit(2);
} else
  run(a[0], a[1], {
    ocr: a.includes("--ocr"),
    workers: +(opt("--workers") || 4),
    only: opt("--only"),
  }).catch(fail);
