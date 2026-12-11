'use strict';
/* Phase 2 (P2.7): typed bill figures (the CardFix tab). With a baseline, every figure after it is a bill in the card's
   range, even with no entries on it (the review's scratch case "fix with no txns: owed 0"). Without one nothing
   changes, and Card check lists the figure as not used. "Turn into an adjustment" keeps what you owe. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const ms = s => Date.parse(s + '+05:30');
const spend = (id, date, amount) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: ms('2026-11-01T09:00:00')});
const base = (date, owed) => ({id: 'B', card: 'c1', date, owed, billed: '', at: ms('2026-12-01T10:00:00')});
const NAMES = ['INR', 'rs', 'MON', 'fmtDay', 'fmtDate', 'fmtDM', 'newId', 'cardFixUnused', 'fixAdjTxn'];
const run = (opt, txns, card) => { const l = ledger(Object.assign({cards: [card || CARD], names: NAMES, sandbox: {Intl}}, opt)); return {L: l.sb.cardLedger(card || CARD, l.ctx(txns)), sb: l.sb}; };

test('scratch 1.3: a typed figure with no entries on its bill counts once the card has a baseline', () => {
  const cardfix = {c1: {fix: {'2026-11-05': 1000}}};
  const no = run({cardfix}, []);
  assert.equal(no.L.owed, 0, 'no baseline: unchanged from today (R7)');
  assert.deepEqual(Array.from(no.sb.cardFixUnused(no.L)), ['2026-11-05'], 'and listed as not used');
  const yes = run({cardfix, bases: [base('2026-10-05', 0)]}, []);
  assert.equal(yes.L.owed, 1000);
  const st = yes.L.stmts.find(s => s.sd === '2026-11-05');
  assert.ok(st && st.own && st.billed === 1000 && st.calc === 0);
  assert.deepEqual(Array.from(yes.sb.cardFixUnused(yes.L)), []);
});

test('figures on or before the baseline are inside it and not listed; a figure off the Stmt Date is listed', () => {
  const cardfix = {c1: {fix: {'2026-10-05': 777, '2026-11-05': 300, '2026-11-20': 50}}};
  const r = run({cardfix, bases: [base('2026-10-05', 1000)]}, [spend('a', '2026-11-01', 200)]);
  assert.equal(r.L.owed, 1000 + 300, 'the 5 Nov bill is the typed 300 (worked out 200); 5 Oct is inside');
  assert.deepEqual(Array.from(r.sb.cardFixUnused(r.L)), ['2026-11-20'], 'not a Stmt Date of this card');
});

test('a card with no baseline keeps today\'s figures exactly', () => {
  const cardfix = {c1: {fix: {'2026-11-05': 900}}};
  const txns = [spend('a', '2026-11-01', 200), spend('b', '2026-12-01', 400)];
  const r = run({cardfix}, txns);
  assert.equal(r.L.owed, 900 + 400);
  assert.deepEqual(Array.from(r.sb.cardFixUnused(r.L)), []);
});

test('Turn into an adjustment: the difference on the bill\'s Stmt Date, and what you owe stays the same', () => {
  const txns = [spend('a', '2026-11-01', 200), spend('b', '2026-12-01', 400)];
  for (const fx of [900, 150]) {
    const cardfix = {c1: {fix: {'2026-11-05': fx}}}, bases = [base('2026-10-05', 500)];
    const before = run({cardfix, bases}, txns), s = before.L.stmts.find(x => x.sd === '2026-11-05');
    const t = before.sb.fixAdjTxn(before.L, s, 'cardadj', ms('2026-12-11T12:00:00'));
    assert.equal(t.date, '2026-11-05'); assert.equal(t.amount, Math.abs(fx - 200)); assert.equal(t.refund, fx < 200); assert.equal(t.acct, '');
    const after = run({bases}, txns.concat([t]));
    assert.equal(after.L.owed, before.L.owed, 'owed ' + before.L.owed);
    assert.equal(after.L.stmts.find(x => x.sd === '2026-11-05').billed, fx);
  }
  const r = run({cardfix: {c1: {fix: {'2026-11-05': 200}}}}, txns);
  assert.equal(r.sb.fixAdjTxn(r.L, r.L.stmts.find(x => x.sd === '2026-11-05'), 'cardadj'), null, 'nothing to save when it equals the worked-out bill');
});
