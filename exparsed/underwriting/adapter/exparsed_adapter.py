#!/usr/bin/env python3
"""Convert an Exparsed `ledger-v1` export into the engine's normalized ledger (schemas/ledger.schema.json).

Format read from a real export (27 Oct 2026):
- files[]: one per source document, with accountLast4, period {start, end}, status, checks[], rows[].
- rows[]: "date|section|amount|balance|page|description" plus "|type" on printouts. Printouts list
  newest first. amount is signed (+credit / -debit); balance is the bank-printed running balance or
  empty. date "PENDING" marks unposted rows.
- computed[]: per-account arithmetic Exparsed derived from verified rows (kept as a cross-check only).

Usage: python adapter/exparsed_adapter.py EXPARSED_LEDGER.json [--owner "Jane Doe"] > normalized.json
exparsed.html calls page_run() through Pyodide.
"""

import argparse
import functools
import hashlib
import json
import sys
import traceback
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "engine"))  # for `import uw`

# Exparsed file status -> V2.2 Table 1 verdict (see the export's own `note` for each status).
STATUS = {
    "verified": "Pass",
    "partial": "Unverified",
    "untestable": "Unverified",
    "breaks": "Break",
    "unparsed": "Unverified",
    "needs-ocr": "Unverified",
}
# Page document kinds the engine reads as evidence (gaps D6, L11, L13). Other kinds (applications,
# credit reports, IDs) carry personal data and no financing terms, so they stay out.
DOC_KINDS = {
    "funding contract": "funding_contract",
    "payoff / funder letter": "payoff_letter",
    "merchant processing statement": "processor_statement",
    "payment processor report": "processor_report",
}
DOC_TEXT_CAP = 40000  # characters per document sent to the model; quotes are checked against the same text
HOLIDAY_RULE = "fed-v1 (Sun->Mon, Sat not observed)"


def fed_holidays(year):
    """Federal Reserve holidays: a fixed date on Sunday moves to Monday; on Saturday the Fed does not observe it."""
    def nth(month, weekday, n):  # n-th weekday of the month; n=-1 is the last
        d = date(year, month + (n < 0), 1) - timedelta(days=1) if n < 0 else date(year, month, 1)
        step = -1 if n < 0 else 1
        while d.weekday() != weekday:
            d += timedelta(days=step)
        return d + timedelta(weeks=n - 1 if n > 0 else n + 1)
    fixed = [date(year, m, d) for m, d in ((1, 1), (6, 19), (7, 4), (11, 11), (12, 25))]
    days = [d + timedelta(days=1) if d.weekday() == 6 else d for d in fixed if d.weekday() != 5]
    days += [nth(1, 0, 3), nth(2, 0, 3), nth(5, 0, -1), nth(9, 0, 1), nth(10, 0, 2), nth(11, 3, 4)]
    return sorted(d.isoformat() for d in days)


def computed_acct(a):
    """The page keys an unnumbered file's computed figures "unknown:<name>"; this adapter keys that file "file <name>"."""
    return f"file {a[8:]}" if a.startswith("unknown:") else a


def fail(msg):
    sys.exit(f"adapter: {msg}")


def period(f):
    """Statement period, or the span of posted row dates when Exparsed found no printed period."""
    if f.get("period"):
        return dict(start=f["period"]["start"], end=f["period"]["end"])
    dates = sorted(line.split("|", 1)[0] for line in f["rows"] if not line.startswith("PENDING"))
    if not dates:
        fail(f"{f['name']}: no period and no posted rows")
    return dict(start=dates[0], end=dates[-1])


@functools.lru_cache(maxsize=2)
def normalized(ledger_text, owners=()):
    """ledger-v1 text -> engine ledger bytes. Cached: the page calls page_run twice per Run."""
    import uw

    return uw.canonical_ledger_bytes(convert(json.loads(ledger_text), list(owners)))


def page_run(ledger_text, judgments_text=None, owners=()):
    """Entry point for exparsed.html (Pyodide). Returns JSON text; never raises."""
    try:
        import uw
    except Exception as err:  # a missing or broken engine file must still answer in JSON
        return json.dumps(dict(ok=False, error=f"{type(err).__name__}: engine did not load: {err}"))
    try:
        r = uw.underwrite(normalized(ledger_text, tuple(owners)), json.loads(judgments_text) if judgments_text else None)
        return json.dumps(
            dict(ok=True, status=r.status, open_questions=r.open_questions, questions=r.questions, report=r.report, audit=r.audit,
                 tables=[dict(title=title, columns=headers, rows=[[uw.cell(v) for v in row] for row in rows])
                         for (title, headers), rows in zip(uw.SPEC, uw.tables(r.audit))]),
            default=uw.jsonable,
        )
    except (uw.UWError, SystemExit) as err:
        return json.dumps(dict(ok=False, error=str(err)))
    except Exception as err:  # a bug or an export shape the adapter does not know: say where
        frame = traceback.extract_tb(err.__traceback__)[-1]
        return json.dumps(dict(ok=False, error=f"{type(err).__name__}: {err} ({Path(frame.filename).name}:{frame.lineno})"))

