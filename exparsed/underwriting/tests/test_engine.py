#!/usr/bin/env python3
"""Regression tests for engine/uw.py. Run: python -m unittest discover -s tests -v"""

import copy
import importlib.util
import json
import sys
import types
import unittest
from unittest import mock
from datetime import date
from decimal import Decimal as D
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "engine"))
import uw  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
LEDGER = json.loads((FIX / "sample_ledger.json").read_text())
JUDGMENTS = json.loads((FIX / "sample_judgments.json").read_text())


def raw(led):
    return json.dumps(led).encode()


def run(led=None, judgments=None):
    """underwrite() through its interface. It also runs the V1.7 report checker."""
    data = (FIX / "sample_ledger.json").read_bytes() if led is None else raw(reconciled(led))
    return uw.underwrite(data, quote_mca(data, judgments))


def reconciled(led):
    """Engine 4.1 counts only reconciled days. A ledger a test builds or edits reconciles every statement: the
    first opening balance is the one the account's first balanced row implies, and each later one carries forward."""
    led = copy.deepcopy(led)
    led["verified_periods"] = []
    signed = lambda t: D(t["amount"]) if t["direction"] == "credit" else -D(t["amount"])
    for a in led["accounts"]:
        rows = [t for t in led["transactions"] if t["account_id"] == a["account_id"]]
        first = next((t for t in rows if t.get("balance") not in (None, "")), None)
        closing = D(first["balance"]) - signed(first) - sum(map(signed, rows[:rows.index(first)]), D(0)) if first else D(0)
        for s in a["statements"]:
            opening, closing = closing, closing + sum((signed(t) for t in rows if s["start"] <= t["date"] <= s["end"]), D(0))
            led["verified_periods"].append(dict(account=a["account_id"], start=s["start"], end=s["end"],
                                                opening=str(opening), closing=str(closing), source="test"))
    return led


def quote_mca(data, judgments):
    """Engine 4.1 rejects an MCA answer without a quote. A test written before that quotes the group's payee."""
    if not judgments or not any(a.get("tag") == "MCA" and "evidence" not in a for a in judgments["answers"]):
        return judgments
    qs = {x["question_id"]: x for x in uw.underwrite(data).questions["questions"]}
    return dict(judgments, answers=[
        dict(a, evidence=dict(kind="bank_text", quote=qs[a["question_id"]]["descriptor"]))
        if a.get("tag") == "MCA" and "evidence" not in a and a.get("question_id") in qs else a
        for a in judgments["answers"]])


def pos(r, funder):
    return [p for p in r.audit["positions"] if p["funder"].startswith(funder)]


def ids(led, text):
    return [t["txn_id"] for t in led["transactions"] if text in t["description"]]


def tags(r, led, text):
    want = set(ids(led, text))
    return [t["tag"] for t in r.audit["transactions"] if t["txn_id"] in want]


def month(r, key):
    return next(m for m in r.audit["months"] if m["key"] == key)


def forward(r, txn_id):
    return next(f for f in r.audit["forward_searches"] if f["anchor"] == txn_id)


def truncate(led, last):
    led = copy.deepcopy(led)
    led["transactions"] = [t for t in led["transactions"] if t["date"] <= last]
    for a in led["accounts"]:
        a["statements"] = [dict(s, end=min(s["end"], last)) for s in a["statements"] if s["start"] <= last]
    return led


def with_judgments(r_default, answers):
    return dict(ledger_sha256=r_default.questions["ledger_sha256"], answers=answers)


W = uw.WEEKS_PER_MONTH


def cents(x):
    return x.quantize(D("0.01"))


def known(r, answers):
    """The answers whose question ids exist for this ledger (the core question id follows the ledger hash)."""
    ids = {x["question_id"] for x in r.questions["questions"]}
    return [a for a in answers if a["question_id"] in ids]


MCA_ANSWERS = [a for a in JUDGMENTS["answers"] if a.get("tag") == "MCA"]


def judged(led=None, answers=()):
    """Engine 4.1 leaves an unanswered finance payee as WATCH, so a run with no answers has no primary account
    and counts no month. This run answers the sample's four MCA payees, then `answers`, which win."""
    r0 = run(led)
    own = {a["question_id"] for a in answers}
    base = [a for a in known(r0, MCA_ANSWERS) if a["question_id"] not in own]
    return run(led, with_judgments(r0, base + list(answers)))


def credit(r, text):
    """The credit question on the transaction whose description contains `text`."""
    return next(x["question_id"] for x in r.questions["questions"]
                if x["type"] == "credit" and any(text in t["description"] for t in x["transactions"]))


def q(r, descriptor=None, kind=None):
    return next(
        x["question_id"]
        for x in r.questions["questions"]
        if (descriptor and x.get("descriptor") == descriptor) or (kind and x["type"] == kind)
    )


