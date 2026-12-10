> **Existing staging installation:** The 19-test live acceptance suite already passed. Do not rerun setup or acceptance, clear the workbook, or create a new deployment merely because the frontend moved. Keep the existing V2 `/exec` URL. These instructions apply to a fresh synthetic installation only.

# Budget V2 — deploy the staging backend from your browser

**No downloads. No local installations. No terminal.** GitHub Actions builds the Apps Script files. You copy the two generated files from GitHub into Google's Apps Script editor and deploy from there.

This procedure installs the V2 backend into a new Apps Script project attached to the synthetic staging workbook. It does not modify V1.

## The only two files to copy

Google Apps Script uses the `.gs` extension for server code. The executable file is named **Code.gs** (not Code.js).

1. **[Open Code.gs in GitHub](https://github.com/Efrahdev/Personal/blob/main/v2/deploy/apps-script/Code.gs)** · [Open raw Code.gs text](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/Code.gs)
2. **[Open appsscript.json in GitHub](https://github.com/Efrahdev/Personal/blob/main/v2/deploy/apps-script/appsscript.json)** · [Open raw manifest text](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/appsscript.json)

The links above point to the latest generated files on `main`. The generated bundle is published by GitHub Actions only after the financial tests, browser tests, site build and Apps Script bundle verification pass.

**Copy the file contents, not the URL.** Open each raw text link, press Ctrl+A, Ctrl+C, then paste into the matching Apps Script file.

Do not copy the individual TypeScript files under `v2/src`. GitHub Actions has already combined those modules into the single executable `Code.gs`.

## Part A — open the correct staging workbook

1. Open the [Budget V2 Staging — Finance Workbook (Synthetic)](https://docs.google.com/spreadsheets/d/1yHwsJoj2n9-UdgTDfBmwym4uSv44W2vLNmN_hLXql9c/edit).
2. Confirm the workbook title is **Budget V2 Staging — Finance Workbook (Synthetic)**.
3. In that workbook, click **Extensions → Apps Script**.
4. Google opens a new Apps Script project bound to this workbook. Keep this project separate from the existing V1 Apps Script project.
5. In the Apps Script editor, open the default `Code.gs` file.

The staging workbook has been checked: it has the seven expected tabs, 14 synthetic accounts, the `v2-finance-2` schema, and empty transaction/journal/configuration history.

## Part B — paste the two files

### 1. Replace Code.gs

1. Open the [raw Code.gs file](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/Code.gs) in a browser tab.
2. Press **Ctrl+A**, then **Ctrl+C**.
3. Return to the Apps Script editor.
4. Click inside `Code.gs`, press **Ctrl+A**, then **Ctrl+V**.
5. Save the project.

### 2. Replace appsscript.json

1. In Apps Script, click **Project Settings** (the gear icon on the left).
2. Enable **Show "appsscript.json" manifest file in editor**.
3. Return to the Editor. Open `appsscript.json` in the file list.
4. Open the [raw appsscript.json file](https://raw.githubusercontent.com/Efrahdev/Personal/main/v2/deploy/apps-script/appsscript.json) in a browser tab.
5. Press **Ctrl+A**, then **Ctrl+C**.
6. Return to Apps Script, replace the entire manifest contents, and save.

The manifest specifies the V8 runtime, Asia/Calcutta time zone, Google Sheets API v4 service and the OAuth scopes used by the staging backend.

### 3. Confirm the Sheets service

1. In Apps Script, find **Services** in the left panel.
2. Confirm **Google Sheets API** is listed with identifier `Sheets`.
3. The manifest already declares this service. If it is not listed, click **+**, select **Google Sheets API**, and add it.

## Part C — initialise and test the staging backend

Use the function selector at the top of the Apps Script editor. Run these functions individually and in this exact order.

### 1. Run `setupBudgetV2Staging`

- Select `setupBudgetV2Staging`.
- Click **Run**.
- Review Google's permission request and allow it.
- Expected result: `ok: true`, environment `staging-budget-v2-20261209-01`, schema `v2-finance-2`, and all seven tab names.

This pins the new Apps Script project to the synthetic workbook. The code explicitly rejects the known V1 production and backup workbook IDs.

### 2. Run `getStagingStatus`

- Select `getStagingStatus`.
- Click **Run**.
- Inspect the execution result.

Expected values:

- `configured: true`
- `schema: "v2-finance-2"`
- `accountCount: 14`
- `journalRevisions: 0`
- `configurationRevisions: 0`
- `environment: "staging-budget-v2-20261209-01"`

### 3. Run `runStagingAcceptance`

- Select `runStagingAcceptance`.
- Click **Run**.
- Open **Execution log** and inspect the JSON result.

Proceed only if:

- `ok: true`
- `failed: 0`
- `journalRevisions: 12`
- `configurationRevisions: 11`

The acceptance run writes deterministic synthetic transactions and configuration records into this staging workbook. It sends no reminders and does not read or write V1 data. Re-running it uses the same operation IDs and is designed to be idempotent.

If a function fails, stop and share its error/result before proceeding. Do not try to repair the workbook manually.

## Part D — deploy the Apps Script web app

Do this only after the acceptance run passes.

1. In Apps Script, click **Deploy → New deployment**.
2. Click the gear icon and select **Web app**.
3. Set **Execute as** to **Me** (your account).
4. Set **Who has access** to **Anyone**. This is required by the current browser-to-Apps-Script API design.
5. Click **Deploy** and complete any Google authorisation prompt.
6. Copy the Web app URL ending in `/exec`.
7. Open that URL in a new browser tab.

Expected health response:

```json
{"ok":true,"service":"budget-v2-staging","status":"available"}
```

Keep the Web app URL; it is the endpoint needed for the next browser-integration step.

For future code updates, open the same two GitHub links, replace the contents of the existing files, save, then choose **Deploy → Manage deployments → Edit → New version → Deploy**. Do not create a new Apps Script project for every release.

## What this deployment completes — and what it does not

**Completed by this procedure:** the isolated V2 Apps Script backend is installed, authorised, tested against the real synthetic Google Sheets workbook and published as a Google-hosted web app.

**Still outstanding:** connecting the separate V2 browser frontend to this deployed endpoint and completing the browser → Apps Script → Google Sheets end-to-end test. This is not yet a usable V1 replacement and is not approval to migrate household financial data or cut over.

**Do not modify the V1 Apps Script project, V1 workbook or V1 deployment.**
