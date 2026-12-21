#!/usr/bin/env bash
# Every check for surge-workbench: bash scripts/check.sh
# The fast suite: Workbench unit and policy tests, the standalone Review Desk, and the standalone
# parser, underwriting engine and OCR endpoint tests. The Chromium suite (workbench e2e with Pyodide)
# is slower; CI runs it as the "browser" job (see .github/workflows/ci.yml and docs/TESTING.md).
# Set PYTHON to pick the interpreter (CI uses 3.12).
set -euo pipefail
cd "$(dirname "$0")/.."

[ -x .venv/bin/python ] || "${PYTHON:-python3}" -m venv .venv
.venv/bin/python -m pip install -q --disable-pip-version-check jsonschema==4.25.1
PY=.venv/bin/python
# The node tests call python3 by name, so the venv must come first.
export PATH="$PWD/.venv/bin:$PATH"

npm --prefix workbench test
"$PY" workbench/tests/policy/test_guide.py
npm --prefix review-desk test
node exparsed/tests/run-node.js
"$PY" -m unittest discover -s exparsed/underwriting/tests
"$PY" exparsed/tests/test_mac_ocr_server.py

echo "check.sh: all checks passed"
