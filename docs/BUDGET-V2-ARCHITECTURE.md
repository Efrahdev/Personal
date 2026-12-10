# Migration note (10 December 2026)

This is the historical approved architecture. V2 now lives in `Efrahdev/Personal` on `main`; V1 recovery and baseline refs refer to `Efrahdev/budget`. The separate staging backend and workbook remain unchanged. Live browser synchronisation and cutover are not yet accepted.

# Budget V2 — architecture decision record and financial data contract

Status: architectural direction approved by owner; implementation, data migration and production cutover not started.
Baseline: Efrahdev/budget, main, 4b08b18835bc4d3f978433506edf28929f51fb15 (verified 9 December 2026). Development branch: architecture/v2 (created and verified). Source baseline retained at backup/v1-baseline-2026-12-09. No production source or live data modified.

## 1. Locked constraints

- No paid infrastructure, PostgreSQL or Supabase. Keep GitHub Pages, Google Apps Script, Google Sheets, Google Drive and IndexedDB. TypeScript and Vite are proposed build-time tooling; no runtime framework migration is mandated.
- Modular monolith; shared pure financial domain library compiled for browser and Apps Script. Server is authoritative, browser can project provisional offline results. No domain logic in rendering or storage adapters.
- Priority: financials, then Notes and Contacts. Keep Reader unchanged, including Notes integration. Preserve existing UI workflows, keyboard behaviour, owner rules, explainable breakdowns, PWA installation and role boundaries.
- Separate branch, separate Apps Script project/deployment, workbook IDs, Drive folders, browser origin or storage namespaces and service worker scope. Staging must reject production IDs and use synthetic data by default. Never commit data, credentials, backups or deployment secrets to the public repository.

## 2. Financial model

Amounts are integer paise in safe-integer range; decimal input parsed exactly; no floating point rounding during posting. INR initially. Dates are ISO calendar dates in the household time zone Asia/Kolkata (verify spreadsheet zone on migration); server recorded timestamps are UTC. All queries receive an explicit effective date and, when needed, a knowledge/revision cutoff. Sequence breaks same-time ties. Future-dated records are planned for present-position reports, not settled cash or liabilities.

One user transaction produces a balanced journal revision: sum of debits equals sum of credits. Transaction header and postings are committed in the same batch. No independent edits to postings. Account balances and reports are projections, not separate truths. An edit creates a replacement revision and supersedes the previous one; deletion creates a tombstone, never reuses the ID. Audit history retains old revisions. For current corrected reports, only the active revision is counted. For knowledge-as-of reports use the revision visible at the requested cutoff. Reconciliation/statement adjustments have distinct event types and are excluded from ordinary expenditure unless classified explicitly as such.

Posting convention (D = debit, C = credit):
- Bank/cash expense: D expense category, C asset account.
- Card expense: D expense category, C card liability account.
- Refund: reverse corresponding expense and funding account; preserve optional link to original purchase, support unlinked historical refunds.
- Income received: D asset account, C income category.
- Card repayment: D card liability, C bank/cash. Never expenditure.
- ATM withdrawal: D cash, C bank. Never expenditure.
- Investment transfer: D investment asset, C bank. Never expenditure. Market value/valuation updates are separate from cash movements.
- Other transfers: D destination, C source. Unknown legacy counterpart is an explicit clearing account, not invented income or expenditure. Unspecified payment method gets an explicit unknown-funding account; report unresolved balances rather than pretend cash moved.
- Opening balance / reconciliation: balanced against a designated equity or reconciliation account. No effect on ordinary income or expenditure. Credit card opening balance splits billed and unbilled amounts and must not double-count covered entries.

### Proposed logical sheets (final physical layout subject to measured volume)

