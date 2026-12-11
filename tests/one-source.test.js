'use strict';
/* Item 1 (Dec 2026): one source of truth for cards and banks.
   Cards: config.cards stays the one record every screen reads by card id. A card that has a Vault row takes its name and
   Stmt Date from that row only (Card settings no longer edits them), and follows the Vault whenever it changes. The first
   time, a Stmt Date that differs from the Vault's is not moved: Data check asks (the bills move with it).
   Banks: every Vault bank (a Bank button on Add entry) moves exactly one Wealth account; a link made from the names is
   always marked and asked about once; a button that moves no balance is listed in Data check and Add entry warns and
   asks twice. Entries' account ids are never rewritten: old stand-in ids keep resolving. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const vrow = (id, cc, name, stmt, num) => ({r: {id, t: 'cards', c: [cc, name, num || '', '', '', stmt === undefined ? '' : String(stmt)]}, label: [cc, name].filter(Boolean).join(' ')});
function cardSync(cfg, rows, complete = true) {
  const f = X.load(SRC, ['parseStmtDay', 'vaultCardSync'], {JSON, Object, Set, String, Number});
  return f.vaultCardSync(cfg, rows, complete);
}

test('cards: a new Vault card is added from its row, with the Vault\'s day noted', () => {
  const cfg = {cards: [], cardsRemoved: [{id: 'gone', name: 'Old'}]};
  cardSync(cfg, [vrow('k1', 'HDFC Regalia', 'Arhaan', '15th'), vrow('k2', 'Amex', 'Efrah', ''), vrow('gone', 'Old', '', 3)]);
  assert.deepEqual(plain(cfg.cards), [{id: 'k1', name: 'HDFC Regalia Arhaan', stmtDay: 15, dueDay: null, src: 'vault', vStmt: 15},
    {id: 'k2', name: 'Amex Efrah', stmtDay: 1, dueDay: null, src: 'vault', vStmt: 0}], 'a removed card is not added again');
});

test('cards: the name always follows the Vault; the Stmt Date follows every change the Vault makes', () => {
  const cfg = {cards: [{id: 'k1', name: 'HDFC Regalia Arhaan', stmtDay: 15, src: 'vault', vStmt: 15, dueDay: 5, limit: 300000}]};
  let out = cardSync(cfg, [vrow('k1', 'HDFC Regalia', 'Arhaan', 15)]);
  assert.deepEqual(plain(out), {renamed: [], moved: []}, 'nothing changed in the Vault: nothing changes');
  out = cardSync(cfg, [vrow('k1', 'HDFC Infinia', 'Arhaan', 18)]); // the owner edits the Vault row
  assert.equal(cfg.cards[0].name, 'HDFC Infinia Arhaan'); assert.equal(cfg.cards[0].stmtDay, 18); assert.equal(cfg.cards[0].vStmt, 18);
  assert.deepEqual(plain(out), {renamed: [{id: 'k1', from: 'HDFC Regalia Arhaan', to: 'HDFC Infinia Arhaan'}], moved: [{id: 'k1', name: 'HDFC Infinia Arhaan', from: 15, to: 18}]});
  assert.equal(cfg.cards[0].dueDay, 5, 'Pay By is the card\'s own (not in the Vault)'); assert.equal(cfg.cards[0].limit, 300000);
  cardSync(cfg, [vrow('k1', 'HDFC Infinia', 'Arhaan', '')]);
  assert.equal(cfg.cards[0].stmtDay, 18, 'a Vault row with no day leaves the card\'s day'); assert.equal(cfg.cards[0].vStmt, 0);
  cardSync(cfg, [vrow('k1', 'HDFC Infinia', 'Arhaan', 'on the 20th')]);
  assert.equal(cfg.cards[0].stmtDay, 20, 'and a day typed in later is followed');
});

test('cards: the first time, a Stmt Date that differs from the Vault is kept and asked about, never moved silently', () => {
  // Cards from before item 1 have no vStmt. The card's day may have been corrected in Card settings, or the Vault's.
  const cfg = {cards: [{id: 'k1', name: 'Regalia', stmtDay: 16}, {id: 'k2', name: 'Amex Efrah', stmtDay: 10}, {id: 'k3', name: 'Own card', stmtDay: 7}]};
  cardSync(cfg, [vrow('k1', 'HDFC Regalia', 'Arhaan', 15), vrow('k2', 'Amex', 'Efrah', 10)]);
  const [k1, k2, k3] = cfg.cards;
  assert.equal(k1.stmtDay, 16, 'the bills do not move'); assert.equal(k1.stmtAsk, true); assert.equal(k1.vStmt, 15); assert.equal(k1.name, 'HDFC Regalia Arhaan', 'the name follows (no figure moves with it)');
  assert.equal(k2.stmtAsk, undefined, 'the same day: nothing to ask'); assert.equal(k2.vStmt, 10);
  assert.equal(k3.src, undefined, 'a card with no Vault row keeps Card settings as its one place'); assert.equal(k3.vStmt, undefined);
  cardSync(cfg, [vrow('k1', 'HDFC Regalia', 'Arhaan', 15), vrow('k2', 'Amex', 'Efrah', 10)]);
  assert.equal(k1.stmtDay, 16, 'still asked, still not moved'); assert.equal(k1.stmtAsk, true);
  cardSync(cfg, [vrow('k1', 'HDFC Regalia', 'Arhaan', 16), vrow('k2', 'Amex', 'Efrah', 10)]); // "Keep the 16th (put it in the Vault)"
  assert.equal(k1.stmtDay, 16); assert.equal(k1.stmtAsk, undefined, 'settled once the Vault says the same'); assert.equal(k1.vStmt, 16);
});

test('cards: a Vault row that goes away hands the card back to Card settings; a broken read changes nothing', () => {
  const cfg = {cards: [{id: 'k1', name: 'HDFC Regalia Arhaan', stmtDay: 15, src: 'vault', vStmt: 15}]};
  cardSync(cfg, [], false);
  assert.equal(cfg.cards[0].src, 'vault', 'a row that could not be opened is not taken as gone');
  cardSync(cfg, [], true);
  assert.equal(cfg.cards[0].src, undefined); assert.equal(cfg.cards[0].stmtDay, 15, 'figures kept'); assert.equal(cfg.cards[0].name, 'HDFC Regalia Arhaan');
});

test('cards: Card settings does not edit the name or Stmt Date of a card from the Vault', () => {
  const box = {}, $ = sel => box[sel] || (box[sel] = {value: ''});
  const sb = {$, CU: {id: 'k1'}, parseSigned: v => (v === '' ? null : +String(v).replace(/[^\d.-]/g, '')), Math, String, Number};
  sb.cardList = () => sb.cards;
  const f = X.load(SRC, ['cuCard', 'cardFromVault', 'cuConfRead'], sb);
  Object.assign(box, {'#cuName': {value: 'My new name'}, '#cuSd': {value: '3'}, '#cuDd': {value: '25'}, '#cuLim': {value: '2,00,000'}, '#cuOb': {value: ''}, '#cuOu': {value: ''}, '#cuOd': {value: ''}});
  sb.cards = [{id: 'k1', name: 'HDFC Regalia Arhaan', stmtDay: 15, src: 'vault'}];
  let v = f.cuConfRead();
  assert.equal(v.name, 'HDFC Regalia Arhaan'); assert.equal(v.stmtDay, 15); assert.equal(v.dueDay, 25, 'Pay By still edits here'); assert.equal(v.limit, 200000);
  sb.cards = [{id: 'k1', name: 'Own card', stmtDay: 15}];
  v = f.cuConfRead();
  assert.equal(v.name, 'My new name'); assert.equal(v.stmtDay, 3, 'a card with no Vault row is edited here');
  assert.match(SRC, /\$\('#cuSd'\)\.disabled = fv;/, 'the Stmt Date box is switched off for a Vault card');
});

/* ---------- banks ---------- */
const acct = (id, name, extra) => Object.assign({id, name, cls: 'Bank', liquid: true, counted: true}, extra);
function syncBanks(cfg, banks, cycles) {
  const sb = {state: {config: cfg, dirty: false, cycles: cycles || {}}, V: {key: {}, rows: []}, Sync: {me: {role: 'Owner'}}, isOpenMode: () => true, saved: [],
    API: {saveConfig(c) { sb.saved.push(plain(c)); }}, clone: plain, newId: () => 'new1', JSON, Object, Set, String, Array, toast() {}, ordinal: String,
    vaultPayLists: () => ({cards: [], banks: banks.map(([id, label]) => ({r: {id, c: [label]}, label}))})};
  const f = X.load(SRC, ['cnorm', 'nkey', 'parseStmtDay', 'vaultCardSync', 'acctResolver', 'syncPayMethods'], sb);
  f.syncPayMethods();
  return sb.saved.length ? sb.saved[sb.saved.length - 1] : null;
}
function banksApi(extra) {
  const sb = Object.assign({V: {rows: []}, newId: (() => { let n = 0; return () => 'nw' + (++n); })(), JSON, Object, Set, String, Array}, extra);
  const f = X.load(SRC, ['cnorm', 'nkey', 'NEW_ACCT', 'vaultBankIds', 'vaultBankLabel', 'linkVaultBank', 'acctResolver', 'bankLinks', 'isLiveAcct', 'bankNoMove'], sb);
  return f;
}

