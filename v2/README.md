# Budget V2 — Phase 1 foundation (increment 1)

This directory is deliberately isolated from the deployed V1 app. There is no runtime entry point, network adapter, deployment, Google credential or access to live data. All code outside this directory is legacy unless explicitly documented. Domain code must not import the UI, storage or platform APIs. Application ports may depend on domain contracts; platform adapters will implement ports later. The browser and Apps Script must eventually share the same deterministic domain engine.

## Build and tests

From this directory use Node 22 and TypeScript 5.8.3. Install the pinned dev dependency with npm install; npm test compiles and runs the built-in Node test runner. Initial compilation and 5 test cases passed locally using preinstalled Node 22.16.0 and tsc 5.8.3. No dependency installation or Vite bundling has been verified yet. The legacy baseline remains in ../tests.

## Implemented

- Strict TypeScript compilation, integer paise parsing and checked addition, strict Gregorian dates and explicit effective-date filtering helper.
- Initial discriminated financial event and journal revision types.
- Application ports for commits, revision reads and durable outbox acknowledgement. These are interface contracts, not working storage or authentication. Runtime validation, account-kind rules, balanced posting, revision ordering, idempotency, authorisation, sync and recovery still need implementation.
- INR parsing is deliberately strict; the UI's existing calculator and human-friendly entry normalisation are separate future adapters. No UI is changed.

## Gates

Owner confirms private backups of the financial and contacts workbooks and notes folder were made (9 December 2026); contents, completeness, Vault, pending operations, deployment versions and restore have not been independently verified. No production cutover or real-data migration is authorised. No production credentials or private backups may be committed. Keep staging disconnected until independently configured with isolated resources.
