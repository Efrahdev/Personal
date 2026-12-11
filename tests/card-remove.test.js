'use strict';
/* Phase 1 (P1.7): a card is never removed while it still owes ₹1 or more either way, or has entries dated after today.
   The real card ledger runs on a fixed day (tests/lib/ledger.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const spend = (id, date, amount) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: 1});
const pay = (id, date, amount) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: 1});
function setup() {
  let n = 0;
  return ledger({cards: [CARD], names: ['cardRemoveBlock', 'cardZeroTxn'], sandbox: {newId: () => 'adj' + (++n), rs: v => '₹' + Math.round(v)}});
}

test('a card that owes, is in credit or has entries after today cannot be removed', () => {
  const {f, ctx} = setup();
  assert.equal(f.cardRemoveBlock(CARD, ctx([])), null, 'nothing on it: it can go');
  assert.equal(f.cardRemoveBlock(CARD, ctx([spend('a', '2026-11-20', 1000), pay('p', '2026-12-01', 1000)])), null, 'paid off: it can go');
  assert.equal(f.cardRemoveBlock(CARD, ctx([spend('a', '2026-11-20', 1000), pay('p', '2026-12-01', 999.5)])), null, 'less than ₹1 left: it can go');
  let b = f.cardRemoveBlock(CARD, ctx([spend('a', '2026-11-20', 1000)]));
  assert.equal(b.owed, 1000, 'owes');
  b = f.cardRemoveBlock(CARD, ctx([spend('a', '2026-11-20', 1000), pay('p', '2026-12-01', 1500)]));
  assert.equal(b.owed, -500, 'in credit');
  b = f.cardRemoveBlock(CARD, ctx([spend('a', '2026-12-20', 300), pay('p', '2026-12-01', 300), spend('z', '2027-01-02', 10), pay('q', '2026-12-01', 10)]));
  assert.deepEqual(b.later.map(t => t.id), ['a', 'z'], 'scheduled entries, earliest first');
});

test('Set to zero saves a card adjustment dated today that clears what is owed', () => {
  const {f, ctx, sb, today} = setup();
  for (const txns of [[spend('a', '2026-10-20', 4000), spend('b', '2026-11-28', 1250)], [spend('a', '2026-11-20', 1000), pay('p', '2026-12-01', 1800)]]) {
    const owed = sb.cardLedger(CARD, ctx(txns)).owed;
    const t = f.cardZeroTxn(CARD, owed, 'cardadj');
    assert.deepEqual(Object.keys(t).sort(), ['acct', 'amount', 'at', 'card', 'cat', 'date', 'id', 'member', 'note', 'refund', 'tag'].sort(), 'the shape of every card adjustment');
    assert.equal(t.tag, 'Adjustment'); assert.equal(t.cat, 'cardadj'); assert.equal(t.acct, ''); assert.equal(t.card, 'c1');
    assert.equal(t.date, today, 'dated today, so it counts now and is not itself a later entry');
    assert.equal(t.amount, Math.abs(owed)); assert.equal(t.refund, owed > 0);
    const after = txns.concat([t]);
    assert.equal(Math.round(sb.cardLedger(CARD, ctx(after)).owed), 0, 'owed after the adjustment');
    assert.equal(f.cardRemoveBlock(CARD, ctx(after)), null, 'and now it can be removed');
  }
});

test('the Remove button asks cardRemoveBlock before anything is changed', () => {
  const src = X.read('index.html');
  const h = src.slice(src.indexOf("if (a === 'cu-remove')"), src.indexOf("if (a === 'cu-remove')") + 600);
  assert.ok(h.indexOf('cardRemoveBlock(') > 0 && h.indexOf('cardRemoveBlock(') < h.indexOf('ckConfig('), 'checked before the card is removed');
  assert.match(h, /if \(blk\) \{ cuRmShow\(card, blk\); return; \}/);
  assert.match(src, /data-act="cu-zero">Set to zero</);
  assert.match(src, /data-act="cu-merge">Merge into this card</);
});
// Merging is tested in card-merge.test.js (P2.8: the kept card gets a baseline).
