# Data contract

## Input formats

CSV and TSV require a header and at least one data row.
TXT accepts the same tabular content.
JSON accepts an array of objects or an object with a nonempty `transactions` array.
PDF.js extracts searchable text. It does not identify bank columns or perform OCR.

The file input accepts sources up to 20 MiB.
The JSON backup and reviewed-report input accepts files up to 40 MiB.
Pasted text has no equivalent explicit file-size check.
Browser memory and storage limits also apply.

| Mapped field | Convention |
| --- | --- |
| `date` | ISO by default; explicit MDY or DMY with a four-digit year |
| `description` | Required source description |
| `amount` | Signed currency amount; positive credit and negative debit by default |
| `credit`, `debit` | Alternative positive columns; both cannot contain nonzero amounts |
| `direction` | Optional credit/debit designation for a signed-amount input |
| `account` | Source account label; fallback from the import dialog |
| `reference` | Source page/row reference; defaults to the logical input row |
| `entity` | Optional counterparty label |
| `bankId` | Optional bank or trace identifier |
| `status` | `posted` or `pending`; defaults to `posted` |

Values with more than two decimal places fail import.
Zero, invalid, missing, and ambiguous values enter the rejection log.
The app does not silently round source amounts.
Use explicit source references for PDFs and CSV fields with embedded newlines.

All imported rows start with `tag: 'UNVERIFIED'` and `cleared: false`.
A non-default category requires an evidence note.
An `MCA` row also requires a position ID.

## Workspace and review

| Record | Fields |
| --- | --- |
| Workspace | `reviews`, `selected` |
| Review | `id`, `name`, `created`, `updated`, `sources`, `transactions`, `periods`, `chains`, `savedViews`, `primaryAccount`, `notes` |
| Optional review fields | `demo`, `reportSnapshot`, `reportSnapshotSource` |

## Source

| Field | Meaning |
| --- | --- |
| `id`, `name`, `kind` | Identity, source filename, and input kind |
| `account` | Source-level account label |
| `raw` | Original text, or base64 bytes for a PDF |
| `text` | Supplied, extracted, or normalized text |
| `isBinary`, `pages` | Binary indicator and page count when available |
| `hash` | SHA-256 of the stored raw string for exact-source checks |
| `added` | Import timestamp |
| `rejected` | Rejected rows, original values, and reasons |
| `gaps` | Source coverage and extraction limitations |

The source hash checks exact source duplication within a review.
It is not a bank signature or proof of authenticity.
Repeated transactions across different sources require manual review.

## Transaction

| Field | Meaning |
| --- | --- |
| `id` | UUID assigned on import |
| `sourceId`, `sourceRef`, `sourceRow` | Source link and logical row |
| `date` | Account-local date as `YYYY-MM-DD` |
| `amount` | Signed integer cents |
| `description`, `entity`, `bankId` | Description, optional entity, and optional bank identifier |
| `account` | Normalized display label |
| `status`, `cleared` | Posting status and independently checked clearance |
| `tag`, `evidenceNote`, `positionId` | One category, its evidence, and optional position identifier |
| `raw` | Original input values |

Long digit sequences in the normalized account label become a last-four display plus a distinguishing hash reference.
This is a display transformation. Original source content and raw row values can retain complete account numbers.
The hash reference is not proof that two labels identify the same bank account.

## Reconciliation period

Fields: `id`, `account`, `start`, `end`, `beginning`, `ending`, `complete`, `reference`.
Balances use integer cents or `null`.
`complete` records the user's coverage attestation.
It does not represent an automatic source-completeness test.

## Payment chain

Fields: `id`, `counterparty`, `originalId`, `returnId`, `retryIds`, `feeIds`, `class`, `tier`, `reason`, `linkEvidence`, `windowCovered`.
Each selected transaction has one role within the chain.
The UI prevents an identified return from appearing in another chain.
The analyst must establish the same obligation and counterparty through `linkEvidence`.

## Saved views and backup

A saved view contains `name`, `view`, and `filters`.
Filters contain `q`, `account`, `direction`, `start`, and `end`.
The current visible row limit starts at 100; `Show next` reveals more rows.

The backup envelope is `{ format: 'surge-review-backup-v1', review: ... }`.
A restore assigns a new review ID and adds ` · restored` to its name.
Source and transaction IDs inside the restored review remain intact.
The backup includes source evidence. A report JSON file is not a full review backup.
