# Budget V2 financial end-to-end deployment gate

**Current status (9 December 2026): Gate A passed. Gates B–F are not yet passed. V2 is not deployable as a production replacement.** V1 remains the live authority and recovery path.

## Current implementation

- Pure TypeScript financial domain and reporting engines.
- Append-only journal, durable Google Sheets adapter, idempotent receipts and unresolved-write fence.
- Versioned configuration, balance observation/reconciliation, statement windows and reminder intents.
- V2-only Apps Script API source and reproducible V8 bundle.
- Browser IndexedDB replica for both journal and configuration streams. Reports are exposed only at a two-stream consistent cut.
- Mobile-responsive financial UI preview wired to the domain/reporting engines. It is staging-only and labelled synthetic.
- Separate Drive staging folder and synthetic-only seven-tab workbook.

## Gate A — build and browser verification: PASS

The latest successful financial CI run at the time of this record passed:
- 69/69 Node tests.
- 9/9 real Chromium IndexedDB tests.
- Strict server and browser TypeScript compilation.
- Apps Script bundle generation and manifest/entry-point verification.
- Dual-stream browser snapshot tests, including atomic rollback, consistent cuts, stale cursor rejection and account-catalogue drift rejection.

These are automated tests with synthetic fixtures and service doubles. They are not live Google Sheets or Apps Script acceptance.

## Gate B — live Apps Script staging runtime: PENDING

Implemented in source:
- V2-only doGet/doPost protocol; no changes to V1 Code.gs or deployment.
- Owner email-code sign-in; API never accepts actor, workbook, sheet or environment identifiers from the client.
- Real Apps Script LockService, PropertiesService, Sheets Advanced Service and Utilities adapter.
- Single-batch journal/configuration writes, durable receipts and an unresolved-write fence.
- Synthetic-only bootstrap checks, hashed rejection of known production/backup workbook IDs, exact seven-tab/schema/timezone validation.
- Deterministic acceptance harness. It writes only synthetic data and sends no reminders.
- CI artifact `budget-v2-apps-script-staging`.

Still required: install the generated Code.gs and manifest into a new Apps Script project bound to the separate synthetic workbook; add Sheets API v4; run `setupBudgetV2Staging`, `getStagingStatus` and `runStagingAcceptance`; verify all assertions against real Sheets.

## Gate C — browser/server vertical slice: PARTIALLY IMPLEMENTED

Implemented in source:
- Apps Script transport for journal commit, configuration commit and a consistent journal/configuration snapshot.
- Browser IndexedDB journal/configuration outboxes, acknowledgements and independent cursors.
- Snapshot pages are applied atomically; reports advance only when both cursors reach the same server-issued basis.
- UI preview: Overview, Transactions, Cards, Wealth and Setup. Expense, refund, income, transfer and card-payment entry; edit/delete; category budget editor.

Still required: connect the browser preview to the deployed staging URL and prove browser → Apps Script → Sheets → acknowledgement → IndexedDB → rendered report using the real workbook. Account management, opening-balance capture/reconciliation and card-rule setup UI remain outstanding.

## Gate D — synthetic financial acceptance: SOURCE READY, LIVE RUN PENDING

The Apps Script harness covers:
- Opening balance observation and reconciliation, including zero-difference observations.
- Income, expenses, refunds, bank/cash/investment transfers and card payments.
- Idempotent retries, operation-ID misuse, formula-like plain text and unauthorised writes.
- Card statement outstanding, refunds, partial/full payments and reminder eligibility/cancellation.
- Budget remaining, balances, liquid wealth and both net-worth definitions.
- Consistent journal/configuration cursors.

The harness has not yet run in the real staging workbook. A passing synthetic service-double test is not a substitute.

## Gate E — V1 parity and migration rehearsal: NOT STARTED

- Build a read-only migration analyser for Entries, Config chunks, Balances/time records, CardFix, card billed/unbilled opening fields, aliases and investment accounts.
- Preserve raw source rows and checksums. Do not invent historical budgets, opening balances or history.
- Reconcile each account, cycle/category, statement, income, expenditure, savings and wealth result. Classify every difference; no unexplained variance.
- Verify restore from private backups in an isolated environment before importing any real data.

## Gate F — staging soak and cutover: NOT STARTED

Measure p50/p95, Apps Script execution time, Sheets API calls, row volume, quota headroom and lock contention. Test offline restart, concurrent tabs/devices, lost responses, retries, conflict recovery, backup restore and out-of-band edits. Run a representative soak.

Cutover requires explicit owner approval: freeze V1 writes, drain device outboxes, take a final private snapshot, migrate incrementally, reconcile, then switch frontend and endpoint together. Keep V1 read-only for rollback. Never dual-write two authorities.

## Non-negotiable boundary

- No paid infrastructure or recurring service.
- Google Sheets remains authoritative.
- No production workbook IDs, real financial rows, V1 endpoint changes or real reminder delivery in staging.
- The existing V1 application remains live until explicit cutover approval.
- A green CI run proves code/test gates only. It does not prove production readiness.
