# Report contract

The implemented schema version is `2.7-html`.
`dist/report.js` exports `SCHEMA`, `TABLES`, `buildReport`, `validateReport`, `reportTable`, and `reportHTML`.

## Reference artifacts

- `schemas/report-v2.7.descriptor.json` mirrors the custom runtime schema descriptor.
- `schemas/report-tables.json` gives each table's path, column order, and nested schema.
- `examples/empty-report.synthetic.json` is a complete valid report with unavailable measures.

The descriptor is **not JSON Schema Draft 2020-12** or another standardized JSON Schema dialect.
Use `validateReport()` for the implemented validation behavior.

All declared properties are required, including properties whose values can be null.
`number?` and `string?` permit null; they do not permit omission.
`{ "array": ... }` describes arrays, and `{ "enum": [...] }` describes allowed values.

## Money and unknown values

A report measure contains `cents`, `status`, `detail`, and `evidence_ids`.
Known monetary values use integer cents.
Null amounts require an explicit missing or inapplicable status.
Zero is an amount, not a substitute for missing evidence.

```json
{
  "cents": null,
  "status": "UNVERIFIED",
  "detail": "Independent evidence is required.",
  "evidence_ids": []
}
```

## Required table groups and columns

The lists below come from the deployed `TABLES` registry.
Object values retain their complete nested fields in the canonical JSON.

### Table 1 — Coverage & account integrity

Data path: `coverage.accounts`

`account_id`, `bank`, `masked_account`, `partial_or_missing`, `reconciliation_result`, `source_status`, `notes`, `is_primary`, `months_covered`, `counted_months`, `evidence_ids`.

### Table 2 — Monthly revenue

Data path: `revenue.months`

`month`, `covered_calendar_days`, `covered_business_days`, `gross_credits`, `stripped_inflows`, `true_revenue`, `strip_components`, `qualifying`, `exclusion_reason`, `evidence_ids`.

### Table 3 — Revenue streams

Data path: `revenue.streams`

`stream_id`, `revenue_tag`, `descriptor`, `cadence`, `notes`, `transaction_count`, `average_item`, `qualifying_month_total`, `cv`, `concentration_percent`, `monthly_amounts`, `evidence_ids`.

### Table 4 — MCA positions & event history

Data path: `mca_stack.positions`

`position_id`, `funder`, `disposition`, `confidence`, `funding_match_status`, `cadence`, `expected_vs_cleared`, `notes`, `status`, `account_ids`, `funding_date`, `funding_amount`, `payment_level`, `observed_collections`, `modeled_monthly_cost`, `scenario_monthly_cost`, `funding_evidence_ids`, `last_cleared_debit_date`, `first_observed_date`, `first_three_cleared_tx_ids`, `latest_cleared_tx_id`, `all_cleared_tx_ids`, `closure_evidence`, `coverage_gaps`, `evidence_ids`, `events`.

### Table 4b — Peak versus current stack

Data path: `mca_stack.peak`

`peak_month`, `peak_handled_monthly`, `peak_weekly_equivalent`, `peak_daily_equivalent`, `peak_true_revenue`, `current_monthly`, `current_weekly`, `current_daily`, `drop_monthly`, `drop_weekly`, `drop_daily`, `peak_positions`, `peak_holdback`, `drop_percent`, `comparison_basis`, `evidence_ids`.

### Table 5 — Non-MCA obligations

Data path: `obligations.rows`

`category`, `counterparty_or_basis`, `notes`, `monthly_average`, `account_ids`, `qualifying_months`, `transaction_count`, `ambiguous`, `included_in_o`, `evidence_ids`.

### Table 6 — Payment capacity

Data path: `capacity`

`basis_r`, `live_stack_s`, `obligations_o`, `worst_month_w`, `room_a`, `room_b`, `room_c`, `room_d`, `headline_monthly`, `headline_weekly`, `headline_daily`, `conservative_monthly`, `conservative_weekly`, `conservative_daily`, `stress_factor`, `headline_percent_of_basis`, `conservative_percent_of_basis`, `headline_binding`, `conservative_binding`, `binding_explanation`, `formula_conventions`, `material_sensitivities`, `evidence_ids`.

### Table 7 — Return chains

Data path: `returns.chains`

`chain_id`, `counterparty`, `original_descriptor`, `reason_code`, `explanation`, `return_date`, `obligation_or_position_id`, `principal_amount`, `class`, `tier`, `original_attempt_tx_id`, `return_or_recredit_tx_id`, `retry_tx_ids`, `fee_tx_ids`, `cure_result`, `cure_date`, `two_business_day_window_covered`, `evidence_ids`.

### Table 8 — Decision & fixed conclusions

Data path: `conclusion`

`will_pay_read`, `peak_mca_load`, `what_would_flip_this`, `commingling`, `additional_accounts_to_request`, `disclaimer`.

### Table 9 — Liquidity & behavior

Data path: `liquidity`

`overdraft_day_count`, `returned_nsf_chain_count`, `nsf_od_fee_count`, `thin_balance_day_count`, `flight_event_count`, `nsf_od_fee_total`, `thin_balance_threshold`, `lowest_verified_eod`, `overdraft_dates`, `returned_nsf_breakdown`, `lowest_verified_eod_date`, `flight_events`, `sweep_to_return_chains`, `five_lowest_valid_eod_dates`, `secondary_account_notes`, `coverage_limits`, `evidence_ids`.

## Additional required sections

The root also retains report metadata, the decision, attribution gates, missing-account requests, evidence, and quality results.
See the complete descriptor for every field and nested object.

The five fixed conclusion keys are `will_pay_read`, `peak_mca_load`, `what_would_flip_this`, `commingling`, and `additional_accounts_to_request`.
The exact disclaimer is:

> Capacity test with return/OD exception log. Not a fund recommendation.

## Validation and rendering

`validateReport(report)` returns an array of error strings.
An empty array means the implemented checks pass.
`reportHTML(report)` invokes validation and throws if those checks fail.
The HTML contains ten table groups and one embedded `script#report-data` JSON object.
Core report content remains readable without JavaScript.

Checks include required structure, selected statuses, integer cents, evidence references, and available arithmetic identities.
Category checks separate strips, non-MCA obligations, and unresolved versus live position costs.
They do not replace a review of source truth or all original underwriting requirements.
See `KNOWN_LIMITS.md` for the precise validation boundary.

## Calculation conventions present in the contract

```text
A = R - S
B = 0.60 * R - S
C = R - S - O
D = 0.60 * W - S
HEADLINE = max(0, min(B, C))
CONSERVATIVE = max(0, min(C, D))
weekly = monthly / (52 / 12)
daily = monthly / 21.67
```

These identities support validation of available values.
The generated workspace report does not establish the live stack needed for supported capacity ceilings.
