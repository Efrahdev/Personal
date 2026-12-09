# Budget V2 — synthetic staging environment

**Purpose:** isolate Gate B–D testing from the deployed V1 household tracker. This workbook contains synthetic accounts and test events only. It is not a copy of the production workbook.

## Resources

- Drive folder: https://drive.google.com/drive/folders/1Gw_Bv8uzDnW1pvgOnDMfWLEhS8wCeqxc
- Workbook: https://docs.google.com/spreadsheets/d/1yHwsJoj2n9-UdgTDfBmwym4uSv44W2vLNmN_hLXql9c/edit
- V2 source: https://github.com/Efrahdev/budget/tree/architecture/v2

## Verified workbook shape

- Seven tabs: Accounts (0), Transactions (1), Ledger (2), ChangeLog (3), Operations (4), Config (5), FinancialConfig (6).
- Locale en_GB; timezone Asia/Calcutta.
- Schema v2-finance-2; environment marker staging-budget-v2-20261209-01.
- Accounts has 14 synthetic-only entries; transaction, journal, change and operations tabs contain headers only; Config has environment/schema/initial cursors; FinancialConfig contains only its header.
- No V1 rows, personal account names, balances, contacts, notes, card details, tokens or vault data have been copied.

## Installation boundary

Install the generated Apps Script package only as a new bound project from this workbook: Extensions → Apps Script. Do not open or modify the existing V1 Apps Script project.

Use the latest GitHub Actions artifact `budget-v2-apps-script-staging`:
1. Replace Code.gs with the artifact's Code.gs.
2. Enable the appsscript.json manifest in Project Settings and replace it with the artifact's manifest.
3. Add Google Sheets API v4 in Services.
4. Run setupBudgetV2Staging and grant the requested scopes.
5. Run getStagingStatus; expect configured=true, schema v2-finance-2 and zero journal/configuration revisions.
6. Run runStagingAcceptance. It writes deterministic synthetic rows, validates financial calculations and sends no notifications.
7. Deploy a new Web app only after the acceptance run passes. Execute as the script owner. The client API requires an owner email-code session.

## Restrictions

Do not connect V1 data, enable recurring triggers, send real reminders, edit the V1 deployment, or use this workbook as the production source of truth. A passing staging acceptance run is not migration parity or cutover approval.
