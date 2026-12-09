# Budget V2 financial end-to-end deployment gate

Status at architecture/v2 commit 439519b: NOT DEPLOYABLE. This is a deliberate hold, not a production incident. V1 and the recovery branch remain the authority until the owner explicitly approves cutover.

## What exists today

- Pure TypeScript financial domain and reporting engines.
- Append-only journal, simulated Google Sheets batch adapter, persistent operation receipts and an uncertain-write fence.
- Versioned financial configuration, atomic balance observation/reconciliation and persisted reminder preferences/intents.
- Browser IndexedDB outbox and journal pull implementation.
- Synthetic fixtures for the Sheets adapter and browser storage.

The previously reported 61 Node tests exercise domain logic and simulated Apps Script/Sheets services. The browser IndexedDB tests are separate from npm test and require Chromium/Playwright. Neither suite deploys or calls a real Apps Script project or Google spreadsheet.

## Deployment blockers verified by source inspection

1. v2/README.md explicitly says there is no runtime entry point, network adapter, deployment or live-data access.
2. v2/package.json only compiles TypeScript and runs Node tests. There was no CI workflow at the inspected head.
3. apps-script-host.ts is an injected ScriptServices adapter. There is no V2 doPost entry point, trusted identity provider, web API protocol, Apps Script manifest, bootstrap function or deployable bundle.
4. The root apps-script/Code.gs doPost remains the V1 endpoint. It does not route requests to V2.
5. browser/local-sync.ts persists and pulls journal revisions only. It has no configuration cursor, configuration outbox or consistent two-stream snapshot.
6. There is no V2 financial UI wired to the domain engines and no V1-to-V2 migration/restore implementation.
7. Real spreadsheet IDs, tab IDs, spreadsheet time zone, Apps Script scopes, owner identity and deployment version have not been verified.

## Adapter correctness fix

The Google Sheets API spreadsheets.get request must set includeGridData=true when requesting sheets.data.rowData. The adapter previously requested rowData in the field mask without enabling grid data. This commit sets the flag and makes the synthetic Apps Script service reject a read request that omits it. This catches a real deployment failure that the earlier fixture did not model.

## Staged acceptance plan

### Gate A — reproducible build and browser CI
- Strict server and browser TypeScript builds.
- All Node tests, including journal, reports, cards, configuration, reconciliation, reminders and failure recovery.
- Real Chromium IndexedDB tests: offline outbox, restart, duplicate operation, ack-before-pull, pull-before-ack, concurrent tabs, rollback and tombstones.
- Preserve CI output and fail the workflow on any failed test.

### Gate B — deployable Apps Script package
- Add a bundler and deterministic, reproducible Apps Script V8 bundle.
- Add a V2-only doGet/doPost API contract; do not edit the V1 deployment.
- Resolve the actor from a trusted Google identity/session, never from a request field. Initially allow only the owner on staging. No broad public/anonymous write access.
- Wire the V2 DurableWriter and ConfigWriter to real Apps Script LockService, PropertiesService, Sheets Advanced Service and Utilities.
- Add an explicit staging bootstrap/manifest. Require a separate workbook, separate Apps Script project/deployment, staging environment ID, all known production workbook IDs in the deny-list, distinct browser origin and IndexedDB namespace.
- Validate spreadsheet ID, exact tab names and IDs, schema version, text cell types, timezone and expected empty/seeded state before accepting writes.
- Do not automatically clear or recreate a non-empty workbook.

### Gate C — browser/server vertical slice
- Implement transport for commit, config commit, journal pull and config pull.
- Extend IndexedDB to persist both journal and configuration cursors, pending operations and acknowledgements. A report must not combine journal cursor N with configuration cursor M unless the server gives a consistent read basis.
- Wire the financial UI to the shared domain/reporting engines. No V1 endpoint or UI is switched.
- Exercise real browser -> Apps Script -> Sheets -> response -> IndexedDB -> rendered report.

### Gate D — synthetic financial acceptance
Use a fresh isolated staging workbook and deterministic fixtures. Verify:
- Opening positions and reconciliation, including zero difference and correction.
- Income, expense, refund, transfer, cash withdrawal, investment transfer and card repayment.
- Edits, deletes, revision history, idempotent retries, same operation ID with changed payload, stale versions and simultaneous writes.
- Category expenditure, income, savings, budget remaining, account balances, liquid wealth and both net-worth definitions.
- Card opening billed/unbilled coverage, purchases, refunds, statement close, actual due date, partial/full/late payments, overpayment and issuer adjustment.
- Reminder eligibility, snooze, dismissal, payment cancellation, due-date changes, durable intent and provider failure handling. Do not send real notifications during acceptance.
- Formula-like input, invalid amounts/dates/references, unauthorised identity, missing sheet, wrong workbook, manual out-of-band edit and corrupted cursor all fail closed.
- Two browser profiles, offline restart, concurrent tabs, lost response, retry, restore and no duplicate or resurrected records.

### Gate E — legacy parity and migration rehearsal
- Reproduce V1 owner-specific calculations and known historical chart conventions using golden fixtures.
- Build a read-only migration analyser for Entries, Config chunks, Balances/time records, CardFix, card open billed/unbilled fields, aliases and investment accounts.
- Never infer historical budgets or opening balances where source evidence is absent. Preserve unknowns and exception rows.
- Reconcile each account, cycle/category, statement, income, expenditure, savings and wealth result. Every difference must be classified; no unexplained variance.
- Verify backup restore in staging before using any real data.

### Gate F — staging soak and cutover decision
- Measure p50/p95 and Apps Script execution time, Sheets API calls, rows read/written, quota headroom and lock contention using representative data and concurrent clients.
- Run a multi-day staging soak and inspect logs, sync cursors, receipts, reminder intents and recovery behaviour.
- Only after explicit owner approval: freeze V1 writes, drain device outboxes, take a final private snapshot, migrate incrementally, reconcile, then switch the frontend and endpoint together. Keep V1 read-only for rollback. Never dual-write two authorities.

## Non-negotiable boundary

No production workbook ID, production deployment, production data, real reminders or V1 endpoint changes are permitted in this phase. A successful local CI run is Gate A only; it is not evidence that Gates B–F passed.
