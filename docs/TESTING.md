# Test the repository

Run commands from the repository root unless a command changes directories. Use Node.js 22.12 or later, npm, and Python 3.10 or later. The restore check used Node.js 26.12 and Python 3.11.

## Local logic tests

```sh
npm --prefix workbench test
python3 workbench/tests/policy/test_guide.py
python3 workbench/underwriting/bundle.py --check
node exparsed/build.mjs --check
npm --prefix review-desk test
node exparsed/tests/run-node.js
node exparsed/tests/batch/node.test.js
python3 -m unittest discover -s exparsed/underwriting/tests
python3 exparsed/tests/test_mac_ocr_server.py
```

Use your Python 3.10+ executable in place of `python3.12` if needed. The OCR endpoint tests use a fake Vision worker on a loopback port. The standalone schema test uses the optional Python package `jsonschema`.

`exparsed/tests/edge.js` holds synthetic layout tests, among them:

- `E-FIS`: mainframe summary (`LAST STATEMENT` / `THIS STATEMENT`, right-half credit and debit totals) and a glued check gap (`6229*09/04`).
- `E-HSUM`: horizontal `Summary of Account(s)` with a masked account (`****1234`) and `Type`, `Fees` and `Interest Paid` columns.
- `E-WFPR`: online printout with a dotted account mask (`...4321`) and pending rows.
- `E-CKIMG`: check-image caption after daily balances is not read as rows.
- `E-WSTAR`, `E-FUB`, `E-USB-ACCT` and `E-FLG-MTD`: synthetic regional-bank layouts cover service-charge tie-outs, dated balances, account-versus-card identification, and year anchoring for yearless statement rows.

`exparsed/tests/layouts.js` holds invented statements on the layouts of a December 2026 batch of failing files: lists that repeat the activity table, several accounts or months in one file, online activity over several lines a row, and Mac OCR damage. `exparsed/tests/sharpen.js` covers the second round of a larger reading of a scan (`lgSharpen`): a line is taken only when the statement then verifies in full, a tie takes neither line, and a failure or a cancel keeps the first reading.

Use the headless CLIs with `node exparsed/cli/parse-ledger.mjs <file.csv|file.tsv>` and `python3 exparsed/underwriting/cli.py <LEDGER_V1.json>`. The packet CLI accepts `--packet <deal-packet-v1.json>` for `deal-packet-v1` validation.

Run `node exparsed/cli/parse-ledger.mjs --full-pack <file> [more files]` to export `exparsed-full-pack-v1`. The Node API `parseFullPack(...)` produces the same format in one extraction pass. The `run-node.js` runner includes `packet.js`.

## Synthetic regression tests for audit fixes

- In `exparsed/tests/edge.js`, `E-CARRY` checks that imported status cannot override checks from transaction rows. It also covers exports that omit all rows.
- In the same file, `E-BOUNDS` covers parser ReDoS, balance order, HTML tables, Markdown separators, dates, and printed summaries. It exercises `lgBalanceChain`, `lgHtmlTablesToPipes`, `isMdSep`, `lgOfxDate`, `lgDays`, and `lgPrintedExtras`.
- `exparsed/tests/batch/node.test.js` checks intake limits for ZIP expansion and merged cells. It checks that the next file loads after a ZIP rejection.
- The same suite counts reads, opens, and OCR calls for a single pass. It checks prototype-safe bare filenames, duplicate-name refusal, and account identity across filename collisions. It verifies an 11-case evidence-preservation matrix through `exparsed/underwriting/adapter/exparsed_adapter.py`.
- `exparsed/tests/test_mac_ocr_server.py` checks worker timeout, restart, and recovery after oversized input. It uses a fake worker. The pixel and reread caps in `exparsed/mac_ocr.swift` require separate verification with the native helper.
- `exparsed/tests/browser/mac-own-server.js` (macOS only, takes no URL) starts `exparsed/mac_ocr_server.py` on a free port. It checks that the page it serves uses that server for Mac OCR, that a page from another server keeps port 8091, and that an address saved in Settings wins.
- `exparsed/underwriting/tests/test_bounds.py` checks that the engine rejects non-finite values and excessive date spans. It compares business-day calculations with a daily count.
- With **Redact before export** on, `exparsed/tests/browser/packet-e2e.js` checks that the underwriting audit and HTML report omit the synthetic email address.
- The same script compares browser and Node `parseFullPack` output with redaction on and off. It also compares `trueRevenueMonthlyCents` after underwriting. It checks hand-calculated synthetic expectations, handles expected export alerts, and verifies refusal of duplicate filenames on statements without account identifiers.

