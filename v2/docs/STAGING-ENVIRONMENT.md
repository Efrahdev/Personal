# Budget V2 — synthetic staging environment

**Purpose:** isolate V2 backend and browser integration testing from the deployed V1 household tracker. This workbook contains synthetic accounts and test events only. It is not a copy of the production workbook.

## Resources

- Drive folder: https://drive.google.com/drive/folders/1Gw_Bv8uzDnW1pvgOnDMfWLEhS8wCeqxc
- Workbook: https://docs.google.com/spreadsheets/d/1yHwsJoj2n9-UdgTDfBmwym4uSv44W2vLNmN_hLXql9c/edit
- V2 source: https://github.com/Efrahdev/Personal
- Generated Apps Script code: https://github.com/Efrahdev/Personal/blob/main/v2/deploy/apps-script/Code.gs
- Generated Apps Script manifest: https://github.com/Efrahdev/Personal/blob/main/v2/deploy/apps-script/appsscript.json
- [Complete browser-only deployment instructions](../DEPLOY-TO-APPS-SCRIPT.md)

## Verified workbook shape

- Seven tabs: Accounts (0), Transactions (1), Ledger (2), ChangeLog (3), Operations (4), Config (5), FinancialConfig (6).
- Locale en_GB; timezone Asia/Calcutta.
- Schema v2-finance-2; environment marker staging-budget-v2-20261209-01.
- Accounts has 14 synthetic-only entries; transaction, journal, change and operations tabs contain headers only; Config has environment/schema/initial cursors; FinancialConfig contains only its header.
- No V1 rows, personal account names, balances, contacts, notes, card details, tokens or vault data have been copied.

## Existing installation (10 December 2026)

The staging backend has been deployed and the 19 live acceptance tests passed. The workbook now contains 12 journal and 11 configuration revisions. Keep the existing deployment and workbook; do not rerun setup or acceptance. The following instructions are historical and apply only to an empty new synthetic workbook.

## Installation boundary

No local downloads, terminal, Node.js, Python, npm or clasp are required.

1. Open this workbook and select **Extensions → Apps Script** to create a separate bound project. Do not open or modify the V1 Apps Script project.
2. Replace the new project's entire `Code.gs` with the contents of the generated [Code.gs file](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/Code.gs).
3. Enable the manifest editor in Project Settings and replace `appsscript.json` with the contents of the generated [manifest](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/appsscript.json).
4. Confirm Google Sheets API v4 is listed in Services.
5. Run `setupBudgetV2Staging`, then `getStagingStatus`, then `runStagingAcceptance`, in that order.
6. Continue only if the status reports 14 synthetic accounts and zero initial revisions, and acceptance reports `ok: true` and `failed: 0`.
7. Deploy a new Web app only after acceptance passes. Execute as the script owner and allow access to Anyone, as required by the current browser API design.
8. Keep the resulting `/exec` URL for the next browser-integration step.

## Restrictions

Do not connect V1 data, enable recurring triggers, send real reminders, edit the V1 deployment, or use this workbook as the production source of truth. A passing staging acceptance run is not migration parity or cutover approval.
