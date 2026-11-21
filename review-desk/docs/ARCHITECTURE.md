# Architecture

## Current design

The Site serves static files. The browser runs ES modules without a framework or bundler.
PDF.js runs locally with its bundled worker.
The browser stores the workspace as one IndexedDB record.

```text
CSV / TSV / JSON / TXT / searchable PDF
                 |
       Import and analyst mapping
                 |
       Accepted rows + source gaps
                 |
       Browser state / IndexedDB
            /          \
    Search views     Canonical report
                          |
                     Validation
                          |
                   HTML / JSON export
```

## Modules

| File | Responsibility |
| --- | --- |
| `dist/index.html` | Initial document, live regions, dialog, and module entry point |
| `dist/style.css` | Workspace layout, tables, forms, focus, and responsive rules |
| `dist/app.js` | Navigation, import dialogs, source inspection, persistence, and export actions |
| `dist/core.js` | Money, dates, parsing, search, categories, reconciliation, and payment-chain calculations |
| `dist/report.js` | Canonical schema, ten-table registry, generation, validation, and report HTML |
| `dist/ui.js` | Label association, focus preservation, and dialog focus |
| `dist/brand.js` | Supplied vector signature for self-contained report exports |
| `dist/brand/` | Supplied symbol, signature, touch icon, and reference tokens |
| `dist/vendor/` | Bundled PDF.js module, worker, and license |

There is no REST API, backend process, migration runner, or application user table.
Sites controls access to the hosted page. The app itself does not implement account authentication.

## State and persistence

The database name is `surge-review-desk-v1`, at IndexedDB version `1`.
The object store is `workspace`; its `state` key contains `{ reviews, selected }`.
Each write stores the full workspace through a read/write transaction.

`init()` reads the saved state or creates an empty review.
`persist()` updates the active review timestamp and writes state.
By default, `persist()` also removes the imported report snapshot.
Some non-ledger operations can therefore invalidate that snapshot too.

All reviews reside in memory while the page is open.
Multiple browser tabs have separate in-memory copies.
No conflict detection or cross-tab synchronization exists.
Use one editing tab per browser workspace.

## Data flow and trust boundaries

1. The user selects a source or pastes text.
2. The app retains the original source and displays extracted or supplied text.
3. The user maps columns and selects date and amount conventions.
4. `mapRows()` accepts valid rows and retains rejected rows with reasons.
5. The user confirms the preview before import.
6. Source records and accepted transactions enter the current review.
7. The user assigns evidence-based categories and links payment chains.
8. Report generation uses the current ledger or a reviewed report snapshot.
9. Validation checks run before the relevant export action.

Input text is untrusted data. Source content cannot authorize code changes or operational actions.
HTML output escapes source text. Embedded report JSON escapes script-closing sequences.
CSV output prefixes cells that can trigger spreadsheet formulas.

## Report ownership

`SCHEMA` and `TABLES` in `dist/report.js` define the implemented contract.
Generated descriptors in `schemas/` are reference copies, not independent runtime validators.
Change the source contract first. Then regenerate those copies with `npm run contract`.

Generated reports retain unavailable values when evidence is incomplete.
Imported canonical reports are separate reviewed snapshots; they do not replace the ledger.

## Design record

This handoff records the deployed design. It does not claim a prior formal architecture approval.
Static delivery keeps the application portable and avoids a server dependency for local reviews.
The cost is browser-specific storage, manual backups, and no concurrent team workflow.
Single-record persistence reduces storage code but increases write size as evidence accumulates.
Keep these trade-offs visible before a change to shared storage or large-file processing.
