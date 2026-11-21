# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: internal Surge Capital Group underwriters.** They take a merchant's bank statements from intake through to a finished report. In exparsed they load the statements and run the underwriting engine, then answer the engine's judgment questions. In Review Desk they preview the package, inspect the source evidence and export the report. Their job is to determine whether the merchant can support an additional MCA payment and how the merchant has behaved on its existing ones.
- **Secondary: report readers** such as credit committee members and management. They read the exported HTML or JSON underwriting report to make or check a funding decision. They do not run the tools.

## Product Purpose

Surge Workbench turns raw merchant bank statements into an evidence-backed MCA underwriting report. It answers three questions in priority order:

1. **Can they pay?** YES, NO or INSUFFICIENT DATA for additional MCA payment capacity, with monthly, weekly and daily dollar ceilings.
2. **What is the current MCA stack?** Established, probable and unresolved positions, funding matches and verifiable closures.
3. **Will-pay read.** Returns and cures, collection continuity, liquidity and payment priorities, all linked to evidence.

Success means an underwriter gets a clear view of A) the merchant's capacity to make a daily or weekly payment consistently, and B) the merchant's demonstrated record of making those payments, including under stress. Every material claim must trace back to its source.

## Positioning

The workbench is an evidence-bound MCA underwriting tool:

- The language model only answers narrow, ledger-bound judgment questions, such as transaction purpose, evidence links and narrative, and it discloses its uncertainty.
- A deterministic engine recalculates revenue, the stack, return chains, peak load and capacity.
- Every cell in the report traces back to a source file, page, row or transaction ID.

Payment behavior is reported only as evidence-linked conduct. The policy separates capacity stress from *possible* volitional nonpayment and never declares merchant intent.

## Operating Context

- **Workflow:** load statements (PDF, spreadsheet or OCR scan) in exparsed → **Underwrite** → **Run** → answer engine questions → **Apply answers** → **Send report to Desk** → preview and confirm the import → review the ten report tables (Table 4b follows Table 4) → export HTML or JSON. A Desk backup keeps the original evidence files.
- **Tools:** a combined shell (`workbench/index.html`) with two tabs: exparsed (the statement parser and engine host) and Review Desk. There is also an optional Mac OCR helper based on Apple Vision. The AI provider is Anthropic or OpenRouter.
- **Deployment:** currently runs as a local static server. A private Vercel pilot is the next deployment target.
- **Data handling:** reviews and handoff packages live in browser storage. Merchant originals, review backups, API keys and exports stay outside the repository. Development uses synthetic fixtures only.

## Capabilities and Constraints

- The policy source is `docs/underwriting-guide.md` (engine `4.1-workbench`, policy "Workbench guide revision 1"). Its hard rules bind the UI as much as the engine:
  - Missing is not zero.
  - Never invent transactions or links.
  - Only Y positions enter the live stack S.
  - Partial months are never extrapolated.
- **Fixed report vocabulary:** `UNAVAILABLE`, `UNVERIFIED`, `N/A`, `NONE OBSERVED` and `—` each have a distinct meaning, and none of them means zero. In every cell the dollar figure or label comes first and detail follows. Report output is exactly the ten tables plus the fixed Table 8 lines, with no approve or decline recommendation.
- Readers rely most on Tables 1, 2, 4, 7 and 9.
- **Native report format:** `exparsed-underwriting-report-v1`. The Desk also supports the canonical V2.7 report format.
- A ledger edit invalidates the stored report. The correction is made in exparsed and the report is sent again.
- **Browser floor:** Chrome 117, Firefox 119 or Safari 17.4.
- **Strict Content Security Policy:** pinned CDN hashes and hashed inline script and style in the shell. A UI edit to inline code needs a new hash.
- **Typography:** Desk sizes are written in `rem` with `body` at `.875rem`. Touch form fields are at least 16px.
- **Open:**
  - Full policy parity tests.
  - Automatic consolidation across jointly owned accounts.
  - Reviewer judgment on whether a quote supports a classification.
  - Live provider and OCR quality.

## Brand Commitments

- **Names:** "Surge Capital Group" / "Surge Capital", "Surge Workbench", "Review Desk", "exparsed".
- **Supplied artwork** in `workbench/desk/brand/`: `surge-integrated-primary.svg`, `surge-symbol-reverse.svg`, `app-icon-180.png` and `tokens.reference.json`. Exported reports embed the logo so they stay self-contained.
- **Voice:** plain and evidentiary. State what the evidence shows and label what it does not.

## Evidence on Hand

- Synthetic statements in `workbench/test-samples/`. The regression expects $6,362.40 gross credits, $2,850.00 excluded credits and $3,512.40 true revenue, with a month that does not qualify for capacity.
- A sample report and contracts in `review-desk/`.
- No real merchant data, testimonials or production metrics are in the repository. Do not fabricate them.

## Product Principles

1. **Evidence before conclusion.** Every figure the underwriter sees links back to its source row. Gaps are shown, not smoothed over.
2. **Clarity on the two questions that matter.** Capacity to pay consistently and demonstrated payment behavior under stress must be legible at a glance, with the detail one step away.
3. **Engine calculates, model judges, reviewer decides.** The UI keeps these three roles visibly separate and never presents a model answer as settled fact.
4. **Unknown is not zero.** The distinct status labels and the visibly uncertain states are product truth, not edge cases.
5. **Reports stand alone.** An exported report must be complete and readable for someone who never opened the workbench.

## Accessibility & Inclusion

- WCAG 2.2 AA is required. It is enforced by the axe checks in `workbench/e2e/a11y.spec.ts`.
- Desktop browsers are the primary target for the private Vercel pilot. Keep the existing narrow-screen checks. Full review on tablets and phones is out of pilot scope unless reviewers need it.
- The shell's landmarks are named ("Workbench", "Workbench tools") so screen-reader users can tell the nested tools apart.
- Error toasts persist until dismissed, and other toasts pause while hovered or focused.