test('banks: two Wealth accounts linked to one Vault bank become one, and that link is asked about', () => {
  const cfg = {categories: [], cards: [], payBanks: [], accounts: [acct('a1', 'HDFC Arhaan', {vault: 'v1'}), acct('a2', 'HDFC Savings', {vault: 'v1'})]};
  const out = syncBanks(cfg, [['v1', 'HDFC ARHAAN']]);
  assert.equal(out.accounts.filter(a => a.vault === 'v1').length, 1);
  assert.equal(out.accounts.find(a => a.id === 'a1').vaultGuess, true);
});

test('banks: no name match leaves a stand-in that moves no balance; Data check lists it with Link and New Wealth account', () => {
  const cfg = {categories: [], cards: [], payBanks: [], accounts: [acct('a1', 'SBI Efrah')]};
  const out = syncBanks(cfg, [['v9', 'ICICI JOINT']]);
  const stand = out.accounts.find(a => a.vault === 'v9');
  assert.equal(stand.pay, true, 'a stand-in, not a guess');
  const f = banksApi();
  const links = f.bankLinks(out);
  assert.deepEqual(plain(links.map(b => [b.v, b.acct, b.label])), [['v9', null, 'ICICI JOINT']]);
  const h = X.load(SRC, ['NEW_ACCT', 'dcSec', 'dcItem', 'dcNoLinkHtml'], {esc: String, state: {config: out}}).dcNoLinkHtml({nolink: links});
  assert.match(h, /Bank buttons that move no balance/); assert.match(h, /data-act="dc-nolink" data-v="v9"/); assert.match(h, /New Wealth account for it/);
});

