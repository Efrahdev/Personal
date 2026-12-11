'use strict';
/* Phase 1 (P1.8): paying part of a card bill from its reminder must leave the rest reminded. The reminder is never
   marked done for a card bill: it goes by itself when the ledger shows that bill cleared. Other reminders: unchanged. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const spend = (id, date, amount) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: 1});
const pay = (id, date, amount) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: 1});

/* remAfterSave with the reminder sheet's boxes off ("Remind me" unticked) and remSet recorded. */
function afterSave(paying, t) {
  const sets = [];
  const sb = {isEntry: () => false, remState: () => ({items: []}), $: () => ({checked: false, value: ''}), remPutItems() {}, remSoon() {},
    remSet: (k, v) => sets.push([k, v]), Date, remPaying: paying};
  X.load(X.read('index.html'), ['remAfterSave'], sb).remAfterSave(t, {cm: {}});
  return {sets, sb};
}

test('paying from a card bill reminder saves only which entry paid it, never done', () => {
  const {sets, sb} = afterSave('card:c1:2026-12-05@2026-12-25', pay('p1', '2026-12-11', 4000));
  assert.equal(sets.length, 1);
  assert.equal(sets[0][0], 'card:c1:2026-12-05@2026-12-25');
  assert.deepEqual(JSON.parse(JSON.stringify(sets[0][1])), {paid: 'p1'});
  assert.equal(sb.remPaying, null);
});

test('other reminders are still marked done when paid', () => {
  for (const key of ['e:t77@2026-12-20', 'v:row9@2026-12-14']) {
    const {sets} = afterSave(key, {id: 'p2', date: '2026-12-11', amount: 500, cat: 'groc', acct: 'cash'});
    assert.equal(sets.length, 1);
    assert.ok(sets[0][1].done > 0, key + ' is done');
    assert.equal(sets[0][1].paid, 'p2');
  }
});

test('the ledger keeps the rest reminded after a part payment, and drops the reminder once it is cleared', () => {
  const {sb, ctx} = ledger({cards: [CARD], names: ['remCards']});
  const bill = [spend('a', '2026-11-12', 6000), spend('b', '2026-11-30', 4000)]; // the bill with Stmt Date 5 Dec: ₹10,000, due 25 Dec
  let r = sb.remCards(ctx(bill));
  assert.deepEqual(JSON.parse(JSON.stringify(r.map(x => [x.id, x.due, x.amount]))), [['card:c1:2026-12-05', '2026-12-25', 10000]]);
  r = sb.remCards(ctx(bill.concat([pay('p1', '2026-12-11', 4000)])));
  assert.deepEqual(JSON.parse(JSON.stringify(r.map(x => [x.id, x.due, x.amount]))), [['card:c1:2026-12-05', '2026-12-25', 6000]], 'same reminder, the rest to pay');
  r = sb.remCards(ctx(bill.concat([pay('p1', '2026-12-11', 4000), pay('p2', '2026-12-12', 6000)])));
  assert.deepEqual(r.length, 0, 'cleared: the reminder goes by itself');
});

test('a reminder marked only as paid stays on the list until the bill is cleared', () => {
  // remActive is the filter every reminder list, badge and alert uses.
  const st = {'card:c1:2026-12-05@2026-12-25': {paid: 'p1'}};
  const sb = {remSt: k => st[k] || {}, remKey: r => r.id + '@' + r.due, remDueMs: due => Date.parse(due + 'T23:59:59+05:30'), REM_KEEP: 45 * 864e5, Object};
  const f = X.load(X.read('index.html'), ['remActive'], sb);
  const list = [{id: 'card:c1:2026-12-05', due: '2026-12-25', amount: 6000}];
  assert.equal(f.remActive(list, Date.parse('2026-12-11T12:00:00+05:30')).length, 1);
  st['card:c1:2026-12-05@2026-12-25'] = {done: 1, paid: 'p1'};
  assert.equal(f.remActive(list, Date.parse('2026-12-11T12:00:00+05:30')).length, 0, '(what the old code did: done hides the rest)');
});
