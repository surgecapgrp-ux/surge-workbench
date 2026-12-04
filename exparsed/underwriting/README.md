# MCA UW handoff package (engine 4.1-workbench, policy "Workbench guide revision 1")

Code computes every number. The LLM answers a short list of classification questions, and the engine checks each answer against source text before using it.

This is the only copy of the engine. `workbench/underwriting/bundle.py` packs these files into the Workbench's `underwriting-sources.json`; rerun it with `--write` after changing them.

## Files

- `engine/uw.py`: the engine. Ledger in; questions, audit record and ten-table report out. Standard library only.
- `prompts/judge.md`: the judgment prompt. Answers `questions.json`. The page chat prompt is `uwChatSystem` in `exparsed.html`.
- `schemas/ledger.schema.json`: normalized ledger the adapter must produce. Only days inside a `verified_periods` entry (a statement that reconciles) count toward a month.
- `schemas/judgments.schema.json`: answers from the LLM call or the review queue. `answered_by`, `reviewer_reason` and `prior_model` are provenance only.
- `adapter/exparsed_adapter.py`: Exparsed `ledger-v1` export to normalized ledger, plus `page_run()`, the entry point `exparsed.html` calls. Checked against one real export.
- `cli.py`: runs `page_run()` headless on a `ledger-v1` export, exactly as the page does, and prints its JSON.
- `embed.py`: copies the engine, validator, adapter and judge prompt into `exparsed.html`. Run it after changing any of them; a test fails while the page copy is stale.
- `checker/validate_report.py`: the V1.7 report checker (started as the V2.2 validator). The engine runs it on every report.
- `tests/`: synthetic fixture builder, sample ledger and judgments, tests mostly through `underwrite()`.

## Quick start

Python 3.10 or later (the repo uses `python3.13`):

```bash
python3.13 engine/uw.py tests/fixtures/sample_ledger.json --out run/
python3.13 engine/uw.py tests/fixtures/sample_ledger.json --judgments tests/fixtures/sample_judgments.json --out run/
python3.13 cli.py LEDGER_V1.json [--judgments J.json] [--owner NAME]
python3.13 -m unittest discover -s tests -v
```

The first run writes `run/questions.json` and a report on default answers (INSUFFICIENT DATA, HEADLINE UNAVAILABLE: with every MCA payee unanswered, no account is primary and no month counts). The second applies the sample judgments (INSUFFICIENT DATA, HEADLINE $4,338.08).

In the page: Underwrite button > Run. Python runs in Chrome through Pyodide; the model call uses the key from Settings > AI providers.
