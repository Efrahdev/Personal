# Budget V2 — financial UI contract

## Purpose and boundary

The V2 UI is a staging preview for the financial domain. It is not the production tracker and must never imply that synthetic staging rows are household data. V1 remains available and unchanged until explicit cutover approval.

The UI is mobile-responsive and offline-first. Google Sheets remains the authoritative store; IndexedDB holds the device replica and pending operations. No paid runtime service or external frontend framework is required.

## Navigation

- Overview: current budget-cycle income, expenditure, savings, category remaining, card obligations and wealth summary.
- Transactions: canonical journal history, add/edit/delete, date and category labels.
- Cards: statement windows, billed/paid/outstanding amounts, due-now and upcoming totals.
- Wealth: liquid assets, non-liquid assets, liabilities, available liquid, owner-defined net worth and conventional net worth.
- Setup: budget allocations, account completeness and staging connection/cursor details.

Notes and Contacts are later phases. Reader remains deferred/unchanged.

## Financial display semantics

- Budget cycle starts on the 25th and ends on the 24th. The persisted budget period is authoritative; UI must not silently recalculate old boundaries.
- Remaining budget is calculated independently for each budgeted category: max(0, allocation − net category expenditure). Overspending in one category does not reduce another category.
- Refunds reduce the original expense category; unplanned/discretionary expenditure remains in total expenditure but does not consume other category allocations.
- Income minus expenditure is savings. Transfers, ATM movements, investment transfers and card repayments are not expenditure.
- Card debt and statement totals are ledger-derived. Statement windows and due dates must be explicit and versioned; the UI must not infer a due date from a current card setting.
- Available liquid = liquid assets − liabilities − remaining budget. Owner-defined net worth = available liquid + non-liquid assets. Conventional net worth = assets − liabilities. Display both labels so the two definitions cannot be confused.
- A report is displayed only from a consistent journal/configuration cut. A pending offline entry is not described as server-confirmed.

## Current UI implementation

- Owner email-code login against a separate staging endpoint.
- Endpoint stored as a non-secret browser preference; session token held in sessionStorage.
- IndexedDB replica scoped by staging environment and actor.
- Overview, transactions, cards, wealth and setup views.
- Expense, refund, income, transfer and card-payment forms; edit and tombstone delete.
- Versioned category budget editor.
- Responsive PWA shell and service-worker cache for static assets only. API requests are not cached.

## Known UI gaps

- Account/category creation and archival are not yet exposed.
- Opening-balance capture and reconciliation workflow is not yet exposed.
- Card statement-day/due-rule setup and full historical window generation are not yet exposed.
- Notes, Contacts and reminder delivery are not yet connected.
- The current staging account catalogue is synthetic. V1 migration and parity are not implemented.
- Wealth completeness depends on valid opening-balance evidence and versioned policies; do not treat missing account positions as zero.

## Visual principles

Quiet financial-workspace aesthetic: high information density without cramped controls, restrained colour, tabular figures, explicit labels, small but legible metadata, consistent spacing, responsive navigation and no decorative chart that implies data not present. Use semantic colour only for income/refunds, expenditure, warnings and sync state.
