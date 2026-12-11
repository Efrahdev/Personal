'use strict';
/* Phase 2 (P2.6): the card sheet's change, worked out by cuPlan. Set to / Add / Take off / Cancel out, today, on a
   bill or on any day; which bill it lands on; before the baseline (R2) or after today (R5). Every case checks that
   the preview's "owed after" is what the card shows once the adjustment is saved. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const ms = s => Date.parse(s + '+05:30');
const SET = ms('2026-12-01T10:00:00'), NOW = ms('2026-12-11T12:00:00');
const spend = (id, date, amount, note) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: ms('2026-11-01T09:00:00'), note: note || ''});
const pay = (id, date, amount) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: ms('2026-11-01T09:00:00')});
const NAMES = ['INR', 'rs', 'MON', 'fmtDay', 'fmtDate', 'fmtDM', 'parseSigned', 'normAmount', 'parseAmount', 'newId', 'byDateDesc',
  'cuAdjDate', 'cuCancelable', 'cuEntryLabel', 'cuPlan', 'cuWhenText', 'cuPlanText'];
const mk = (opt = {}) => ledger(Object.assign({cards: [CARD], names: NAMES, sandbox: {Intl}}, opt));
const TX = [spend('a', '2026-11-03', 1000), spend('b', '2026-11-20', 2000, 'Swiggy'), pay('p', '2026-11-25', 1000), spend('c', '2026-12-08', 500)];
// The card once the planned adjustment is saved, worked out from scratch.
const after = (opt, txns, p) => { const l = mk(opt); return l.sb.cardLedger(CARD, l.ctx(txns.concat(p.t ? [p.t] : []))).owed; };
const plan = (opt, txns, sel) => { const l = mk(opt); return l.sb.cuPlan(CARD, l.ctx(txns), Object.assign({now: NOW}, sel)); };

test('Set owed now: dated today, lands on the next bill, note says what it was', () => {
  const p = plan({}, TX, {key: 'owed', mode: 'set', amt: '2,000'});
  assert.equal(p.owedNow, 2500); assert.equal(p.date, '2026-12-11'); assert.equal(p.lands, '2027-01-05'); assert.equal(p.from, '');
  assert.equal(p.t.amount, 500); assert.equal(p.t.refund, true); assert.equal(p.t.acct, '', 'never a bank');
  assert.equal(p.t.note, 'Set owed to ₹2,000, was ₹2,500');
  assert.equal(p.owedAfter, 2000); assert.equal(after({}, TX, p), 2000);
});

test('Add and Take off on any day you pick; a day after today counts from that day', () => {
  const p = plan({}, TX, {key: 'date', mode: 'add', amt: '300', date: '2026-11-10', note: 'EMI 3 of 6'});
  assert.equal(p.lands, '2026-12-05'); assert.equal(p.t.note, 'Added ₹300 · EMI 3 of 6');
  assert.equal(p.owedAfter, 2800); assert.equal(after({}, TX, p), 2800);
  const f = plan({}, TX, {key: 'date', mode: 'sub', amt: '400', date: '2026-12-20'});
  assert.equal(f.from, '2026-12-20'); assert.equal(f.lands, '2027-01-05');
  assert.equal(f.owedAfter, 2500, 'not counted until its day (R5)'); assert.equal(after({}, TX, f), 2500);
  const l = mk(); assert.match(l.sb.cuWhenText(f), /counts from 20 Dec, not before/);
  assert.match(l.sb.cuPlanText(f, {key: 'date', mode: 'sub'}), /Owed now stays ₹2,500; from 20 Dec it changes by − ₹400\./);
});

test('Set what you owed on a day: the difference from what the app worked out for that day', () => {
  const p = plan({}, TX, {key: 'date', mode: 'set', amt: '2500', date: '2026-11-20'});
  assert.equal(p.base, 3000, '1,000 + 2,000 by 20 Nov');
  assert.equal(p.t.amount, 500); assert.equal(p.t.refund, true);
  assert.equal(p.t.note, 'Set owed on 20 Nov to ₹2,500, was ₹3,000');
  assert.equal(p.owedAfter, 2000); assert.equal(after({}, TX, p), 2000);
});

test('Cancel out an entry: the opposite amount on its own day; the entry stays', () => {
  const l = mk(), L = l.sb.cardLedger(CARD, l.ctx(TX));
  assert.deepEqual(Array.from(l.sb.cuCancelable(L, l.ctx(TX)), x => x.t.id), ['c', 'p', 'b', 'a'], 'newest first, payments too');
  const p = plan({}, TX, {mode: 'cancel', cancel: 'b'});
  assert.equal(p.date, '2026-11-20'); assert.equal(p.t.amount, 2000); assert.equal(p.t.refund, true);
  assert.equal(p.t.note, 'Cancels: 20 Nov · Swiggy · ₹2,000');
  assert.equal(p.owedAfter, 500); assert.equal(after({}, TX, p), 500);
  const q = plan({}, TX, {mode: 'cancel', cancel: 'p'});
  assert.equal(q.t.refund, false, 'cancelling a payment adds it back'); assert.equal(q.t.note, 'Cancels: 25 Nov · Card payment · payment ₹1,000');
  assert.equal(q.owedAfter, 3500); assert.equal(after({}, TX, q), 3500);
  assert.ok(plan({}, TX, {mode: 'cancel', cancel: 'nope'}).empty);
});

test('On a day before the baseline it counts (R2) and lands on the baseline\'s bill; Set to there is refused', () => {
  const bases = [{id: 'B', card: 'c1', date: '2026-11-25', owed: 1800, billed: '', at: SET}];
  const p = plan({bases}, TX, {key: 'date', mode: 'sub', amt: '200', date: '2026-11-03'});
  assert.equal(p.retro, true); assert.equal(p.lands, '2026-11-05', 'the bill the baseline sits on');
  assert.equal(p.owedNow, 2300); assert.equal(p.owedAfter, 2100); assert.equal(after({bases}, TX, p), 2100);
  const l = mk({bases}); assert.match(l.sb.cuWhenText(p), /on or before the baseline \(25 Nov\)\. It still counts/);
  assert.match(plan({bases}, TX, {key: 'date', mode: 'set', amt: '100', date: '2026-11-03'}).err, /before the baseline/);
  const e = plan({bases}, TX, {key: 'date', mode: 'set', amt: '1500', date: '2026-11-25'});
  assert.equal(e.base, 1800, 'on the baseline day itself: the baseline'); assert.equal(e.owedAfter, 2000); assert.equal(after({bases}, TX, e), 2000);
});

test('A bill: Set to replaces a typed figure; the open bill is dated today, a later one its first day', () => {
  const cardfix = {c1: {fix: {'2026-12-05': 3500}}};
  const p = plan({cardfix}, TX, {key: '2026-12-05', mode: 'set', amt: '2800'});
  assert.equal(p.base, 3500); assert.equal(p.fold, true); assert.equal(p.date, '2026-12-05');
  assert.equal(p.owedNow, 4000, 'with the typed 3,500');
  assert.equal(p.t.amount, 800, 'from the worked-out 2,000 to 2,800'); assert.equal(p.owedAfter, 3300);
  assert.equal(after({}, TX, p), 3300, 'with the typed figure gone, as the save also clears it');
  const n = plan({}, TX, {key: '2027-01-05', mode: 'add', amt: '100'});
  assert.equal(n.date, '2026-12-11'); assert.equal(n.owedAfter, 2600);
  const later = plan({}, TX, {key: '2027-02-05', mode: 'add', amt: '100'});
  assert.equal(later.date, '2027-01-06'); assert.equal(later.from, '2027-01-06'); assert.equal(later.owedAfter, 2500);
});

test('Nothing typed, a bad amount, or no change', () => {
  assert.ok(plan({}, TX, {key: 'owed', mode: 'add', amt: ''}).empty);
  assert.match(plan({}, TX, {key: 'owed', mode: 'add', amt: '-5'}).err, /Type an amount/);
  assert.match(plan({}, TX, {key: 'owed', mode: 'set', amt: '2500'}).err, /No change/);
  assert.match(plan({}, TX, {key: 'date', mode: 'add', amt: '5', date: ''}).err, /Pick the day/);
});
