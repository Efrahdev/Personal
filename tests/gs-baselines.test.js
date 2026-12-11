'use strict';
/* Phase 2 (P2.3): card baselines live in their own tab, CardBaselines, as a journal. cbase adds a row, cbasedel marks
   one removed; nothing else is ever edited, and no existing row of any other tab changes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', ''], ['efrah@example.com', 'Efrah', 'Member', '', '']];
const CONFIG = {cycleStartDay: 25, categories: [{id: 'groc', name: 'Groceries', type: 'Expense'}], accounts: [], cards: [{id: 'c1', name: 'Regalia', stmtDay: 5}, {id: 'c2', name: 'Amex', stmtDay: 12}]};
function sheet() {
  const gas = loadCode({tabs: {Users: USERS}, props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/',
    'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1}), 'sess:fam': JSON.stringify({email: 'efrah@example.com', at: 1}), 'elink:ent': JSON.stringify({id: 'L1', name: 'Maid', at: 1})}});
  const r = gas.post({session: 'tok', ops: [{t: 'config', config: CONFIG}]});
  assert.equal(r.ok, true, JSON.stringify(r));
  return gas;
}
const B1 = {id: 'b1', card: 'c1', date: '2026-11-05', owed: 41250, billed: '', at: Date.parse('2026-12-11T10:00:00+05:30'), note: 'Nov statement'};

test('cbase adds one row, with the card name and who set it; the same op twice is harmless', () => {
  const gas = sheet();
  let r = gas.post({session: 'tok', ops: [{t: 'cbase', base: B1}, {t: 'cbase', base: B1}]});
  assert.equal(r.ok, true);
  const tab = gas.ss.tab('CardBaselines');
  assert.deepEqual(tab[0], ['ID', 'Card ID', 'Card', 'Baseline date', 'Owed', 'Of which billed', 'Set at', 'Set by', 'Note', 'Removed']);
  assert.equal(tab.length, 2, 'one row');
  assert.deepEqual(tab[1].slice(0, 6), ['b1', 'c1', 'Regalia', '2026-11-05', 41250, '']);
  assert.equal(tab[1][6], '2026-12-11T10:00:00+05:30'); assert.equal(tab[1][7], 'owner@example.com'); assert.equal(tab[1][8], 'Nov statement'); assert.equal(tab[1][9], '');
  assert.deepEqual(JSON.parse(JSON.stringify(r.data.bases)), [{id: 'b1', card: 'c1', date: '2026-11-05', owed: 41250, billed: '', at: B1.at, by: 'owner@example.com', note: 'Nov statement', removed: false}]);
});

test('a new baseline adds a row; cbasedel only marks a row removed', () => {
  const gas = sheet();
  gas.post({session: 'tok', ops: [{t: 'cbase', base: B1}]});
  let r = gas.post({session: 'fam', ops: [{t: 'cbase', base: {id: 'b2', card: 'c1', date: '2026-12-05', owed: 3800.5, billed: 1200, at: B1.at + 60000}}]});
  assert.equal(r.data.bases.length, 2, 'a family member can set one too');
  r = gas.post({session: 'tok', ops: [{t: 'cbasedel', id: 'b2'}, {t: 'cbasedel', id: 'b2'}]});
  const tab = gas.ss.tab('CardBaselines');
  assert.equal(tab.length, 3, 'still two rows: nothing deleted');
  assert.equal(tab[2][9], 'Yes'); assert.equal(tab[2][5], 1200);
  assert.deepEqual(r.data.bases.map(b => [b.id, b.removed]), [['b1', false], ['b2', true]]);
});

test('bad rows and entry links are refused; renaming a card renames it in the tab', () => {
  const gas = sheet();
  gas.post({session: 'tok', ops: [{t: 'cbase', base: {id: 'x', card: '', date: '2026-11-05', owed: 1}}, {t: 'cbase', base: {id: 'y', card: 'c1', date: 'soon', owed: 1}},
    {t: 'cbase', base: {id: 'z', card: 'c1', date: '2026-11-05', owed: 'lots'}}]});
  assert.equal(gas.ss.tab('CardBaselines').length, 1, 'only the header');
  gas.post({session: 'ent', ops: [{t: 'cbase', base: B1}]});
  assert.equal(gas.ss.tab('CardBaselines').length, 1, 'an entry link cannot set one');
  gas.post({session: 'tok', ops: [{t: 'cbase', base: B1}]});
  const cfg = JSON.parse(JSON.stringify(CONFIG)); cfg.cards[0].name = 'HDFC Regalia';
  gas.post({session: 'tok', ops: [{t: 'config', config: cfg}]});
  assert.equal(gas.ss.tab('CardBaselines')[1][2], 'HDFC Regalia');
});

test('a restore keeps the baselines unless the backup carries its own', () => {
  const gas = sheet();
  gas.post({session: 'tok', ops: [{t: 'cbase', base: B1}]});
  let r = gas.post({session: 'tok', ops: [{t: 'replace', config: CONFIG, txns: [], balances: {}, cardfix: {}}]});
  assert.equal(r.restore.ok, true, JSON.stringify(r.restore));
  assert.deepEqual(r.data.bases.map(b => b.id), ['b1'], 'an older backup: the sheet\'s baselines stay');
  r = gas.post({session: 'tok', ops: [{t: 'replace', config: CONFIG, txns: [], balances: {}, cardfix: {}, bases: [Object.assign({}, B1, {id: 'b9', owed: 5, by: 'owner@example.com', removed: true})]}]});
  assert.equal(r.restore.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(r.data.bases.map(b => [b.id, b.owed, b.removed]))), [['b9', 5, true]], 'the backup\'s own');
});

test('the app keeps baselines in its cache and backup, and picks the newest that is not removed', () => {
  const src = X.read('index.html');
  assert.match(X.fn(src, 'backupObj'), /bases: state\.bases/);
  assert.match(X.fn(src, 'saveCache'), /bases: state\.bases/);
  assert.match(X.fn(src, 'fromServer'), /state\.basesOk = Array\.isArray\(d\.bases\)/);
  const sb = {state: {bases: []}};
  const f = X.load(src, ['cardBase'], sb);
  assert.equal(f.cardBase('c1'), null);
  sb.state.bases = [{id: 'a', card: 'c1', at: 100}, {id: 'b', card: 'c1', at: 300}, {id: 'c', card: 'c2', at: 900}, {id: 'd', card: 'c1', at: 500, removed: true}, {id: 'e', card: 'c1', at: 300}];
  assert.equal(f.cardBase('c1').id, 'e', 'the newest not removed (same time: the later row)');
  sb.state.bases[4].removed = true; sb.state.bases[1].removed = true;
  assert.equal(f.cardBase('c1').id, 'a', 'removing the newer ones brings back the older one');
  // Queued ops change the phone's copy at once, as the sheet will.
  const st = {bases: []}; const g = X.load(src, ['applyLocal'], {state: st, clone: o => JSON.parse(JSON.stringify(o))});
  g.applyLocal({t: 'cbase', base: B1}); g.applyLocal({t: 'cbase', base: B1});
  assert.equal(st.bases.length, 1);
  g.applyLocal({t: 'cbasedel', id: 'b1'});
  assert.equal(st.bases[0].removed, true);
});
