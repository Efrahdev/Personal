# Budget V2 — isolated financial workspace

**Status: staging implementation. Not a production replacement.** V1 remains the live authority. The V2 branch, Apps Script project, synthetic workbook, browser database namespace and web-app endpoint are separate. No production workbook, personal financial rows or V1 deployment have been changed.

## Locked architecture

- Zero recurring infrastructure cost. Google Sheets remains the authoritative financial store; Apps Script is the server adapter; IndexedDB provides offline persistence; GitHub Actions provides build/test automation.
- Offline-first modular monolith. Shared pure TypeScript financial rules are used by the Apps Script runtime and browser.
- Facts, configuration, derived reports and device state are separate. The journal is append-only and versioned; a user event produces balanced debit/credit postings. Corrections create revisions; deletes create tombstones.
- All monetary values are integer paise. Reports use explicit effective dates and revision cutoffs.
- The household budget cycle starts on the 25th. Remaining budget is calculated per category; overspending in one category does not reduce another. Unplanned/discretionary spending remains expenditure but does not consume other allocations.
- The owner-defined wealth measure is preserved: available liquid = liquid assets − liabilities − remaining budget; owner net worth = available liquid + non-liquid assets. Conventional net worth is shown separately.
- Financials are P0. Notes and Contacts follow later. Reader remains deferred/unchanged. V1 remains available for recovery until an explicit cutover decision.

## Implemented

- Strict TypeScript financial domain: integer paise, Gregorian dates, validated accounts/events, balanced postings, revisions, refunds, transfers, card payments and reconciliation.
- Reporting: income, expenditure, savings, category budgets, wealth definitions and as-of calculations.
- Versioned configuration: budget snapshots, wealth policies, statement windows, balance observations, reminder state and durable reminder intents.
- Durable Sheets adapter: one script-lock critical section, single Sheets batch, idempotent operation receipts and an unresolved-write fence.
- V2-only Apps Script runtime source: password-protected synthetic-staging journal/configuration API, consistent two-stream snapshot and deterministic synthetic acceptance harness.
- Browser replica: IndexedDB journal and configuration outboxes, independent cursors, atomic snapshot application and a report cut published only when both streams match the same server basis.
- Financial web-app preview: Overview, Transactions, Cards, Wealth and Setup; add/edit/delete journal entries; budget category editor; responsive PWA shell. It is explicitly labelled synthetic staging and does not contain V1 data.

## Verification

The isolated CI pipeline has passed:
- 69 Node tests across domain, reporting, durable persistence, configuration, API and snapshot contracts.
- 9 real Chromium tests covering journal and two-stream IndexedDB behaviour, offline persistence, acknowledgements, atomic rollback, concurrent tabs, tombstones and consistent cuts.
- Strict server/browser TypeScript compilation.
- Apps Script V8 bundle generation and manifest/entry-point verification.

The financial UI preview is built and verified by CI as a separate artifact. Open the artifact's `index.html?preview=1` to inspect all five sections using deterministic, read-only synthetic data; this mode does not call Apps Script, Sheets or IndexedDB. The normal UI asks for a single staging password on each page load. It remembers the verified endpoint, never the password. All financial API requests require the password; the old anonymous flag is ignored by the new backend. Synthetic data only until private migration and security gates are approved.

After every successful V2 CI run on `main`, GitHub Actions publishes the verified Apps Script bundle as copy-ready files under `v2/deploy/apps-script/Code.gs` and `v2/deploy/apps-script/appsscript.json`. No local build tools or ZIP download are required for installation.

CI tests use synthetic fixtures and service doubles. They do not prove that the live Apps Script runtime has been installed, that the staging workbook accepts writes, or that migration parity has passed.

## Build from this directory

Use Node 22.

```powershell
npm install --no-package-lock --ignore-scripts
npm test
npm run test:browser
npm run bundle:apps-script
npm run verify:apps-script
npm run build:site
npm run verify:site
```

GitHub Actions also retains build artifacts for CI inspection. For Apps Script installation, use the copy-ready files committed to the V2 branch; the ZIP artifact is optional and is not required.

## Staging environment

A separate Drive folder and native synthetic-only workbook exist. See:
- `docs/STAGING-ENVIRONMENT.md`
- `apps-script/README.md`
- `docs/FINANCIAL-UI.md`
- `docs/FINANCIAL-E2E-DEPLOYMENT-GATE.md`

For the existing staging installation, do not rerun setup or acceptance on its populated workbook. Use the tested Apps Script bundle from the matching revision, preserve the existing pin and data, and remove `BUDGET_V2_PUBLIC_SYNTHETIC` from Script Properties and add `BUDGET_V2_STAGING_PASSWORD` with a unique high-entropy password of any non-empty length. Never commit or send the password in chat. Deploy the matching frontend and backend together. The old installation guide describes the earlier authenticated version; it is not an upgrade procedure.

After the Apps Script backend has been deployed and its health endpoint responds, follow [`DEPLOY-FRONTEND.md`](DEPLOY-FRONTEND.md) to publish the browser app using GitHub Pages and connect it to the `/exec` endpoint. The browser build and publication are automated by the V2 GitHub Actions workflow; no local tooling is required.

## Explicitly outstanding

- Live Apps Script installation/deployment and real Google Sheets adapter acceptance.
- Browser-to-Apps-Script-to-Sheets vertical slice against the staging workbook.
- Account catalogue management and V1 account/category migration.
- UI for opening-balance capture, reconciliation and card statement-rule setup.
- Reminder dispatch integration; no real reminders are sent by the acceptance harness.
- Read-only V1 migration analyser, parity reconciliation, restore rehearsal and performance soak.
- Notes/Contacts integration. Reader is deferred.

Do not import real financial data, replace the V1 endpoint, enable recurring triggers or cut over without explicit owner approval. A green CI run is not a production-readiness claim.
