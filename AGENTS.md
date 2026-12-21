# surge-workbench

Surge Workbench turns merchant bank statements into an evidence-backed merchant cash advance underwriting report. exparsed reads the statements, a Python engine (run in the browser through Pyodide) calculates revenue, stack and capacity, and Review Desk previews and exports the report. `README.md`, `PRODUCT.md`, `HANDOFF.md` and `docs/TESTING.md` explain how it works.

## Goal and quality bar

Underwriters decide real advances from these numbers, so every material claim must trace back to a source row. The engine must reproduce the synthetic regression exactly ($6,362.40 gross credits, $2,850.00 excluded, $3,512.40 true revenue). Payment behavior is reported as evidence-linked conduct, never as merchant intent. Every downloaded library must match its pinned hash. If you edit a pinned or hashed file, update its hash in the same change; `HANDOFF.md` explains which ones.

## What can't be undone here

- **This repo was public until 2026-12-21** and may be made public again. Anything committed while it was public may already be copied. Write every commit as if it were public: no merchant statements, real figures, API keys or internal details, and only the synthetic fixtures.
- **A merge to `main` deploys to Production** (see Deploys).

## Deploys

Vercel is connected to this repo. Every PR gets a Preview deployment, and **every merge to `main` deploys to Production**.

The owner has authorized the SCOS to merge here even though a merge deploys to Production. In this repo, this replaces the shared rule below that a PR which could start a deploy waits for the owner. The SCOS merges only under these conditions:

- The `check`, `Vercel` and `Browser tests` checks all pass, and the branch is up to date with `main`.
- A tool other than the one that wrote the PR has reviewed it (see "Review and approval" below).
- After each merge, the SCOS confirms that the Production deployment is READY and gives the owner the live URL, https://surge-workbench.vercel.app.
- If a Production deployment fails, the SCOS tells the owner right away and merges nothing else until the owner says to.

## Checks

Run every check with `bash scripts/check.sh`. It runs the Workbench unit and policy tests, the standalone Review Desk tests, and the standalone parser, engine and OCR endpoint tests. CI also runs the Chromium suite with Pyodide as a separate `browser` job. To run it locally, see `docs/TESTING.md`. Set `PYTHON` to a 3.12 interpreter if `python3` is older.

<!-- agent-standards:base v1: copied from surgecapgrp-ux/agent-standards/AGENTS.base.md. Change it there first, then roll it out. -->
## How to work

You run without asking for permission. Install dependencies, start services, refactor across files, write tests, and change the plan when you learn something. Make the calls yourself and list them in the PR description instead of stopping to ask. What makes this safe is the definition of done below and a review by a second tool, so rely on those instead of caution.

For a big task, write the acceptance tests first and commit them before you change the code. Put them in the PR description as the bar the work must meet. If the task came with acceptance criteria, turn those into the tests.

## Done

Work is done when `bash scripts/check.sh` exits 0 and the PR is open with the description below. Run it before you say you are done, and quote its last line.

If it fails, fix the cause and run it again. After three failed tries on the same problem, stop and report what blocks you, with the output. Do not skip, weaken or work around a check to get to green: the checks are what "done" means, so loosening one changes the bar without anyone agreeing. If a check itself is wrong, fix it in the open and say why in the PR.

`check.sh` cannot see everything. The verify skill (`.agents/skills/verify/SKILL.md`) says how to run and use the project for real. Use it when a change affects what a person sees or does.

## Hard lines

These are the only fixed rules. Each has a reason. When a case is not covered, follow the reason.

1. **Do not push to the default branch.** Work on a branch and open a PR. The PR is where CI and the second tool's review happen, and a direct push skips both.
2. **Do not merge unless you are the SCOS** (see below). One accountable merger keeps the review meaningful.
3. **Do not publish, release or deploy.** No package publishing, tags or releases, deploy commands, or migrations against a real database. These reach real users, money or data and cannot be pulled back.
4. **Do not delete data or throw away uncommitted work.** No force-push, `git reset --hard`, `git clean`, discarding changes, dropping tables or wiping a database other than a throwaway test one, and no removing files you did not create. It may be the only copy.
5. **Do not print or commit real secrets.** Use obviously fake values in tests and fixtures, and do not open `.env` or credential files. A leaked key stays leaked even after the commit is gone.

## Pull requests

Big, ambitious PRs are welcome. Use small, clear commits inside one PR. Every PR description has these sections:

- **Author:** Claude Code, Codex or Antigravity. The reviewer must be a different tool.
- **Goal:** what you set out to do.
- **Changes:** what changed and why.
- **Calls I made:** decisions you made without asking.
- **What didn't work:** dead ends and anything still not right.
- **Look closely at:** where a reviewer's time is best spent.
- **Checks:** the last lines of `bash scripts/check.sh`.

## Review and approval

All agents act through one GitHub account, so GitHub's Approve button cannot show who reviewed what. Here, a PR is **approved** when a tool other than its author has posted a review on the PR and every blocking finding is either fixed or answered on the PR.

- Codex reviews every PR automatically.
- When Codex wrote the PR, a Claude Code session runs `/code-review` locally and posts the result as a PR comment.
- Reviewers follow `REVIEW.md`.

## Code Review Rules

Follow `REVIEW.md` in the repository root. Treat its blocking findings as P1 and its nits as P2.

## SCOS

The Strategic Chief of Staff (SCOS) is a role, not a tool. You are the SCOS only when the prompt for this session says so, for example "You are the SCOS for this repo." If it does not, open PRs and stop there.

The SCOS merges a PR only when all of these are true:

- CI is green.
- It is approved as defined above, by a tool other than the PR's author. The SCOS never merges its own PR without that review.
- Every conversation on the PR is resolved.
- The branch is up to date with the default branch.
- Merging cannot start a deploy. A PR that could start one waits for the owner. The repo section above says what deploys here.

To merge, run `gh pr merge <n> --squash --delete-branch`. Then post a one-line comment that starts with `SCOS:` and says why it merged, for example `gh pr comment <n> --body "SCOS: CI green, Codex review addressed, no deploy path."`.
