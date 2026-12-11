'use strict';
/* Phase 3 (P3.4): reminders go to the sheet one by one (remitem, remitemdel), merged by id, so reminders set on two
   phones are both kept. remput (the whole list) still works for older apps and older outbox items. The app sends the
   whole list to an older script, and sends it again the old way if an older script ignored a newer change. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', ''], ['efrah@example.com', 'Efrah', 'Member', '', '']];
const PROPS = {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/',
  'sess:a': JSON.stringify({email: 'owner@example.com', at: 1}), 'sess:b': JSON.stringify({email: 'efrah@example.com', at: 1})};
const CONFIG = {cycleStartDay: 25, categories: [{id: 'groc', name: 'Groceries', type: 'Expense'}], accounts: [], cards: []};
function sheet() {
  const gas = loadCode({tabs: {Users: USERS}, props: PROPS});
  assert.equal(gas.post({session: 'a', ops: [{t: 'config', config: CONFIG}]}).ok, true);
  return gas;
}
const item = (id, due, extra) => Object.assign({id, kind: 'entry', title: 'Pay ' + id, due}, extra);
const ids = r => r.rem.items.map(x => x.id);

test('two phones add different reminders: both are kept (remput would have replaced the list)', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'remitem', item: item('e:1', '2026-12-20')}]});
  const r = gas.post({session: 'b', ops: [{t: 'remitem', item: item('v:2', '2026-12-22', {kind: 'vault'})}]});
  assert.deepEqual(ids(r), ['e:1', 'v:2']);
  assert.equal(r.remErrors, undefined);
});

test('the same reminder again replaces it (sent twice is harmless); remitemdel removes only that one', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'remitem', item: item('e:1', '2026-12-20')}, {t: 'remitem', item: item('e:2', '2026-12-21')}]});
  let r = gas.post({session: 'a', ops: [{t: 'remitem', item: item('e:1', '2026-12-25', {amount: 500})}, {t: 'remitem', item: item('e:1', '2026-12-25', {amount: 500})}]});
  assert.deepEqual(ids(r), ['e:1', 'e:2']);
  assert.equal(r.rem.items[0].due, '2026-12-25'); assert.equal(r.rem.items[0].amount, 500);
  r = gas.post({session: 'b', ops: [{t: 'remitemdel', id: 'e:1'}, {t: 'remitemdel', id: 'e:1'}, {t: 'remitemdel', id: 'nope'}]});
  assert.deepEqual(ids(r), ['e:2']); assert.equal(r.remErrors, undefined);
});

test('a reminder with no due date is refused, and states and card bills are left alone', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'remput', auto: [item('card:c1:2026-12-05', '2026-12-25', {kind: 'card'})]}, {t: 'remst', key: 'e:1@2026-12-20', v: {done: 5}}]});
  const r = gas.post({session: 'a', ops: [{t: 'remitem', item: {id: 'e:9', title: 'x'}, u: 'q'}, {t: 'remitem', item: item('e:1', '2026-12-20')}]});
  assert.deepEqual(r.remErrors.map(e => [e.t, e.u, e.retry]), [['remitem', 'q', false]]);
  assert.deepEqual(ids(r), ['e:1']); assert.equal(r.rem.auto.length, 1); assert.deepEqual(JSON.parse(JSON.stringify(r.rem.st)), {'e:1@2026-12-20': {done: 5}});
});

test('remput (older apps, older outbox items) still replaces the list', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [{t: 'remitem', item: item('e:1', '2026-12-20')}]});
  const r = gas.post({session: 'a', ops: [{t: 'remput', items: [item('e:5', '2026-12-30')]}]});
  assert.deepEqual(ids(r), ['e:5']);
});

/* ---------- the app ---------- */
const SRC = X.read('index.html');
function app(gs, items) {
  const sb = {Sync: {gs, outbox: []}, state: {rem: {items: items || [], auto: [], st: {}}}, todayStr: () => '2026-12-11', addDays: (d, n) => (n < 0 ? '2026-09-12' : d),
    clone: v => JSON.parse(JSON.stringify(v)), saved: 0, flushed: 0, JSON, Object, Map, Set, Array, String,
    saveCache() { sb.saved++; }, render() {}, flush() { sb.flushed++; }};
  sb.queue = op => { f.applyLocal(op); sb.Sync.outbox.push(op); };
  const names = ['gsHas', 'remState', 'remKey', 'remSt', 'remNorm', 'applyLocal', 'NEW_OPS', 'oldWay', 'wireOps', 'redoOld', 'remCanon', 'remPutItems'];
  const f = X.load(SRC, names, sb);
  return {sb, f};
}
const plain = v => JSON.parse(JSON.stringify(v));

