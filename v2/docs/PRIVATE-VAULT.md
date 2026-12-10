# Integrated Vault (V2 staging)
The synthetic Vault is a normal Budget view. It reads its existing Google Sheet through the current Budget API (action `vaultRead`), using the existing Budget connection. No separate deployment URL, Vault login, CSV import, or new password is needed. Each open or refresh rereads the sheet; legacy open-mode records are decoded automatically. Records already encrypted with a user-supplied passphrase still need that original passphrase to be decoded; this is not a new requirement or encryption change.

## Deployment
Update only the existing V2 staging Apps Script deployment with the generated `v2/deploy/apps-script/Code.gs` after owner authorization. In its Script Properties set `BUDGET_V2_VAULT_WORKBOOK_ID` to the existing V2 copied workbook containing the Vault tab. No ID belongs in the public repository. When the property is absent the backend reads the pinned staging workbook's Vault tab. Keep the existing financial workbook configuration, deployment URL and password unchanged. Do not run setup or acceptance against a populated workbook. No change to V1 or migration of records is required.

The earlier standalone private-vault package is retained only as historical source; the integrated application no longer uses it. The public preview still uses fictional fixture records. Test with synthetic data only.
