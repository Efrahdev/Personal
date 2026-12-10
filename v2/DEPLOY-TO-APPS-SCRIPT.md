# Budget V2 — copy-only Apps Script staging installation

**No local installation is required.** Do not install Node.js, Python, npm, clasp or any other development tool on your laptop. GitHub Actions compiles the TypeScript source and publishes the verified Apps Script files in this branch.

This procedure installs only the isolated V2 staging backend. It does not modify or replace V1.

## The only two files to copy into Apps Script

1. **Executable code:** [Code.gs](https://github.com/Efrahdev/budget/blob/architecture/v2/v2/deploy/apps-script/Code.gs)
   - Raw text: https://raw.githubusercontent.com/Efrahdev/budget/architecture/v2/v2/deploy/apps-script/Code.gs
2. **Project manifest:** [appsscript.json](https://github.com/Efrahdev/budget/blob/architecture/v2/v2/deploy/apps-script/appsscript.json)
   - Raw text: https://raw.githubusercontent.com/Efrahdev/budget/architecture/v2/v2/deploy/apps-script/appsscript.json

Open each raw link, select all, copy, and paste the contents into the matching Apps Script file. Do not paste the URL itself into the Apps Script editor.

All TypeScript modules under `v2/src` are development source. GitHub Actions bundles them into the single executable `Code.gs`. Do not paste those modules individually into Apps Script.

## Installation

1. Open the [synthetic-only V2 staging workbook](https://docs.google.com/spreadsheets/d/1yHwsJoj2n9-UdgTDfBmwym4uSv44W2vLNmN_hLXql9c/edit).
2. In that workbook, select **Extensions → Apps Script**. This creates/opens a separate Apps Script project bound to this staging workbook.
3. Confirm you are in the new V2 staging project. Do not open, edit or deploy the existing V1 Apps Script project.
4. In the Apps Script editor, open `Code.gs`. Replace its entire contents with the contents of the [Code.gs raw file](https://raw.githubusercontent.com/Efrahdev/budget/architecture/v2/v2/deploy/apps-script/Code.gs).
5. In **Project Settings**, enable **Show "appsscript.json" manifest file in editor**.
6. Open `appsscript.json` in the editor. Replace its entire contents with the [manifest raw file](https://raw.githubusercontent.com/Efrahdev/budget/architecture/v2/v2/deploy/apps-script/appsscript.json).
7. Save the project. Under **Services**, confirm **Google Sheets API** (v4, identifier `Sheets`) is present. If it is absent, click **+**, add **Google Sheets API**, and save.
8. In the function selector, select `setupBudgetV2Staging`, then click **Run**. Review and grant Google's requested permissions. This validates and pins the synthetic staging workbook in the new script project's private Script Properties.
9. Select `getStagingStatus` and click **Run**. Confirm `configured: true`, schema `v2-finance-2`, 14 synthetic accounts, and zero journal/configuration revisions.
10. Select `runStagingAcceptance` and click **Run**. Inspect the execution log. Continue only if the result reports `ok: true` and `failed: 0`. It writes deterministic synthetic test rows into the staging workbook and sends no reminders.

## Web-app deployment — only after acceptance passes

1. In Apps Script, select **Deploy → New deployment**.
2. Select the **Web app** deployment type.
3. Set **Execute as** to your account (the script owner).
4. Set access to **Anyone**, as required by the current V2 API/client design. The API's data operations still require the owner email-code login and a valid session; do not share session tokens or login codes.
5. Click **Deploy**, complete any authorisation prompts, and copy the resulting Web app URL. Keep it private until the staging integration has been verified.

For a later code update, paste the newly generated `Code.gs` and manifest into this same V2 staging project, save, then use **Deploy → Manage deployments → Edit → New version → Deploy**. Do not create a new project for every code update.

## Safety boundary

- Use only the synthetic staging workbook linked above.
- Do not bind this project to the V1 production workbook or its backup.
- Do not import real household financial data, enable recurring triggers, or send real reminders.
- Do not change the V1 deployment or endpoint.
- Passing this staging test is not V1 migration parity or approval to cut over.

## What is not yet complete

This installs and tests the V2 Apps Script backend. The separate V2 browser frontend still needs to be published and connected to this staging Web app URL. Do not treat the backend deployment alone as a completed, usable replacement for V1.