Financial workbook, single atomic write boundary:
- Accounts: accountId, kind, name, normalSide, liquid, counted, status, version; card liability uses same account identity. Account aliases resolve historical IDs; archived accounts remain valid for history.
- Categories: categoryId, label, kind, unplanned, status, version. Historical classification retained on transaction revision; display names can change without changing amounts.
- Transactions: txnId, revision, kind, effectiveDate, createdAt, recordedAt, commitSeq, categoryId, amountPaise, member, tag, note, status, sourceLegacyId, linkedTxnId.
- Ledger: txnId, revision, lineNo, accountId, debitPaise, creditPaise. Composite key (txnId,revision,lineNo). Journal accounts for category income/expense and internal reconciliation/clearing.
- Budgets: cycleId, categoryId, allocatedPaise, version; future default template separately. Cycle rules have effective ranges; historic periods have fixed boundaries. Discretionary remains unbudgeted; no cross-category reduction of remaining allocations.
- BalanceSnapshots: snapshotId, accountId, effectiveDate, capturedAt, coveredThroughSeq, observedPaise, coverageMode, version. Snapshot observation and any required reconciliation posting commit together. Prior snapshots retained. Snapshot balances are evidence, not an independent running ledger. Today overrides honour existing capture semantics at migration; explicitly separate future planning thereafter. Ambiguous or unverifiable coverage goes to migration exceptions, not invented opening balances.
- CreditCards: cardId, accountId, version, effectiveFrom, statementDay, dueRule, limitPaise, status. No card secrets. Historical rules retained.
- CardStatements: statementId, cardId, periodStart, periodEnd, statementDate, dueDate, ruleVersion, issuerBilledPaise (nullable), status, version. Actual billed amount reconciles through a journal adjustment, not a second liability total. Payment allocations derived by oldest outstanding statement first unless issuer/manual allocation rules require explicit allocation; preserve actual due dates; current and upcoming bills derived from the ledger. Late settlement and overpayment tested separately.
- Reminders: reminderId, sourceType, sourceId, dueAt, recipientId, policy, snoozeUntil, deliveryState, version; no authoritative duplicate amount. Delivery log key (reminderId,recipientId,window,channel). Notification delivery is at-least-once/best effort, not exactly-once; retries, cancellation and stale-state checks.
- Users: identity, role, status, version; separate session records/secrets protected by server; enforce permissions on commands and change feeds.
- ChangeLog: commitSeq, entityType, entityId, revision, action, visibility scope; monotonic cursor per workbook. Changes contain enough data or reference a consistent revision. Revocations trigger scoped cache invalidation; offline devices cannot be remotely wiped until connected.
- Operations: actorId, operationId, payloadHash, status, committedSeq, response; idempotency key checked before version validation; reject same ID with different payload. Retain dedup records until retries can no longer be accepted; expired operations require rebase.
- Config: schemaVersion, environmentId, householdTimeZone, cycle rules/template metadata, nextCommitSeq. No global configuration replacement on ordinary edit.

Keep indexes in memory during execution; no row number as identity. Use typed Sheets API cell values (strings, not formulas for user text), validate all IDs, amounts, types, permissions and relationships before writing. Restrict direct edits to canonical sheets; separate Imports tab/staging flow for manual entries with validation. Sheets owner edits can bypass locks, so detect out-of-band changes and stop/reconcile rather than claim database guarantees.

### Views / invariants

Expenditure = expense debits minus credits, including discretionary; income = income credits minus debits. Savings = income − expenditure. Remaining budget = sum(max(0, budget(category) − net expense(category))) over budgeted categories only. Transfers and card repayment affect balances, not expenditure. Card debt = credits − debits on card liability account, as of query date; card credit is negative debt. Current and upcoming statement amounts plus/minus credits reconcile to card debt with explicit allocation rules. No duplicate card liability in Wealth.

Preserve the owner's existing definition: available liquid money = liquid assets − liabilities − current budget remaining; displayed owner-defined net worth = available liquid money + non-liquid assets. Conventional accounting net worth = assets − liabilities; distinguish these metrics internally and keep existing presentation pending explicit approval. Do not silently change the historical chart definition; verify the legacy chart (snapshot totals less card debt) and report any inconsistency. Missing balance is unknown, not zero, except explicitly documented legacy display conventions. Historical budget values unavailable in legacy data cannot be reconstructed; preserve current known allocations, label unknown historical values, and keep legacy report snapshots for comparison.

## 3. Commit and sync protocol

1. Browser creates stable operation ID and expected entity version, persists pending operation and optimistic projection together in an IndexedDB transaction, then displays pending result.
2. Server authenticates actor; authorises command, validates schema. Acquire Apps Script script lock for the read/validate/commit critical section. The existing app already uses a script lock; V2 narrows its scope and all writers honour it. Direct sheet edits and unrelated script projects are outside this guarantee.
3. Read operation key, return original acknowledgement for same payload; reject ID misuse. Check expected versions and references. Construct balanced postings and change rows with a server-assigned sequence.
4. One spreadsheets.batchUpdate call commits all journal records, metadata, change cursor and operation acknowledgement in the same spreadsheet. No cross-Drive or Script Properties atomicity claim. API timeout means uncertain result: retry with same operation ID, never blindly append. Release lock. No external network calls inside the critical section except the necessary storage call.
5. Reply with explicit status for each operation: committed, conflict, rejected, retryable; only committed operations removed from local queue after durable acknowledgement. Pull changes after cursor in bounded pages; advance cursor only after local commit. Scope feeds by permissions; explicit tombstones. Rebuild local snapshot when cursor expires; preserve and rebase unsent operations.
6. Notes: keep Drive files + Sheets metadata; stage content version, commit metadata pointer, then retire prior file. Recover orphan stages and missing files, validate sharing on every read/write. Contacts: own workbook, independent cursor and IDs, reversible merges. Reminder dispatch: durable delivery intent, read current liability before send, log outcome; provider failure and ambiguous delivery are handled honestly.

Official capabilities: https://developers.google.com/workspace/sheets/api/guides/batch ; https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate ; https://developers.google.com/apps-script/reference/lock ; https://developers.google.com/apps-script/guides/services/quotas . Single-spreadsheet atomic batch updates and script locks do not turn Sheets into a general transactional database. Measure quotas and peak sync load on the actual account before cutover.

## 4. Migration and rollback gates

