'use strict';
/* Phase 2 (P2.8): merging a card into another sets a baseline on the kept card first (what both owed on one day), then
   moves every entry with its Created at kept, then removes the card. What you owe in all never changes, and no entry
   is lost. With an older script (no baselines yet) it falls back to one card adjustment, as in Phase 1. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const ms = s => Date.parse(s + '+05:30');
const keep = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const spend = (id, date, amount, card) => ({id, date, amount, cat: 'groc', card: card || 'c1', acct: '', tag: '', at: ms('2026-11-01T09:00:00')});
const pay = (id, date, amount, card) => ({id, date, amount, cat: 'cardpay', card: card || 'c1', acct: 'b1', tag: '', at: ms('2026-11-01T09:00:00')});
const NAMES = ['INR', 'rs', 'MON', 'fmtDay', 'fmtDM', 'ckConfig', 'ckMove', 'ensureCardAdjCat', 'cbDefaultDate', 'cbBilled', 'cardMergePlan', 'cardMergeInto'];

function world(cards, txns, opt = {}) {
  let n = 0;
  const l = ledger({cards, bases: opt.bases || [], cardfix: opt.cardfix || {}, names: NAMES, sandbox: {Intl, newId: () => 'n' + (++n), clone: o => JSON.parse(JSON.stringify(o)), toast() {}}});
  const {sb, ctx} = l;
  sb.state.dirty = false; sb.state.basesOk = opt.basesOk !== false;
  sb.ctx = () => ctx(txns);
  const log = [];
  sb.API = {
    putTxn: async t => { log.push('txn'); const i = txns.findIndex(x => x.id === t.id); if (i >= 0) txns[i] = Object.assign({}, t); else txns.push(Object.assign({}, t)); },
    putBase: async b => { log.push('base'); sb.state.bases.push(Object.assign({}, b)); },
    saveConfig: async c => { log.push('config'); sb.state.config = c; }
  };
  const owed = k => sb.cardLedger(k, ctx(txns)).owed;
  return {sb, txns, owed, log};
}

test('the kept card gets a baseline of both cards\' owed on its last Stmt Date; owed in all stays the same', async () => {
  const drop = {id: 'c2', name: 'HDFC old', stmtDay: 5, dueDay: 25};
  const txns = [spend('k1', '2026-11-20', 700), spend('k2', '2026-12-08', 100), spend('d1', '2026-11-25', 1200, 'c2'), pay('d2', '2026-11-30', 200, 'c2'),
    spend('d3', '2026-12-09', 50, 'c2'), spend('d4', '2026-12-20', 300, 'c2')];
  const w = world([keep, drop], txns), before = w.owed(keep) + w.owed(drop);
  const ids = txns.map(t => t.id).sort(), ats = Object.fromEntries(txns.map(t => [t.id, t.at]));
  const P = w.sb.cardMergePlan(drop, keep, w.sb.ctx());
  assert.equal(P.date, '2026-12-05', 'the kept card\'s last Stmt Date');
  assert.equal(P.a, 700); assert.equal(P.b, 1000); assert.equal(P.owed, 1700); assert.equal(P.billed, '', 'on a Stmt Date all of it is that bill');
  const r = await w.sb.cardMergeInto(drop, 'c1');
  assert.deepEqual(w.log.slice(0, 1), ['base'], 'the baseline is saved before anything moves');
  assert.equal(r.moved, 4); assert.equal(Math.abs(r.adj) < 1, true, 'no adjustment needed');
  const b = w.sb.state.bases[0];
  assert.equal(b.card, 'c1'); assert.equal(b.date, '2026-12-05'); assert.equal(b.owed, 1700);
  assert.match(b.note, /Merged HDFC old into this card: ₹700 \+ ₹1,000 owed on 5 Dec/);
  assert.equal(w.owed(keep), before, 'owed after = owed before (scheduled 300 still waits for its day)');
  assert.deepEqual(w.txns.map(t => t.id).sort(), ids, 'no entry lost');
  assert.ok(w.txns.every(t => t.card === 'c1' && t.at === ats[t.id]), 'all on the kept card, Created at kept');
  assert.deepEqual(w.sb.state.config.cards.map(k => k.id), ['c1']);
  assert.deepEqual(JSON.parse(JSON.stringify(w.sb.state.config.cardsRemoved)), [{id: 'c2', name: 'HDFC old'}]);
  assert.equal(w.txns.filter(t => t.tag === 'Adjustment').length, 0);
});

test('starting figures and baselines on either card set the day; nothing they held is lost', async () => {
  // The card that goes has starting figures (₹5,000 owed as of 7 Dec) and an older entry already inside them.
  const drop = {id: 'c2', name: 'HDFC old', stmtDay: 5, dueDay: 25, openBilled: 5000, openUnbilled: 0, openDate: '2026-12-07', openAt: ms('2026-12-07T10:00:00')};
  const txns = [spend('k1', '2026-11-20', 700), spend('d0', '2026-10-15', 900, 'c2'), spend('d1', '2026-12-08', 1200, 'c2'), spend('d2', '2026-12-20', 300, 'c2')];
  const bases = [{id: 'B', card: 'c1', date: '2026-11-25', owed: 400, billed: '', at: ms('2026-12-01T10:00:00')}];
  const w = world([keep, drop], txns, {bases}), before = w.owed(keep) + w.owed(drop);
  assert.equal(before, 400 + 5000 + 1200);
  const P = w.sb.cardMergePlan(drop, keep, w.sb.ctx());
  assert.equal(P.date, '2026-12-07', 'the latest of 5 Dec, the 25 Nov baseline and the 7 Dec starting figures');
  assert.equal(P.owed, 400 + 5000);
  const r = await w.sb.cardMergeInto(drop, 'c1');
  assert.equal(w.owed(keep), before);
  assert.equal(Math.abs(r.adj) < 1, true);
  assert.equal(w.sb.cardBase('c1').date, '2026-12-07', 'the new baseline is the one in use');
  assert.equal(w.txns.length, 4);
});

test('a typed figure after that day on the card that goes (another Stmt Date): one adjustment keeps the total', async () => {
  const drop = {id: 'c2', name: 'Axis', stmtDay: 10, dueDay: 30};
  const txns = [spend('k1', '2026-11-20', 700), spend('d1', '2026-11-20', 600, 'c2'), spend('d2', '2026-12-09', 100, 'c2')];
  const cardfix = {c2: {fix: {'2026-12-10': 900}}}; // the bill of 10 Dec worked out 700, typed as 900
  const w = world([keep, drop], txns, {cardfix}), before = w.owed(keep) + w.owed(drop);
  assert.equal(before, 700 + 900);
  const r = await w.sb.cardMergeInto(drop, 'c1');
  assert.equal(r.adj, 200, 'a typed figure stays with its own card, so the difference is carried over');
  assert.equal(Math.round(w.owed(keep)), Math.round(before));
  assert.equal(w.txns.length, 4, 'three entries and one adjustment');
});

test('with an older script (no baselines yet) it moves the entries and keeps the total with one adjustment', async () => {
  const drop = {id: 'c2', name: 'HDFC old', stmtDay: 5, dueDay: 25, openBilled: 5000, openUnbilled: 0, openDate: '2026-11-01', openAt: 1};
  const txns = [spend('k1', '2026-11-20', 700), spend('d0', '2026-10-15', 900, 'c2'), spend('d1', '2026-11-25', 1200, 'c2'), spend('d2', '2026-12-20', 300, 'c2')];
  const w = world([keep, drop], txns, {basesOk: false}), before = w.owed(keep) + w.owed(drop);
  const r = await w.sb.cardMergeInto(drop, 'c1');
  assert.equal(r.base, null); assert.equal(w.sb.state.bases.length, 0);
  assert.equal(Math.round(w.owed(keep)), Math.round(before));
  const adj = w.txns.filter(t => t.tag === 'Adjustment');
  assert.equal(adj.length, 1); assert.equal(adj[0].card, 'c1');
});
