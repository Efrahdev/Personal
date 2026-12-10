# Budget V1 → V2 UI fidelity acceptance register

**Release status: NOT ACCEPTED.** This is an audit of the exact source revisions, not a claim that V2 is visually equivalent. Every item remains open until the corresponding browser evidence is reviewed. No implementation, migration or deployment is authorised by this document.

## Reference and boundaries

- V1 historical, read-only: [Efrahdev/budget @ afdaf227](https://github.com/Efrahdev/budget/tree/afdaf2278df2c4c5fd800fea9ab4f9c031eaccdb). Main HTML blob: `5fdffb4ac49b10b30ca29c20631f5d41f5444cd3`. Reader HTML blob: `20925b145c60360bfb89548ad36dd6b85e17d6b6`. Reader JS blob: `0feb4a47d915a68b6d914f1506a3eb25e31f269d`. Contacts HTML blob: `81eba83c95137eae3a0cd5b1affe932ecb33bc7f`.
- V2 live source baseline: [Personal @ 2f189c3e](https://github.com/Efrahdev/Personal/tree/2f189c3e586c22222159b2d4ddec832fd928f6b6/v2); live URL https://efrahdev.github.io/Personal/. This is the main revision observed at audit time, not independent verification of the bytes in every user's browser.
- V2 candidate: [Personal @ 74c5c534](https://github.com/Efrahdev/Personal/tree/74c5c534b813f4acae0dad0a0f1c0f2f0bc9eadc/v2); draft PR #7, not deployed. [CI run 48533026170](https://github.com/Efrahdev/Personal/actions/runs/48533026170) passed 77 financial tests and all Chromium checks, generated 24 screenshot pairs, and explicitly did **not** certify visual equivalence. The action appendix records the initial audited source revision 500d3953; newly added controls are tracked below.
- Original main V1 inline CSS versus candidate `v2/site/v1-design.css`: exact string match. This is a source comparison; loading order, fonts, markup and events still affect rendering.
- No V1 changes; no backend, real data, Vault files, browser storage, or production cutover touched. No private records in screenshots or this register.
- Intentional exceptions: fixed 25th–24th cycles, V2 financial semantics and simple password, V2 data boundaries. A different label/control is allowed only where the underlying capability differs; document and approve exceptions instead of copying legacy bugs.

## Screen-by-screen juxtaposition

Each numbered row below identifies the V1 feature, what the live V2 source provides, what the candidate source provides, and the concrete acceptance check. "Present" is not a verified match. All rows are open; no aggregate fidelity percentage is defensible without completed checks.

### 01 — Global design, chrome and interaction

V1 source: `index.html 126–348, 1452–1614, 2000–2104, 3005–3054, 5080–5172, 8032–8341`.

- [ ] **UI-001 — Blue Calm Glass tokens, surfaces, shadows, borders, gradients and original SVG sprite.**
  - Live V2: Different green design.
  - Candidate: Original CSS and sprite transplanted; V2 adapter and cascade still alter effective geometry.
  - Acceptance: Compare computed styles and screenshots, not just CSS files.
- [ ] **UI-002 — Original Inter/Archivo typography, size/font selection, text scaling and large-text reflow.**
  - Live V2: Different typography.
  - Candidate: Size cycling exists; font selection and exact font delivery absent.
  - Acceptance: Match actual loaded typefaces and full text settings in both themes.
- [ ] **UI-003 — Desktop sidebar, mobile floating dock, original section order, More sheet, active state.**
  - Live V2: Different navigation.
  - Candidate: Original classes/order, approximate More overlay; active and responsive states need review.
  - Acceptance: Match dock/sidebar size, order, labels, active highlight and More sheet.
- [ ] **UI-004 — Cycle dropdown, abbreviated month, current marker, arrows, range, elapsed progress.**
  - Live V2: Fixed current cycle.
  - Candidate: Cycle selector and navigation implemented; historical empty/future state needs parity.
  - Acceptance: Compare same cycle, boundaries, arrow limits and current marker.
- [ ] **UI-005 — Day/night theme and persistence, OS default.**
  - Live V2: Not original.
  - Candidate: Theme toggle present; embedded Vault theme agreement unverified.
  - Acceptance: Verify manual and automatic themes across all surfaces.
- [ ] **UI-006 — Text-size/typeface popover and reset, handedness controls.**
  - Live V2: Absent.
  - Candidate: Partial size cycle; full popover and handedness missing.
  - Acceptance: Match controls and persisted preferences.
- [ ] **UI-007 — Status detail, pending/error/offline state, manual sync, retry, connection gate.**
  - Live V2: V2 password and sync.
  - Candidate: Status button and password gate differ; detailed original status/unsent menus absent.
  - Acceptance: Preserve V2 security, match feedback and recoverability.
- [ ] **UI-008 — Top bar scroll hide/reveal, swipe across tabs, browser Back, keyboard avoidance, pull-to-close, motion/haptics, focus restoration.**
  - Live V2: Not original.
  - Candidate: Original CSS imported but several JS interactions not reproduced.
  - Acceptance: Exercise touch gestures, hardware Back, keyboard and reduced motion.
- [ ] **UI-009 — FAB and desktop Add entry, install banner/PWA, toast feedback, accessibility states.**
  - Live V2: Partial.
  - Candidate: FAB and entry controls present; install flow and toast not original.
  - Acceptance: Compare open/closed dialogs, installation and status feedback.

### 02 — Overview

V1 source: `index.html 3055–3241, 6346–6380; CSS 349–491, 1726–1977`.

- [ ] **UI-010 — Six-cell budget/spent/left/income/saved/saved % hero, pace bar and cycle caption.**
  - Live V2: Different layout.
  - Candidate: Original hero classes and six values; exact spacing and value-fit unverified.
  - Acceptance: Compare normal, over-budget, zero/unknown allocation and historical cycle.
- [ ] **UI-011 — Budget/category tiles with individual icons, grouped fixed/sinking/flexible/unplanned spending, pace/status/remaining, click breakdown.**
  - Live V2: Different layout.
  - Candidate: Tiles/icons and status partial; grouping, breakdown and exact metrics presentation incomplete.
  - Acceptance: Match group ordering, icon, badge, meter, labels and drill-down.
- [ ] **UI-012 — Net-worth strip with sparkline, movement since previous balance, privacy eye, liquid/liability/gross figures.**
  - Live V2: Different layout.
  - Candidate: Core strip and eye; sparkline, delta and coverage detail missing.
  - Acceptance: Verify amount hiding and all comparison states.
- [ ] **UI-013 — Expandable money sections, bank and credit-card rows, show-more/fewer, linked Wealth/Card screens.**
  - Live V2: Partial.
  - Candidate: Accordion structure exists; row composition, section order and show-more incomplete.
  - Acceptance: Compare every expanded/collapsed state and navigation.
- [ ] **UI-014 — Tap any supported figure for explanation, component values and source entries (why sheets).**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Restore V1 explanation UI using V2 report values; never copy legacy arithmetic blindly.
- [ ] **UI-015 — Install callout, empty and missing-data states.**
  - Live V2: Different.
  - Candidate: Partial empty states; original install callout absent.
  - Acceptance: Compare no config, zero income, incomplete balances, empty history.
- [ ] **UI-016 — Saved metric semantics.**
  - Live V2: V2 actual savings.
  - Candidate: V2 actual savings intentionally differs from V1 budget-reserved savings.
  - Acceptance: Owner decision needed on display label/dual figures; never silently change ledger.

### 03 — Entries

V1 source: `index.html 3242–3286; CSS 492–557`.

- [ ] **UI-017 — Category/type/payment filters, text search, sort by added vs date.**
  - Live V2: Search/type.
  - Candidate: Category/payment/type/search present; original sort toggle and filter retention incomplete.
  - Acceptance: Match filter order, options, search and sort state.
  - Latest evidence (74c5c534): Implemented both V1 sort choices and retained category/type/payment/search/sort state across rerender and navigation. Latest-added uses the original transaction's first commit sequence (not its last edit). Chromium test passed. Full visual and cross-cycle comparison remains open.
- [ ] **UI-018 — Date grouping, daily spend, original category icon and metadata/tag styling, compact tap row, edit.**
  - Live V2: Different rows.
  - Candidate: Compact rows/daily sums/tap-to-edit implemented; exact icons and metadata hierarchy partial.
  - Acceptance: Match both sort orders and every transaction kind.
  - Latest evidence (74c5c534): Restored contiguous date runs, original weekday/date labels, category icons and tag labels, and compact tap-to-edit rows. Both ordering modes tested. Differences in V2 transaction categories and exact metadata presentation still require visual/functional review.
- [ ] **UI-019 — Filtered footer: count, expenditure, income, transfers; no-match state.**
  - Live V2: Count only.
  - Candidate: Totals added; exact original count/empty-state copy differs.
  - Acceptance: Verify refund and transfer signs, filter reset and daily totals.
  - Latest evidence (74c5c534): Restored filtered footer count, daily spend totals, income and transfer totals, and context-specific empty state. Chromium verified a filtered single row, zero income/transfers, and no-result message. Refund and transfer fixture coverage remains required before full acceptance.
- [ ] **UI-020 — Entry edit and delete from editor, historical record integrity.**
  - Live V2: Separate edit/delete buttons.
  - Candidate: Tap-to-edit and delete inside editor; validation tested synthetically.
  - Acceptance: Compare real edit/save/cancel/delete interaction, preserve audit history.

### 04 — Add/Edit entry

V1 source: `index.html 940–1134, 6576–6651, 6730–6992, 7087–7229`.

- [ ] **UI-021 — Amount-first responsive bottom sheet, input focus/keyboard, close/save footer.**
  - Live V2: Different form.
  - Candidate: Original-inspired native sheet; closed-dialog regression corrected.
  - Acceptance: Compare open, edit, invalid input, small mobile keyboard, closing.
- [ ] **UI-022 — Type/category chips and payment modes Cash/Bank/Card, account/card/investment selectors.**
  - Live V2: V2 select fields.
  - Candidate: Chips present, V2 types and funding differ; original payment mode hierarchy incomplete.
  - Acceptance: Match selection ergonomics while preserving canonical V2 funding.
- [ ] **UI-023 — Calculator and amount expressions; spoken amount/category/date, date natural language, Today/Yesterday/Other.**
  - Live V2: Date/decimal fields.
  - Candidate: Date quick buttons; calculator, natural language and dictation missing.
  - Acceptance: Exercise expression parsing without eval, date validation, voice fallback.
- [ ] **UI-024 — Note, for whom, tag, refund, discretionary tag suggestions, More and prefilled defaults.**
  - Live V2: Partial.
  - Candidate: Basic note/member/tag/refund fields; suggestions, original chips and remembered defaults incomplete.
  - Acceptance: Compare each expandable field and entry subtype.
- [ ] **UI-025 — Save impact on balances, validation, post-save confirmation, edit/delete/undo feedback.**
  - Live V2: Basic notices.
  - Candidate: V2 save and delete operations; original balance-impact feedback absent.
  - Acceptance: Use synthetic receipts and safe cancellation.

### 05 — Wealth

V1 source: `index.html 3287–3466; CSS 696–703, 1615–1725`.

- [ ] **UI-026 — Emerald net-worth hero, three figures, delta and spending coverage.**
  - Live V2: Different.
  - Candidate: Hero and figures implemented; delta and coverage missing.
  - Acceptance: Compare complete and unknown balance states.
- [ ] **UI-027 — Net worth / FD growth tabs, maturity/rate/FD projections.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Do not infer investment metadata or projections; restore once domain data exists.
- [ ] **UI-028 — Where it sits allocation bar, classes/owners/liquidity, grouped nested expandable tiles, percentages.**
  - Live V2: Different.
  - Candidate: Allocation bar and asset/liability groups; original account classes/owners/nested group details incomplete.
  - Acceptance: Compare identical class mapping with verified V2 configuration.
- [ ] **UI-029 — Set aside, net worth over time, balance snapshot recording, history and delete.**
  - Live V2: Read-only report.
  - Candidate: Set-aside and limited chart; record balances/history workflows absent.
  - Acceptance: Implement canonical reconciliation and explicit historical semantics first.
- [ ] **UI-030 — Tap figures for component explanations and account detail.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Restore breakdown UI backed by canonical report, not invented balances.

### 06 — Card bills

V1 source: `index.html 5915–6124, 6167–6575; CSS 642–695`.

- [ ] **UI-031 — Four-KPI hero, pay-next pill, segmented billed/next/later bar, status colour.**
  - Live V2: Different cards.
  - Candidate: Four metrics and bar present; exact labels/card colour/status states partial.
  - Acceptance: Compare overdue, due today, paid, upcoming and overpaid states.
- [ ] **UI-032 — Bank-colour tile, statement/due day, owed amount, credit limit utilisation, later and credit rows.**
  - Live V2: Partial.
  - Candidate: Tile layout and basic statement dates; limit/credit details incomplete.
  - Acceptance: Use actual card rules; no fabricated limits.
- [ ] **UI-033 — Update card/settings sheets, opening figures, typed bill overrides/clear, card-check correction workflow.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Requires existing V2 command support or explicit scoped implementation.
- [ ] **UI-034 — Entries on card grouped by statement, refunds/adjustments/payments, expandable bill history, original responsive table.**
  - Live V2: Basic history.
  - Candidate: Entries and history expandable; grouped statement details and table parity missing.
  - Acceptance: Verify date windows and source rows; no double-counting repayment.
- [ ] **UI-035 — Selected budget-cycle bridge: which statement each spend lands on, totals and drill-down.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Derive from canonical statement assignments.

### 07 — Trend

V1 source: `index.html 5439–5584; CSS 558–641`.

- [ ] **UI-036 — 6/12/all range, headline savings, average spend, within budget, best month.**
  - Live V2: Absent.
  - Candidate: Range and summary implemented; exact summary/metric basis differs.
  - Acceptance: Compare same closed cycles and unknown allocations.
- [ ] **UI-037 — Income/spend chart with selected month interaction, daily pace chart.**
  - Live V2: Absent.
  - Candidate: Basic bar chart; interactive month selection and daily chart absent.
  - Acceptance: Restore selection and category drilldowns.
- [ ] **UI-038 — Cumulative savings, net-worth history, category heatmap with averages and clickable cells.**
  - Live V2: Absent.
  - Candidate: Heatmap partial; cumulative charts/interaction absent.
  - Acceptance: Validate canonical values and responsive chart/legend layout.

### 08 — Discretionary

V1 source: `index.html 5585–5644; CSS 704–733`.

- [ ] **UI-039 — All-time/selected-cycle scope, paid/received/net hero, tag chips with totals.**
  - Live V2: Absent.
  - Candidate: Range, amounts and tags present; exact tag totals/layout incomplete.
  - Acceptance: Compare negative/zero spend, tags and historical unplanned classification.
- [ ] **UI-040 — Discretionary-specific Add shortcut, grouped compact rows, edit, empty states.**
  - Live V2: Absent.
  - Candidate: Generic Add and rows; prefilled discretionary entry and tag creation missing.
  - Acceptance: Match original shortcut without changing classification.

### 09 — Setup

V1 source: `index.html 5647–5914, 6125–6166, 8573–8857; CSS 734–939, 2105–2165`.

- [ ] **UI-041 — Grouped collapsible sections, jump rail, expand/collapse all, icon tiles, previews and remembered open state.**
  - Live V2: Flat V2 setup.
  - Candidate: Rail and groups implemented; previews, full section set and persistence partial.
  - Acceptance: Compare closed/open and edited states.
- [ ] **UI-042 — Cycle start control.**
  - Live V2: V2 fixed 25.
  - Candidate: Fixed 25 intentionally; no movable start day.
  - Acceptance: Retain original visual vocabulary with a fixed-day control; never reassign historical cycles.
- [ ] **UI-043 — Category name/short label/type/budget editors, add/remove, used protection, draft save/discard.**
  - Live V2: Budget editor only.
  - Candidate: Budget dialog and read-only rows; in-place edits and structural configuration missing.
  - Acceptance: Implement supported configuration changes and show unsaved state.
- [ ] **UI-044 — Account owner/class/maturity/liquid/count flags, add/remove, payment-account mapping.**
  - Live V2: Absent.
  - Candidate: Read-only rows; edits and mapping absent.
  - Acceptance: Use versioned configuration; no silent inference.
- [ ] **UI-045 — Reminders, account/sync, family access, entry-only links, kill switch, installation.**
  - Live V2: Password-only workspace.
  - Candidate: Sync section and placeholders; other workflows absent or intentionally different.
  - Acceptance: Retain simple password policy; owner approval needed for any new access workflow.
- [ ] **UI-046 — Backup/export/copy/restore, unsent change recovery.**
  - Live V2: Absent.
  - Candidate: Disclosure only.
  - Acceptance: Implement private backup workflows safely; no production reset or migration.

### 10 — Vault

V1 source: `index.html 7230–7869; CSS 1362–1451, 1978–1999`.

- [ ] **UI-047 — Private owner-only gate, legacy open/passphrase compatibility, initial loading/error/retry.**
  - Live V2: Local CSV viewer.
  - Candidate: Legacy decoder + isolated frame; linked-file reopen after refresh tested with synthetic file.
  - Acceptance: Verify real browser permission and actual private file without exposing records.
- [ ] **UI-048 — All/Credit cards/Bank accounts/Personal/Aadhaar/Voter chips, counts, search and hero.**
  - Live V2: Basic grouped list.
  - Candidate: Category chips, hero and search implemented; exact layout and metadata subgroup matching partial.
  - Acceptance: Compare all categories and no-result state.
- [ ] **UI-049 — Bank-specific credit-card face, network/last four, holder, statement and pay-by, bank faces, personal row.**
  - Live V2: Basic grouped list.
  - Candidate: V1-like faces; due-date field and exact card typography incomplete.
  - Acceptance: Verify fields and original mask, never fabricate due dates.
- [ ] **UI-050 — Expand/reveal, field copy, show-all, individual item actions and collapse.**
  - Live V2: Reveal one record.
  - Candidate: Reveal implemented; V1 copy/show-all/actions incomplete.
  - Acceptance: Verify sensitive values do not leak in collapsed view or logs.
- [ ] **UI-051 — Add/edit/delete/delete-all, custom column headings, bulk import preview/mapping/save, passphrase controls.**
  - Live V2: Read-only CSV import.
  - Candidate: Read-only CSV decoder and file linking; actual CRUD and V1 import editor missing.
  - Acceptance: Separate private durable storage required; no private data to synthetic API.
- [ ] **UI-052 — Back to Budget and reload persistence.**
  - Live V2: Session only; owner reports working at last use.
  - Candidate: Same-tab navigation + durable file handle (permission-dependent); no cloud sync.
  - Acceptance: Do not break current working Vault; no repeated CSV selection where permission persists.
  - Latest evidence (74c5c534): Synthetic linked-file restoration after full reload/password unlock, three same-session navigation round trips and distinct service-worker cache routes all passed again. Actual owner file/permission and live deployment verification still outstanding.

### 11 — Notes

V1 source: `index.html 3467–5079, 8473–8537; CSS 1157–1361`.

- [ ] **UI-053 — Label chips and people menu, shared/personal filtering, search and speech, new-note FAB, card previews.**
  - Live V2: Absent.
  - Candidate: Placeholder only.
  - Acceptance: Original list and empty/error/loading states.
- [ ] **UI-054 — Pinned ordering, drag grip, long-press menu, pin/share/move/delete/duplicate/copy/download.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Restore gestures and accessible alternatives.
- [ ] **UI-055 — Full-screen note editor: title, plain/Markdown/HTML/JSON, save/close, editor modes, toolbar, dictation, undo/redo, caret/keyboard.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Restore original editor and selection states with safe rendering.
- [ ] **UI-056 — Rich viewer, selection/copy/export, Reader hand-off, label/sharing metadata, sync and conflict behaviour.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Private V2 note service and Reader bridge must be defined without accessing V1 production.

### 12 — Reader (separate app)

V1 source: `reader/index.html 1–262; reader/js/app.js 24–678; reader/reader.css 1–411`.

- [ ] **UI-057 — Library/recent files, open/drop/paste, clipboard import, format recognition and preview.**
  - Live V2: Absent.
  - Candidate: Placeholder only.
  - Acceptance: Reproduce library, paste dialog and file picker.
- [ ] **UI-058 — PDF original pages and reflow reading, HTML/Markdown/text, reading chrome, progress and position.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Match both modes, progress and resume; sanitize untrusted input.
- [ ] **UI-059 — Search navigation, table of contents, zoom/pinch/keyboard, immersive/fullscreen.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Compare toolbars, overlays and gestures.
- [ ] **UI-060 — Theme/typeface/size/brightness/warmth, export to file/print/Notes, return to Budget.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Restore isolated reader and authorised V2 Notes handoff.

### 13 — Contacts (separate app)

V1 source: `contacts/index.html 355–560, 594–1598`.

- [ ] **UI-061 — Compact two-line list cards, avatar, tag/favourite chips, count, A–Z menu, search/dictation, floating add/search and bottom dock.**
  - Live V2: Absent.
  - Candidate: Placeholder only.
  - Acceptance: Compare default, search, filtered, empty and loading states.
- [ ] **UI-062 — Contact detail, call/message/WhatsApp/copy/star, edit fields, multiple phones/emails, notes/tags, country-code handling.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Restore original data model and detail/editor UX without V1 data access.
- [ ] **UI-063 — Multi-select/bulk tag/delete, duplicate detection/merge, add and save.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Verify destructive action confirmations and merge semantics.
- [ ] **UI-064 — Device/vCard import/export, sync/health/recent changes, settings/tag manager/font/density/handedness, lock states, pull-to-close.**
  - Live V2: Absent.
  - Candidate: Absent.
  - Acceptance: Use separate V2 storage/sync; compare every modal and gesture.

## Appendix A — exact literal main-app action inventory (139 distinct V1 action names)

Generated directly from all literal `data-act="…"` occurrences in pinned V1 main HTML, checked against literal action names and handlers in the pinned V2 source. An identical name is only a candidate mapping, not proof of equivalent behaviour. Renamed entries are possible mappings requiring verification. Dynamically constructed names, delegated controls, gestures and input handlers are additionally covered by the manual feature rows and must be traced before sign-off.

- `add` — V1 lines 2235, 2292, 3014, 8369; live: same literal name; candidate: same literal name.
- `add-acct` — V1 lines 5694, 5867; live: no same literal name; candidate: no same literal name / mapping not established.
- `add-cat` — V1 lines 5691, 5867; live: no same literal name; candidate: no same literal name / mapping not established.
- `balances` — V1 lines 3445; live: no same literal name; candidate: no same literal name / mapping not established.
- `card-upd` — V1 lines 6006, 6503; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-catpay` — V1 lines 6089; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-fold` — V1 lines 6092; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-incl` — V1 lines 6091; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-link` — V1 lines 6090; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-merge` — V1 lines 6088; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-move` — V1 lines 6087; live: no same literal name; candidate: no same literal name / mapping not established.
- `ck-ok` — V1 lines 6091, 6092, 6093; live: no same literal name; candidate: no same literal name / mapping not established.
- `close-bal` — V1 lines 2376; live: no same literal name; candidate: no same literal name / mapping not established.
- `close-copy` — V1 lines 2484; live: no same literal name; candidate: no same literal name / mapping not established.
- `close-cu` — V1 lines 2421, 6006; live: no same literal name; candidate: no same literal name / mapping not established.
- `close-entry` — V1 lines 2358; live: same literal name; candidate: same literal name.
- `close-imp` — V1 lines 2437; live: no same literal name; candidate: no same literal name / mapping not established.
- `copy-json` — V1 lines 5700; live: no same literal name; candidate: no same literal name / mapping not established.
- `ct-open` — V1 lines 2293, 8568; live: no same literal name; candidate: no same literal name / mapping not established.
- `cu-del` — V1 lines 5973; live: no same literal name; candidate: no same literal name / mapping not established.
- `cu-mode` — V1 lines 2394, 2395, 2396; live: no same literal name; candidate: no same literal name / mapping not established.
- `cu-remove` — V1 lines 2417; live: no same literal name; candidate: no same literal name / mapping not established.
- `cu-tab` — V1 lines 2388, 2389; live: no same literal name; candidate: no same literal name / mapping not established.
- `cu-unfix` — V1 lines 5971; live: no same literal name; candidate: no same literal name / mapping not established.
- `cyc-next` — V1 lines 2223; live: no same literal name; candidate: same literal name.
- `cyc-prev` — V1 lines 2221; live: no same literal name; candidate: same literal name.
- `d-add` — V1 lines 5634, 5639; live: no same literal name; candidate: possible adapter add.
- `d-range` — V1 lines 5633, 5639; live: no same literal name; candidate: same literal name.
- `d-tag` — V1 lines 5617, 5639; live: no same literal name; candidate: same literal name.
- `del-acct` — V1 lines 5681; live: no same literal name; candidate: no same literal name / mapping not established.
- `del-cat` — V1 lines 5667; live: no same literal name; candidate: no same literal name / mapping not established.
- `del-snap` — V1 lines 3450; live: no same literal name; candidate: no same literal name / mapping not established.
- `del-user` — V1 lines 7987; live: no same literal name; candidate: no same literal name / mapping not established.
- `discard-setup` — V1 lines 6127; live: no same literal name; candidate: no same literal name / mapping not established.
- `disconnect` — V1 lines 6686, 7990; live: no same literal name; candidate: possible adapter lock.
- `e-cal` — V1 lines 2331; live: no same literal name; candidate: no same literal name / mapping not established.
- `e-chip` — V1 lines 6809; live: no same literal name; candidate: possible adapter entry-chip.
- `e-date` — V1 lines 2331, 8768; live: no same literal name; candidate: possible adapter entry-date.
- `e-dtag` — V1 lines 5600, 5604; live: no same literal name; candidate: no same literal name / mapping not established.
- `e-dtag-new` — V1 lines 5601, 5604; live: no same literal name; candidate: no same literal name / mapping not established.
- `e-pay` — V1 lines 2322; live: no same literal name; candidate: possible adapter entry-chip.
- `edit` — V1 lines 3279, 5402, 5624, 6515, 8362; live: same literal name; candidate: same literal name.
- `elink-copy` — V1 lines 8377, 8462; live: no same literal name; candidate: no same literal name / mapping not established.
- `elink-del` — V1 lines 8377, 8462; live: no same literal name; candidate: no same literal name / mapping not established.
- `export-csv` — V1 lines 5701; live: no same literal name; candidate: no same literal name / mapping not established.
- `export-json` — V1 lines 5699; live: no same literal name; candidate: no same literal name / mapping not established.
- `import` — V1 lines 5702, 6690; live: no same literal name; candidate: no same literal name / mapping not established.
- `inst-x` — V1 lines 3144, 8232; live: no same literal name; candidate: no same literal name / mapping not established.
- `install` — V1 lines 5137, 5142; live: no same literal name; candidate: no same literal name / mapping not established.
- `install-go` — V1 lines 3144, 8152, 8232; live: no same literal name; candidate: no same literal name / mapping not established.
- `money-eye` — V1 lines 3184, 8232; live: no same literal name; candidate: same literal name.
- `more` — V1 lines 2252, 8232; live: no same literal name; candidate: same literal name.
- `more-go` — V1 lines 8148, 8232; live: no same literal name; candidate: no same literal name / mapping not established.
- `more-hand` — V1 lines 8153, 8232; live: no same literal name; candidate: no same literal name / mapping not established.
- `more-sync` — V1 lines 8154, 8232; live: no same literal name; candidate: possible adapter sync.
- `more-text` — V1 lines 8151, 8232; live: no same literal name; candidate: possible adapter text-size.
- `more-theme` — V1 lines 8150, 8232; live: no same literal name; candidate: possible adapter theme.
- `n-addlabel` — V1 lines 3688, 3835; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-addlabel-go` — V1 lines 3718, 3723; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-allmenu` — V1 lines 3683; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-cat` — V1 lines 3685, 3686, 3687, 3690, 3691; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-close` — V1 lines 3827; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-copy` — V1 lines 3841; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-del` — V1 lines 3845; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-delall` — V1 lines 3844; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-dl` — V1 lines 3842; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-dup` — V1 lines 3843; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-kind` — V1 lines 3839; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-kinds` — V1 lines 3838; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-label` — V1 lines 3835; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-cat` — V1 lines 3761; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-close` — V1 lines 3723, 3753, 3764; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-del` — V1 lines 3762; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-delall` — V1 lines 3763; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-move` — V1 lines 3759; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-pin` — V1 lines 3758; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-m-share` — V1 lines 1226, 3760; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-meta` — V1 lines 3828; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-mic` — V1 lines 3695; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-mode` — V1 lines 3830; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-more` — V1 lines 3840; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-new` — V1 lines 2294, 3680; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-open` — V1 lines 3702; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-pin` — V1 lines 3831; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-qcopy` — V1 lines 3706; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-read` — V1 lines 3844; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-save` — V1 lines 3845; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-search` — V1 lines 3693; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-searchx` — V1 lines 3696; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-sh-all` — V1 lines 3661; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-sh-done` — V1 lines 3664; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-sh-p` — V1 lines 3663; live: no same literal name; candidate: no same literal name / mapping not established.
- `n-share` — V1 lines 3829; live: no same literal name; candidate: no same literal name / mapping not established.
- `pay-card` — V1 lines 6480; live: no same literal name; candidate: no same literal name / mapping not established.
- `rem-on` — V1 lines 8684, 8799; live: no same literal name; candidate: no same literal name / mapping not established.
- `rem-test` — V1 lines 8799; live: no same literal name; candidate: no same literal name / mapping not established.
- `save-setup` — V1 lines 6127; live: no same literal name; candidate: no same literal name / mapping not established.
- `set-one` — V1 lines 6093; live: no same literal name; candidate: no same literal name / mapping not established.
- `start` — V1 lines 6690; live: no same literal name; candidate: no same literal name / mapping not established.
- `stp-all` — V1 lines 5796, 5840; live: no same literal name; candidate: same literal name.
- `stp-day` — V1 lines 5687, 5873; live: no same literal name; candidate: no same literal name / mapping not established.
- `stp-go` — V1 lines 5795, 5840; live: no same literal name; candidate: same literal name.
- `sync-info` — V1 lines 2227, 8232; live: no same literal name; candidate: possible adapter sync.
- `sync-now` — V1 lines 3042, 6686, 7990; live: no same literal name; candidate: possible adapter sync.
- `t-range` — V1 lines 5539, 5580; live: no same literal name; candidate: same literal name.
- `t-sel` — V1 lines 5481, 5529, 5580; live: no same literal name; candidate: no same literal name / mapping not established.
- `theme` — V1 lines 2230, 5161; live: no same literal name; candidate: same literal name.
- `tx-close` — V1 lines 5111; live: no same literal name; candidate: no same literal name / mapping not established.
- `tx-font` — V1 lines 5110; live: no same literal name; candidate: no same literal name / mapping not established.
- `tx-open` — V1 lines 2229; live: no same literal name; candidate: possible adapter text-size.
- `tx-reset` — V1 lines 5111; live: no same literal name; candidate: no same literal name / mapping not established.
- `tx-size` — V1 lines 5109; live: no same literal name; candidate: possible adapter text-size.
- `unsent-copy` — V1 lines 3045; live: no same literal name; candidate: no same literal name / mapping not established.
- `unsent-drop` — V1 lines 3045; live: no same literal name; candidate: no same literal name / mapping not established.
- `unsent-save` — V1 lines 3045; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-add` — V1 lines 7584; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-close` — V1 lines 7598, 7658, 7675, 7752, 7799; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-cols` — V1 lines 7585; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-cols-save` — V1 lines 7658; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-copy` — V1 lines 7494, 7504, 7560; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-del` — V1 lines 7598; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-delall` — V1 lines 7585; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-delall-go` — V1 lines 7799; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-edit` — V1 lines 7495, 7505; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-import` — V1 lines 7584; live: no same literal name; candidate: possible adapter local CSV import.
- `v-import-save` — V1 lines 7752; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-lock` — V1 lines 7468; live: no same literal name; candidate: possible adapter vault-lock.
- `v-more` — V1 lines 7585, 7588; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-pass` — V1 lines 7472; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-pass-save` — V1 lines 7675; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-retry` — V1 lines 7440; live: no same literal name; candidate: possible adapter Link/Reconnect.
- `v-row` — V1 lines 7538, 7548, 7557, 7589; live: no same literal name; candidate: possible adapter toggleRow.
- `v-save-again` — V1 lines 7599; live: no same literal name; candidate: no same literal name / mapping not established.
- `v-tab` — V1 lines 7569, 7575; live: no same literal name; candidate: possible adapter selectedTab.
- `w-view` — V1 lines 3399, 3459; live: no same literal name; candidate: no same literal name / mapping not established.
- `why` — V1 lines 385, 386, 398, 399, 419, 420, 501, 648 …; live: no same literal name; candidate: no same literal name / mapping not established.
- `why-back` — V1 lines 5406; live: no same literal name; candidate: no same literal name / mapping not established.
- `why-close` — V1 lines 5411; live: no same literal name; candidate: no same literal name / mapping not established.
- `why-go` — V1 lines 5401; live: no same literal name; candidate: no same literal name / mapping not established.

## Appendix B — separate app control inventory

These are source-extracted HTML control identifiers and literal action names, not a substitute for runtime acceptance. Decorative SVG IDs are excluded where recognisable. The Reader and Contacts dependencies need their own full interaction inventory, not a dummy V2 placeholder.

### Reader
HTML IDs: `appearance`, `askDlg`, `askForm`, `askH`, `askIn`, `askL`, `askP`, `bar`, `busy`, `busyBar`, `busyCancel`, `busyT`, `dimIn`, `doc`, `docEnd`, `docMeta`, `docTitle`, `dropzone`, `exportMenu`, `fileDlg`, `fileH`, `fileIn`, `fileName`, `fileOpts`, `fmtSeg`, `foot`, `home`, `hud`, `leftT`, `libFoot`, `libList`, `libUse`, `liquidNote`, `miPrint`, `modeSeg`, `noteDlg`, `noteH`, `noteHint`, `noteLabels`, `noteName`, `noteSaveB`, `pasteClip`, `pasteDlg`, `pasteFound`, `pasteH`, `pasteName`, `pasteNameF`, `pastePreview`, `pasteRead`, `pasteTarget`, `pdfStage`, `pdfViewer`, `progBar`, `progT`, `q`, `qCount`, `reader`, `rtint`, `rtintM`, `scrim`, `searchbar`, `stage`, `themes`, `tintDim`, `tintWarm`, `toBudget`, `toast`, `toastA`, `toastT`, `tocDrawer`, `tocList`, `warmIn`, `zoomVal`.

JS literal actions: `appearance`, `export`, `file-fmt`, `immersive`, `lib-del`, `lib-open`, `mode`, `note-cat`, `note-fmt`, `paste-clear`, `pref`, `toc-go`

### Contacts
HTML/generated IDs: `addBtn`, `app`, `azBtn`, `azLabel`, `azPop`, `bar`, `cfgCC`, `chips`, `clearQ`, `detail`, `dupWarn`, `dups`, `eAvWrap`, `eEmails`, `eFav`, `eForm`, `eName`, `eNotes`, `ePhones`, `eTagNew`, `eTags`, `editor`, `fontPrev`, `fontSel`, `list`, `lockMsg`, `lockRetry`, `lockTitle`, `lockscr`, `menuBtn`, `metaText`, `micBtn`, `q`, `searchCancel`, `searchFab`, `searchRow`, `segDensity`, `segHand`, `selBtn`, `selCount`, `selbar`, `sentinel`, `settings`, `stHealth`, `stLive`, `stLog`, `stLook`, `syncBtn`, `tagAdd`, `tagAddName`, `tagMgr`, `tagsheet`, `toast`, `toastAct`, `toastText`, `tsNew`, `tsNewName`, `vcfFile`.

Literal action names: `clear-filters`, `new`, `new-from-q`, `pick`, `settings`, `vcf`

## Acceptance execution — 10 December 2026

Candidate revision: `74c5c534b813f4acae0dad0a0f1c0f2f0bc9eadc`. Code changes `9d058c6`; browser regression changes `74c5c534`. Evidence: [successful run 48533026170](https://github.com/Efrahdev/Personal/actions/runs/48533026170), financial job 149105116313, synthetic screenshot artifact 16400511144. Deployment job skipped.

- **Financial regression:** 77 passed, 0 failed.
- **Browser regression:** all checks passed, including UI-017–019 ordering, retained filters and empty state, preview no external requests, Vault navigation and refresh/password-unlock, and separate online/offline cached shell routes.
- **Visual comparison:** 24 pairs generated for eight screens at 1440×1000 light, 390×844 light and 390×844 dark. These are synthetic fixtures, not live data or full UI-state coverage. Desktop contact sheet reviewed; original fonts blocked in both. Setup's primary selector targets an inner closed row and produced no primary box in either version. That is a measurement gap, not a pass.
- **Measured primary geometry:** desktop Overview 1112×123 in both; Wealth 1112×261 in both; Cards 1112×311 in both. Mobile Overview 358×181 in both, Wealth 358×331 in both, Cards 358×580 V1 versus 358×598 V2. Entries first day group 898×91 versus 898×94 desktop and 356×109 in both mobile themes. Synthetic preview banner accounts for a substantial vertical offset (49px desktop, 33px mobile across several screens); no inference of equivalence from equal dimensions.
- **Visible unresolved differences:** Overview breakdown counts/bank row and saved display, Entries ordering/content mapping, Wealth FD tab and detailed history, Card bill controls/limit and bridge, Setup missing sections, Trend chart/metric basis, Discretionary classification and tags, Notes placeholder. Reader, Contacts, Vault and dialog screenshots are not included in the 24-pair artifact. 320px and desktop dark still absent from visual comparison. Do not mark any row fully accepted on this evidence.
- **Current acceptance:** 64/64 feature rows retain open status; 3 entry rows have additional passing functional evidence; Vault regression reconfirmed. The 139 action names are inventoried, not verified as equivalent. Original CSS equality is verified, but exact font rendering and gesture coverage are not. No full visual fidelity percentage can be justified.

The next implementation work must address the actual open feature rows, not replace them with placeholders or reduce the acceptance standard. Resolve missing application surfaces and unsupported domain workflows before release. User action is not needed for this source-only checkpoint.

## Release gate

1. Inventory 64 feature rows above and every literal/control appendix item. Expand dynamic and cross-app event coverage where needed; no claim that static regex alone enumerates every UI state.
2. For each applicable row, compare identical synthetic fixture, same cycle, same viewport, same loaded fonts, same theme. Capture both applications at 1440×1000, 390×844 and 320×720, in day/night. Include empty, populated, loading, error, offline, expanded, selected, keyboard and dialog states, not just initial screenshots.
3. Review visible layout hierarchy, exact design tokens, typography, spacing, icon/colour, animation, gestures, focus and feedback. Keep reproducible side-by-side evidence and explicit exceptions.
4. Run financial and Chromium regressions; include actual browser refresh/unlock/return-to-Vault with synthetic data. Preserve the user's existing private Vault and linked-file permission, avoid storage resets. Owner's real-file acceptance is separate from synthetic tests.
5. No merge to main while Pages deploy is automatic unless staging deployment is explicitly authorised. Verify exact commit, repository and target. Do not touch legacy production. Report source, tests, visual acceptance and deployment separately.

**Blocking scope:** Notes, Reader, Contacts, several historical/financial editing workflows, original font delivery, many detailed visual and gesture states. The candidate is closer to V1 but cannot be called 100% faithful. The inventory does not authorise new access controls, permanent private-data storage, backend modifications or deployment.