test('banks: "New Wealth account for it" links the button to a new account; old entries on the stand-in id move it too', () => {
  const f = banksApi();
  const cfg = {payBanks: ['v9'], accounts: [acct('a1', 'SBI Efrah'), {id: 'v9', name: 'ICICI JOINT', cls: 'Bank', pay: true, vault: 'v9', solo: true}]};
  const before = f.bankLinks(cfg)[0];
  assert.equal(before.acct, null); assert.equal(before.solo, true);
  f.linkVaultBank(cfg, 'v9', f.NEW_ACCT);
  const made = cfg.accounts.find(a => a.id === 'nw1');
  assert.deepEqual([made.name, made.cls, made.counted, made.vault, made.pay], ['ICICI JOINT', 'Bank', true, 'v9', undefined]);
  const stand = cfg.accounts.find(a => a.id === 'v9');
  assert.equal(stand.into, 'nw1'); assert.equal(stand.solo, undefined);
  assert.deepEqual(plain(cfg.payBanks), ['nw1'], 'the button is the new account');
  assert.equal(f.acctResolver(cfg)('v9'), 'nw1', 'an entry saved with the stand-in id (never rewritten) now moves the new account');
  assert.equal(f.bankLinks(cfg)[0].acct.id, 'nw1');
  assert.equal(f.bankLinks(cfg)[0].guess, false, 'your own choice is not a guess');
});

