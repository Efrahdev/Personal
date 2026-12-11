'use strict';
/* Phase 3 (P3.3): balset {date, values, del} changes only the accounts it names on that date, so two phones recording
   different accounts on the same day no longer wipe each other. The old bal op (the whole date) still works. The app
   sends only the boxes you changed, and the whole date (merged on the phone) to an older script. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', ''], ['efrah@example.com', 'Efrah', 'Member', '', '']];
const PROPS = {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/',
  'sess:a': JSON.stringify({email: 'owner@example.com', at: 1}), 'sess:b': JSON.stringify({email: 'efrah@example.com', at: 1})};
const CONFIG = {cycleStartDay: 25, categories: [], cards: [], accounts: [{id: 'hdfc', name: 'HDFC Savings'}, {id: 'sbi', name: 'SBI'}, {id: 'epf', name: 'EPF'}]};
function sheet() {
  const gas = loadCode({tabs: {Users: USERS}, props: PROPS});
  assert.equal(gas.post({session: 'a', ops: [{t: 'config', config: CONFIG}]}).ok, true);
  return gas;
}
const D = '2026-12-11';
const vals = r => JSON.parse(JSON.stringify(r.data.balances[D].values));

test('two phones, same date, different accounts: both are kept', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'balset', date: D, values: {hdfc: 50000, 'time:hdfc': 1765440000000}}]});
  const r = gas.post({session: 'b', ops: [{t: 'balset', date: D, values: {sbi: 12000, 'time:sbi': 1765441000000}}]});
  assert.deepEqual(vals(r), {hdfc: 50000, 'time:hdfc': 1765440000000, sbi: 12000, 'time:sbi': 1765441000000});
  const tab = gas.ss.tab('Balances');
  assert.deepEqual(tab.slice(1).map(x => [x[1], x[2]]), [['hdfc', 'HDFC Savings'], ['time:hdfc', ''], ['sbi', 'SBI'], ['time:sbi', '']]);
});

test('the same account again updates its one row; del removes only what it names; sent twice is harmless', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'balset', date: D, values: {hdfc: 50000, sbi: 12000, 'time:hdfc': 5}}]});
  let r = gas.post({session: 'b', ops: [{t: 'balset', date: D, values: {hdfc: 51000}, del: ['time:hdfc']}, {t: 'balset', date: D, values: {hdfc: 51000}, del: ['time:hdfc']}]});
  assert.deepEqual(vals(r), {hdfc: 51000, sbi: 12000});
  assert.equal(gas.ss.tab('Balances').length, 3, 'one row each');
  r = gas.post({session: 'a', ops: [{t: 'balset', date: '2026-12-01', values: {epf: 300000}}]});
  assert.deepEqual(Object.keys(r.data.balances).sort(), ['2026-12-01', D], 'another date is its own');
  assert.deepEqual(vals(r), {hdfc: 51000, sbi: 12000});
});

test('two rows for one account (typed in the sheet) become one; bad values are skipped', () => {
  const gas = sheet();
  gas.ss.sheets.Balances.data.push([D, 'hdfc', 'HDFC Savings', 1], [D, 'hdfc', 'HDFC Savings', 2], [D, 'sbi', 'SBI', 3]);
  const r = gas.post({session: 'a', ops: [{t: 'balset', date: D, values: {hdfc: 7, sbi: 'lots', epf: null}}]});
  assert.deepEqual(vals(r), {hdfc: 7, sbi: 3});
  assert.equal(gas.ss.tab('Balances').length, 3);
});

test('the old bal op still replaces the whole date (older apps, older outbox items)', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'balset', date: D, values: {hdfc: 50000, sbi: 12000}}]});
  const r = gas.post({session: 'a', ops: [{t: 'bal', date: D, values: {epf: 1}}]});
  assert.deepEqual(vals(r), {epf: 1});
});

/* ---------- the app ---------- */
const SRC = X.read('index.html');
function app(gs, balances, accounts) {
  const sb = {Sync: {gs, outbox: []}, state: {balances: balances || {}, config: {accounts: accounts || CONFIG.accounts}, rem: null}, toasts: [], JSON, Object, Date, isNaN,
    clone: v => JSON.parse(JSON.stringify(v)), TIME_KEY: 'time:', todayStr: () => D, writeErr: e => String(e),
    owedVal: (a, v) => v, toast(m) { sb.toasts.push(m); }, boxes: []};
  sb.queue = op => { f.applyLocal(op); sb.Sync.outbox.push(op); };
  const el = {};
  sb.$ = sel => el[sel] || (el[sel] = {value: '', hidden: true, textContent: ''});
  sb.document = {querySelectorAll: () => sb.boxes};
  sb.parseSigned = v => { v = String(v).replace(/,/g, '').trim(); return v === '' ? null : isFinite(+v) ? +v : NaN; };
  sb.balOnly = null;
  const f = X.load(SRC, ['gsHas', 'applyLocal', 'remState', 'NEW_OPS', 'oldWay', 'wireOps', 'redoOld', 'API', 'saveBalances'], sb);
  return {sb, f, el: sb.$};
}
const box = (id, was, value) => ({dataset: {id, was}, value, getAttribute: () => 'Balance for ' + id});
const plain = v => JSON.parse(JSON.stringify(v));

test('Record balances sends only the boxes you changed, each with its moment for today', async () => {
  const {sb, f, el} = app(4, {[D]: {date: D, values: {hdfc: 50000, sbi: 12000}}});
  el('#bDate').value = D;
  sb.boxes = [box('hdfc', '50,000', '50,000'), box('sbi', '12,000', '13,500'), box('epf', '', '')];
  await f.saveBalances();
  const op = plain(sb.Sync.outbox[0]);
  assert.equal(op.t, 'balset'); assert.deepEqual(Object.keys(op.values).sort(), ['sbi', 'time:sbi']); assert.equal(op.values.sbi, 13500); assert.deepEqual(op.del, []);
  assert.deepEqual(plain(sb.state.balances[D].values).hdfc, 50000, "the phone's copy keeps the others");
  assert.equal(sb.state.balances[D].values.sbi, 13500);
  assert.deepEqual(sb.toasts, ['Balance updated']);
});

test('an earlier day drops the moment of what you changed, nothing else', async () => {
  const {sb, f, el} = app(4, {'2026-12-01': {date: '2026-12-01', values: {hdfc: 1, 'time:hdfc': 9, sbi: 2, 'time:sbi': 8}}});
  el('#bDate').value = '2026-12-01';
  sb.boxes = [box('hdfc', '1', '5'), box('sbi', '2', '2')];
  await f.saveBalances();
  assert.deepEqual(plain(sb.Sync.outbox[0]), {t: 'balset', date: '2026-12-01', values: {hdfc: 5}, del: ['time:hdfc']});
  assert.deepEqual(plain(sb.state.balances['2026-12-01'].values), {hdfc: 5, sbi: 2, 'time:sbi': 8});
});

test('an older script gets the whole date, merged on this phone, as before', async () => {
  const {sb, f, el} = app(3, {[D]: {date: D, values: {hdfc: 50000, sbi: 12000}}});
  el('#bDate').value = D;
  sb.boxes = [box('sbi', '12,000', '13,500')];
  await f.saveBalances();
  const wire = plain(f.wireOps(sb.Sync.outbox));
  assert.equal(wire.length, 1); assert.equal(wire[0].t, 'bal');
  assert.deepEqual(Object.keys(wire[0].values).sort(), ['hdfc', 'sbi', 'time:sbi']); assert.equal(wire[0].values.hdfc, 50000);
});
