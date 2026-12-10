# Budget V2 Apps Script staging runtime

This is a separate V2 runtime for the synthetic-only staging workbook. Never bind it to the V1 production workbook or its backup.

## Included
- V2-only JSON API, Google Sheets API v4 adapter, Apps Script script lock, atomic batch writes, operation receipts and unresolved-write fence.
- Owner-only email-code login, one-time ten-minute codes, 30-day sessions and rate-limited email delivery.
- Journal/configuration commit and pull endpoints plus a one-lock dual-stream snapshot.
- Deterministic synthetic acceptance tests against the real Sheets adapter. No reminders are sent.

The wire contract does not accept actor IDs, workbook IDs, sheet IDs or environment names from clients. The server derives internal actor ID `owner` from a valid owner session.

## One-time installation

No local tools, ZIP download or command-line setup are required. GitHub Actions compiles the TypeScript modules and publishes the two copy-ready files:
- [Code.gs](../deploy/apps-script/Code.gs)
- [appsscript.json](../deploy/apps-script/appsscript.json)

Follow the imperative [Apps Script installation guide](../DEPLOY-TO-APPS-SCRIPT.md). In brief:
1. Open the synthetic-only workbook and select **Extensions → Apps Script** to create a separate bound project.
2. Replace the editor's entire `Code.gs` contents with the contents of the generated Code.gs link.
3. Enable the manifest in Project Settings and replace `appsscript.json` with the generated manifest.
4. Confirm Google Sheets API v4 (identifier `Sheets`) is present under Services.
5. Run `setupBudgetV2Staging`, then `getStagingStatus`, then `runStagingAcceptance`. Continue only when the live staging acceptance result is `ok: true` and `failed: 0`.

Do not paste the TypeScript source modules individually. They are bundled into Code.gs by GitHub Actions.

## Web app deployment
Deploy only after the editor-based acceptance suite passes. Create a new Web app deployment, execute as the script owner, and allow access to Anyone. All API reads/writes require a one-time owner email code followed by a session token; codes are sent only to the owner pinned during setup. GET returns only a generic health response. Never alter the existing V1 deployment.

Do not import production data or enable recurring triggers. A passing synthetic run is not migration parity or cutover approval.
