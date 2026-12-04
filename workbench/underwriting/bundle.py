#!/usr/bin/env python3
"""Build workbench/exparsed/underwriting-sources.json, the bundle exparsed loads into Pyodide, from exparsed/underwriting/.

python3.13 workbench/underwriting/bundle.py --write   # rewrite the bundle and print its SRI hash for index.html
python3.13 workbench/underwriting/bundle.py --check   # exit 1 unless the bundle matches these files byte for byte
"""
import argparse
import base64
import hashlib
import json
import sys
from pathlib import Path

WORKBENCH = Path(__file__).resolve().parents[1]
SRC = WORKBENCH.parent / "exparsed" / "underwriting"  # the one engine source; the Workbench only bundles it
BUNDLE = WORKBENCH / "exparsed" / "underwriting-sources.json"
KEYS = ("engine/uw.py", "checker/validate_report.py", "adapter/exparsed_adapter.py")


def build(root=SRC):
    d = {}
    for k in KEYS:
        text = (root / k).read_bytes().decode("utf-8")  # strict: invalid UTF-8 (and so a lone surrogate) raises
        if "\r" in text:
            raise ValueError(f"{k}: carriage return; the bundle is LF only")
        d[k] = text
    # Python's default separators; integrity-pins.test.mjs rebuilds the same bytes in Node.
    return json.dumps(d, ensure_ascii=False).encode("utf-8")


def sri(data):
    return "sha256-" + base64.b64encode(hashlib.sha256(data).digest()).decode()


def check(root=SRC, bundle=BUNDLE):
    """None when the bundle matches; otherwise what differs."""
    want, have = build(root), bundle.read_bytes()
    if want == have:
        return None
    try:
        old = json.loads(have)
    except ValueError:
        return f"{bundle.name} is not JSON"
    for k in KEYS:
        if old.get(k) != (root / k).read_text(encoding="utf-8"):
            return f"{k} differs"
    return "bytes differ (key order or serialization)"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if args.write:
        data = build()
        BUNDLE.write_bytes(data)
        print(sri(data))
        return 0
    problem = check()
    print(f"FAIL: {problem}" if problem else "OK", file=sys.stderr if problem else sys.stdout)
    return 1 if problem else 0


if __name__ == "__main__":
    sys.exit(main())
