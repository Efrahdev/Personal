/** Separate private V2 Vault reader. Deploy ONLY for the owner, never publicly. */
function vaultOwner_() {
  const p = PropertiesService.getScriptProperties();
  const owner = (p.getProperty('VAULT_OWNER_EMAIL') || '').trim().toLowerCase();
  const active = Session.getActiveUser().getEmail().trim().toLowerCase();
  const effective = Session.getEffectiveUser().getEmail().trim().toLowerCase();
  if (!owner || !active || active !== owner || effective !== owner) throw new Error('Vault access denied');
  return p;
}
function doGet() {
  vaultOwner_();
  return HtmlService.createHtmlOutputFromFile('Vault').setTitle('Budget V2 — Vault');
}
function getVaultCsv() {
  const p = vaultOwner_();
  const id = p.getProperty('VAULT_V2_WORKBOOK_ID');
  if (!id) throw new Error('Private V2 Vault not configured');
  const sheet = SpreadsheetApp.openById(id).getSheetByName('Vault');
  if (!sheet || sheet.getLastColumn() !== 3 || sheet.getLastRow() < 2) throw new Error('Invalid Vault sheet');
  const rows = sheet.getRange(1, 1, sheet.getLastRow(), 3).getDisplayValues();
  if (rows[0].join('|') !== 'ID|Encrypted data|Saved at') throw new Error('Invalid Vault headers');
  const escapeCsv = value => '"' + String(value).replace(/"/g, '""') + '"';
  return rows.map(row => row.map(escapeCsv).join(',')).join('\r\n');
}