class Sample(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = judged()  # the four MCA answers only: the $30,000 JKL wire stays unanswered
        cls.j = run(judgments=JUDGMENTS)

    def test_report_is_rendered_from_the_audit(self):
        self.assertEqual(self.j.report, uw.render(self.j.audit))
        self.assertEqual(self.j.audit["report_gate"], "PASS")

    def test_stack_is_exact_sum_of_live_costs(self):
        self.assertEqual(
            cents(self.j.audit["capacity"]["live_stack"]), D("20476.75")  # 525x21.67 + 1,200x52/12 + 900x52/12, worked by hand
        )
        self.assertEqual(cents(D(1200) * W), D("5200.00"))  # engine 4.1: 52/12 weeks per month
        self.assertEqual(uw.CADENCE_FACTOR["biweekly"], D(26) / 12)

    def test_unanswered_wire_is_unresolved_not_funding(self):
        # V1.7: an unanswered candidate credit leaves revenue as STRIP_UNRESOLVED and is not called financing.
        self.assertEqual(tags(self.e, LEDGER, "JKL"), ["STRIP_UNRESOLVED"])
        self.assertFalse(pos(self.e, "CFG")[0]["fundings"])
        self.assertEqual(forward(self.e, ids(LEDGER, "JKL")[0])["outcome"], "No supported financing evidence")
        self.assertEqual(month(self.e, "2026-09")["unresolved"], D(30000))
        sep = next(l for l in self.e.report.splitlines() if l.startswith("| Sep-26"))
        self.assertIn("$30,000.00 (STRIP_UNRESOLVED)", sep)

    def test_answered_wire_returns_to_revenue(self):
        r = judged(answers=[dict(question_id=credit(self.e, "JKL"), tag="REV_WIRE")])
        self.assertEqual(tags(r, LEDGER, "JKL"), ["REV_WIRE"])
        self.assertEqual(month(r, "2026-09")["true"], month(self.e, "2026-09")["true"] + D(30000))

    def test_document_evidence_strips_and_attaches(self):
        self.assertEqual(tags(self.j, LEDGER, "JKL"), ["STRIP_FUNDING"])
        self.assertEqual(pos(self.j, "CFG")[0]["fundings"][0]["credit"], ids(LEDGER, "JKL")[0])
        self.assertEqual(month(self.j, "2026-09")["true"], month(self.e, "2026-09")["true"])
        self.assertEqual(month(self.j, "2026-09")["unresolved"], 0)

    def test_stopped_position_without_closure_is_u(self):
        # V1.7: silence is not closure. SunCap stops 06/26, 66 covered bd before coverage end.
        p = pos(self.j, "SUNCAP")[0]
        self.assertEqual((p["live_status"], p["live"], p["monthly_cost"]), ("U", False, 0))
        self.assertGreater(p["scenario_cost"], 0)
        self.assertTrue(p["material"])
        self.assertIn("Collections absent", p["status_basis"])
        self.assertTrue(any("funding may precede coverage (unproven)" in n for n in p["notes"]))
        self.assertNotIn("Pre-file", self.j.report)
        self.assertTrue(self.j.status.startswith("INSUFFICIENT DATA"))
        self.assertIn("SUNCAP FUNDING U scenario", self.j.audit["capacity"]["binding"])

    def test_varying_card_purchases_are_not_mca(self):
        self.assertFalse(pos(self.e, "HOME DEPOT"))

    def test_suffix_transfer_is_unresolved_and_owner_draw_excluded(self):
        # Engine 4.1: an account suffix alone cannot establish an internal transfer.
        self.assertEqual(set(tags(self.j, LEDGER, "TRANSFER FROM SAV")), {"STRIP_UNRESOLVED"})
        rows = self.j.audit["obligations"]
        self.assertEqual(next(r for r in rows if r["tag"] == "OWNER_DRAW")["avg"], D(2000))
        self.assertEqual(
            self.j.audit["capacity"]["total_obligations"],
            sum(r["avg"] for r in rows if r["tag"] != "OWNER_DRAW" and not r["ambiguous"]),
        )

    def test_payroll_return_is_one_t2_chain_with_unlinked_retry(self):
        # Engine 4.1: the 08/18 re-presentment carries no retry wording or trace, so the cure is unknown.
        a = [ev for ev in self.j.audit["returns"] if ev["cls"] == "A"]
        self.assertEqual(len(a), 1)
        self.assertEqual((a[0]["tier"], a[0]["cured"]), ("T2", "UNKNOWN (possible retry; linkage unverified)"))
        self.assertTrue(any(ev["cls"] == "N/A (OD-only)" for ev in self.j.audit["returns"]))

    def test_judgments_change_obligations(self):
        self.assertEqual(self.j.audit["obligations"][-1]["tag"], "AMBIGUOUS_CARD_PAYMENT")
        self.assertLess(self.j.audit["capacity"]["headline"], self.e.audit["capacity"]["headline"])

    def test_every_trigger_searched_and_every_strip_gated(self):
        a = self.j.audit
        triggers = {tr["trigger_id"] for p in a["positions"] for tr in p["triggers"]}
        self.assertEqual(triggers, {s["anchor"] for s in a["backward_searches"]})
        stripped = {t["txn_id"] for t in a["transactions"] if t["tag"] == "STRIP_FUNDING"}
        self.assertTrue(stripped)
        self.assertTrue(all(forward(self.j, i)["gate"] for i in stripped))


class TrustBoundary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = run()
        cls.credit_q = credit(cls.e, "JKL")

    def reject(self, answers, msg):
        with self.assertRaisesRegex(uw.UWError, msg):
            run(judgments=with_judgments(self.e, answers))

    def test_fabricated_quote_rejected(self):
        self.reject(
            [dict(question_id=self.credit_q, tag="STRIP_FUNDING", evidence=dict(kind="bank_text", quote="MCA FUNDING"))],
            "quote not in transaction text",
        )

    def test_funding_without_evidence_rejected(self):
        self.reject([dict(question_id=self.credit_q, tag="STRIP_FUNDING")], "needs evidence")

    def test_document_must_state_amount(self):
        led = copy.deepcopy(LEDGER)
        led["documents"][0]["text"] = "CFG Merchant Solutions merchant cash advance funded via JKL Holdings."
        r = run(led)
        answer = dict(
            question_id=credit(r, "JKL"),
            tag="STRIP_FUNDING",
            evidence=dict(kind="document", doc_id="DOC-1", quote="merchant cash advance funded via JKL Holdings"),
        )
        with self.assertRaisesRegex(uw.UWError, "does not state amount"):
            run(led, with_judgments(r, [answer]))

    def test_unknown_question_and_wrong_ledger_rejected(self):
        self.reject([dict(question_id="Q-credit-0000000000", tag="REV_WIRE")], "unknown question id")
        with self.assertRaisesRegex(uw.UWError, "ledger_sha256"):
            run(judgments=dict(ledger_sha256="x", answers=[]))

    def test_bad_tag_rejected(self):
        self.reject([dict(question_id=q(self.e, "SYSCO FOODS"), tag="REVENUE")], "bad debit tag")

    def test_termination_needs_verbatim_evidence(self):
        self.reject(
            [dict(question_id=q(self.e, "RAPIDFUND LLC"), tag="MCA", funder="RapidFund", terminated=dict(quote="PAID IN FULL"))],
            "closure quote not on a transaction of this position",
        )


class Scenarios(unittest.TestCase):
    def test_one_month_is_insufficient_data(self):
        self.assertTrue(run(truncate(LEDGER, "2026-06-30")).status.startswith("INSUFFICIENT DATA"))

    def test_provisional_cadence_is_u_with_stress_scenario(self):
        r = run(truncate(LEDGER, "2026-09-04"))
        cfg = pos(r, "CFG")[0]
        # V1.7: an unverified cadence gets a STRESS scenario only, so the position is U and out of the stack.
        self.assertEqual((cfg["cadence"], cfg["live_status"], cfg["monthly_cost"]), ("PROVISIONAL", "U", 0))
        self.assertEqual(cfg["scenario_cost"], D(900) * uw.BUSINESS_DAYS_PER_MONTH)  # max debit x 21.67

    def test_impossible_date_is_a_clear_error(self):
        led = copy.deepcopy(LEDGER)
        led["transactions"][0]["date"] = "2026-13-40"
        with self.assertRaisesRegex(uw.UWError, "bad date '2026-13-40'"):
            run(led)

    def test_duplicate_rows_dropped_and_conflicts_fail(self):
        led = copy.deepcopy(LEDGER)
        led["transactions"].append(dict(led["transactions"][0]))
        self.assertIn("1 duplicate transaction id(s) dropped", run(led).audit["accounts"][0]["notes"])
        led["transactions"][-1]["amount"] = "1.00"
        with self.assertRaisesRegex(uw.UWError, "same id, different content"):
            run(led)

    def test_integrity_suffix_follows_worst_account(self):
        led = copy.deepcopy(LEDGER)
        led["accounts"][1]["integrity"] = "Break"
        self.assertTrue(run(led).status.endswith("(PROVISIONAL — INTEGRITY FAIL)"))

    def test_terminated_position_drops_from_stack(self):
        led = copy.deepcopy(LEDGER)
        led["documents"].append(
            dict(doc_id="DOC-2", kind="payoff_letter", text="BlueOak ADV confirms the advance is paid in full as of 09/28/2026.")
        )
        r0 = judged(led)
        answer = dict(
            question_id=q(r0, "BLUEOAK ADV"),
            tag="MCA",
            funder="BlueOak ADV",
            evidence=dict(kind="bank_text", quote="BLUEOAK ADV"),
            # Engine 4.1: a document closure quote must name the position.
            terminated=dict(kind="document", doc_id="DOC-2", quote="BlueOak ADV confirms the advance is paid in full"),
        )
        r = judged(led, [answer])
        self.assertEqual(cents(r.audit["capacity"]["live_stack"]), cents(r0.audit["capacity"]["live_stack"] - D(1200) * W))
        self.assertEqual(pos(r, "BLUEOAK")[0]["live_status"], "N")

    def test_closing_the_material_u_position_lifts_its_uncertainty(self):
        led = copy.deepcopy(LEDGER)
        led["documents"].append(dict(doc_id="DOC-3", kind="payoff_letter", text="SunCap Funding: balance paid in full 06/26/2026."))
        r0 = run(led)
        sun = q(r0, "SUNCAP FUNDING")
        answers = [a for a in known(r0, JUDGMENTS["answers"]) if a["question_id"] != sun] + [
            dict(question_id=sun, tag="MCA", funder="SunCap Funding",
                 terminated=dict(kind="document", doc_id="DOC-3", quote="SunCap Funding: balance paid in full"))
        ]
        r = run(led, with_judgments(r0, answers))
        self.assertEqual(pos(r, "SUNCAP")[0]["live_status"], "N")
        self.assertNotIn("SUNCAP", r.audit["capacity"]["binding"])
        self.assertNotIn("U position", [u["kind"] for u in r.audit["capacity"]["uncertainty"]])
        # The sample still holds the verdict on a coverage block (excluded outflows), which 4.1 never lets pass as YES.
        self.assertTrue(r.status.startswith("INSUFFICIENT DATA"))
        # Sign-off B2: the unanswered $30,000 wire stays out of BASIS as an unresolved-credits uncertainty.
        jkl = credit(r0, "JKL")
        r = run(led, with_judgments(r0, [a for a in answers if a["question_id"] != jkl]))
        self.assertEqual(tags(r, led, "JKL"), ["STRIP_UNRESOLVED"])
        self.assertTrue(any(x["kind"] == "unresolved credits" for x in r.audit["capacity"]["uncertainty"]))

    def test_report_gate_rejects_a_costed_u_row(self):
        r = run()
        row = next(l for l in r.report.splitlines() if "| U |" in l)
        bad = r.report.replace(row, row[: row.rindex("| —")] + "| $5 |")
        with self.assertRaisesRegex(uw.UWError, "U row must have Monthly Cost"):
            uw.report_gate(bad)

    def test_explicit_loan_text_strips_without_judgment(self):
        led = copy.deepcopy(LEDGER)
        for t in led["transactions"]:
            if "JKL" in t["description"]:
                t["description"] = "SBA LOAN PROCEEDS DISBURSEMENT"
        r = run(led)
        self.assertEqual(tags(r, led, "SBA LOAN"), ["STRIP_FUNDING"])
        self.assertEqual(forward(r, ids(led, "SBA LOAN")[0])["gate"]["kind"], "bank_text")


def add_debits(led, desc, amount, dates, prefix):
    led = copy.deepcopy(led)
    led["transactions"] += [
        dict(txn_id=f"{prefix}{i}", account_id="OP", date=d, amount=amount, direction="debit", description=desc, balance=None)
        for i, d in enumerate(dates)
    ]
    return led


def disposition(r, group):
    return next(d for d in r.audit["debit_dispositions"] if d["group"] == group)


class V17Batch2(unittest.TestCase):
    """V1.7 debit-first sweep, WATCH rows, position identity, expanded windows, evidence, completeness."""

    def test_unanswered_finance_payee_is_a_watch_row(self):
        led = add_debits(LEDGER, "ACME CAPITAL GROUP ACH DEBIT", "750.00", ["2026-07-06", "2026-07-20"], "AC")
        r = run(led)
        w = pos(r, "ACME CAPITAL GROUP")[0]
        self.assertEqual((w["watch"], w["live_status"], w["evidence"], w["monthly_cost"]), (True, "U", "UNKNOWN", 0))
        self.assertIn("WATCH: MCA identity unproved (D1 finance word in payee)", w["status_basis"])
        self.assertTrue(disposition(r, "ACME CAPITAL GROUP").get("disposition").startswith("WATCH"))
        # An answer settles it: OTHER removes the WATCH row.
        r2 = run(led, with_judgments(r, [dict(question_id=q(r, "ACME CAPITAL GROUP"), tag="OTHER")]))
        self.assertFalse(pos(r2, "ACME CAPITAL GROUP"))
        self.assertEqual(disposition(r2, "ACME CAPITAL GROUP")["disposition"], "NON-MCA OTHER (judgment)")

    def test_same_funder_name_alone_does_not_merge_overlapping_groups(self):
        led = add_debits(LEDGER, "RAPID FUND SERVICING", "300.00", ["2026-08-03", "2026-08-10", "2026-08-17", "2026-08-24"], "RS")
        r0 = run(led)
        answers = [
            dict(question_id=q(r0, "RAPID FUND SERVICING"), tag="MCA", funder="RapidFund LLC"),
            dict(question_id=q(r0, "RAPIDFUND LLC"), tag="MCA", funder="RapidFund LLC"),
        ]
        r = run(led, with_judgments(r0, answers))
        self.assertEqual(sorted(p["display"] for p in pos(r, "RAPIDFUND")), ["RAPIDFUND LLC #1", "RAPIDFUND LLC #2"])

    def test_expanded_window_lists_out_of_window_credit_without_attaching(self):
        led = copy.deepcopy(LEDGER)
        led["transactions"].append(
            dict(txn_id="X1", account_id="OP", date="2026-07-08", amount="40000.00", direction="credit",
                 description="WIRE IN RAPIDFUND LLC REF 55400", balance=None)
        )
        r = judged(led)
        s = next(s for s in r.audit["backward_searches"] if s["anchor"] == pos(r, "RAPIDFUND")[0]["triggers"][-1]["trigger_id"])
        self.assertIn("X1", [c["txn_id"] for c in s["expanded"]])
        self.assertTrue(s["expanded_outcome"].startswith("INVESTIGATE"))
        self.assertFalse(pos(r, "RAPIDFUND")[0]["fundings"])  # 4.1: the funder name alone gates neither wire

    def test_credit_dispositions_and_evidence_levels(self):
        e, j = run(), run(judgments=JUDGMENTS)
        jkl = ids(LEDGER, "JKL")[0]
        self.assertEqual(forward(e, jkl)["v17_disposition"], "UNRESOLVED")
        self.assertEqual((forward(j, jkl)["v17_disposition"], forward(j, jkl)["evidence"]), ("ATTACHED", "CORROBORATED"))
        self.assertEqual(pos(j, "RAPIDFUND")[0]["evidence"], "INFERRED")  # 4.1: its named wire no longer attaches

    def test_completeness_metrics_count_every_cleared_row(self):
        r = run()
        c = r.audit["completeness"]
        tx = {t["txn_id"]: t for t in LEDGER["transactions"]}
        returned = {t["txn_id"] for t in r.audit["transactions"] if t["returned_by"]}
        self.assertEqual(c["debits_scanned"], sum(t["direction"] == "debit" and i not in returned for i, t in tx.items()))
        self.assertEqual(c["positions"] + c["watch"], len(r.audit["positions"]))
        self.assertIn("every nominated debit group has a disposition; no debit in two positions", r.audit["self_checks"])


def add_rows(led, rows, prefix):
    led = copy.deepcopy(led)
    led["transactions"] += [
        dict(txn_id=f"{prefix}{i}", account_id=acct, date=d, amount=amt, direction=dr, description=desc, balance=None)
        for i, (acct, d, amt, dr, desc) in enumerate(rows)
    ]
    return led


class V17Batch3(unittest.TestCase):
    """V1.7 accounts, coverage, commingling, missing-account requests, UNKNOWN returns, report checker."""

    def transfers(self, amount):
        months = ["2026-06-10", "2026-07-10", "2026-08-10", "2026-09-10"]
        rows = [("OP", d, amount, "debit", "ONLINE TRANSFER TO CHK ...4455") for d in months]
        rows.append(("OP", "2026-08-20", "100.00", "credit", "ONLINE TRANSFER FROM CHK ...4455"))
        return add_rows(LEDGER, rows, "TR")

    def test_material_unprovided_account_blocks_the_verdict(self):
        r = judged(self.transfers("5000.00"))
        req = r.audit["account_requests"][0]
        self.assertEqual((req["account"], req["kind"], req["material"]), ("...4455", "VERIFY OWNERSHIP", True))
        self.assertTrue(r.status.startswith("INSUFFICIENT DATA"))
        self.assertIn("coverage: unprovided account ...4455", r.audit["capacity"]["binding"])
        self.assertIn("- **Additional Accounts to Request:** VERIFY OWNERSHIP; 1) ...4455", r.report)

    def test_small_unprovided_account_is_listed_without_blocking(self):
        r = judged(self.transfers("50.00"))
        self.assertFalse(r.audit["account_requests"][0]["material"])
        self.assertFalse([b for b in r.audit["capacity"]["coverage_block"] if "unprovided" in b])

    def test_supplied_account_transfer_is_not_a_request(self):
        self.assertIn("- **Additional Accounts to Request:** COMPLETE OBSERVED", run().report)

    def test_transfer_to_credit_line_is_debt_service(self):
        led = add_rows(LEDGER, [("OP", "2026-07-15", "800.00", "debit", "ONLINE TRANSFER TO NST CREDIT LINE 6298")], "CL")
        r = run(led)
        self.assertEqual(tags(r, led, "NST CREDIT LINE"), ["DEBT_SERVICE"])
        self.assertTrue(r.audit["account_requests"][0]["financing"])

    def test_owner_draws_are_confirmed_commingling(self):
        r = judged()
        c = r.audit["commingling"]
        self.assertEqual((c["status"], c["confirmed"], c["confirmed_amount"]), ("Present — Low", 4, D(8000)))
        self.assertIn("Commingling Status: Present — Low; 4 confirmed item(s), $8,000.00", r.report)

    def test_commingling_severity_thresholds(self):
        led = add_rows(LEDGER, [("OP", f"2026-07-{d:02d}", "100.00", "debit", "ONLINE TRANSFER TO JANE DOE") for d in range(6, 17)], "OW")
        c = judged(led).audit["commingling"]
        self.assertEqual(c["worst"]["month"], "2026-07")
        self.assertEqual((c["worst"]["count"], c["status"]), (12, "Present — High"))  # 11 new + the July draw

    def test_unreadable_statement_blocks_and_documents_do_not(self):
        led = copy.deepcopy(LEDGER)
        led["sources_unread"] = [dict(name="OP-202610.pdf", reason="Exparsed status needs-ocr", statement=True)]
        r = judged(led)
        self.assertIn("coverage: unreadable statement OP-202610.pdf", r.audit["capacity"]["binding"])
        self.assertIn("Unreadable: OP-202610.pdf (Exparsed status needs-ocr)", r.report)
        led["sources_unread"] = [dict(name="application.pdf", reason="application; not a bank statement", statement=False)]
        r = judged(led)
        self.assertFalse([b for b in r.audit["capacity"]["coverage_block"] if "unreadable" in b])
        self.assertIn("Not a statement: application.pdf", r.report)

    def test_short_primary_account_month_is_not_counted(self):
        # Engine 4.1: only the primary account's reconciled days count; SAV covering August cannot stand in for OP.
        led = copy.deepcopy(LEDGER)
        op = next(a for a in led["accounts"] if a["account_id"] == "OP")
        op["statements"] = [s if s["start"] != "2026-08-01" else dict(s, end="2026-08-09") for s in op["statements"]]
        led["transactions"] = [t for t in led["transactions"] if not (t["account_id"] == "OP" and "2026-08-10" <= t["date"] <= "2026-08-31")]
        r = judged(led)
        self.assertFalse(month(r, "2026-08")["counted"])
        self.assertEqual((month(r, "2026-08")["days"], month(r, "2026-08")["business_days"]), (9, 5))
        self.assertEqual(r.audit["month_gaps"]["2026-08"], ["full reconciled calendar coverage or 18 verified business days missing"])
        self.assertIn("| Aug-26 | 9 calendar / 5 verified business |", r.report)

    def test_cycle_statements_still_use_calendar_months(self):
        led = copy.deepcopy(LEDGER)
        for a in led["accounts"]:
            a["statements"] = [dict(start="2026-06-01", end="2026-06-14"), dict(start="2026-06-15", end="2026-07-14"),
                               dict(start="2026-07-15", end="2026-08-14"), dict(start="2026-08-15", end="2026-09-14"),
                               dict(start="2026-09-15", end="2026-09-30")]
        r, base = run(led), run()
        self.assertEqual([m["key"] for m in r.audit["months"]], [m["key"] for m in base.audit["months"]])
        self.assertEqual([m["true"] for m in r.audit["months"]], [m["true"] for m in base.audit["months"]])

    def test_checker_policy_numbers_match_the_engine(self):
        # The checker keeps its own copy so it stays a separate check; this catches the two drifting apart.
        spec = importlib.util.spec_from_file_location("chk", ROOT / "checker" / "validate_report.py")
        chk = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(chk)
        names = ("HOLDBACK_SHARE", "BUSINESS_DAYS_PER_MONTH", "WEEKS_PER_MONTH", "WORST_ORDER")
        self.assertEqual([getattr(chk, n) for n in names], [getattr(uw, n) for n in names])

    def test_checker_needs_both_v17_lines_once_and_in_order(self):
        rep = judged().report
        line = next(l for l in rep.splitlines() if l.startswith("- **Commingling:**"))
        with self.assertRaisesRegex(uw.UWError, "exactly once"):
            uw.report_gate(rep.replace(line + "\n", ""))
        with self.assertRaisesRegex(uw.UWError, "exactly once"):
            uw.report_gate(rep.replace(line, line + "\n" + line))
        with self.assertRaisesRegex(uw.UWError, "no valid status"):
            uw.report_gate(rep.replace("Commingling Status: Present — Low", "Commingling Status: Some"))


class SignOffB7B9(unittest.TestCase):
    """Sign-offs B7 and B9 (2026-11-07): U positions are tested one by one; D3 needs 2 same-amount debits only."""

    def test_u_positions_are_not_summed(self):
        led = copy.deepcopy(LEDGER)
        led["documents"].append(dict(doc_id="DOC-3", kind="payoff_letter", text="SunCap Funding: balance paid in full 06/26/2026."))
        days = ["2026-06-01", "2026-06-08", "2026-06-15", "2026-06-22", "2026-06-29", "2026-07-06", "2026-07-13"]
        for name in ("ALPHA CAPITAL ACH", "BETA FUNDING ACH"):
            led = add_debits(led, name, "40.00", days, name[:2])
        r0 = run(led)
        sun = q(r0, "SUNCAP FUNDING")
        answers = [a for a in known(r0, JUDGMENTS["answers"]) if a["question_id"] != sun] + [
            dict(question_id=sun, tag="MCA", funder="SunCap Funding",
                 terminated=dict(kind="document", doc_id="DOC-3", quote="SunCap Funding: balance paid in full"))
        ]
        # Each U scenario is $173/mo. At a 0.5% share ($260 of BASIS) neither is material; their $347 sum would be.
        with mock.patch.object(uw, "MATERIAL_SHARE", D("0.005")):
            r = run(led, with_judgments(r0, answers))
        self.assertEqual([p["material"] for p in r.audit["positions"] if p["live_status"] == "U"], [False, False])
        self.assertNotIn("U positions combined", [u["kind"] for u in r.audit["capacity"]["uncertainty"]])

class CreditCoverage(unittest.TestCase):
    """V1.7 C2 and A2: new senders on every rail are candidates; every cleared credit gets a disposition."""

    def question_for(self, r, txn_id):
        return next((x for x in r.questions["questions"] if x["type"] == "credit" and txn_id in x["txn_ids"]), None)

    def test_new_ach_sender_is_a_funding_candidate(self):
        led = add_rows(LEDGER, [("OP", "2026-07-14", "900.00", "credit", "ACH CREDIT NORTHWIND HOLDINGS")], "NW")
        q = self.question_for(run(led), "NW0")
        self.assertIsNotNone(q)
        self.assertIn("new sender (ACH, transfer, deposit or check)", q["why"])

    def test_established_customer_is_not_a_candidate(self):
        rows = [("OP", f"2026-0{m}-15", "900.00", "credit", "ACH CREDIT NORTHWIND HOLDINGS") for m in (6, 7, 8)]
        self.assertIsNone(self.question_for(run(add_rows(LEDGER, rows, "NW")), "NW0"))

    def test_every_cleared_credit_has_one_disposition(self):
        r = run(None, JUDGMENTS)
        returned = {t["txn_id"] for t in r.audit["transactions"] if t.get("returned_by")}
        cleared = [t["txn_id"] for t in LEDGER["transactions"] if t["direction"] == "credit" and t["txn_id"] not in returned]
        got = {d["txn_id"]: d["disposition"] for d in r.audit["credit_dispositions"]}
        self.assertEqual(sorted(got), sorted(cleared))
        self.assertEqual(len(r.audit["credit_dispositions"]), len(cleared))
        by_desc = {t["txn_id"]: t["description"] for t in LEDGER["transactions"]}
        square = next(i for i in cleared if by_desc[i].startswith("SQUARE INC DEP"))
        self.assertEqual(got[square], "CUSTOMER_SUPPORTED")
        self.assertIn("ATTACHED", got.values())
        self.assertLessEqual(set(got.values()), {"ATTACHED", "FINANCING_UNATTACHED", "COMPETING", "CUSTOMER_SUPPORTED", "OTHER_SUPPORTED", "UNRESOLVED"})


def business_days(start, end):
    cal = uw.Cal(LEDGER["holidays"])
    d, out = date.fromisoformat(start), []
    while d <= date.fromisoformat(end):
        if cal.is_bd(d):
            out.append(d.isoformat())
        d = date.fromordinal(d.toordinal() + 1)
    return out


class DebitSide(unittest.TestCase):
    """V1.7 D8, M14, D11 (open item 7, debit-side batch)."""

    def daily(self, name, start, end, amount, doubles=()):
        rows = [("OP", d, amount, "debit", f"{name} ACH DEBIT") for d in business_days(start, end)]
        rows += [("OP", d, amount, "debit", f"{name} ACH DEBIT") for d in doubles]
        return rows

    def test_isolated_same_amount_doubles_are_catch_up(self):
        # Doubles the day after each holiday: one position, as on the real ledger.
        led = add_rows(LEDGER, self.daily("NOVA CAPITAL", "2026-06-01", "2026-09-30", "250.00",
                                          doubles=["2026-06-22", "2026-07-06", "2026-09-08"]), "NV")
        self.assertEqual(len(pos(run(led), "NOVA CAPITAL")), 1)

    def test_restart_within_ten_business_days_is_a_probable_renewal(self):
        rows = self.daily("NOVA CAPITAL", "2026-06-01", "2026-07-31", "250.00")
        rows += self.daily("NOVA CAPITAL", "2026-08-10", "2026-09-30", "300.00")  # 5 bd gap
        p = pos(run(add_rows(LEDGER, rows, "NV")), "NOVA CAPITAL")
        self.assertEqual(len(p), 1)
        self.assertIn("PROBABLE RENEWAL", [e["kind"] for e in p[0]["events"]])

    def test_restart_after_a_long_gap_is_not_called_a_renewal(self):
        rows = self.daily("NOVA CAPITAL", "2026-06-01", "2026-07-15", "250.00")
        rows += self.daily("NOVA CAPITAL", "2026-08-17", "2026-09-30", "250.00")  # 22 bd gap
        p = pos(run(add_rows(LEDGER, rows, "NV")), "NOVA CAPITAL")
        kinds = [e["kind"] for x in p for e in x["events"]]
        self.assertNotIn("PROBABLE RENEWAL", kinds)

    def test_variable_remittance_reports_an_adverse_scenario(self):
        june, later = business_days("2026-06-01", "2026-06-30"), business_days("2026-07-01", "2026-09-30")
        rows = [("OP", d, "400.00" if i % 2 == 0 else "380.00", "debit", "NOVA CAPITAL ACH DEBIT") for i, d in enumerate(june)]
        rows += [("OP", d, "150.00" if i % 2 == 0 else "170.00", "debit", "NOVA CAPITAL ACH DEBIT") for i, d in enumerate(later)]
        led = add_rows(LEDGER, rows, "NV")
        r0 = run(led)
        qid = next(x["question_id"] for x in r0.questions["questions"] if x.get("descriptor", "").startswith("NOVA CAPITAL"))
        p = pos(run(led, with_judgments(r0, [dict(question_id=qid, tag="MCA", funder="Nova Capital")])), "NOVA CAPITAL")[0]
        self.assertEqual((p["cadence"], p["live_status"]), ("VARIABLE", "Y"))
        self.assertEqual(p["monthly_cost"], D("3200.00"))  # last 20 bd of September
        self.assertEqual(p["adverse_cost"], D("7800.00"))  # 20 bd of June: 10 x $400 + 10 x $380
        self.assertTrue(any("adverse scenario $7,800.00/mo" in n for n in p["notes"]))


class Records(unittest.TestCase):
    """V1.7 R1, R3, R7, S3, S7 (open item 7, records batch): audit records only, no verdict change."""

    def test_transaction_record_carries_trace_id_sequence_and_source(self):
        desc = "ORIG CO NAME:ACME ORIG ID **318418 SEC:CCD TRACE# **704849 EED:260715"
        led = add_rows(LEDGER, [("OP", "2026-07-15", "120.00", "credit", desc)], "TR")
        led["transactions"][-1]["source_ref"] = "jul.pdf p2"
        rec = next(t for t in run(led).audit["transactions"] if t["txn_id"] == "TR0")
        self.assertEqual((rec["trace_id"], rec["orig_id"], rec["source_ref"]), ("**704849", "**318418", "jul.pdf p2"))
        self.assertIsInstance(rec["sequence"], int)

    def ledger_v1(self):
        return {
            "format": "ledger-v1",
            "computed": [],
            "files": [
                {
                    "name": "a.pdf",
                    "accountLast4": "9805",
                    "status": "verified",
                    "checks": [{"check": "balance", "result": "pass"}, {"check": "totals", "result": "fail"}],
                    "provenance": {"flags": []},
                    "period": {"start": "2026-06-01", "end": "2026-07-31"},
                    "columns": "date|section|amount|balance|page|description",
                    "rows": ["PENDING|pending|-5.00||1|(PENDING) ACME FEE"]
                    + [f"2026-0{m}-{d:02d}|dep|1000.00||1|ACH CREDIT ACME" for m in (6, 7) for d in range(1, 29)],
                }
            ],
        }

    def page(self, src):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        r = json.loads(exparsed_adapter.page_run(json.dumps(src)))
        self.assertTrue(r["ok"], r.get("error"))
        return r["audit"]

    def test_pending_rows_are_kept_as_non_cleared_observations(self):
        a = self.page(self.ledger_v1())
        self.assertEqual(a["pending_observations"],
                         [dict(account_id="9805", amount="-5.00", description="(PENDING) ACME FEE", source_ref="a.pdf p1 r1")])
        self.assertEqual(len(a["transactions"]), 56)

    def test_crosswalk_keeps_identical_rows_and_names_their_source_rows(self):
        src = self.ledger_v1()
        src["files"][0]["rows"].append("2026-07-28|dep|1000.00||2|ACH CREDIT ACME")  # printed twice on 07/28
        src["files"][0]["rowsOmitted"] = "3 rows on dates covered by b.pdf (same transactions; omitted)"
        a = self.page(src)
        g = a["duplicate_crosswalk"]
        self.assertEqual([len(x["txn_ids"]) for x in g], [2])
        self.assertEqual(sorted(x["source_ref"] for x in a["transactions"] if x["txn_id"] in g[0]["txn_ids"]),
                         ["a.pdf p1 r57", "a.pdf p2 r58"])
        self.assertEqual(a["sources"][0]["rows_omitted"], "3 rows on dates covered by b.pdf (same transactions; omitted)")

    def test_unresolved_items_become_exception_records(self):
        r = judged()
        ex = r.audit["exceptions"]
        u = next(x for x in ex if x["type"] == "U POSITION")
        self.assertEqual(u["source_tx_ids"], pos(r, "SUNCAP")[0]["debit_ids"])
        self.assertEqual(u["severity"], "MATERIAL")
        # By hand: Room B 0.6 x 51,960.02 - 20,476.75 = 10,699.26 binds; minus the $6,501 scenario = 4,198.26.
        self.assertIn("HEADLINE $4,198.26", u["possible_effect_on_capacity"])
        credit = next(x for x in ex if x["type"] == "UNRESOLVED CREDITS")
        self.assertEqual(credit["severity"], "MATERIAL")
        self.assertEqual(sum(x["type"] == "OPEN QUESTION" for x in ex), 10)
        self.assertLessEqual({k for x in ex for k in x},
                             {"type", "source_tx_ids", "why_unresolved", "possible_effect_on_capacity", "required_evidence", "severity"})

    def test_every_file_has_a_source_record(self):
        src = self.ledger_v1()
        src["files"].append({"name": "scan.pdf", "status": "needs-ocr", "rows": []})
        a = self.page(src)
        self.assertEqual(a["sources"], [
            dict(source_id="a.pdf", account_id="9805", period=dict(start="2026-06-01", end="2026-07-31"),
                 extraction_status="verified", checks_passed=["balance"], checks_failed=["totals"],
                 rows=56, pending=1, zero=0, flags=[], rows_omitted=None),
            dict(source_id="scan.pdf", account_id=None, period=None, extraction_status="needs-ocr",
                 checks_passed=[], checks_failed=[], rows=0, pending=0, zero=0, flags=[], rows_omitted=None),
        ])


class StageManifest(unittest.TestCase):
    """V3 handoff: one manifest entry per V1.7 execution-order stage, with hashes, counts and review state."""

    NAMES = [
        "inventory/routes/coverage", "normalize/dedupe/reconcile", "account links and provisional tags",
        "debit-first MCA discovery", "credit-first funding discovery", "event/renewal discovery",
        "candidate-pair reconciliation", "finalized tags and position status",
        "revenue, costs, returns, liquidity, capacity", "MCA completeness audit", "render and validate ten tables",
    ]

    def test_eleven_stages_in_policy_order_with_review_state(self):
        st = judged().audit["stages"]
        self.assertEqual([s["name"] for s in st], self.NAMES)
        by = {s["stage"]: s for s in st}
        self.assertEqual(by[8]["status"], "NEEDS_REVIEW")  # SunCap is a material U position on the sample
        self.assertIn("U POSITION", by[8]["unresolved"])
        self.assertEqual((by[6]["status"], by[11]["status"]), ("COMPLETE", "COMPLETE"))
        self.assertTrue(all(s["status"] in ("COMPLETE", "NEEDS_REVIEW") for s in st))

    def test_hashes_chain_from_the_ledger_and_track_policy(self):
        a = run().audit
        st = a["stages"]
        self.assertEqual(st[0]["input_hash"], a["ledger_sha256"])
        self.assertEqual([s["input_hash"] for s in st[1:]], [s["output_hash"] for s in st[:-1]])
        self.assertEqual(st, run().audit["stages"])  # same ledger, same manifest
        with mock.patch.object(uw, "HOLDBACK_SHARE", D("0.50")):
            self.assertNotEqual(uw.policy_hash(), st[0]["policy_hash"])
        answered = run(None, JUDGMENTS).audit["stages"]
        self.assertEqual(answered[0]["output_hash"], st[0]["output_hash"])  # answers do not touch inventory
        self.assertNotEqual(answered[2]["output_hash"], st[2]["output_hash"])  # they re-tag transactions


class V17Batch4(unittest.TestCase):
    """V1.7 fixes from the 2026-11 spec review: peak floor, closure evidence, return tiers, wires, windows, binding."""

    def test_bank_closure_text_must_belong_to_the_position(self):
        led = add_rows(LEDGER, [("OP", "2026-08-20", "1.00", "credit", "SYSCO FOODS PAID IN FULL"),
                                ("OP", "2026-09-30", "1.00", "credit", "RAPIDFUND LLC PAYOFF PAID IN FULL")], "CL")
        r0 = run(led)
        ans = lambda quote: [dict(question_id=q(r0, "RAPIDFUND LLC"), tag="MCA", funder="RapidFund",
                                  terminated=dict(quote=quote))]
        with self.assertRaisesRegex(uw.UWError, "closure quote not on a transaction"):
            run(led, with_judgments(r0, ans("SYSCO FOODS PAID IN FULL")))
        self.assertEqual(pos(run(led, with_judgments(r0, ans("PAYOFF PAID IN FULL"))), "RAPIDFUND")[0]["live_status"], "N")

    def test_collections_after_bank_closure_text_keep_the_position_open(self):
        led = add_rows(LEDGER, [("OP", "2026-09-01", "1.00", "credit", "RAPIDFUND LLC PAYOFF QUOTE PAID IN FULL")], "CL")
        r0 = run(led)
        a = [dict(question_id=q(r0, "RAPIDFUND LLC"), tag="MCA", funder="RapidFund", terminated=dict(quote="PAID IN FULL"))]
        p = pos(run(led, with_judgments(r0, a)), "RAPIDFUND")[0]
        self.assertEqual(p["live_status"], "Y")
        self.assertIn("closure text 09/01/26 ignored", p["status_basis"])

    def returned(self, desc, code, then=None):
        rows = [("OP", "2026-08-04", "800.00", "debit", desc), ("OP", "2026-08-05", "800.00", "credit", f"{desc} RETURN {code}")]
        if then:
            rows.append(("OP", "2026-08-06", "800.00", "debit", desc))
        led = add_rows(LEDGER, rows, "RT")
        for t in led["transactions"]:
            if t["txn_id"].startswith("RT"):
                t["balance"] = "5000.00"
        return next(ev for ev in run(led).audit["returns"] if ev["who"].startswith(desc[:6]))

    def test_vendor_stop_pay_is_t3(self):
        # V1.8 R3: T1 needs a finance collection. A vendor stop-pay is a T3 vendor return.
        self.assertEqual(self.returned("ACME PAPER SUPPLY", "R08")["tier"], "T3")

    def test_payroll_stop_pay_has_tier_unknown(self):
        # V1.8 R3: a stop code on payroll has an unclear initiator, so the tier is UNKNOWN.
        self.assertEqual(self.returned("GUSTO PAYROLL", "R08")["tier"], "UNKNOWN")

    def test_return_word_scan_links_or_dismisses_every_hit(self):
        # V1.8 R1: each row with return wording links to a Table 7 event or gets a dismissal reason.
        led = add_rows(LEDGER, [("OP", "2026-08-04", "800.00", "debit", "ACME PAPER SUPPLY"),
                                ("OP", "2026-08-05", "800.00", "credit", "ACME PAPER SUPPLY RETURN R01"),
                                ("OP", "2026-08-05", "35.00", "debit", "NSF FEE"),
                                ("OP", "2026-08-11", "1200.00", "debit", "RETURNED DEPOSIT ITEM"),
                                ("OP", "2026-08-12", "90.00", "credit", "VISA CHARGEBACK REV"),
                                ("OP", "2026-08-13", "45.00", "debit", "STORE R12 PURCHASE")], "RS")
        r = run(led)
        got = {s["txn_id"]: s["disposition"] for s in r.audit["return_scan"] if s["txn_id"].startswith("RS")}
        # RS0 (the debit) has no return wording; its return credit RS1 carries the link. Engine 4.1 scans a bare
        # R-code too, so RS5 is a hit and is dismissed.
        self.assertEqual(got, {"RS1": "EVENT", "RS2": "FEE", "RS3": "DISMISSED", "RS4": "DISMISSED", "RS5": "DISMISSED"})
        self.assertTrue(all(s["reason"] for s in r.audit["return_scan"]))
        self.assertIn("every return-word hit has an event or a dismissal reason (V1.8 R1)", r.audit["self_checks"])

    def test_missing_weekly_pull_is_counted_with_unknown_cause(self):
        # V1.8 B1: expected versus cleared pulls inside the observed interval; cause stays UNKNOWN.
        # BlueOak's 7 Mondays 08/17 to 09/28 include Labor Day, which it skips.
        row = next(c for c in judged().audit["character_evidence"]["collections"] if c["position"] == "BLUEOAK ADV")
        self.assertEqual((row["expected"], row["cleared_days"], row["missing"], row["gap_cause"]), (7, 6, 1, "UNKNOWN"))

    def char_q(self, r):
        return next((x for x in r.questions["questions"] if x["type"] == "character"), None)

    def test_character_question_waits_for_other_answers(self):
        # V1.8 B4, B5: asked only once a judgments file exists, so the evidence reflects the MCA answers.
        r0 = run()
        self.assertIsNone(self.char_q(r0))
        r1 = run(None, with_judgments(r0, known(r0, MCA_ANSWERS)))  # engine 4.1: with the MCA payees answered
        cq = self.char_q(r1)
        # The sample has a payroll return only: no finance return, no T1, no sweep.
        self.assertEqual(cq["allowed"], dict(character=["LOW", "ELEVATED", "INDETERMINATE"],
                                             failure_mode=["CAPACITY", "INDETERMINATE"]))
        self.assertTrue(r1.audit["narrative"]["will"].startswith("Character INDETERMINATE; failure-mode evidence INDETERMINATE (not assessed)."))

    def test_character_answer_leads_the_will_pay_line(self):
        r0 = run()
        cid = self.char_q(run(None, with_judgments(r0, [])))["question_id"]
        a = dict(question_id=cid, tag="ELEVATED", failure_mode="CAPACITY",
                 text="One payroll return cured in 1 day; BlueOak missed 1 of 7 weekly pulls.", reason="evidence")
        r = run(None, with_judgments(r0, [a]))
        self.assertTrue(r.audit["narrative"]["will"].startswith("Character ELEVATED; failure-mode evidence CAPACITY (model reading"))
        u = run(None, with_judgments(r0, [dict(a, reason="underwriter")]))
        self.assertIn("(underwriter reading of engine evidence", u.audit["narrative"]["will"])
        self.assertIn("Counts: 1 Class A return chain(s)", r.audit["narrative"]["will"])
        self.assertEqual(self.char_q(r)["question_id"], cid)  # the answer does not change the evidence
        self.assertEqual(r.audit["capacity"], run(None, with_judgments(r0, [])).audit["capacity"])

    def test_character_answer_outside_the_evidence_is_rejected(self):
        r0 = run()
        cid = self.char_q(run(None, with_judgments(r0, [])))["question_id"]
        bad = [(dict(tag="HIGH", failure_mode="CAPACITY"), "character 'HIGH' not allowed"),
               (dict(tag="ELEVATED", failure_mode="POSSIBLE VOLITIONAL"), "failure_mode 'POSSIBLE VOLITIONAL' not allowed"),
               (dict(tag="LOW", failure_mode="CAPACITY", question_id="Q-character-0000000000"), "stale"),
               # A live run (2026-11-08) left text out; the error must say it is missing, not only give a length range.
               (dict(tag="ELEVATED", failure_mode="CAPACITY", text=""), "text is missing"),
               (dict(tag="ELEVATED", failure_mode="CAPACITY", text="x" * 401), "text is 401 characters; at most 400")]
        for extra, msg in bad:
            a = dict(dict(question_id=cid, text="x" * 20), **extra)
            with self.assertRaisesRegex(uw.UWError, msg):
                run(None, with_judgments(r0, [a]))

    def test_binding_names_the_conservative_room(self):
        # V10: Conservative binding is Room C if C<=D, else Room D and the worst month, stated every time.
        self.assertIn("; CONSERVATIVE: Room ", judged().audit["capacity"]["binding"])


class RealDataShapes(unittest.TestCase):
    """Behaviors found on the first real Exparsed ledger (27 Oct 2026), rebuilt on synthetic rows."""

    def rapid_rows(self, led):
        return [t for t in led["transactions"] if t["description"].startswith("RAPIDFUND")]

    def test_orig_co_name_keys_on_payee(self):
        self.assertEqual(uw.norm("ORIG CO NAME:Forward Financin ORIG ID **948598 DESC DATE: CO ENTRY"), "FORWARD FINANCIN")

    def test_same_amount_doubles_are_catch_up_payments(self):
        led = copy.deepcopy(LEDGER)
        led["transactions"] += [
            dict(t, txn_id=t["txn_id"] + "c")
            for t in self.rapid_rows(led)
            if t["date"] in ("2026-08-04", "2026-08-11", "2026-08-18")
        ]
        self.assertEqual(len(pos(run(led), "RAPIDFUND")), 1)

    def test_share_of_sales_remittance_is_one_variable_position(self):
        led = copy.deepcopy(LEDGER)
        for i, t in enumerate(self.rapid_rows(led)):
            t["amount"] = f"{100 + (i * 37) % 400}.00"
            if i % 3 == 0:
                led["transactions"].append(dict(t, txn_id=t["txn_id"] + "v", amount=f"{20 + i % 50}.00"))
        r0 = run(led)
        self.assertFalse(pos(r0, "RAPIDFUND"))  # variable amounts are not MCA by default
        r = run(led, with_judgments(r0, [dict(question_id=q(r0, "RAPIDFUND LLC"), tag="MCA", funder="RapidFund")]))
        p = pos(r, "RAPIDFUND")
        self.assertEqual(len(p), 1)
        lo = uw.Cal(led["holidays"]).add(r.audit["data_end"], -20)
        by_id = {t["txn_id"]: t for t in led["transactions"]}
        recent = sum(D(by_id[i]["amount"]) for i in p[0]["cleared_ids"] if by_id[i]["date"] > lo.isoformat())
        self.assertEqual((p[0]["cadence"], p[0]["monthly_cost"]), ("VARIABLE", recent))

    def test_adapter_reads_ledger_v1(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        src = {
            "format": "ledger-v1",
            "computed": [],
            "files": [
                {
                    "name": "a.pdf",
                    "accountLast4": "9805",
                    "status": "verified",
                    "checks": [],
                    "provenance": {"flags": []},
                    "period": {"start": "2026-06-01", "end": "2026-06-30"},
                    "columns": "date|section|amount|balance|page|description|type",
                    "rows": [
                        "PENDING|pending|-5.00|90.00|1|(PENDING) X|Fee",
                        "2026-06-03|debit|-40.00|60.00|1|RENT|Rent",
                        "2026-06-02|credit|100.00|100.00|1|SQUARE|Deposit",
                    ],
                }
            ],
        }
        out = exparsed_adapter.convert(src, [])
        self.assertEqual(
            [(t["date"], t["direction"], t["amount"]) for t in out["transactions"]],
            [("2026-06-02", "credit", "100.00"), ("2026-06-03", "debit", "40.00")],
        )
        self.assertEqual(out["accounts"][0]["integrity"], "Pass")
        uw.underwrite(raw(out))

    def test_adapter_skips_a_withheld_computed_month(self):
        # Slice 5c-A (D3): exparsed withholds the figures of a month a non-verified file covers (null, never estimated).
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        src = {"format": "ledger-v1", "files": [dict(
            name="a.pdf", accountLast4="9805", status="verified", checks=[], provenance=None,
            period={"start": "2026-06-01", "end": "2026-06-30"}, columns="date|section|amount|balance|page|description",
            rows=["2026-06-02|dep|100.00|100.00|1|SQUARE"])],
            "computed": [{"account": "9805", "notes": [], "months": [
                {"month": "2026-05", "verified": False, "adb": None, "grossInflows": None, "depositCount": None,
                 "grossOutflows": None, "withheldBecause": ["b.pdf"]},
                {"month": "2026-06", "verified": True, "partial": False, "grossInflows": 100.0}]}]}
        out = exparsed_adapter.convert(src, [])
        self.assertEqual([(c["month"], c["gross_inflows"]) for c in out["exparsed_computed"]], [("2026-06", 100.0)])
        uw.underwrite(raw(out))  # no InvalidOperation from a null gross_inflows

    def test_adapter_keeps_accounts_that_share_last4_apart(self):
        # 2026-11-09 review, finding 3: two different account numbers ending 1234 were one engine account.
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        def f(name, key, desc, **extra):
            return dict(name=name, accountLast4="1234", accountKey=key, status="verified", checks=[], provenance=None,
                        period={"start": "2026-06-01", "end": "2026-06-30"},
                        columns="date|section|amount|balance|page|description",
                        rows=[f"2026-06-02|dep|100.00|100.00|1|{desc}"], **extra)

        src = {"format": "ledger-v1", "computed": [], "files": [
            f("a.pdf", "1234#1", "ACH CREDIT ACME"),
            f("b.pdf", "1234#2", "ACH CREDIT ACME"),
            f("c.csv", "unresolved:c.csv", "ACH CREDIT ACME", accountUnresolved="shows only ...1234; not linked"),
        ]}
        out = exparsed_adapter.convert(src, [])
        self.assertEqual(sorted(a["account_id"] for a in out["accounts"]), ["1234#1", "1234#2", "unresolved:c.csv"])
        self.assertEqual({a["last4"] for a in out["accounts"]}, {"1234"})
        self.assertEqual(len({t["account_id"] for t in out["transactions"]}), 3)
        uw.underwrite(raw(out))  # the engine accepts the split accounts
        self.assertIn("not linked", next(a for a in out["accounts"] if a["account_id"] == "unresolved:c.csv")["integrity_note"])
        # An export made before accountKey existed still groups on the last four.
        for x in src["files"]:
            x.pop("accountKey")
        self.assertEqual(len(exparsed_adapter.convert(src, [])["accounts"]), 1)

    def one_file_src(self, start, end):
        return {
            "format": "ledger-v1",
            "computed": [],
            "files": [
                {
                    "name": "y.pdf",
                    "accountLast4": "4321",
                    "status": "verified",
                    "checks": [],
                    "provenance": None,
                    "period": {"start": start, "end": end},
                    "columns": "date|section|amount|balance|page|description",
                    "rows": [f"{start}|dep|100.00|100.00|1|ACH CREDIT ACME"],
                }
            ],
        }

    def test_2027_federal_reserve_holidays_are_not_business_days(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        cal = uw.Cal(exparsed_adapter.convert(self.one_file_src("2027-01-01", "2027-12-31"), [])["holidays"])
        # Federal Reserve 2027: Sunday July 4 moves to Monday; Saturday June 19 and December 25 are not observed.
        closed = ["2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-07-05",
                  "2027-09-06", "2027-10-11", "2027-11-11", "2027-11-25"]
        self.assertEqual([d for d in closed if cal.is_bd(date.fromisoformat(d))], [])
        self.assertTrue(cal.is_bd(date(2027, 6, 18)) and cal.is_bd(date(2027, 12, 24)))

    def test_holidays_follow_the_fed_rule_in_any_year(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        # The 2025-2027 dates this adapter used to list by hand.
        old = ("2025-01-01 2025-01-20 2025-02-17 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-10-13 2025-11-11 2025-11-27 "
               "2025-12-25 2026-01-01 2026-01-19 2026-02-16 2026-05-25 2026-06-19 2026-09-07 2026-10-12 2026-11-11 2026-11-26 "
               "2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-05-31 2027-07-05 2027-09-06 2027-10-11 2027-11-11 2027-11-25").split()
        self.assertEqual([h for y in (2025, 2026, 2027) for h in exparsed_adapter.fed_holidays(y)], old)
        r = json.loads(exparsed_adapter.page_run(json.dumps(self.one_file_src("2027-12-01", "2028-01-31"))))
        self.assertTrue(r["ok"], r.get("error"))
        led = exparsed_adapter.convert(self.one_file_src("2027-12-01", "2028-01-31"), [])
        self.assertIn("2028-01-17", led["holidays"])  # MLK Day 2028
        self.assertNotIn("2028-01-01", led["holidays"])  # a Saturday: not observed
        bad = json.loads(exparsed_adapter.page_run(json.dumps(self.one_file_src("1999-12-01", "1999-12-31"))))
        self.assertEqual(bad["ok"], False)
        self.assertIn("outside 2000-2100", bad["error"])

    def test_duplicate_statement_is_not_counted_twice(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        src = self.statement_src()
        # What the page exports for the same statement loaded twice (lgOwnRows): the copy keeps no rows.
        src["files"].append(dict(src["files"][0], name="s (1).pdf", rows=[], rowsOmitted="57 rows on dates covered by s.pdf (same transactions; omitted)"))
        one = json.loads(exparsed_adapter.page_run(json.dumps(self.statement_src())))["audit"]["months"]
        two = json.loads(exparsed_adapter.page_run(json.dumps(src)))["audit"]["months"]
        self.assertEqual([m["gross"] for m in two], [m["gross"] for m in one])

    def test_unnumbered_file_meets_its_computed_figures(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        def src(gross):
            s = self.statement_src([{"account": "unknown:s.pdf", "notes": ["no account number found in this file"],
                                     "months": [{"month": "2026-06", "partial": False, "grossInflows": gross}]}])
            s["files"][0]["accountLast4"] = None
            return s
        self.assertIn("no account number found in this file", exparsed_adapter.convert(src(28000.00), [])["accounts"][0]["integrity_note"])
        ok = json.loads(exparsed_adapter.page_run(json.dumps(src(28000.00))))["audit"]["exparsed_crosscheck"]
        self.assertEqual(ok, {"months_compared": 1, "mismatches": []})
        bad = json.loads(exparsed_adapter.page_run(json.dumps(src(27900.00))))
        self.assertIn("Gross credits Jun-26: engine $28,000.00, Exparsed computed $27,900.00", bad["report"])

    def test_page_run_returns_an_error_when_the_engine_cannot_load(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        with mock.patch.dict(sys.modules, {"uw": None}):  # None makes `import uw` raise ImportError
            r = json.loads(exparsed_adapter.page_run(json.dumps(self.statement_src())))
        self.assertEqual(r["ok"], False)
        self.assertIn("engine did not load", r["error"])

    def statement_src(self, computed=()):
        # A sectioned statement: 6 columns, oldest first, no balances.
        rows = [f"2026-0{m}-{d:02d}|dep|1000.00||1|ACH CREDIT ACME" for m in (6, 7) for d in range(1, 29)]
        rows.append("2026-07-10|chk|-0.00||2|CHECK 101")
        return {
            "format": "ledger-v1",
            "computed": list(computed),
            "files": [
                {
                    "name": "s.pdf",
                    "accountLast4": "1234",
                    "status": "partial",
                    "checks": [],
                    "provenance": None,
                    "period": {"start": "2026-06-01", "end": "2026-07-31"},
                    "columns": "date|section|amount|balance|page|description",
                    "rows": rows,
                }
            ],
        }

    def test_tagged_funding_documents_reach_the_engine(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        src = self.statement_src()
        contract = "PURCHASE AND SALE OF FUTURE RECEIVABLES. Daily payment $450.00. " + "x" * exparsed_adapter.DOC_TEXT_CAP
        src["files"] += [
            dict(name="contract.pdf", status="not-statement", docKind="funding contract", rows=[], markdown=contract),
            dict(name="credit.pdf", status="not-statement", docKind="credit report", rows=[], markdown="EQUIFAX score 700"),
        ]
        out = exparsed_adapter.convert(src, [])
        self.assertEqual([(d["doc_id"], d["kind"], d["truncated"]) for d in out["documents"]],
                         [("contract.pdf", "funding_contract", True)])
        self.assertEqual(len(out["documents"][0]["text"]), exparsed_adapter.DOC_TEXT_CAP)
        r = uw.underwrite(raw(out))
        self.assertEqual([d["doc_id"] for d in r.questions["documents"]], ["contract.pdf"])

    def test_page_run_reads_statement_rows_and_reports_errors(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        src = self.statement_src()
        r = json.loads(exparsed_adapter.page_run(json.dumps(src)))
        self.assertTrue(r["ok"], r.get("error"))
        self.assertTrue(r["status"].startswith("INSUFFICIENT DATA"))  # 4.1: a partial file has no reconciled month
        self.assertIn("1 zero-amount row(s) excluded", r["report"])
        self.assertEqual(r["audit"]["report_gate"], "PASS")
        bad = json.loads(exparsed_adapter.page_run(json.dumps(src), json.dumps({"ledger_sha256": "x", "answers": []})))
        self.assertEqual((bad["ok"], "ledger_sha256" in bad["error"]), (False, True))
        src["files"][0]["rows"][0] = "2026-06-01|dep|abc||1|BROKEN"
        broken = json.loads(exparsed_adapter.page_run(json.dumps(src)))
        self.assertEqual(broken["ok"], False)
        self.assertRegex(broken["error"], r"^InvalidOperation: .*\(exparsed_adapter\.py:\d+\)$")

    def test_exparsed_computed_gross_is_cross_checked(self):
        sys.path.insert(0, str(ROOT / "adapter"))
        import exparsed_adapter

        months = [
            {"month": "2026-06", "partial": False, "grossInflows": 28000.00},
            {"month": "2026-07", "partial": False, "grossInflows": 27900.00},
        ]
        r = json.loads(exparsed_adapter.page_run(json.dumps(self.statement_src([{"account": "1234", "months": months}]))))
        check = r["audit"]["exparsed_crosscheck"]
        self.assertEqual((check["months_compared"], [m["month"] for m in check["mismatches"]]), (2, ["2026-07"]))
        self.assertIn("Gross credits Jul-26: engine $28,000.00, Exparsed computed $27,900.00", r["report"])


class PageEmbed(unittest.TestCase):
    def test_page_carries_current_engine_sources(self):
        sys.path.insert(0, str(ROOT))
        import embed

        page = embed.PAGE.read_text(encoding="utf-8")
        self.assertEqual(embed.embedded(page), embed.block(), "page copy is stale: run python underwriting/embed.py")

    def test_credit_and_debit_questions_list_their_tags(self):
        # The page's review queue offers q["allowed"]; it keeps no tag list of its own.
        want = dict(credit=list(uw.CREDIT_TAGS), debit_group=list(uw.DEBIT_TAGS))
        qs = [x for x in run().questions["questions"] if x["type"] in want]
        self.assertEqual({x["type"] for x in qs}, set(want))
        for x in qs:
            self.assertEqual(x["allowed"], want[x["type"]], x["question_id"])


class Schemas(unittest.TestCase):
    def test_fixtures_match_schemas(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest("jsonschema not installed")
        first = JUDGMENTS["answers"][0]
        reviewed = dict(JUDGMENTS, answers=[dict(first, answered_by="reviewer", reviewer_reason="Checked DOC-1.",
                                                 prior_model={k: v for k, v in first.items() if k != "question_id"})])
        for doc, schema in (
            (LEDGER, "ledger.schema.json"),
            (JUDGMENTS, "judgments.schema.json"),
            (reviewed, "judgments.schema.json"),  # the review queue's provenance fields
            # exparsed's deal-packet-v1 (workbench/tests/parse-ledger.test.mjs keeps this fixture equal to parsePacket's output)
            (json.loads((ROOT / "tests" / "fixtures" / "sample_deal_packet.json").read_text()), "deal-packet-v1.schema.json"),
        ):
            jsonschema.validate(
                doc, json.loads((ROOT / "schemas" / schema).read_text())
            )



class SignOffP15M9(unittest.TestCase):
    """Sign-offs P15 and M9 (2026-11-08; policy V1.8b8)."""

    def test_model_named_sender_leaves_revenue_but_is_not_financing(self):
        e = judged()
        ans = dict(question_id=credit(e, "JKL"), tag="STRIP_FUNDING",
                   evidence=dict(kind="sender_identified", quote="JKL HOLDINGS"))
        r = judged(answers=[ans])
        self.assertEqual(tags(r, LEDGER, "JKL"), ["STRIP_UNRESOLVED"])
        self.assertFalse(pos(r, "CFG")[0]["fundings"])
        self.assertEqual(month(r, "2026-09")["unresolved"], D(30000))
        self.assertIn("not proof of financing", r.report)

class SignOffReadings(unittest.TestCase):
    """Sign-offs on HANDOFF section 4.1 readings (2026-11-08; policy V1.8b9)."""

    def test_reading1_daily_series_with_70_percent_same_amount_is_mca(self):
        days = ["2026-09-%02d" % d for d in (14, 15, 16, 17, 18, 21, 22, 23, 24, 25)]
        led = copy.deepcopy(LEDGER)
        amounts = ["400.00"] * 7 + ["455.00", "512.00", "389.00"]
        led["transactions"] += [
            dict(txn_id=f"R1{i}", account_id="OP", date=d, amount=a, direction="debit",
                 description="ZORRO FUNDING REMITTANCE ACH DEBIT", balance=None)
            for i, (d, a) in enumerate(zip(days, amounts))
        ]
        p = pos(run(led), "ZORRO")
        self.assertTrue(p and not p[0]["watch"])  # 7 of 10 in one run: MCA at 60%, not at 80%; 4.1 needs the purpose word



class GapsL11L13(unittest.TestCase):
    """L11 contract cost and L13 payoff from documents (2026-11-08; policy V1.8b10)."""

    def setUp(self):
        self.led = copy.deepcopy(LEDGER)
        self.led["documents"] += [
            dict(doc_id="C1", kind="funding_contract",
                 text="Revenue purchase agreement with BLUEOAK ADV. Weekly remittance: $1,500.00 every Monday."),
            dict(doc_id="P1", kind="payoff_letter",
                 text="RAPIDFUND LLC payoff letter. Payoff amount $21,400.00, good through 08/31/2026."),
        ]
        self.e = judged(self.led)
        self.qc, self.qp = (next(x["question_id"] for x in self.e.questions["questions"] if x.get("doc_id") == d)
                            for d in ("C1", "P1"))

    def answer(self, *answers):
        return judged(self.led, answers)

    def contract(self, amount="1500.00", quote="Weekly remittance: $1,500.00", funder="BlueOak Adv"):
        return dict(question_id=self.qc, tag="CONTRACT", funder=funder,
                    terms=dict(amount=amount, frequency="weekly", quote=quote))

    def test_higher_contract_payment_replaces_observed_cost_in_the_stack(self):
        r = self.answer(self.contract())
        self.assertEqual(r.audit["capacity"]["live_stack"], self.e.audit["capacity"]["live_stack"] + D(1300))  # (1500 - 1200) x 52/12
        self.assertIn("Stack uses CONTRACTUAL $6,500.00/mo over observed $5,200.00/mo", r.report)  # 1500x52/12, 1200x52/12

    def test_lower_contract_payment_leaves_observed_cost(self):
        led = copy.deepcopy(self.led)
        led["documents"][-2]["text"] = led["documents"][-2]["text"].replace("1,500.00", "1,000.00")
        e = judged(led)
        r = judged(led, [dict(self.contract("1000", "Weekly remittance: $1,000.00"), question_id=q(e, kind="document"))])
        self.assertEqual(r.audit["capacity"]["live_stack"], e.audit["capacity"]["live_stack"])
        self.assertIn("CONTRACTUAL $1,000.00 weekly = $4,333.33/mo (C1)", r.report)

    def test_payoff_replaces_the_payback_estimate_and_is_not_closure(self):
        r = self.answer(dict(question_id=self.qp, tag="PAYOFF", funder="RAPIDFUND",
                             terms=dict(amount="21400", quote="Payoff amount $21,400.00",
                                        good_through="2026-08-31", date_quote="good through 08/31/2026")))
        row = next(l for l in r.report.splitlines() if "/ RAPIDFUND" in l)
        self.assertIn("PAYOFF $21,400.00 good through 08/31/26 (P1); not closure evidence; stale", row)
        self.assertNotIn("1.4x model", row)
        self.assertEqual(pos(r, "RAPIDFUND")[0]["live_status"], "Y")

    def test_terms_must_be_printed_in_the_quote(self):
        with self.assertRaisesRegex(uw.UWError, "quote does not state amount 1600.00"):
            self.answer(self.contract("1600"))
        with self.assertRaisesRegex(uw.UWError, "date_quote does not state 2026-09-30"):
            self.answer(dict(question_id=self.qp, tag="PAYOFF", funder="RAPIDFUND",
                             terms=dict(amount="21400", quote="Payoff amount $21,400.00",
                                        good_through="2026-09-30", date_quote="good through 08/31/2026")))

    def test_unmatched_funder_is_noted_and_not_applied(self):
        r = self.answer(self.contract(funder="ZEPHYR CAPITAL"))
        self.assertEqual(r.audit["capacity"]["live_stack"], self.e.audit["capacity"]["live_stack"])
        self.assertIn("contract C1 for ZEPHYR CAPITAL matched 0 positions; not applied", r.report)



class GapD6(unittest.TestCase):
    """D6 processor holdbacks and reverse consolidation flag (2026-11-08; policy V1.8b11)."""

    def setUp(self):
        self.led = copy.deepcopy(LEDGER)
        self.led["documents"].append(dict(doc_id="PS1", kind="processor_statement",
                                          text="Merchant statement September 2026. Advance holdback - ZEN CAPITAL: $3,100.00 monthly"))
        self.e = judged(self.led)
        self.qid = q(self.e, kind="document")

    def holdback(self, tag="HOLDBACK"):
        # Engine 4.1: the quoted terms must state the frequency.
        return judged(self.led, [dict(question_id=self.qid, tag=tag, funder="ZEN CAPITAL", terms=dict(
            amount="3100", frequency="monthly", quote="Advance holdback - ZEN CAPITAL: $3,100.00 monthly"))])

    def test_processor_holdback_is_an_off_bank_stack_row(self):
        r = self.holdback()
        self.assertEqual(r.audit["capacity"]["live_stack"], self.e.audit["capacity"]["live_stack"] + D(3100))
        row = next(l for l in r.report.splitlines() if l.startswith("| ZEN CAPITAL (off-bank)"))
        self.assertIn("| Off-bank | Y |", row)
        self.assertTrue(row.rstrip().endswith("| $3,100.00 |"))

    def test_processor_document_cannot_answer_contract(self):
        with self.assertRaisesRegex(uw.UWError, "tag 'CONTRACT' not in"):
            self.holdback("CONTRACT")

    def test_fixed_finance_word_credits_are_flagged_without_cost(self):
        led = add_rows(LEDGER, [("OP", d, "2000.00", "credit", "ACH CREDIT ZEN CAPITAL PAYMENT")
                                for d in ("2026-08-03", "2026-08-10", "2026-08-17", "2026-08-24")], "RC")
        r = judged(led)
        self.assertIn("possible reverse consolidation: 4 weekly credits of $2,000.00 from", r.report)
        self.assertEqual(r.audit["capacity"]["live_stack"], judged().audit["capacity"]["live_stack"])



class HeadlineWorkedExamples(unittest.TestCase):
    """HEADLINE = max(0, min(B, C)); CONSERVATIVE = max(0, min(C, D)). Expected values worked by hand.

    B = 0.60 x BASIS - stack; C = BASIS - stack - obligations; D = 0.60 x worst month - stack.
    """

    def rooms(self, basis, worst, stack, obligations):
        ns = types.SimpleNamespace(total_ob=None if obligations is None else D(obligations))
        f = lambda x: None if x is None else D(x)
        return uw._Engine.rooms(ns, f(basis), f(worst), D(stack))

    def test_holdback_room_binds(self):
        # B = 30,000 - 10,000 = 20,000; C = 50,000 - 10,000 - 15,000 = 25,000; D = 24,000 - 10,000 = 14,000
        r, headline, conservative = self.rooms("50000", "40000", "10000", "15000")
        self.assertEqual((r["B"], r["C"], r["D"]), (D(20000), D(25000), D(14000)))
        self.assertEqual((headline, conservative), (D(20000), D(14000)))

    def test_obligations_room_binds(self):
        # B = 20,000; C = 50,000 - 10,000 - 30,000 = 10,000; D = 14,000
        _, headline, conservative = self.rooms("50000", "40000", "10000", "30000")
        self.assertEqual((headline, conservative), (D(10000), D(10000)))

    def test_over_stacked_merchant_has_zero_room(self):
        # B = 12,000 - 15,000 = -3,000 -> 0; C = 20,000 - 15,000 - 2,000 = 3,000; D = -3,000 -> 0
        r, headline, conservative = self.rooms("20000", "20000", "15000", "2000")
        self.assertEqual(r["B"], D(-3000))
        self.assertEqual((headline, conservative), (D(0), D(0)))

    def test_missing_basis_or_obligations_gives_no_headline(self):
        self.assertIsNone(self.rooms(None, "40000", "10000", "15000")[1])
        self.assertIsNone(self.rooms("50000", "40000", "10000", None)[1])

    def test_sample_ledger_headline(self):
        # Saved answers. BASIS 51,960.02 (last-3 avg); stack 525x21.67 + 1,200x52/12 + 900x52/12 = 20,476.75;
        # obligations 27,145.1925 (owner draws and the ambiguous card payment excluded).
        # B = 0.60 x 51,960.02 - 20,476.75 = 10,699.262; C = 51,960.02 - 20,476.75 - 27,145.1925 = 4,338.0775 -> C binds
        c = run(judgments=JUDGMENTS).audit["capacity"]
        self.assertEqual((c["basis"], cents(c["live_stack"]), c["total_obligations"]), (D("51960.02"), D("20476.75"), D("27145.1925")))
        self.assertEqual(c["headline"], D("4338.0775"))

class PolicyLimits(unittest.TestCase):
    """One case just inside and one just outside each limit that decides a position, a return or a flight.

    The limits are the named values at the top of engine/uw.py. Each expected value is worked by hand from
    the rows added here; none is computed the way the engine computes it.
    """

    def sweeps(self, attempt, back):
        led = add_rows(LEDGER, [("OP", "2026-08-03", "9000.00", "credit", "ACME CORP ACH PMT"),
                                ("OP", "2026-08-04", "6000.00", "debit", "ONLINE TRANSFER TO CHK 9999"),
                                ("OP", attempt, "450.00", "debit", "RAPIDFUND LLC ACH DEBIT"),
                                ("OP", back, "450.00", "credit", "RAPIDFUND LLC ACH DEBIT RETURN R01")], "SW")
        r0 = run(led)
        r = run(led, with_judgments(r0, [dict(question_id=q(r0, "RAPIDFUND LLC"), tag="MCA", funder="RapidFund")]))
        return [(x["deposit"], x["outflow"], x["returned_attempt"]) for x in r.audit["character_evidence"]["sweeps"]]

    def test_sweep_outflow_up_to_5_bd_before_the_returned_attempt(self):  # SWEEP_RETURN_BD = 5
        self.assertEqual(self.sweeps("2026-08-11", "2026-08-12"), [("SW0", "SW1", "SW2")])  # 08-04 to 08-11: 5 bd
        self.assertEqual(self.sweeps("2026-08-12", "2026-08-13"), [])  # 6 bd

    def test_thin_days_are_the_5_lowest_eod_dates(self):  # THIN_DAY_COUNT = 5
        # Engine 4.1 reads Operating's verified end-of-day balance on every calendar day: 08-15 -$3,161.81 and Sunday
        # 08-16 at the same balance, 08-14 -$2,781.81, 08-13 -$2,421.45, 07-03 $4,323.65; sixth is 07-04 and 07-05 at $4,323.65.
        ev = judged().audit["character_evidence"]["thin_days"]
        low = sorted(str(d["date"]) for d in ev if d["account"] == "OP" and d["why"] == "lowest EOD")
        self.assertEqual(low, ["2026-07-03", "2026-08-13", "2026-08-14", "2026-08-15", "2026-08-16"])

    def zorro(self, amounts):
        days = business_days("2026-09-17", "2026-09-30")  # the last 10 bd
        led = add_rows(LEDGER, [("OP", d, a, "debit", "ZORRO REMIT ACH DEBIT") for d, a in zip(days, amounts)], "FX")
        r0 = run(led)
        p = pos(judged(led, [dict(question_id=q(r0, "ZORRO REMIT"), tag="MCA", funder="Zorro")]), "ZORRO")
        return [(x["cadence"], x["monthly_cost"]) for x in p]

    def test_series_is_fixed_when_80_percent_sit_in_same_amount_runs(self):  # FIXED_SHARE = 0.8
        self.assertEqual(self.zorro(["400.00"] * 8 + ["600.00", "800.00"]), [("daily", D(400) * uw.BUSINESS_DAYS_PER_MONTH)])  # 21.67 bd x $400
        # 7 of 10: variable, costed at what the 10 pulls took: 7 x $400 + $600 + $800 + $1,000
        self.assertEqual(self.zorro(["400.00"] * 7 + ["600.00", "800.00", "1000.00"]), [("VARIABLE", D("5200.00"))])

    def streams(self, n):
        names = ["ALPHA", "BRAVO", "CHARLIE", "DELTA"][:n]
        rows = [("OP", f"2026-{m:02d}-{10 + i:02d}", f"{100 + i}.00", "credit", f"ACH CREDIT {w} TRADING INV")
                for i, w in enumerate(names) for m in (6, 7, 8, 9)]
        return [s["name"] for s in judged(add_rows(LEDGER, rows, "ST")).audit["streams"]]

    def test_revenue_table_names_the_top_6_streams(self):  # TOP_STREAMS = 6
        self.assertEqual(len(self.streams(3)), 6)  # the primary account's 3 plus 3: all named
        seven = self.streams(4)
        self.assertEqual(len(seven), 7)
        self.assertTrue(seven[-1].startswith("REV_OTHER"))  # the smallest, ALPHA at $100/mo, folds in
        self.assertNotIn("REV_ACH ALPHA TRADING INV", seven)

if __name__ == "__main__":
    unittest.main()
