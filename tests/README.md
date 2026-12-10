# Historical V1 baseline

This harness and recorded results are retained as migration evidence. The V1 commit and source files are in `Efrahdev/budget`, not this repository; run the original harness from that repository at the documented revision, not from Personal. The active V2 tests are under `v2/tests`.

# Phase 0 — baseline regression harness

Run `node tests/legacy-baseline.cjs` from the repository (Node 22 recommended, no dependencies). By default it reads exact V1 source from Git history; `--working` is only for the unchanged legacy layout during extraction. The harness executes selected source slices, not the full application. The date is fixed at 2026-12-09; the Sheet test double is not Google Sheets. It performs no network or deployment operations.

A preserve case checks an approved legacy behaviour. A known-defect case reproduces a specific V1 bug: its passing result means the defect was reproduced, not that V2 is correct. The v2Expected field documents the intended correction; replace these with proper V2 acceptance tests as modules are implemented. `baseline-results.json` records the actual isolated JavaScript run. Node CLI execution and browser/real Apps Script integration are not yet independently verified.

Source ranges are pinned to the baseline; future module tests must import public functions rather than depend on line numbers. This is characterization coverage, not full regression coverage. Remaining gates: private live data backup/restore, deployed version verification, staging environment, role/security tests, browser/mobile/offline sync, actual Apps Script/Sheets integration, Notes/Contacts and migration reconciliation. No live data or credentials may be committed.