def convert(src, owners):
    if src.get("format") != "ledger-v1":
        fail(f"expected format ledger-v1, got {src.get('format')!r}")
    import uw

    by_acct, unread, documents = defaultdict(list), [], []
    # V1.7 R1: one SOURCE record per supplied file, read or not, in export order.
    sources = {
        id(f): dict(
            source_id=f["name"], account_id=None, period=None, extraction_status=f.get("status") or "no rows",
            checks_passed=[c["check"] for c in f.get("checks", []) if c.get("result") == "pass"],
            checks_failed=[c["check"] for c in f.get("checks", []) if c.get("result") != "pass"],
            rows=0, pending=0, zero=0, flags=list((f.get("provenance") or {}).get("flags", [])),
            rows_omitted=f.get("rowsOmitted"),  # rows the page dropped as copies of another file's dates
        )
        for f in src["files"]
    }
    for f in src["files"]:
        # V1.7 section 1: every supplied file stays in the inventory, read or not.
        if f.get("docKind"):
            unread.append(dict(name=f["name"], reason=f"{f['docKind']}; not a bank statement", statement=False))
            text = f.get("markdown") or ""
            if f["docKind"] in DOC_KINDS and text.strip():
                doc_id = f["name"] if f["name"] not in {d["doc_id"] for d in documents} else f"{f['name']} #{len(documents) + 1}"
                documents.append(dict(doc_id=doc_id, kind=DOC_KINDS[f["docKind"]], text=text[:DOC_TEXT_CAP],
                                      truncated=len(text) > DOC_TEXT_CAP))
            continue
        if (not f.get("rows") and not (f.get("status") == "verified" and f.get("class") == "statement" and f.get("period") and f.get("summary"))) or f.get("status") in ("needs-ocr", "unparsed"):
            unread.append(dict(name=f["name"], reason=f"Exparsed status {f.get('status', 'no rows')}", statement=True))
            continue
        # Group on accountKey, the page's account identity: two different account numbers that end
        # in the same four digits get different keys. accountLast4 is for display; exports made
        # before accountKey existed fall back to it. No printed account number: the file stands
        # alone as its own account.
        by_acct[f.get("accountKey") or f.get("accountLast4") or f"file {f['name']}"].append(f)
    verified_periods = []
    accounts, txns, pending_rows, same_key = [], [], [], defaultdict(list)
    for last4, files in by_acct.items():
        verdicts = [STATUS.get(f["status"], "Unverified") for f in files]
        worst = next(v for v in uw.WORST_ORDER if v in verdicts)
        notes, pending, zero, seen = [], 0, 0, Counter()
        for f in files:
            # A check that could not run, or that asks for review, is not a failure: name each kind apart
            # so Table 1 never reports an untested check as failed.
            checks = f.get("checks", [])
            failed = [c["check"] for c in checks if c.get("result") == "break"]
            not_run = [c["check"] for c in checks if c.get("result") == "untestable"]
            review = [c["check"] for c in checks if c.get("result") not in ("pass", "break", "untestable")]
            notes.append(
                f"{f['name']}: Exparsed {f['status']}"
                + (f", failed: {', '.join(failed)}" if failed else "")
                + (f", not testable: {', '.join(not_run)}" if not_run else "")
                + (f", to review: {', '.join(review)}" if review else "")
                + (
                    f", flags: {', '.join(f['provenance']['flags'])}"
                    if (f.get("provenance") or {}).get("flags")
                    else ""
                )
            )
            rec = sources[id(f)]
            rec.update(account_id=last4, period=period(f))
            cols = f["columns"].split("|")
            if cols[:6] != ["date", "section", "amount", "balance", "page", "description"] or cols[6:] not in ([], ["type"]):
                fail(f"{f['name']}: unexpected columns {f['columns']}")
            # The description may itself hold "|": split the fixed columns from the left, type from the right.
            rows = []
            for n, line in enumerate(f["rows"], 1):
                head = line.split("|", 5)
                desc = head[5]
                if len(cols) == 7 and "|" in desc:  # lgRowStr drops an empty type; it maps "|" in descriptions to "/"
                    desc = desc.rsplit("|", 1)[0]
                rows.append(dict(zip(cols[:5], head[:5]), description=desc, row=n))
            summary = f.get("summary") or {}
            span = f.get("period") or {}
            posted = [r for r in rows if r["date"] != "PENDING"]
            if (f.get("class") == "statement" and f["status"] == "verified" and span
                and not any(f.get(k) for k in ("rowsOmitted", "unclaimedLines", "reviewPages", "accountUnresolved", "coverageFlags"))
                and all(span["start"] <= r["date"] <= span["end"] for r in posted)
                and all(summary.get(k) is not None for k in ("beginning", "ending"))):
                opening = Decimal(str(summary["beginning"]))
                closing = Decimal(str(summary["ending"]))
                difference = opening + sum((Decimal(r["amount"]) for r in posted), Decimal(0)) - closing
                rec["balance_difference"] = str(difference)
                if abs(difference) <= Decimal("0.05"):
                    verified_periods.append(dict(account=last4, **span, opening=str(opening), closing=str(closing), source=f["name"]))
            dated = [r["date"] for r in rows if r["date"] != "PENDING"]
            if dated and dated[0] > dated[-1]:
                rows.reverse()  # printouts list newest first; the engine wants posting order
            for r in rows:
                if r["date"] == "PENDING":
                    # V1.7 S3: a pending row is a non-cleared observation, never a transaction.
                    pending += 1
                    rec["pending"] += 1
                    pending_rows.append(dict(account_id=last4, amount=r["amount"], description=r["description"],
                                             source_ref=f"{f['name']} p{r['page']} r{r['row']}"))
                    continue
                amt = Decimal(r["amount"])
                if amt == 0:
                    zero += 1
                    rec["zero"] += 1
                    continue
                rec["rows"] += 1
                key = "|".join(
                    (last4, r["date"], r["amount"], r["balance"], r["description"])
                )
                seen[key] += 1
                same_key[key].append(f"{last4}-" + hashlib.sha1(f"{key}|{seen[key]}".encode()).hexdigest()[:12])
                txns.append(
                    dict(
                        txn_id=f"{last4}-"
                        + hashlib.sha1(f"{key}|{seen[key]}".encode()).hexdigest()[:12],
                        account_id=last4,
                        date=r["date"],
                        amount=str(abs(amt)),
                        direction="credit" if amt > 0 else "debit",
                        description=r["description"],
                        balance=r["balance"] or None,
                        source_ref=f"{f['name']} p{r['page']} r{r['row']}",
                    )
                )
        if pending:
            notes.append(f"{pending} pending row(s) excluded")
        if zero:
            notes.append(f"{zero} zero-amount row(s) excluded")
        notes += [
            n
            for c in src.get("computed", [])
            if computed_acct(c["account"]) == last4
            for n in c.get("notes", [])
        ]
        shown = files[0].get("accountLast4")
        unresolved = [f"{f['name']}: account {f['accountUnresolved']}" for f in files if f.get("accountUnresolved")]
        accounts.append(
            dict(
                account_id=last4,
                # A file without a printed account number is labelled by its file name.
                name=last4[5:] if last4.startswith("file ") else "Account",
                last4="----" if last4.startswith("file ") or not shown else shown,
                integrity=worst,
                integrity_note="; ".join(unresolved + notes),
                statements=[period(f) for f in files],
            )
        )
    if not accounts:
        fail("no statement files with rows")
    # Search windows cross year ends, so holidays cover a year either side of every statement and posted date.
    years = [int(d[:4]) for a in accounts for p in a["statements"] for d in (p["start"], p["end"])]
    years += [int(t["date"][:4]) for t in txns]
    if not 2000 <= min(years) <= max(years) <= 2100:
        fail(f"statement years {min(years)}-{max(years)} are outside 2000-2100")
    return dict(
        schema="uw-ledger/1",
        owner_names=owners,
        holidays=[h for y in range(min(years) - 1, max(years) + 2) for h in fed_holidays(y)],
        holiday_rule=HOLIDAY_RULE,
        verified_periods=verified_periods,
        sources_unread=unread,
        accounts=accounts,
        transactions=txns,
        pending_observations=pending_rows,
        sources=list(sources.values()),
        # V1.7 S7: identical rows stay distinct transactions; this lists them with their source rows.
        duplicate_crosswalk=[dict(txn_ids=ids, note="identical rows kept as distinct transactions")
                             for ids in same_key.values() if len(ids) > 1],
        documents=documents,
        # Exparsed's own gross credits per month; the engine cross-checks its sums against them.
        exparsed_computed=[
            dict(account=computed_acct(c["account"]), month=m["month"], gross_inflows=m["grossInflows"], partial=m.get("partial", False))
            for c in src.get("computed", [])
            for m in c.get("months", [])
            if m.get("grossInflows") is not None
        ],
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("ledger")
    ap.add_argument("--owner", action="append", default=[])
    args = ap.parse_args()
    import uw

    with open(args.ledger, encoding="utf-8") as fh:
        sys.stdout.buffer.write(uw.canonical_ledger_bytes(convert(json.load(fh), args.owner)))
