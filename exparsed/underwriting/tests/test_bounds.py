#!/usr/bin/env python3
"""Input bounds for engine/uw.py: non-finite numbers, multi-century spans, and business-day arithmetic. Synthetic only."""

import copy
import unittest
from datetime import date, timedelta

from test_engine import LEDGER, raw, reconciled, run, uw


class Bounds(unittest.TestCase):
    def test_non_finite_amounts_are_refused(self):
        for field, v in (("amount", "Infinity"), ("amount", "NaN"), ("balance", "-Infinity"), ("balance", "sNaN")):
            led = copy.deepcopy(LEDGER)
            led["transactions"][0][field] = v
            with self.subTest(field=field, v=v), self.assertRaisesRegex(uw.UWError, "bad amount or balance"):
                uw.underwrite(raw(led))   # (the reconciling test helper cannot sum a non-finite row; load refuses it first)

    def test_non_finite_verified_period_is_refused(self):
        led = reconciled(LEDGER)
        led["verified_periods"][0]["closing"] = "Infinity"
        with self.assertRaisesRegex(uw.UWError, "not a finite number"):
            uw.underwrite(raw(led))

    def test_non_finite_exparsed_gross_is_refused(self):
        led = copy.deepcopy(LEDGER)
        led["exparsed_computed"] = [dict(account=led["accounts"][0]["account_id"], month="2026-06", partial=False, gross_inflows="Infinity")]
        with self.assertRaisesRegex(uw.UWError, "gross_inflows: not a finite number"):
            run(led)

    def test_multi_century_span_is_refused(self):
        led = copy.deepcopy(LEDGER)
        led["accounts"][0]["statements"][0]["start"] = "0001-01-01"
        with self.assertRaisesRegex(uw.UWError, "dates span"):
            run(led)

    def test_business_day_diff_matches_a_day_by_day_count(self):
        cal = uw.Cal(["2026-07-03", "2026-09-07", "2026-11-26", "2026-12-26"])  # a Saturday holiday counts nothing
        def slow(a, b):
            n, d = 0, a
            while d < b:
                d += timedelta(1)
                n += cal.is_bd(d)
            return n
        start = date(2026, 6, 1)
        for i in range(0, 220, 3):
            for j in range(0, 220, 7):
                a, b = start + timedelta(i), start + timedelta(j)
                self.assertEqual(cal.diff(a, b), slow(a, b), (a, b))
        self.assertEqual(cal.diff(date(1, 1, 1), date(9999, 12, 31)) > 0, True)  # no day-by-day loop


if __name__ == "__main__":
    unittest.main()
