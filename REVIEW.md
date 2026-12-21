# Review rules

You are reviewing a PR that a different tool wrote. Your review counts as approval only if you look for real problems. Read the connected code, not just the diff.

## What failure means in this repo

- A wrong underwriting figure: revenue, exclusions, stack, capacity or return chains that differ from what the source rows support. Ask for the statement row or ledger input that produces the wrong figure.
- A claim in the report that no longer traces to a source row, or that states merchant intent.
- A weakened integrity pin, hash or Content Security Policy, or a new download that isn't pinned.
- Anything that commits non-synthetic data, keys or internal details. This repo was public and may be again.
- Anything that changes what deploys to Production, such as `vercel.json` or `.vercelignore`.

## Blocking findings

A finding is blocking when it would cause one of the failures above, crosses a hard line in `AGENTS.md`, or makes the PR description untrue. Also block on:

- A check, test or CI step that is weakened, skipped or removed without a stated reason.
- New behavior with no test, or acceptance tests that don't match the PR's stated goal.

## Evidence

Every finding names a file and line and gives the concrete case that breaks: the input, what happens, and what should happen. A finding with no evidence is not a finding.

## Skip

- Anything `bash scripts/check.sh` and CI already check, such as formatting, lint, types and the existing test suite. Assume CI is green.
- Style preferences.

## Nits

Report at most five nits, the most useful first, and mark them as nits.
