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

test('Merge moves every entry to the card kept, removes the card and keeps the total owed', async () => {
  const keep = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
  // The card that goes has starting figures (₹5,000 owed on 1 Nov) and an older entry already inside them.
  const drop = {id: 'c2', name: 'HDFC old', stmtDay: 5, dueDay: 25, openBilled: 5000, openUnbilled: 0, openDate: '2026-11-01', openAt: 1};
  const txns = [spend('k1', '2026-11-20', 700), Object.assign(spend('d0', '2026-10-15', 900), {card: 'c2'}), Object.assign(spend('d1', '2026-11-25', 1200), {card: 'c2'}),
    Object.assign(spend('d2', '2026-12-20', 300), {card: 'c2'})];
  let n = 0;
  const L = ledger({cards: [keep, drop], names: ['ckConfig', 'ckMove', 'ensureCardAdjCat', 'cardMergeInto'], sandbox: {newId: () => 'adj' + (++n), rs: v => '₹' + Math.round(v),
    clone: o => JSON.parse(JSON.stringify(o)), toast() {}}});
  const {sb, ctx} = L;
  sb.state.dirty = false;
  sb.ctx = () => ctx(txns);
  sb.API = {
    putTxn: async t => { const i = txns.findIndex(x => x.id === t.id); if (i >= 0) txns[i] = Object.assign({}, t); else txns.push(Object.assign({}, t)); },
    saveConfig: async c => { sb.state.config = c; }
  };
  const before = sb.cardLedger(keep, ctx(txns)).owed + sb.cardLedger(drop, ctx(txns)).owed;
  const r = await sb.cardMergeInto(drop, 'c1');
  assert.equal(r.moved, 3);
  assert.ok(txns.every(t => t.card !== 'c2'), 'no entry left on the card that went');
  assert.deepEqual(sb.state.config.cards.map(k => k.id), ['c1']);
  assert.deepEqual(JSON.parse(JSON.stringify(sb.state.config.cardsRemoved)), [{id: 'c2', name: 'HDFC old'}], 'its name is kept for old entries');
  assert.equal(Math.round(sb.cardLedger(keep, ctx(txns)).owed), Math.round(before), 'the total owed did not change');
  const adj = txns.filter(t => t.tag === 'Adjustment');
  assert.equal(adj.length, 1, 'one card adjustment carries the starting figures across');
  assert.equal(adj[0].card, 'c1');
});
