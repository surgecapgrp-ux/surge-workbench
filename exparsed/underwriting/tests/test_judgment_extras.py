"""PR #25 (M-A): review-queue answers may carry reviewer_reason and prior_model.

The exparsed review queue writes an optional reviewer_reason, and keeps the model answer a reviewer
replaced as prior_model. Neither is an engine input. Both engines, the repo engine (standalone
exparsed) and the bundled one (workbench Pyodide), must accept them without error and keep the
character answer's reason "underwriter", which the engine prints as "underwriter reading".
"""
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
FIX = HERE / "fixtures"
LEDGER = (FIX / "sample_ledger.json").read_bytes()
JUDGMENTS = json.loads((FIX / "sample_judgments.json").read_text())


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def setUpModule():
    global repo_uw, bundled_uw, bundle_dir
    repo_uw = load(REPO / "exparsed/underwriting/engine/uw.py", "uw_repo_extras")
    bundle_dir = tempfile.TemporaryDirectory()
    sources = json.loads((REPO / "workbench/exparsed/underwriting-sources.json").read_text())
    for name, code in sources.items():
        target = Path(bundle_dir.name, name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(code)
    bundled_uw = load(Path(bundle_dir.name, "engine/uw.py"), "uw_bundled_extras")


def tearDownModule():
    bundle_dir.cleanup()


class JudgmentExtras(unittest.TestCase):
    def check(self, uw):
        r0 = uw.underwrite(LEDGER, None)
        sha = r0.questions["ledger_sha256"]
        ids = {q["question_id"] for q in r0.questions["questions"]}
        # Answers that need no quote: the bundled engine asks MCA and strip answers for evidence the fixture gives only to the repo engine.
        base = [a for a in JUDGMENTS["answers"] if a["question_id"] in ids and a.get("tag") not in ("MCA", "STRIP_FUNDING")]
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

    def test_repo_engine_accepts_reviewer_reason_and_prior_model(self):
        self.check(repo_uw)

    def test_bundled_engine_accepts_reviewer_reason_and_prior_model(self):
        self.check(bundled_uw)


if __name__ == "__main__":
    unittest.main()
