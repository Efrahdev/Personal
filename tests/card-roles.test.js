'use strict';
/* Phase 2 (P2.1): what a Transfer category does comes from its role. A one-time update fills the roles from today's
   name rules, so no figure moves; after it, a name alone ("card" or "ATM" in it) changes nothing. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const plain = o => JSON.parse(JSON.stringify(o));
function load(cfg) {
  const sb = {state: {config: cfg, cardfix: {}}, clone: o => JSON.parse(JSON.stringify(o)), Date, Math, Object, JSON, Array, String, todayStr: () => '2026-12-11', cycleKeyOf: d => d.slice(0, 7)};
  const f = X.load(X.read('index.html'), ['namesDecide', 'isCardPay', 'isInvest', 'isRedeem', 'rdCost', 'rdTake', 'isAtm', 'moneyMoves', 'budgetVer', 'budgetSnap', 'sameBudgets', 'budgetHistNext', 'migrateConfig'], sb);
  return {sb, f};
}
const CATS = [
  {id: 'groc', name: 'Groceries', type: 'Expense'},
  {id: 'ccfee', name: 'Credit card fees', type: 'Expense'},
  {id: 'cardpay', name: 'Card bill payment', type: 'Transfer', role: 'cardpay'},
  {id: 'k1', name: 'HDFC card bill', type: 'Transfer'},
  {id: 'k2', name: 'Amex CARD', type: 'Transfer'},
  {id: 'atm', name: 'ATM cash', type: 'Transfer'},
  {id: 'k3', name: 'Cash withdrawal', type: 'Transfer'},
  {id: 'cardadj', name: 'Card bill adjustment', type: 'Transfer', role: 'cardadj'},
  {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'},
  {id: 'lend', name: 'Loan given / repaid', type: 'Transfer'}
];
const cfg0 = () => ({categories: plain(CATS), accounts: [{id: 'b1', cls: 'Bank'}, {id: 'cash', cls: 'Cash'}], cards: []});

test('the update gives roles to exactly the categories today\'s name rules pick, once', () => {
  const {f} = load(cfg0());
  const c = f.migrateConfig(cfg0());
  const role = id => c.categories.find(x => x.id === id).role;
  assert.equal(role('k1'), 'cardpay'); assert.equal(role('k2'), 'cardpay');
  assert.equal(role('atm'), 'atm'); assert.equal(role('k3'), 'atm');
  assert.equal(role('cardadj'), 'cardadj'); assert.equal(role('invest'), 'invest'); assert.equal(role('cardpay'), 'cardpay');
  assert.equal(role('groc'), undefined); assert.equal(role('ccfee'), undefined, 'an Expense is never a card payment');
  assert.equal(role('lend'), undefined);
  assert.ok(c.migrations.roles > 0, 'logged');
  assert.equal(f.migrateConfig(c), null, 'never runs twice');
  assert.equal(CATS.find(x => x.id === 'k1').role, undefined, 'the copy it was given is not changed');
});

test('no bank move or card payment changes when the update runs', () => {
  const txns = [
    {id: 'a', cat: 'k1', amount: 500, acct: 'b1', card: 'c1'}, {id: 'b', cat: 'atm', amount: 2000, acct: 'b1'}, {id: 'c', cat: 'k3', amount: 300, acct: 'b1'},
    {id: 'd', cat: 'groc', amount: 120, acct: 'b1'}, {id: 'e', cat: 'lend', amount: 50, acct: 'b1'}, {id: 'f', cat: 'cardadj', amount: 70, acct: '', card: 'c1'},
    {id: 'g', cat: 'groc', amount: 99, acct: '', card: 'c1'}, {id: 'h', cat: 'ccfee', amount: 10, acct: 'b1'}
  ];
  const run = cfg => {
    const {f} = load(cfg), cm = {}; cfg.categories.forEach(c => { cm[c.id] = c; });
    const X0 = {cm, am: {b1: cfg.accounts[0], cash: cfg.accounts[1]}, cashMain: cfg.accounts[1], res: id => id, typeOf: t => (cm[t.cat] || {}).type || 'Expense'};
    return txns.map(t => ({id: t.id, pay: f.isCardPay(t.cat, cm), atm: f.isAtm(t.cat, cm), mv: plain(f.moneyMoves(t, X0))}));
  };
  const before = run(cfg0());
  const after = run(load(cfg0()).f.migrateConfig(cfg0()));
  assert.deepEqual(after, before);
  assert.deepEqual(before.filter(r => r.pay).map(r => r.id), ['a']);
  assert.deepEqual(before.filter(r => r.atm).map(r => r.id), ['b', 'c']);
});

test('after the update, a name alone does nothing; the role and the id still do', () => {
  const c = load(cfg0()).f.migrateConfig(cfg0());
  c.categories.push({id: 'n1', name: 'New card payment', type: 'Transfer'}, {id: 'n2', name: 'ATM again', type: 'Transfer'}, {id: 'n3', name: 'Anything', type: 'Transfer', role: 'cardpay'});
  const {f} = load(c), cm = {}; c.categories.forEach(x => { cm[x.id] = x; });
  assert.equal(f.isCardPay('n1', cm), false, '"card" in the name');
  assert.equal(f.isAtm('n2', cm), false, '"ATM" in the name');
  assert.equal(f.isCardPay('n3', cm), true, 'the role');
  assert.equal(f.isCardPay('cardpay', cm), true, 'the id');
  assert.equal(f.isAtm('atm', cm), true);
  // Before the update the old name rule still holds, so nothing moves on a phone that has not had it yet.
  const old = load(cfg0()), om = {}; cfg0().categories.forEach(x => { om[x.id] = x; }); om.n1 = {id: 'n1', name: 'New card payment', type: 'Transfer'};
  assert.equal(old.f.isCardPay('n1', om), true);
});

test('the update runs only on the Owner\'s phone, after a fresh copy, with no settings change waiting', () => {
  const src = X.read('index.html');
  const fl = X.fn(src, 'flush');
  assert.match(fl, /if \(j\.data\) \{ try \{ runMigrations\(\); \}/);
  const rm = X.fn(src, 'runMigrations');
  assert.match(rm, /Sync\.me\.role === 'Owner'/);
  assert.match(rm, /state\.dirty/);
  assert.match(rm, /o\.t === 'config' \|\| o\.t === 'cfgpatch' \|\| o\.t === 'replace'/); // P3.5: a patch is a settings change too
  assert.match(src, /data-k="role" aria-label="What this transfer does"/, 'Setup can change a role');
});
