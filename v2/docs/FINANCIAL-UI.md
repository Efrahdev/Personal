# Budget V2 — financial UI contract

## Purpose and boundary

The V2 UI is an isolated financial workspace prototype. It is not the production tracker and must never imply that synthetic preview rows are household data. V1 remains available and unchanged until explicit cutover approval.

The interface is mobile-responsive and offline-first. Google Sheets remains the authoritative store in the eventual staging/operating architecture; IndexedDB holds the device replica and pending operations. The standalone prototype preview does not connect to either service.

## Standalone prototype preview

Open the generated site with the query parameter `?preview=1`, for example:

```text
index.html?preview=1
```

This mode loads a deterministic synthetic financial model directly into memory. It does not call Apps Script, Google Sheets, IndexedDB, or any network endpoint. It is read-only: entry and budget forms can be inspected, but submissions are deliberately not saved.

The normal mode remains the authenticated staging connection flow. Do not use the preview mode as a substitute for live staging acceptance.

## Navigation

- **Overview:** current budget-cycle income, expenditure, savings, category remaining, card obligations and wealth summary.
- **Transactions:** canonical journal history, add/edit/delete in staging, date and category context, local search and transaction-type filter.
- **Cards:** ledger-derived card debt, closed statement balances, overdue/due-today status, upcoming statements and explicit due dates.
- **Wealth:** liquid assets, non-liquid assets, liabilities, available liquid, owner-defined net worth and conventional net worth.
- **Setup:** budget allocations, account completeness and staging connection/cursor details; unavailable account and card-rule workflows are disclosed rather than presented as working controls.

Notes and Contacts are later phases. Reader remains deferred/unchanged.

## Financial display semantics

- Budget cycle starts on the 25th and ends on the 24th. The persisted budget period is authoritative; UI must not silently recalculate old boundaries.
- Remaining budget is calculated independently per budgeted category: max(0, allocation − net category expenditure). Overspending in one category does not reduce another category.
- Refunds reduce the original expense category; unplanned/discretionary expenditure remains in total expenditure but does not consume other category allocations. An unplanned category is shown as unbudgeted, not as a zero-rupee spending cap.
- Category utilisation shows the actual percentage and over-budget amount. The progress bar is capped visually, not mathematically.
- Income minus expenditure is savings. Transfers, ATM movements, investment transfers and card repayments are not expenditure.
- Card debt and statement totals are ledger-derived. “Billed outstanding” means outstanding on closed statement windows; “past due” and “due today” are calculated from each statement's actual due date. Open statement windows are shown separately as upcoming.
- Available liquid = liquid assets − liabilities − remaining budget. Owner-defined net worth = available liquid + non-liquid assets. Conventional net worth = assets − liabilities. Display both labels so the two definitions cannot be confused.
- A report is displayed only from a consistent journal/configuration cut. A pending offline entry is not described as server-confirmed.
- Future-dated entries are labelled planned and are not included in settled as-of totals.

## Current UI implementation

- Owner email-code login against a separate staging endpoint.
- Endpoint stored as a non-secret browser preference; session token held in sessionStorage.
- IndexedDB replica scoped by staging environment and actor.
- Overview, Transactions, Cards, Wealth and Setup views.
- Expense, refund, income, transfer and card-payment forms; edit and tombstone delete in staging mode.
- Versioned category budget editor.
- Transaction search and transaction-type filter over the latest 100 loaded entries.
- Responsive PWA shell, accessible navigation labels/current-page state, dialog labels and reduced-motion support.
- Service-worker cache for static assets only. API requests are not cached.
- Standalone synthetic preview mode for UI inspection without a backend deployment.

## Known UI gaps

- Account/category creation and archival are not yet exposed.
- Opening-balance capture and reconciliation workflow is not yet exposed.
- Card statement-day/due-rule setup and full historical window generation are not yet exposed.
- Notes, Contacts and reminder delivery are not yet connected.
- The current staging account catalogue is synthetic. V1 migration and parity are not implemented.
- Wealth completeness depends on valid opening-balance evidence and versioned policies; do not treat missing account positions as zero.
- Transaction history currently loads and displays at most the latest 100 entries; search/filter does not imply server-side pagination.

## Visual principles

Quiet financial-workspace aesthetic: high information density without cramped controls, restrained colour, tabular figures, explicit labels, small but legible metadata, consistent spacing, responsive navigation and no decorative chart that implies data not present. Use semantic colour only for income/refunds, expenditure, warnings and sync state.
