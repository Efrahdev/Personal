# Phase 0 — protection and recovery gates

Source recovery reference: `backup/v1-baseline-2026-12-09` at `4b08b18835bc4d3f978433506edf28929f51fb15`. Keep this branch unchanged; it is a recovery ref, not enforced branch protection. No change to production main or deployment authorised. Code rollback cannot restore data. The repository is public: never add live data, Vault exports, tokens, Script Properties, IDs of new private resources or personal backup manifests to Git.

## Owner-controlled private backups (not yet verified)

- Identify deployed Pages revision and current Apps Script deployment version. Retain exact deployed code and private configuration securely; do not redeploy or change URLs.
- In a restricted private Drive location make full copies of the financial workbook and contacts workbook (all tabs, hidden tabs, formulas, metadata). Export an additional offline copy securely. Preserve the notes folder files and sharing metadata; map original and copied file IDs; keep Vault encrypted separately and do not include credentials in ordinary test fixtures.
- Preserve pending device operations: verify sync status on every device, export unsent records privately; do not clear storage or sign out. A final coherent snapshot requires coordinating a brief write freeze/drain; do not freeze production without approval.
- Record privately the snapshot timestamp, version, counts, hashes, IDs and errors. Test restore into isolated workbooks/folders and a separate Apps Script project; remap file references and disable notifications, triggers, and access to live resources. Compare counts, content hashes, balances, card debt and category totals. Only mark the recovery gate passed after independent verification. Never test restore on the existing application.

## Remaining gates

1. Isolated staging app origin/cache namespace and backend credentials; refuse production resource IDs.
2. Synthetic tests for financial engine, API, offline queue, idempotency and conflict handling; add browser and integration coverage for Notes and Contacts.
3. Private migration rehearsal and reconciliation; no production changes until explicit owner approval.
4. Cutover rollback must preserve writes made after migration; source branch alone is insufficient.
