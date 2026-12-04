"""PR #25 (M-A): review-queue answers may carry reviewer_reason and prior_model.

The exparsed review queue writes an optional reviewer_reason, and keeps the model answer a reviewer
replaced as prior_model. Neither is an engine input. The engine (the one copy, which the Workbench
also bundles) must accept them without error and keep the character answer's reason "underwriter",
which the engine prints as "underwriter reading".
"""
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "engine"))
import uw  # noqa: E402

FIX = HERE / "fixtures"
LEDGER = (FIX / "sample_ledger.json").read_bytes()
JUDGMENTS = json.loads((FIX / "sample_judgments.json").read_text())


class JudgmentExtras(unittest.TestCase):
    def test_engine_accepts_reviewer_reason_and_prior_model(self):
        sha = uw.underwrite(LEDGER, None).questions["ledger_sha256"]
        base = JUDGMENTS["answers"]
        r1 = uw.underwrite(LEDGER, dict(ledger_sha256=sha, answers=base))
        cq = next(q for q in r1.questions["questions"] if q["type"] == "character")
        cid, tag, mode = cq["question_id"], cq["allowed"]["character"][0], cq["allowed"]["failure_mode"][0]
        prior = dict(tag=tag, failure_mode=mode, text="Model read.", reason="evidence")
        answers = [dict(a, answered_by="model") for a in base[1:]]
        # The first answer replaced by the reviewer, the model's answer kept beside it.
        answers.insert(0, dict(base[0], answered_by="reviewer", reviewer_reason="Checked the payee against the invoices.",
                               prior_model={k: v for k, v in base[0].items() if k != "question_id"}))
        answers.append(dict(question_id=cid, tag=tag, failure_mode=mode, reason="underwriter",
                            text="One payroll return cured in 1 day; no other failed pulls.", answered_by="reviewer",
                            reviewer_reason="Payroll return was a bank error.", prior_model=prior))
        r = uw.underwrite(LEDGER, dict(ledger_sha256=sha, answers=answers))
        will = r.audit["narrative"]["will"]
        self.assertTrue(will.startswith(f"Character {tag}; failure-mode evidence {mode} (underwriter reading"), will)
        self.assertIn("underwriter reading", r.report)
        self.assertNotIn("Payroll return was a bank error.", r.report)  # not an engine input
        # The extras change nothing the engine computes.
        plain = [{k: v for k, v in a.items() if k not in ("reviewer_reason", "prior_model")} for a in answers]
        self.assertEqual(r.report, uw.underwrite(LEDGER, dict(ledger_sha256=sha, answers=plain)).report)


if __name__ == "__main__":
    unittest.main()
