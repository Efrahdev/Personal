'use strict';
/* Phase 2 (P2.13): one rule, PAID_EPS (₹1), for when a bill is paid. A few paise left never show as "Due" on the card
   without a reminder, and a reminder carries (and pre-fills) the exact rest, so paying it clears the bill. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const spend = (id, date, amount) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: 1});
const pay = (id, date, amount) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: 1});
function setup() { return ledger({cards: [CARD], names: ['remCards', 'dayDiff', 'stStatus'], sandbox: {fmtDM: d => d}}); }

test('PAID_EPS is ₹1 and is the only rule', () => {
  const src = X.read('index.html');
  assert.match(src, /const PAID_EPS = 1;/);
  for (const name of ['cardLedger', 'stStatus', 'remCards']) assert.doesNotMatch(X.fn(src, name), /0\.005|left > 0\.5/, name + ' uses PAID_EPS');
});

test('a 40 paise remainder is paid everywhere; ₹1.40 is due everywhere, with the exact amount', () => {
  const {sb, ctx} = setup();
  const bill = [spend('a', '2026-11-12', 6000.4)];
  let L = sb.cardLedger(CARD, ctx(bill.concat([pay('p', '2026-12-08', 6000)])));
  const s = L.stmts.find(x => x.sd === '2026-12-05');
  assert.equal(s.left, 0.4);
  assert.equal(L.unpaid.length, 0); assert.equal(L.dueNow, 0);
  assert.equal(sb.stStatus(s).t, 'Paid');
  assert.equal(sb.remCards(ctx(bill.concat([pay('p', '2026-12-08', 6000)]))).length, 0);
  L = sb.cardLedger(CARD, ctx(bill.concat([pay('p', '2026-12-08', 5999)])));
  assert.equal(L.unpaid.length, 1); assert.equal(L.dueNow, 1.4);
  assert.match(sb.stStatus(L.unpaid[0]).t, /^Due in/);
  const r = sb.remCards(ctx(bill.concat([pay('p', '2026-12-08', 5999)])));
  assert.equal(r.length, 1); assert.equal(r[0].amount, 1.4, 'the exact rest, not rounded');
  // Paying that exact amount clears it.
  assert.equal(sb.remCards(ctx(bill.concat([pay('p', '2026-12-08', 5999), pay('q', '2026-12-11', 1.4)]))).length, 0);
});

test('paying from a reminder pre-fills the exact amount', () => {
  const body = X.fn(X.read('index.html'), 'remPay');
  assert.match(body, /\$\('#eAmt'\)\.value = String\(r2\(\+r\.amount\)\)/);
});
