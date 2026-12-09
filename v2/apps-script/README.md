# Budget V2 Apps Script staging runtime

This is a separate V2 runtime for the synthetic-only staging workbook. Never bind it to the V1 production workbook or its backup.

## Included
- V2-only JSON API, Google Sheets API v4 adapter, Apps Script script lock, atomic batch writes, operation receipts and unresolved-write fence.
- Owner-only email-code login, one-time ten-minute codes, 30-day sessions and rate-limited email delivery.
- Journal/configuration commit and pull endpoints plus a one-lock dual-stream snapshot.
- Deterministic synthetic acceptance tests against the real Sheets adapter. No reminders are sent.

The wire contract does not accept actor IDs, workbook IDs, sheet IDs or environment names from clients. The server derives internal actor ID `owner` from a valid owner session.

## One-time installation
1. Open Drive folder **Budget V2 Staging — Synthetic Only**.
2. Open **Budget V2 Staging — Finance Workbook (Synthetic)**.
3. Select **Extensions → Apps Script** to create a bound project for this staging workbook.
4. Replace `Code.gs` with the generated file from GitHub Actions artifact `budget-v2-apps-script-staging`.
5. Enable the `appsscript.json` manifest in Project Settings and replace it with the generated manifest.
6. In Services, add **Google Sheets API** (identifier `Sheets`, version v4).
7. Save and run `setupBudgetV2Staging` from the editor. Grant the requested permissions. Setup rejects known production/backup workbook fingerprints and validates the synthetic-only schema before pinning the staging workbook and tab IDs in private Script Properties.
8. Run `getStagingStatus`; verify schema `v2-finance-2`, configured=true, and zero journal/configuration revisions.
9. Run `runStagingAcceptance`. It writes deterministic synthetic data, checks real Sheets persistence, double-entry, reporting, reconciliation and reminder eligibility. It is idempotent and sends no notifications.

## Web app deployment
Deploy only after the editor-based acceptance suite passes. Create a new Web app deployment, execute as the script owner, and allow access to Anyone. All API reads/writes require a one-time owner email code followed by a session token; codes are sent only to the owner pinned during setup. GET returns only a generic health response. Never alter the existing V1 deployment.

Do not import production data or enable recurring triggers. A passing synthetic run is not migration parity or cutover approval.
