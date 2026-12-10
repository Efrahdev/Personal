# V2 private Vault — read-only local compatibility

The Vault is deliberately isolated from the financial Apps Script endpoint and IndexedDB replica. The V1 backup's Vault tab uses the original three columns (ID, Encrypted data, Saved at). The copied tab is in the owner's private Drive workbook; its identity and contents must never be committed here.

## Security boundary

V1 open mode uses a public built-in AES key. Its ciphertext alone provides no meaningful confidentiality. The private Google Drive sharing boundary therefore remains essential. Do not put real Vault ciphertext into the synthetic staging workbook or serve it via the shared financial password. V1 passphrase-protected exports retain their original PBKDF2-SHA256/AES-GCM checks. No new password rules are introduced.

The separate Vault page loads a user-selected CSV locally. It has no API client, fetch, telemetry, browser persistence or external resources; a restrictive content security policy disables network connections and form submission. Private values are held in memory, rendered as text only after an explicit details action, and cleared on lock, leaving the Vault, hiding the tab, pagehide or five minutes idle. The original parsed export is retained only in RAM in a sandboxed frame across normal Budget navigation; open-mode records reopen automatically when returning, and a manual lock can be reopened without selecting the file again. A full reload or locking the entire Budget workspace discards that session copy. No plaintext or open-mode ciphertext is stored persistently. This is a browser UI safeguard, not a guarantee of physical memory erasure, a substitute for secure devices, or a defence against malicious code delivered from a compromised hosting origin.

## Owner workflow after authorised publication

Open the owner-only copied Vault sheet. Select its Vault tab and use File > Download > Comma-separated values (.csv, current sheet). Open Budget V2 > Vault, select the CSV once per Budget session and view the original records. Back to Budget returns to the existing dashboard in the same tab; reopening Vault does not require selecting the CSV again. Open-mode exports need no extra passphrase. If an older protected export is selected, only its existing V1 passphrase is requested. Keep the export private, as open-mode encryption is not secret.

Three existing V1 categories and current column layouts are supported, including custom headings, notes, reminder metadata and the original sheet Saved at value. Historical column layouts are displayed using V1's documented field mapping; the source CSV and sheet are not rewritten. Unknown record categories retain their fields. Damaged, duplicate or swapped records fail closed. The preview contains fictional examples only.

## Scope and remaining gates

Read-only local viewing is not server-side Vault CRUD, automatic sync, reminder delivery, or full V1 parity. Actual Vault retrieval requires explicit owner-authorised private storage access; plaintext credentials must never be served by the financial staging API. Editing and sync are future work requiring a separate secure design. No changes to V1, any Apps Script project or workbook are needed for this viewer. Read-only historical V1 source was used for compatibility (pinned baseline, not a working repository).

## Durable local file reference
On supported Chromium browsers, Link Vault file is a one-time top-level browser file selection. Only the FileSystemFileHandle is retained in a dedicated V2 IndexedDB database; no file bytes or credentials are persisted by the application. After the financial workspace is unlocked and Vault opened, a valid saved handle is read if browser permission remains granted. Otherwise the owner can use Reconnect to grant read permission, without selecting a new file. Forget link removes the reference. The original file must remain on the device. An old session-only CSV selection cannot be retroactively converted into a persistent handle. Browser permissions may expire or be revoked; no automatic cloud sync is implied. The legacy file remains effectively unprotected by encryption in open mode and should be stored privately. The GitHub Pages origin is shared with V1, so browser storage namespaces are not a hard same-origin security boundary. Never store the actual CSV contents or use the shared staging API for this data.