test('banks: a stand-in pointing at an account counts as linked; a second link is a duplicate to settle', () => {
  const f = banksApi();
  const cfg = {payBanks: [], accounts: [acct('a1', 'HDFC'), {id: 's1', name: 'HDFC ARHAAN', pay: true, vault: 'v1', into: 'a1'}, acct('a2', 'Joint', {vault: 'v2'}), acct('a3', 'Joint 2', {vault: 'v2'})]};
  const L = f.bankLinks(cfg);
  assert.equal(L.find(b => b.v === 'v1').acct.id, 'a1');
  assert.deepEqual(plain(L.find(b => b.v === 'v2').dup.map(a => a.id)), ['a2', 'a3']);
});

test('banks: why a bank moves no balance (Add entry warns in red and asks twice on Save)', () => {
  const f = banksApi();
  const am = {s: {id: 's', pay: true, cls: 'Bank'}, b: {id: 'b', cls: 'Bank'}, c: {id: 'c', cls: 'Bank'}, fd: {id: 'fd', cls: 'FD'}};
  const Xc = {am, latest: {c: {v: 100}}};
  assert.equal(f.bankNoMove(Xc, 's'), 'unlinked');
  assert.equal(f.bankNoMove(Xc, 'gone'), 'unlinked');
  assert.equal(f.bankNoMove(Xc, 'b'), 'nobal');
  assert.equal(f.bankNoMove(Xc, 'c'), '');
  assert.equal(f.bankNoMove(Xc, 'fd'), 'kind');
  assert.match(SRC, /const nm = !isEntry\(\) && acct && acct !== 'cash' \? bankNoMove\(X, X\.res\(acct\)\) : '';/, 'saveEntry checks the bank');
  assert.match(SRC, /if \(!arm\(btn, 'nomove:' \+ acct, 'Save anyway'\)\) return fail\(/, 'and saves only on a second tap');
});

test('banks: the one-time update asks once about every link made before, then never again', () => {
  const f = X.load(SRC, ['cnorm', 'nkey', 'budgetVer', 'budgetSnap', 'sameBudgets', 'budgetHistNext', 'migrateConfig'], {clone: plain, Date, Object, Math, Array, String, todayStr: () => '2026-12-11', cycleKeyOf: d => d.slice(0, 7)});
  const cfg = {categories: [], migrations: {roles: 1, guess: 1, budgetHist: 1}, accounts: [acct('a1', 'HDFC ARHAAN', {vault: 'v1', vaultName: 'HDFC ARHAAN'}), {id: 's', name: 'X', pay: true, vault: 'v3'}]};
  const c = f.migrateConfig(cfg);
  assert.equal(c.accounts[0].vaultGuess, true, 'even the very same name'); assert.equal(c.accounts[1].vaultGuess, undefined, 'a stand-in is no link');
  assert.ok(c.migrations.linkAsk > 0);
  delete c.accounts[0].vaultGuess; // "Right" in Data check
  assert.equal(f.migrateConfig(c), null);
});

test('Data check counts unlinked banks and Stmt Dates to settle, and Card bills sees the card ones', () => {
  const src = X.fn(SRC, 'dataCheck');
  assert.match(src, /nolink: bankLinks\(cfg\)\.filter\(b => !b\.acct \|\| b\.dup\)/);
  assert.match(src, /r\.cardN = r\.card\.length \+ r\.base\.length \+ r\.adj\.length \+ r\.vstmt\.length/);
  assert.match(src, /r\.links\.length \+ r\.nolink\.length/);
  const h = X.load(SRC, ['dcSec', 'dcItem', 'dcStmtHtml'], {esc: String, ordinal: n => n + 'th', Sync: {me: {role: 'Owner'}}})
    .dcStmtHtml({vstmt: [{id: 'k1', name: 'Regalia', stmtDay: 16, vStmt: 15}]});
  assert.match(h, /the card uses the 16th, the Vault says the 15th/); assert.match(h, /data-use="vault"/); assert.match(h, /data-use="card"/);
});

test('nothing here rewrites an entry: the sync and the link code never touch entries', () => {
  ['vaultCardSync', 'syncPayMethods', 'linkVaultBank', 'bankLinks'].forEach(n => {
    const body = X.fn(SRC, n);
    assert.doesNotMatch(body, /putTxn|\.txns\[[^\]]+\]\s*=|delTxn/, n);
  });
});
