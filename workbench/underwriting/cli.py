#!/usr/bin/env python3
"""Run the workbench engine headless, exactly as exparsed does: prints page_run()'s JSON.

python3.13 workbench/underwriting/cli.py LEDGER_V1.json [--judgments J.json] [--owner NAME]...
Exit 0 when ok, 1 when not (or a file cannot be read), 2 on a usage error.
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "adapter"))
import exparsed_adapter  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("ledger")
    ap.add_argument("--judgments")
    ap.add_argument("--owner", action="append", default=[])
    args = ap.parse_args(argv)
    try:
        ledger = Path(args.ledger).read_text(encoding="utf-8")
        judgments = Path(args.judgments).read_text(encoding="utf-8") if args.judgments else None
    except (OSError, UnicodeDecodeError) as err:
        print(json.dumps(dict(ok=False, error=f"{type(err).__name__}: {err}")))
        return 1
    out = exparsed_adapter.page_run(ledger, judgments, tuple(args.owner))
    print(out)
    return 0 if json.loads(out)["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
