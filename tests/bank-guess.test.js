'use strict';
/* Phase 3 (P3.7): syncPayMethods links a Vault bank to a Wealth account by its name. A link it guessed (the words of
   the Vault name inside the account's name) is marked vaultGuess, so Data check asks once whether it is right. Your own
   choice in Setup is never a guess, and links made before the mark existed are checked once (a one-time update). */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
function sync(cfg, banks) {
  const sb = {state: {config: cfg, dirty: false, cycles: {}}, V: {key: {}, rows: []}, Sync: {me: {role: 'Owner'}}, isOpenMode: () => true, saved: [],
    API: {saveConfig(c) { sb.saved.push(plain(c)); }}, clone: v => JSON.parse(JSON.stringify(v)), newId: () => 'new1', JSON, Object, Set, String, toast() {}, ordinal: String,
    acctResolver: () => id => id, vaultPayLists: () => ({cards: [], banks: banks.map(([id, label]) => ({r: {id, c: [label]}, label}))})};
  const f = X.load(SRC, ['cnorm', 'nkey', 'parseStmtDay', 'vaultCardSync', 'syncPayMethods'], sb);
  f.syncPayMethods();
  return sb.saved.length ? sb.saved[sb.saved.length - 1] : null;
}
const acct = (id, name, extra) => Object.assign({id, name, cls: 'Bank', liquid: true, counted: true}, extra);

test('a link guessed from the words of the name is marked, and (item 1) so is one from the very same name', () => {
  const cfg = {categories: [], cards: [], accounts: [acct('a1', 'HDFC Savings Arhaan'), acct('a2', 'SBI Efrah')], payBanks: []};
  const out = sync(cfg, [['v1', 'HDFC ARHAAN'], ['v2', 'SBI Efrah']]);
  const a1 = out.accounts.find(a => a.id === 'a1'), a2 = out.accounts.find(a => a.id === 'a2');
  assert.equal(a1.vault, 'v1'); assert.equal(a1.vaultGuess, true);
  assert.equal(a2.vault, 'v2'); assert.equal(a2.vaultGuess, true, 'no link is made from a name without asking once');
});

test('a Vault bank that goes away takes its link and its mark with it', () => {
  const cfg = {categories: [], cards: [], accounts: [acct('a1', 'HDFC Savings Arhaan', {vault: 'gone', vaultName: 'HDFC ARHAAN', vaultGuess: true})], payBanks: []};
  const out = sync(cfg, [['v9', 'ICICI Joint']]);
  const a1 = out.accounts.find(a => a.id === 'a1');
  assert.equal(a1.vault, undefined); assert.equal(a1.vaultGuess, undefined);
});

test('picking the account yourself in Setup is never a guess', () => {
  const sb = {newId: () => 'n', vaultBankLabel: () => 'HDFC ARHAAN'};
  const f = X.load(SRC, ['NEW_ACCT', 'linkVaultBank'], sb);
  const cfg = {accounts: [acct('a1', 'HDFC Savings Arhaan', {vault: 'v1', vaultGuess: true}), acct('a2', 'HDFC Joint')], payBanks: []};
  f.linkVaultBank(cfg, 'v1', 'a2');
  assert.equal(cfg.accounts[0].vault, undefined); assert.equal(cfg.accounts[0].vaultGuess, undefined, 'the old guess goes');
  assert.equal(cfg.accounts[1].vault, 'v1'); assert.equal(cfg.accounts[1].vaultGuess, undefined);
  cfg.accounts[1].vaultGuess = true; f.linkVaultBank(cfg, 'v1', 'a2');
  assert.equal(cfg.accounts[1].vaultGuess, undefined, 'choosing the same one confirms it');
});

test('the one-time update marks earlier links whose names differ, once', () => {
  const f = X.load(SRC, ['cnorm', 'nkey', 'budgetVer', 'budgetSnap', 'sameBudgets', 'budgetHistNext', 'migrateConfig'], {clone: v => JSON.parse(JSON.stringify(v)), Date, Object, Math, Array, String,
    todayStr: () => '2026-12-11', cycleKeyOf: d => d.slice(0, 7)});
  const cfg = {categories: [], migrations: {roles: 1, budgetHist: 1, linkAsk: 1}, accounts: [acct('a1', 'HDFC Savings Arhaan', {vault: 'v1', vaultName: 'HDFC ARHAAN'}),
    acct('a2', 'SBI Efrah', {vault: 'v2', vaultName: 'SBI EFRAH'}), acct('p', 'X', {pay: true, vault: 'v3'})]};
  const c = f.migrateConfig(cfg);
  assert.equal(c.accounts[0].vaultGuess, true); assert.equal(c.accounts[1].vaultGuess, undefined); assert.equal(c.accounts[2].vaultGuess, undefined, 'a stand-in is no link');
  assert.ok(c.migrations.guess > 0);
  assert.equal(f.migrateConfig(c), null, 'never twice');
});

test('guessedLinks lists what is still to confirm; Setup marks them and offers All correct', () => {
  const sb = {vaultBankLabel: () => 'L', esc: s => String(s), vaultBankIds: c => c.accounts.filter(a => a.vault).map(a => a.vault)};
  const f = X.load(SRC, ['guessedLinks', 'NEW_ACCT', 'payLinkHtml'], sb);
  const cfg = {accounts: [acct('a1', 'HDFC Savings Arhaan', {vault: 'v1', vaultName: 'HDFC ARHAAN', vaultGuess: true}), acct('a2', 'SBI', {vault: 'v2'})]};
  assert.deepEqual(Array.from(f.guessedLinks(cfg), g => [g.a.id, g.label]), [['a1', 'HDFC ARHAAN']]);
  const h = f.payLinkHtml(cfg);
  assert.match(h, /One link was guessed/); assert.match(h, /data-act="pl-allok"/); assert.equal((h.match(/>guessed</g) || []).length, 1);
  assert.match(SRC, /act === 'pl-allok' && state\.draft\) \{ state\.draft\.accounts\.forEach\(a => \{ delete a\.vaultGuess; \}\)/);
});
