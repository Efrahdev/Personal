'use strict';
/* Phase 3 (P3.2): a reminder change the script could not save is no longer hidden in its log. The reply carries
   remErrors ({t, u, error, retry}); the app shows each problem once, drops a change the script refused for a reason
   that won't change, and sends one that may work later again (at most 3 times). */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
const PROPS = {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/', 'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})};
const CONFIG = {cycleStartDay: 25, categories: [{id: 'groc', name: 'Groceries', type: 'Expense'}], accounts: [], cards: []};
function sheet() {
  const gas = loadCode({tabs: {Users: USERS}, props: PROPS});
  assert.equal(gas.post({session: 'tok', ops: [{t: 'config', config: CONFIG}]}).ok, true);
  return gas;
}
const item = (id, due) => ({id, kind: 'entry', title: 'Pay ' + id, due});

test('a good reminder change gives no remErrors; a refused one says why, with its id, and is not to be retried', () => {
  const gas = sheet();
  let r = gas.post({session: 'tok', ops: [{t: 'remput', items: [item('e:1', '2026-12-20')], u: 'a1'}]});
  assert.equal(r.ok, true); assert.equal(r.remErrors, undefined);
  r = gas.post({session: 'tok', ops: [{t: 'remst', key: '', v: {done: 1}, u: 'b1'}, {t: 'pushsub', sub: {endpoint: 'not a url'}, u: 'b2'},
    {t: 'txn', txn: {id: 't1', date: '2026-12-10', amount: 50, cat: 'groc'}}]});
  assert.equal(r.ok, true, 'the rest of the request still goes through');
  assert.deepEqual(r.remErrors.map(e => [e.t, e.u, e.retry]), [['remst', 'b1', false], ['pushsub', 'b2', false]]);
  assert.ok(r.remErrors.every(e => e.error.length > 10), 'each says what went wrong');
  assert.equal(r.data.txns.length, 1, 'the entry was saved');
  assert.deepEqual(r.rem.items.map(x => x.id), ['e:1'], 'the reminders are as they were');
});

test('a test alert with no phone signed up says so', () => {
  const gas = sheet();
  const r = gas.post({session: 'tok', ops: [{t: 'pushtest', u: 'p1'}]});
  assert.deepEqual(r.remErrors.map(e => [e.t, e.u, e.retry]), [['pushtest', 'p1', false]]);
  assert.match(r.remErrors[0].error, /No phone has alerts/);
});

test('a list too long for one cell is refused (nothing is written); a sheet that fails can be retried', () => {
  const gas = sheet();
  const many = Array.from({length: 400}, (_, i) => Object.assign(item('e:' + i, '2026-12-20'), {title: 'x'.repeat(130), note: 'y'.repeat(130)}));
  let r = gas.post({session: 'tok', ops: [{t: 'remput', items: many, u: 'big'}]});
  assert.equal(r.remErrors.length, 1); assert.equal(r.remErrors[0].retry, false); assert.match(r.remErrors[0].error, /too long/);
  assert.equal(r.rem.items.length, 0, 'nothing was written');
  gas.ss.failOn = (what, sh, arg) => what === 'setValues' && sh.name === 'Config' && arg && arg[0] && arg[0][0] === 'reminders';
  r = gas.post({session: 'tok', ops: [{t: 'remput', items: [item('e:2', '2026-12-21')], u: 'busy'}]});
  assert.deepEqual(r.remErrors.map(e => [e.u, e.retry]), [['busy', true]]);
});

const SRC = X.read('index.html');
function retryFns() {
  const sb = {toasts: [], toast(m, k) { sb.toasts.push([m, k]); }, Set, String};
  return {sb, f: X.load(SRC, ['REM_TRIES', 'remRetry'], sb)};
}

test('the app drops a refused change, sends a retryable one again (at most 3 times), and says each problem once', () => {
  const {sb, f} = retryFns();
  assert.equal(f.remRetry(undefined, []).length, 0);
  const sent = [{t: 'remst', u: 'r1'}, {t: 'remput', u: 'r2'}, {t: 'txn', u: 't'}];
  let back = f.remRetry([{t: 'remst', u: 'r1', error: 'This reminder change names no reminder.', retry: false}, {t: 'remput', u: 'r2', error: 'Sheet busy.', retry: true}], sent);
  assert.deepEqual(Array.from(back, o => o.u), ['r2'], 'only the retryable change goes back');
  assert.equal(sb.toasts.length, 1); assert.match(sb.toasts[0][0], /2 reminder changes weren't saved/); assert.match(sb.toasts[0][0], /tried again/); assert.equal(sb.toasts[0][1], 'bad');
  back = f.remRetry([{t: 'remput', u: 'r2', error: 'Sheet busy.', retry: true}], back);
  assert.deepEqual(Array.from(back, o => o.u), ['r2']);
  assert.equal(sb.toasts.length, 1, 'the same problem is not shown twice');
  back = f.remRetry([{t: 'remput', u: 'r2', error: 'Sheet busy.', retry: true}], back);
  assert.equal(back.length, 0, 'given up after 3 tries');
});

test('flush puts retried changes back before taking the reply, so the phone keeps showing them', () => {
  const fl = X.fn(SRC, 'flush');
  const i = fl.indexOf('remRetry(j.remErrors, sent)'), k = fl.indexOf('takeReply(j)');
  assert.ok(i > 0 && i < k, 'remRetry before takeReply');
  assert.ok(fl.indexOf('Sync.outbox.forEach(applyLocal)') > k, 'and the outbox is applied again after the reply');
});