test('with a new script, only the reminders that changed are sent; nothing changed sends nothing', () => {
  const a = item('e:1', '2026-12-20'), b = item('v:2', '2026-12-22', {kind: 'vault', vt: 'cards', src: 'r2'});
  const {sb, f} = app(3, [a, b]);
  // b built again with its keys in another order and an empty tag: the same reminder
  f.remPutItems([a, {src: 'r2', due: '2026-12-22', title: 'Pay v:2', vt: 'cards', kind: 'vault', id: 'v:2', tag: ''}]);
  assert.equal(sb.Sync.outbox.length, 0, 'nothing changed');
  f.remPutItems([Object.assign({}, a, {due: '2026-12-28'}), item('e:3', '2026-12-29')]);
  assert.deepEqual(plain(sb.Sync.outbox).map(o => [o.t, o.item ? o.item.id : o.id]), [['remitem', 'e:1'], ['remitem', 'e:3'], ['remitemdel', 'v:2']]);
  assert.deepEqual(plain(sb.state.rem.items).map(x => [x.id, x.due]), [['e:1', '2026-12-28'], ['e:3', '2026-12-29']], 'this phone shows the change at once');
  assert.equal(sb.flushed, 1);
});

test('with an older script (or one not heard from yet), the whole list goes, as before', () => {
  for (const gs of [-1, 0, 2]) {
    const {sb, f} = app(gs, [item('e:1', '2026-12-20')]);
    f.remPutItems([item('e:1', '2026-12-20'), item('e:3', '2026-12-29')]);
    assert.deepEqual(plain(sb.Sync.outbox).map(o => [o.t, o.items.map(x => x.id)]), [['remput', ['e:1', 'e:3']]], 'gs ' + gs);
  }
});

test('queued as single changes, but the script turned out older: sent as one whole list instead', () => {
  const {sb, f} = app(3, [item('e:1', '2026-12-20')]);
  f.remPutItems([item('e:1', '2026-12-20'), item('e:3', '2026-12-29'), item('e:4', '2026-12-30')]);
  const queued = sb.Sync.outbox.slice();
  sb.Sync.gs = 0;
  const wire = plain(f.wireOps(queued.concat([{t: 'txn', txn: {id: 't'}}])));
  assert.deepEqual(wire.map(o => o.t), ['remput', 'txn'], 'the same whole list once');
  assert.deepEqual(wire[0].items.map(x => x.id), ['e:1', 'e:3', 'e:4']);
});

test('an older Code.gs pasted after the change was queued: the ignored change is put back the old way', () => {
  const {sb, f} = app(3, [item('e:1', '2026-12-20')]);
  f.remPutItems([item('e:1', '2026-12-20'), item('e:3', '2026-12-29')]);
  const wire = f.wireOps(sb.Sync.outbox.slice());
  assert.deepEqual(plain(wire).map(o => o.t), ['remitem'], 'sent as a single change');
  assert.equal(f.redoOld(wire).length, 0, 'a new script took it');
  sb.Sync.gs = 0; // the reply had no version: an older script, which ignores remitem
  const redo = plain(f.redoOld(wire));
  assert.deepEqual(redo.map(o => [o.t, o.items.map(x => x.id)]), [['remput', ['e:1', 'e:3']]]);
  const fl = X.fn(SRC, 'flush');
  assert.ok(fl.indexOf('redoOld(wire)') < fl.indexOf('takeReply(j)'), 'worked out before the reply replaces the phone\'s copy');
  assert.match(fl, /Sync\.outbox\.unshift\(\.\.\.redo, \.\.\.again, \.\.\.back\)/);
});
