# Test the repository

Run commands from the repository root unless a command changes directories. Use Node.js 22.12 or later, npm, and Python 3.10 or later. The restore check used Node.js 26.12 and Python 3.11.

## Local logic tests

```sh
npm --prefix workbench test
python3 workbench/tests/policy/test_guide.py
npm --prefix review-desk test
node exparsed/tests/run-node.js
python3 -m unittest discover -s exparsed/underwriting/tests
python3 exparsed/tests/test_mac_ocr_server.py
```

Use your Python 3.10+ executable in place of `python3.12` if needed. The OCR endpoint tests use a fake Vision worker on a loopback port. The standalone schema test uses the optional Python package `jsonschema`.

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

Playwright starts a loopback server on port 4181. It injects the local Pyodide files for the report test. Other browser libraries can still require network access. Without `PYODIDE_DIR`, Playwright skips the complete underwriting test and the five tests that change a Pyodide file. The full run should show **68 passed** and zero skipped.

For standalone exparsed browser scripts, set `NODE_PATH` to the absolute path of `workbench/node_modules` after installation. Each script in `exparsed/tests/browser/` accepts a page URL.

## Results for this handoff

| Suite | Result |
| --- | --- |
| Workbench Node tests | 47 passed |
| Workbench guide policy | 6 passed |
| Workbench Chromium | 68 passed |
| Standalone Desk Node tests | 25 passed |
| Standalone exparsed parser | 285 passed |

The following results come from earlier checks.

| Suite | Earlier result |
| --- | --- |
| Standalone exparsed sample ledgers | 0 worse, 0 changed against `samples-baseline.jsonl` |
| Standalone exparsed browser scripts | 9 of 9 pass, including `pinned-downloads.js` |
| Standalone exparsed underwriting | 131 passed, 1 skipped because the test environment lacked the optional schema validator |
| Mac OCR endpoints | 7 passed with a fake Vision worker |

The workbench and standalone suites share some cases. These results cover synthetic data. This handoff has no live AI, native Vision recognition, hosted deployment, or full policy-parity test result.

## GitHub Actions

Pull requests to `main` and pushes to `main` run two checks on Ubuntu.
**Application tests** runs the Node and Python suites with the JSON Schema validator installed.
**Browser tests** verifies the five Pyodide files and runs Chromium with synthetic statements.
A skipped or flaky browser test fails the check. Each job has read-only repository access.
