'use strict';
/* Phase 2 (P2.2): one rule for entries dated after today (scheduled, R5). On a card they are shown but count in no bill,
   payment or "owed" until their day, and what you owe now is always what you owe as of today (R6). */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const spend = (id, date, amount, at) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: at || 1});
const pay = (id, date, amount) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: 1});
const plain = o => JSON.parse(JSON.stringify(o));
const on = (today, names) => ledger({today, cards: [CARD], names: (names || []).concat(['remCards', 'dayDiff', 'stStatus', 'schedText', 'cuAdjDate', 'isSched']), sandbox: {fmtDM: d => d, rs: v => '₹' + v}});

test('the review\'s 1.2 cases: a future payment or purchase no longer splits owed from owed as of today', () => {
  const {sb, ctx} = on('2026-12-09');
  let L = sb.cardLedger(CARD, ctx([spend('a', '2026-12-01', 1000), pay('b', '2026-12-15', 1000)]));
  assert.equal(L.owed, 1000, 'the payment on 15 Dec has not happened yet');
  assert.equal(L.owed, sb.cardOwedAsOf(L, '2026-12-09'));
  assert.deepEqual(plain(L.sched.map(x => [x.t.id, x.pay])), [['b', true]]);
  assert.equal(L.schedPay, 1000);
  L = sb.cardLedger(CARD, ctx([spend('a', '2026-12-20', 1000)]));
  assert.equal(L.owed, 0, 'the purchase on 20 Dec has not happened yet');
  assert.equal(L.owed, sb.cardOwedAsOf(L, '2026-12-09'));
  assert.equal(L.schedSpend, 1000);
  assert.equal(L.nextSt.items.length, 0, 'not on any bill yet');
});

test('a scheduled entry counts from its own day, once', () => {
  const txns = [spend('a', '2026-12-01', 1000), pay('b', '2026-12-15', 400), spend('c', '2026-12-20', 250)];
  const owed = today => on(today).sb.cardLedger(CARD, on(today).ctx(txns)).owed;
  assert.equal(owed('2026-12-14'), 1000);
  assert.equal(owed('2026-12-15'), 600);
  assert.equal(owed('2026-12-20'), 850);
  assert.equal(owed('2027-02-01'), 850);
});

test('a scheduled payment that covers a bill by its Pay By keeps the reminder quiet; a later one does not', () => {
  const bill = [spend('a', '2026-11-20', 3000)]; // bill of 5 Dec, Pay By 25 Dec
  let {sb, ctx} = on('2026-12-11');
  let L = sb.cardLedger(CARD, ctx(bill.concat([pay('p', '2026-12-24', 3000)])));
  assert.equal(L.unpaid.length, 1, 'still unpaid today');
  assert.equal(L.unpaid[0].schedBy, '2026-12-24');
  assert.equal(sb.stStatus(L.unpaid[0]).t, 'Payment scheduled 2026-12-24');
  assert.equal(sb.remCards(ctx(bill.concat([pay('p', '2026-12-24', 3000)]))).length, 0);
  // Too small, or after the Pay By: the reminder stays, with what is left today.
  for (const p of [pay('p', '2026-12-24', 2000), pay('p', '2026-12-28', 3000)]) {
    L = sb.cardLedger(CARD, ctx(bill.concat([p])));
    assert.equal(L.unpaid[0].schedBy, '');
    const r = sb.remCards(ctx(bill.concat([p])));
    assert.equal(r.length, 1); assert.equal(r[0].amount, 3000);
  }
  assert.match(sb.schedText(sb.cardLedger(CARD, ctx(bill.concat([pay('p', '2026-12-24', 2000), spend('s', '2026-12-30', 500)])))), /^Scheduled: \+ ₹500 spends, − ₹2000 payments, from 2026-12-24/);
});

test('"owed now" and bill changes are dated so they count now and stay on their bill', () => {
  const {sb, ctx} = on('2026-12-11');
  const L = sb.cardLedger(CARD, ctx([]));
  assert.equal(sb.cuAdjDate({key: 'owed', sd: '2027-01-05'}, L), '2026-12-11', 'owed now: today, which lands on the next bill');
  assert.equal(sb.cuAdjDate({key: '2027-01-05', sd: '2027-01-05'}, L), '2026-12-11', 'the open bill: today');
  assert.equal(sb.cuAdjDate({key: '2027-02-05', sd: '2027-02-05'}, L), '2027-01-06', 'the bill after: its first day');
  assert.equal(sb.cuAdjDate({key: '2026-11-05', sd: '2026-11-05'}, L), '2026-11-05', 'a closed bill: its Stmt Date');
  assert.equal(sb.stmtFor('2026-12-11', 5), '2027-01-05');
});