0. Identify deployed frontend SHA and Apps Script version, export code/configuration and separate private backups of all financial/contacts workbooks, notes/metadata, Vault and pending local operations. Do not export sensitive session tokens into repository. Verify restore in isolated environment. Keep existing production app running.
1. Create architecture/v2 from verified main; add architecture record, test harness, synthetic fixtures and storage adapters. No production IDs or production data in staging. Separate app deployment and local cache. Development branch created; source recovery ref retained. Live-data backup and restore verification remain mandatory.
2. Capture baseline results from V1 functions and forms using synthetic fixtures and owner-authorised private export. Record the known legacy rules and known defects separately. Preserve raw migration snapshot with checksums and row identities; never discard unsupported rows.
3. Import V1 Entries, Config chunks, Balances/time:<id>, CardFix, card openBilled/openUnbilled/openDate/openAt/incl, account aliases, inv:<id> convention, removed cards and category roles. Normalize integer paise, IDs, dates, sign/refund and member metadata. Deduplicate deterministically; unresolved mappings/overlaps require explicit exceptions. Legacy history lacks full historical versions; do not fabricate them.
4. Generate journal, opening positions and statement adjustments; reconcile each account, cycle/category and statement, plus owner-defined Wealth and note/contact counts/content hashes. Do not blindly add historical movements already represented by snapshot/opening amounts. For each discrepancy classify expected defect correction, ambiguous legacy input or migration bug. No unexplained differences allowed.
5. Run V2 against isolated data; shadow comparison read-only against V1 as authorised. Test offline, crash, retry, conflicts, role restrictions and device UI. Measure p95 under specified device/data/network conditions (local save ≤50 ms; warm view switching ≤100 ms; cached dashboard ≤500 ms; local search ≤100 ms; provisional until benchmarked). Verify no failed acknowledgements, duplicate ledger revisions or resurrected deleted records.
6. Cutover only with owner approval: freeze V1 writes briefly, drain/export all device queues, snapshot again, run incremental migration, reconcile, then switch endpoint/frontend together. Preserve V1 app and data read-only for recovery. Do not dual-write competing authorities. After V2 accepts new writes, rollback requires tested reverse export/replay or preservation of V2 changes; merely switching to main would lose those writes.

## 5. Minimum acceptance cases

- Expense ₹10,000 on card; payment ₹10,000: expenses ₹10,000, debt zero, bank reduced ₹10,000 on payment date only.
- Card purchase ₹10,000, ₹2,000 refund: net expense ₹8,000, card debt ₹8,000 before payments. Full repayment then overpayment: debt negative, do not count it twice in Wealth.
- Card payment dated tomorrow: today's debt/bank unchanged; projection shows tomorrow's effects.
- ₹5,000 ATM withdrawal and ₹20,000 investment transfer: no expenditure; source and destination movements balance.
- Same-day account snapshot and subsequent transaction: only uncovered movement applied, deterministic sequence; two accounts saved concurrently do not replace one another. Historical corrections crossing snapshot boundaries require reconciliation and explicit coverage policy.
- Planned categories ₹10,000 each; spending ₹12,000 and ₹3,000: still to spend ₹7,000, not ₹5,000. Unplanned spending does not shrink other allocations.
- Cycle or card date rule changed: prior statement/cycle unchanged; 28/29/30/31-day months, leap year, Dec/Jan boundaries tested. Recorded versus effective date and late-entered refunds tested.
- Concurrent edits of same revision: one wins, other receives conflict; different accounts both succeed. Lost response after commit: one journal only. Invalid batch: no rows or acknowledgement committed. Delete followed by offline stale edit: no resurrection.
- Owner/member/entry roles, revoked users, malicious formula-like text, cross-user note permissions, contact merge/undo, Reader-to-Notes import. No sensitive card credentials in application caches or public repo.

## 6. Source evidence at baseline

- index.html lines 2909–3000: ctx, afterRecord, acctResolver, moneyMoves and cycleTotals. https://github.com/Efrahdev/budget/blob/4b08b18835bc4d3f978433506edf28929f51fb15/index.html#L2909
- index.html lines 3313–3380: budgetLeft and wealthCalc; owner-specific formula. https://github.com/Efrahdev/budget/blob/4b08b18835bc4d3f978433506edf28929f51fb15/index.html#L3313
- index.html lines 6217–6285: cardLedger includes all payments in pool, cardOwedAsOf applies date filter separately. https://github.com/Efrahdev/budget/blob/4b08b18835bc4d3f978433506edf28929f51fb15/index.html#L6217
- Code.gs lines 60–124: existing global script lock, operation dispatch, count-based acknowledgements. https://github.com/Efrahdev/budget/blob/4b08b18835bc4d3f978433506edf28929f51fb15/apps-script/Code.gs#L60
- Code.gs lines 565–731: replace config, refresh historic names/cycles, putBalance day-wide replacement, direct entry assignment, destructive restore. https://github.com/Efrahdev/budget/blob/4b08b18835bc4d3f978433506edf28929f51fb15/apps-script/Code.gs#L565

Limitations: source inspection only; no live data, deployed version, quota consumption or recovery test verified. Proposed logical sheets, posting conventions, date semantics and delivery protocols are detailed design decisions; validate legacy parity and migration exceptions before implementation/cutover. No production modification authorised by this record.
