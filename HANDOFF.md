# Engineering handoff

## What the user needed

The original Desk received raw transactions and basic matching results. A reviewer needed evidence-backed classifications, calculated measures, and a final report with source references. The user then supplied an underwriting guide to define the division of work between the model and exparsed.

## What owns each decision

| Stage | Responsibility | Source |
| --- | --- | --- |
| Statement extraction | Preserve the original files, posted rows, account evidence, source references, checks, and gaps. Export `ledger-v1`. | `workbench/exparsed/index.html` |
| Judgment | Answer specific engine questions about transaction purpose, evidence links, or narrative. Return ledger-bound answers and disclose uncertainty. A reviewer can apply answers in the UI. | Embedded `prompts/judge.md` in the same HTML file |
| Calculation | Normalize the ledger. Check answers against the source. Recalculate revenue, stack, return chains, peak load, and capacity. Produce the audit and tables. | `workbench/exparsed/underwriting-sources.json` |
| Transfer | Check that the analyzed batch still matches the current batch. Assemble the ledger, audit, questions, judgments, and tables. | `workbench/desk/engine-report.js`, function `completedReport` |
| Review | Preview the package, link original evidence, save the snapshot, and export HTML or JSON. Ledger edits invalidate a stored report. | `workbench/desk/app.js`, `exparsed-import.js`, and `engine-report.js` |

The native report format is `exparsed-underwriting-report-v1`. The model returns `ledger_sha256` and an `answers` array. The Python entry point is `page_run(ledger_text, judgments_text, owners)`. The **Judgments** control exports the decisions separately. The normal workflow passes them back to the engine in memory.

The served Workbench loads its Python modules from `workbench/exparsed/underwriting-sources.json` on the first underwriting run. After an edit, update the SHA-256 integrity value for that file in `workbench/exparsed/index.html`. The policy suite loads the same JSON. The standalone parser has its own embedded modules and policy.

## Current Workbench behavior

The shell loads the selected tab on first use. Exparsed loads PDF.js on the first PDF action. A worker runs the Python calculations. The Workbench updates the completed file row and token total during intake. Review Desk indexes ledger text for search and saves the selected review ID separately. Its inbox reads package IDs in send order and loads each package for preview. The report builds the judgment detail when the reviewer opens it.

## Downloaded code and page policy

Both copies of exparsed, the workbench page and the standalone `exparsed/exparsed.html`, download pdf.js 3.11.174, its worker and standard fonts, SheetJS 0.20.3, and Pyodide 0.27.2 at run time. Each file must match a pinned hash. Script tags carry an `integrity` attribute. Files that the libraries request themselves are listed in the `PINNED` table near the top of the page script, and a wrapper around `fetch` adds their hashes. The page fetches the pdf.js worker itself and starts it from the checked copy. The Pyodide hashes come from `docs/pyodide-0.27.2.sha256`, and `workbench/tests/integrity-pins.test.mjs` checks both pages against it. The same test fails if the two pages differ in their `PINNED` table or policy, so a version change must be made in both.

The shell, exparsed, and the Desk each set a Content Security Policy. Exparsed may connect only to the loopback OCR server, Anthropic, OpenRouter, and its CDNs. The shell policy allows its own inline script and style by hash, so an edit to either needs a new hash; the unit test prints the expected value. A new library version needs new hashes and possibly a new policy host. `workbench/e2e/integrity.spec.ts` changes each downloaded file and checks that the browser refuses it.

The policy allows `blob:` scripts because pdf.js runs its checked worker inside the page when a `file://` page cannot start one. `exparsed/tests/browser/pinned-downloads.js` changes each downloaded file for the standalone page and checks that it is refused. The owner's live exparsed has the same fix as an uncommitted change.

## Desk messages, text sizes, and the shell tabs

The Desk lists every toast and modal status under **Messages** in the top bar, newest first, for the session. Call `toast(message, 'error')` for a failure: an error stays on screen until the reviewer closes it. Other toasts close after six seconds, but not while the pointer or focus is on them. `e2e/messages.spec.ts` covers this behaviour.

Desk text sizes use `rem` against the browser's text size: the root stays at 100% and `body` is `.875rem` (14px by default). On touch screens, form fields are at least 16px so iOS does not zoom in on focus. Write new sizes in `rem`.

In the shell, each iframe sits inside a `div role="tabpanel"` (`#panel-exparsed`, `#panel-desk`). The iframes keep their `#pane-…` ids, which the tests use. The shell's `header` and `main` are named ("Workbench", "Workbench tools") because each tool has its own unnamed header and main; without names, screen-reader users get two landmarks of each kind they cannot tell apart.

Both copies of exparsed use `toSorted`/`toReversed`, `Object.groupBy` and `replaceChildren()`, so they need Chrome 117, Firefox 119 or Safari 17.4 or newer. One deep copy, `JSON.parse(JSON.stringify(f.parsedLedger))`, stays as it is: it also turns NaN into null and drops undefined fields, and the checks after it rely on that. Don't replace it with `structuredClone`.

## What the policy tests establish

The six focused tests cover calendar coverage and cents, failed reconciliation, cleared payments for peak load, primary account scope, funding evidence, and a timely retry. The browser test follows one reviewed decision through recalculation, ten tables, JSON and HTML export, reload, and the link to original evidence. See `workbench/tests/policy/test_guide.py` and `workbench/e2e/underwriting.spec.ts`.

## What remains open

- The present tests establish selected rules from the guide. Full policy parity still needs independent expected results for each material rule.
- The workbench can identify a single supported servicing account. Automatic consolidation across jointly owned accounts remains open.
- The engine can check whether a quote occurs in a source. A reviewer must still decide whether the quote supports the classification.
- Live provider quality, OCR accuracy on new scans, and production behavior require separate checks. The bundle has synthetic fixtures.
## Desk data checks

Both Desks check the saved workspace revision within each write transaction. A stale tab shows a warning. Reload that tab before you repeat the edit. Close older versions of the Desk before you use the updated copy. Both Desks discard the stored engine report after a ledger edit. Apply the correction in exparsed and send a fresh underwriting report. An open tab checks the workspace revision before report export. Transaction CSVs retain signed decimal amounts and protect spreadsheet text fields. The category column contains the manual Desk classification. The engine_category, engine_tag_source, and engine_source_reference columns come from the current report. A missing or ambiguous link leaves these fields empty. Ledger search supports Unicode letters and numbers.

The V2.7 validator checks the count of distinct qualifying months. A YES requires full monthly coverage, linked evidence, and capacity inputs that agree with the revenue records. Manual CSV import rejects misplaced thousands separators. A second mask operation preserves an existing account reference.

For the next policy change, start with one synthetic ledger and an independently calculated expected result. Test it through `page_run`. If the change affects the final report, also check the exported report and its source link in the Desk.

## Package scope

This snapshot contains the active workbench and both standalone applications. The standalone parser comes from the local exparsed source tree. Legacy handoff narratives, historical screenshots, machine settings, previous bundles, and private corpora are outside this package. Package-specific edits replace local OCR or corpus path hints. The standalone Desk schema examples come from its packaged runtime. Installed dependencies, browser binaries, and Git history are external to the source archive.

## Suggested skills

The next agent can call the Skill tool for these skills as needed.

- `mattpocock-skills:tdd` for a change to a policy rule or evidence requirement.
- `mattpocock-skills:diagnosing-bugs` for a discrepancy between a source row, the audit, and a report cell.
- `playwright-cli` for a browser walkthrough of the synthetic sample.
- `mattpocock-skills:code-review` for a review of changes to the calculation and judgment boundary.
