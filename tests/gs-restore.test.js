'use strict';
/* Phase 1 (P1.9, P1.10): restoring a backup. The app's replaceAll builds one "replace" op; Code.gs (in fake Apps Script
   services, tests/lib/fakegas.js) writes it to the sheet. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
const plain = o => JSON.parse(JSON.stringify(o));

/* The app side: API.replaceAll on a backup file → the op it queues. */
function restoreOp(backup) {
  const queued = [];
  const sb = {queue: op => queued.push(op), clone: o => JSON.parse(JSON.stringify(o)), Date, Object, String, Array, JSON};
  const f = X.load(SRC, ['INV_PFX', 'txnBody', 'API'], sb);
  return f.API.replaceAll(backup).then(() => plain(queued[0]));
}
/* A set-up test copy with a signed-in owner. */
function sheet(extra) {
  return loadCode(Object.assign({tabs: {Users: USERS}, props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/',
    'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})}}, extra || {}));
}
const CONFIG = {cycleStartDay: 25, categories: [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 9000}, {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'},
  {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'}],
  accounts: [{id: 'b1', name: 'HDFC', cls: 'Bank'}, {id: 'fd1', name: 'SBI FD', cls: 'FD'}], cards: [{id: 'c1', name: 'Regalia', stmtDay: 5}]};
const BACKUP = {app: 'budget-tracker', v: 2, config: CONFIG, balances: {'2026-11-30': {date: '2026-11-30', values: {b1: 50000, fd1: 100000}}},
  cardfix: {c1: {card: 'c1', fix: {'2026-11-05': 1234}}},
  cycles: {'Dec-26': {key: 'Dec-26', txns: {
    t1: {date: '2026-12-01', amount: 450, cat: 'groc', acct: 'cash', note: 'veg', at: 1764556800000},
    t2: {date: '2026-12-02', amount: 25000, cat: 'invest', acct: 'b1', inv: 'fd1', note: 'FD top-up', at: 1764643200000},
    t3: {date: '2026-12-03', amount: 900, cat: 'groc', card: 'c1', at: 1764729600000},
    t4: {date: '2026-12-04', amount: 5000, cat: 'cardpay', acct: 'b1', card: 'c1', at: 1764816000000}}}}};

test('restore sends investment links as inv:<id> in the card column, exactly as flush does', async () => {
  const op = await restoreOp(BACKUP);
  assert.equal(op.t, 'replace');
  const byId = Object.fromEntries(op.txns.map(t => [t.id, t]));
  assert.equal(byId.t2.card, 'inv:fd1', 'the investment link');
  assert.equal(byId.t3.card, 'c1', 'a card stays a card');
  assert.equal(byId.t4.card, 'c1');
  assert.equal(byId.t1.card, '');
  // The same encoding as flush() uses for a single entry.
  assert.match(X.fn(SRC, 'flush'), /card: INV_PFX \+ o\.txn\.inv/);
});

test('inv: survives the round trip through the sheet', async () => {
  const gas = sheet();
  const op = await restoreOp(BACKUP);
  const r = gas.post({session: 'tok', ops: [op]});
  assert.equal(r.ok, true, JSON.stringify(r));
  const t2 = r.data.txns.find(t => t.id === 't2');
  assert.equal(t2.card, 'inv:fd1', 'kept in the sheet');
  const txnBody = X.load(SRC, ['INV_PFX', 'txnBody'], {Date, String}).txnBody;
  const back = plain(txnBody(t2));
  assert.equal(back.inv, 'fd1', 'and read back by the app as an investment');
  assert.equal(back.card, '');
  assert.equal(r.data.txns.length, 4);
});