## Chromium tests

Install the locked test packages and the matching Chromium build.

```sh
cd workbench
npm ci
npx playwright install chromium
```

The report test needs five files from the pinned Pyodide runtime. In the same terminal, fetch those files and check their digests.

```sh
set -e
export PYODIDE_DIR="$PWD/../.cache/pyodide-0.27.2"
mkdir -p "$PYODIDE_DIR"
for file in pyodide.js pyodide.asm.js pyodide.asm.wasm python_stdlib.zip pyodide-lock.json; do
  curl -fLsS "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/$file" -o "$PYODIDE_DIR/$file"
done
(cd "$PYODIDE_DIR" && shasum -a 256 -c ../../docs/pyodide-0.27.2.sha256)
npm run e2e -- --workers=4
```

Playwright starts a loopback server on port 4181. It injects the local Pyodide files for the report test. Other browser libraries can still require network access. Without `PYODIDE_DIR`, Playwright skips every test that runs underwriting in the browser. The full run should show **147 passed** and zero skipped.

For standalone exparsed browser scripts, set `NODE_PATH` to the absolute path of `workbench/node_modules` after installation. Each script in `exparsed/tests/browser/` accepts a page URL. The packet browser check runs with `NODE_PATH=workbench/node_modules node exparsed/tests/browser/packet-e2e.js <page URL>`. Set `PYODIDE_DIR` to use local Pyodide files. The `exparsed/tests/ai.js` checks A23–A30 cover packet questions, answer fields, packet summaries, and the standalone HTML report.

## Results for this handoff

| Suite | Result |
| --- | --- |
| Workbench Node tests | 105 passed |
| Workbench guide policy | 21 passed |
| Workbench Chromium | 147 passed |
| Standalone Desk Node tests | 25 passed |
| Standalone exparsed parser | 580 passed |
| Standalone exparsed underwriting | 104 run: 103 passed, 1 skipped (no jsonschema) |
| Standalone exparsed sample ledgers | 0 worse, 0 changed against `samples-baseline.jsonl` |
| Standalone exparsed browser scripts | 9 of 9 pass, including `pinned-downloads.js` |
| Mac OCR endpoints | 17 passed with fake Vision workers (with and without the `caps` command) |
| Mac OCR helper (local macOS only) | new and `HEAD` builds read the synthetic Courier page alike, line for line; 360 dpi, a refused dpi and `caps` answer as specified |

The workbench and standalone suites share some cases. These results cover synthetic data. No private corpus (`EXPARSED_CORPUS`) run was performed for the readers by position (summary pairing and inferred columns): none is on the machine these results came from. Native Vision recognition ran only on that one synthetic page, on this Mac (CI runs on Ubuntu and never builds the helper). This handoff has no live AI, scanned-statement corpus, hosted deployment, or full policy-parity test result.

## GitHub Actions

Pull requests to `main` and pushes to `main` run two checks on Ubuntu.
**Application tests** runs the Node and Python suites with the JSON Schema validator installed.
**Browser tests** verifies the five Pyodide files and runs Chromium with synthetic statements.
A skipped or flaky browser test fails the check. Each job has read-only repository access.
