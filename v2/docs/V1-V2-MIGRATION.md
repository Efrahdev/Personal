# V1 → V2 private migration rehearsal — increment 1

This is an offline converter, not a deployment, importer or production cutover. The input is the owner-authorised private backup copy, never V1 production or the anonymous staging workbook. Never commit input, output, account mappings, credentials, workbook IDs or real transaction details. The old V1 source repository is not a working dependency; retained characterization fixtures and architecture records in Personal supply the compatibility rules.

## Input contract

Supply a JSON object with four matrices including their header rows:
- entries: ID, Date, Cycle, Type, Category, Amount, Account, Card, Note, For whom, Tag, Refund, Category ID, Account ID, Card ID, Created at, Saved at.
- balances: Date, Account ID, Account, Balance.
- cardFix: Card ID, Card, Statement date, Your figure.
- config: Key, Value, Note. Numbered config part chunks are joined, other keys are ignored. Do not export Users, Vault, Notes or credentials to this converter.

The caller supplies an explicit UTC import timestamp, optional account kind overrides for ambiguous classes, alias resolution and explicit transfer destinations. The adapter accepts ISO calendar dates, legacy MMM-YY cycle labels and decimal INR, not spreadsheet serial dates or locale-dependent date/number guessing. The cycle is fixed at 25–24. Legacy source ID and original timestamps remain in private provenance. Identifiers must satisfy V2 domain validation; invalid IDs are exceptions. Import timestamp is not historical creation time.

## Conversion and reconciliation

Ordinary expenses, positive-amount refunds flagged Yes, income, card repayments, investment destinations encoded as inv:ID and explicitly mapped ATM/other transfers produce V2 journal candidates using the existing V2 posting engine. Archived cards remain valid for history. Missing funding is represented by a designated clearing account and a blocking exception; missing IDs, duplicate source IDs, malformed rows, unrecognised transfer counterparts or category/type disagreements are quarantined. Every candidate is balanced and projected by the existing V2 ledger; cycle totals independently compare legacy row classifications against journal account kinds and posting sides. Structurally invalid rows may not contribute to the source totals, so zero differences never excuse a rejected row.

## Execution

After building with npm test, invoke migrateV1DryRun(source, options) from dist/migration/legacy-dry-run.js. The CLI scripts/migrate-v1-dry-run.mjs can read a private JSON export and private options JSON from paths outside the checkout; it emits only row counts and exception-code counts, not raw financial records or amounts. The program intentionally exits 2 when import is blocked. The full in-memory result includes private journal candidates, source row provenance and per-cycle differences. This is sensitive and must stay outside Git and anonymous staging.

## Remaining gates

- Map ambiguous account classes and unknown funding with owner evidence; resolve aliases and removed categories.
- Convert account balance observations with per-account time markers, coverage and opening/reconciliation postings. Never add movements already covered by observations.
- Resolve legacy cardadj, opening billed/unbilled coverage, statement rules and CardFix. Never count a statement figure as a second debt.
- Migrate historical budget/wealth policies, label unavailable historical allocations, reconcile owner-specific Saved and Wealth definitions.
- Provide a private export/rehearsal workflow, independently reconcile every account/cycle/card and confirm no unexplained differences. Notes, Contacts, Vault, permissions and production cutover are separate gates.
- Generate an independent synthetic analogue for anonymous staging; do not use the actual backup or merely rename its labels.

readyToImport is intentionally always false in this increment. No live write path is included. All source rows must remain in the immutable private export; the engine returns candidate provenance and row-numbered exceptions (Config row 0 denotes a config-level issue, not a sheet row). The release workflow must not be invoked by merging this work until separately authorised.
