# Private V2 Vault — Google Sheets is the permanent store

The owner-approved copied private V2 workbook's Vault tab is authoritative. It has the original three columns: ID, Encrypted data, Saved at. No record migration or reimport is needed if that copied sheet already contains the records. No real rows or workbook identifiers belong in the public repository or financial staging workbook.

## Separate owner-only service
The source under `v2/private-vault/` reads that tab on each open. It runs as its own Apps Script project, never as a route on the shared financial staging API. The browser uses the Google-managed HTML service bridge; both active and effective Google account identities must match the privately configured owner before any sheet access. No custom password is added; legacy protected records still use their existing passphrase. Open-mode legacy encryption uses a public constant and is not confidentiality; the private Google sharing and deployment access boundary is essential.

Records are held in transient memory only while displaying them. Lock, hiding the page, and leaving discard the current application references and DOM; reopen rereads the sheet. No records are written to IndexedDB, localStorage, sessionStorage or service-worker cache. The public financial UI retains only the separately configured service URL and opens the private Vault in a new tab; its standalone public Vault route is synthetic-preview-only.

## Build and authorised installation
From the V2 root run `node private-vault/build.mjs` after installing the existing pinned npm dependencies. The three generated files in `dist-private-vault/` are Code.gs, Vault.html and appsscript.json. They contain source only.

After explicit deployment approval, create a separate Apps Script project for the private **copied V2** Vault; never reuse V1 or either financial backend. Copy in the generated files. Set VAULT_OWNER_EMAIL and VAULT_V2_WORKBOOK_ID in Script Properties privately, with the verified copied V2 workbook, never a production or financial staging workbook. Use a Google account that has access to the copied sheet. Deploy as the owner, with access **Only myself**; if that setting is unavailable, stop. Do not publish an Anyone deployment. The signed-in identity must be available and match the owner; failures must remain closed.

Verify with synthetic data first, including wrong-account denial, owner-only access, lock/reopen fresh reads, and no browser storage writes. Only then connect the copied private workbook after owner approval. On the future V2 release use Setup > Configure private Vault link (or the first Vault click) and privately supply that separate /exec URL. The release branch must pass CI; frontend publication and Apps Script installation are separate actions. No live deployment or real workbook access is implied by a successful source build.

## Scope
Read-only viewing matches the current Vault functionality. Sheets-backed editing, adding, deletion and reminder delivery are not implemented by this change. Existing records, schema and encrypted values are not modified.
