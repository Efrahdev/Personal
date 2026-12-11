'use strict';
/* Phase 3 (P3.5): Setup changes travel as a patch (cfgpatch {base, patch}) built from the settings as they were when
   the change was made. The script keeps a settings version (CFG_REV), applies a patch to the settings as they are now,
   refuses a whole config made on an older copy (base given and stale) and still takes one with no base (older apps).
   The app then applies its own change again to the fresh copy. Runs the real Code.gs (fakegas) and the real app
   functions from index.html. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', ''], ['efrah@example.com', 'Efrah', 'Member', '', '']];
const PROPS = {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/',
  'sess:a': JSON.stringify({email: 'owner@example.com', at: 1}), 'sess:b': JSON.stringify({email: 'efrah@example.com', at: 1})};
const CONFIG = {cycleStartDay: 25, checkOk: ['bank:x'],
  categories: [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 9000}, {id: 'fuel', name: 'Fuel', type: 'Expense', budget: 3000}, {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'}],
  accounts: [{id: 'hdfc', name: 'HDFC Savings', cls: 'Bank'}],
  cards: [{id: 'c1', name: 'Regalia', stmtDay: 5, limit: 100000}, {id: 'c2', name: 'Amex', stmtDay: 10, limit: 50000}]};

// The app's own functions, with a small sandbox (Sync and a toast that records what it says).
function app(opt = {}) {
  const sb = {Sync: Object.assign({outbox: [], gs: 5, cfgRev: ''}, opt.sync), state: {config: plain(opt.config || CONFIG)}, said: [], JSON, Object, Array, Set, Map, String,
    clone: v => JSON.parse(JSON.stringify(v)), toast(m) { sb.said.push(m); }, queued: []};
  const f = X.load(SRC, ['CFG_LISTS', 'cjson', 'cfgCopy', 'cfgOrder', 'cfgApply', 'cfgDiff', 'cfgAfter', 'GS_NEED', 'gsHas', 'NEW_OPS', 'oldWay', 'wireOps', 'redoOld'], sb);
  return {sb, f};
}
function sheet() {
  const gas = loadCode({tabs: {Users: USERS}, props: PROPS});
  assert.equal(gas.post({session: 'a', ops: [{t: 'config', config: CONFIG}]}).ok, true);
  return gas;
}
const patchOf = (from, to) => app().f.cfgDiff(from, to);
const edit = (fn, from = CONFIG) => { const to = plain(from); fn(to); return {t: 'cfgpatch', patch: patchOf(from, to)}; };

test('every reply carries the settings version, and every settings change gives a new one', () => {
  const gas = sheet();
  const r1 = gas.post({session: 'a', ops: []});
  assert.equal(r1.gs, 5); assert.ok(r1.cfgRev);
  const r2 = gas.post({session: 'a', ops: [Object.assign(edit(c => { c.cycleStartDay = 1; }), {base: r1.cfgRev})]});
  assert.ok(r2.cfgRev && r2.cfgRev !== r1.cfgRev); assert.equal(r2.data.config.cycleStartDay, 1);
  assert.equal(r2.cfgMerged, undefined); assert.equal(r2.cfgRefused, undefined);
  const r3 = gas.post({session: 'a', ops: [{t: 'txn', txn: {id: 't1', date: '2026-12-11', amount: 5, cat: 'groc', acct: 'hdfc'}}]});
  assert.equal(r3.cfgRev, r2.cfgRev, 'an entry is not a settings change');
});

test('two phones edit different cards from the same copy: both changes are kept', () => {
  const gas = sheet(), base = gas.post({session: 'a', ops: []}).cfgRev;
  const ra = gas.post({session: 'a', ops: [Object.assign(edit(c => { c.cards[0].limit = 150000; }), {base})]});
  assert.equal(ra.cfgMerged, undefined);
  const rb = gas.post({session: 'b', ops: [Object.assign(edit(c => { c.cards[1].name = 'Amex Gold'; c.checkOk.push('fix:c2:2026-11-10'); }), {base})]});
  const cards = rb.data.config.cards;
  assert.equal(cards[0].limit, 150000, 'phone A kept'); assert.equal(cards[1].name, 'Amex Gold', 'phone B kept');
  assert.deepEqual(rb.data.config.checkOk, ['bank:x', 'fix:c2:2026-11-10']);
  assert.equal(rb.cfgMerged, true, 'phone B is told its change went onto a newer copy');
});

test('a stale whole save is refused; the app applies its own change again to the fresh copy', () => {
  const gas = sheet(), base = gas.post({session: 'a', ops: []}).cfgRev;
  gas.post({session: 'a', ops: [Object.assign(edit(c => { c.cards[0].limit = 150000; }), {base})]}); // phone A, as a patch
  // Phone B did not know the script was new, so its patch went as the whole settings (the old way), from its old copy.
  const B = app({sync: {gs: -1, cfgRev: base}, config: CONFIG});
  const mine = Object.assign(edit(c => { c.cards[1].name = 'Amex Gold'; }), {base, u: 'p1'});
  B.sb.state.config = B.f.cfgApply(B.sb.state.config, mine.patch); B.sb.Sync.outbox = [mine];
  const wire = plain(B.f.wireOps(B.sb.Sync.outbox.slice()));
  assert.deepEqual(wire.map(o => [o.t, o.base]), [['config', base]]);
  const rb = gas.post({session: 'b', ops: wire});
  assert.equal(rb.cfgRefused, true);
  assert.equal(rb.data.config.cards[0].limit, 150000, 'phone A is not undone'); assert.equal(rb.data.config.cards[1].name, 'Amex', 'nothing of the stale copy');
  // The app: the patch goes back to the front with the new version, is applied to the fresh copy, and is sent again.
  const sent = B.sb.Sync.outbox.splice(0, 1); B.sb.Sync.gs = rb.gs;
  const again = plain(B.f.cfgAfter(rb, sent));
  assert.deepEqual(again.map(o => [o.t, o.base]), [['cfgpatch', rb.cfgRev]]);
  assert.match(B.sb.said[0], /Setup changed on another phone; your edits were re-applied/);
  const fresh = B.f.cfgApply(rb.data.config, again[0].patch);
  assert.equal(fresh.cards[0].limit, 150000); assert.equal(fresh.cards[1].name, 'Amex Gold');
  const r = gas.post({session: 'b', ops: again});
  assert.equal(r.cfgRefused, undefined); assert.equal(r.cfgMerged, undefined);
  assert.deepEqual(plain(r.data.config.cards), plain(fresh.cards));
});

test('the same patch sent twice is harmless', () => {
  const gas = sheet(), base = gas.post({session: 'a', ops: []}).cfgRev;
  const op = Object.assign(edit(c => { c.categories.splice(1, 1); c.categories.push({id: 'kids', name: 'Kids', type: 'Expense', budget: 2000}); }), {base});
  const r1 = gas.post({session: 'a', ops: [op]});
  const r2 = gas.post({session: 'a', ops: [op]}); // the reply was lost, so the phone sends it again
  assert.deepEqual(plain(r2.data.config), plain(r1.data.config));
  assert.deepEqual(r2.data.config.categories.map(c => c.id), ['groc', 'cardpay', 'kids']);
  assert.equal(r2.cfgRev, r1.cfgRev, 'nothing written the second time'); assert.equal(r2.cfgMerged, undefined, 'and nobody is told');
  const whole = {t: 'config', config: r1.data.config, base};
  assert.equal(gas.post({session: 'a', ops: [whole]}).cfgRefused, undefined, 'a whole copy that is already so is not refused');
});

test('older apps: a whole config with no base is still taken as it always was', () => {
  const gas = sheet();
  gas.post({session: 'a', ops: [edit(c => { c.cycleStartDay = 3; })]});
  const old = plain(CONFIG); old.cards[1].name = 'From an old app';
  const r = gas.post({session: 'b', ops: [{t: 'config', config: old}]});
  assert.equal(r.cfgRefused, undefined); assert.equal(r.data.config.cards[1].name, 'From an old app'); assert.equal(r.data.config.cycleStartDay, 25);
});

test('cfgDiff and cfgApply: a patch rebuilds the change exactly, in order', () => {
  const {f} = app(), from = plain(CONFIG), to = plain(CONFIG);
  to.categories = [to.categories[2], {id: 'kids', name: 'Kids', type: 'Expense', budget: 2000}, to.categories[0]];
  to.accounts[0].liquid = true; to.cardsRemoved = [{id: 'c0', name: 'Old card'}]; to.cards.pop();
  to.checkOk = ['nobase:c1']; to.migrations = {roles: 1}; delete to.cycleStartDay;
  const p = f.cfgDiff(from, to);
  assert.deepEqual(plain(f.cfgApply(from, p)), plain(to));
  assert.deepEqual(plain(p.sets.checkOk), {add: ['nobase:c1'], rm: ['bank:x']});
  assert.deepEqual(plain(p.unset), ['cycleStartDay']); assert.deepEqual(plain(p.lists.cards), {del: ['c2']});
  assert.deepEqual(plain(p.lists.categories.order), ['cardpay', 'kids', 'groc']);
  assert.equal(f.cfgDiff(from, plain(from)), null, 'nothing changed: no patch');
  const shuffled = JSON.parse(JSON.stringify(from, ['cycleStartDay', 'checkOk', 'categories', 'accounts', 'cards', 'type', 'name', 'id', 'budget', 'role', 'cls', 'stmtDay', 'limit']));
  assert.equal(f.cfgDiff(from, shuffled), null, 'keys in another order are not a change');
  const add = plain(from); add.categories.push({id: 'pets', name: 'Pets', type: 'Expense'});
  assert.equal(f.cfgDiff(from, add).lists.categories.order, undefined, 'an item added at the end needs no order');
});

test('a reorder keeps an item another phone added after the one it followed', () => {
  const {f} = app();
  const list = [{id: 'a'}, {id: 'b'}, {id: 'x'}, {id: 'c'}];
  assert.deepEqual(plain(f.cfgOrder(list, ['c', 'a', 'b'])).map(x => x.id), ['c', 'a', 'b', 'x']);
  assert.deepEqual(plain(f.cfgOrder([{id: 'x'}, {id: 'a'}, {id: 'b'}], ['b', 'a'])).map(x => x.id), ['x', 'b', 'a']);
});

test('the script and the app apply a patch the same way', () => {
  const gas = sheet(), {f} = app();
  const to = plain(CONFIG); to.categories.reverse(); to.cards[0].limit = 1; to.checkOk = ['a', 'b']; to.extra = {k: 1};
  const p = f.cfgDiff(CONFIG, to);
  assert.deepEqual(plain(gas.gs.cfgApply(CONFIG, p)), plain(f.cfgApply(CONFIG, p)));
  assert.deepEqual(plain(gas.gs.cfgApply(null, p)), plain(f.cfgApply(null, p)));
});

test('the app: Save sends just the change, built from Setup as it was opened; an older script gets the whole settings', () => {
  const api = X.fn(SRC, 'flush');
  assert.match(api, /again = cfgAfter\(j, sent\)/);
  assert.match(SRC, /async saveConfig\(c, from\) \{ const p = cfgDiff\(from === undefined \? state\.config : from, c\); if \(p\) queue\(\{t: 'cfgpatch', base: Sync\.cfgRev \|\| '', patch: p\}\); \}/);
  assert.match(SRC, /API\.saveConfig\(clone\(d\), state\.draftBase \|\| state\.config\)/);
  assert.match(X.fn(SRC, 'applyLocal'), /op\.t === 'cfgpatch'\) \{ if \(op\.patch\) state\.config = cfgApply\(state\.config, op\.patch\)/);
  const {sb, f} = app({sync: {gs: 4}});
  const op = {t: 'cfgpatch', base: 'r1', patch: {set: {cycleStartDay: 2}}};
  sb.state.config = f.cfgApply(sb.state.config, op.patch);
  const w = plain(f.wireOps([op, Object.assign({}, op)]));
  assert.equal(w.length, 1, 'two patches, one whole copy'); assert.equal(w[0].t, 'config'); assert.equal(w[0].config.cycleStartDay, 2);
  sb.Sync.gs = 5; assert.deepEqual(plain(f.wireOps([op])), [op], 'a version 5 script gets the patch');
});

test('patches still waiting, made on the same version as the ones just applied, now build on the new one', () => {
  const {sb, f} = app({sync: {cfgRev: 'r1'}});
  const a = {t: 'cfgpatch', base: 'r1', patch: {set: {x: 1}}}, b = {t: 'cfgpatch', base: 'r1', patch: {set: {y: 1}}}, c = {t: 'cfgpatch', base: 'r0', patch: {set: {z: 1}}};
  sb.Sync.outbox = [b, c];
  assert.equal(f.cfgAfter({cfgRev: 'r2'}, [a]).length, 0);
  assert.equal(b.base, 'r2'); assert.equal(c.base, 'r0', 'one made on an older copy stays so (the script will say so)');
  assert.equal(sb.Sync.cfgRev, 'r2'); assert.equal(sb.said.length, 0);
  assert.equal(f.cfgAfter({}, [a]).length, 0, 'an older script sends no version: nothing changes');
});
