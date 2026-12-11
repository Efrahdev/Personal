'use strict';
/* Phase 2 (P2.4): the card baseline inside the real card ledger, rules R1–R7 (see cardLedger in index.html).
   The review's scratch cases (1.1, 1.3) as assertions, the plan's baseline scenario, and random entry lists. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const ms = s => Date.parse(s + '+05:30');
const SET = ms('2026-12-11T10:00:00'); // when the baseline was typed
const spend = (id, date, amount, at) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: at || ms('2026-12-01T09:00:00')});
const refund = (id, date, amount, at) => Object.assign(spend(id, date, amount, at), {refund: true});
const pay = (id, date, amount, at) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: at || ms('2026-12-01T09:00:00')});
const adj = (id, date, amount, at, off) => ({id, date, amount, cat: 'cardadj', card: 'c1', acct: '', tag: 'Adjustment', at, refund: !!off, note: 'adj'});
const base = (date, owed, extra) => Object.assign({id: 'B' + date, card: 'c1', date, owed, billed: '', at: SET}, extra || {});
const L = (opt, txns) => { const l = ledger(Object.assign({cards: [CARD]}, opt)); return {L: l.sb.cardLedger(opt.card || CARD, l.ctx(txns)), sb: l.sb, l}; };
const ids = list => Array.from(list, t => (t.t || t).id).sort();

test('scratch 1.1: a ₹0 starting figure counts every older entry; a ₹0 baseline leaves them out', () => {
  const older = [spend('a', '2026-10-01', 700)];
  assert.equal(L({card: Object.assign({}, CARD, {openBilled: 0, openUnbilled: 0, openDate: '2026-11-01'})}, older).L.owed, 700, 'today\'s rule (R7), unchanged');
  const r = L({bases: [base('2026-11-01', 0)]}, older);
  assert.equal(r.L.owed, 0);
  assert.deepEqual(ids(r.L.inside), ['a']);
});

test('the plan\'s scenario: owed 3,800 now, 700 once the scheduled entries have happened', () => {
  const txns = [
    spend('o1', '2026-10-20', 5000), pay('o2', '2026-11-01', 3000), adj('o3', '2026-11-02', 100, SET - 86400000), // inside the baseline
    adj('a1', '2026-11-03', 500, SET + 3600000, true), // made after the baseline, dated before it: takes 500 off the baseline's bill (R2)
    spend('s1', '2026-11-10', 2500), pay('p1', '2026-11-20', 41250), spend('s2', '2026-12-08', 1800),
    spend('f1', '2026-12-20', 1200), pay('f2', '2026-12-22', 4300) // scheduled (R5)
  ];
  const {L: l, sb} = L({bases: [base('2026-11-05', 41250)]}, txns);
  assert.equal(l.owed, 3800, '41,250 − 500 + 2,500 − 41,250 + 1,800');
  assert.equal(l.owed, sb.cardOwedAsOf(l, '2026-12-11'), 'R6');
  assert.deepEqual(ids(l.inside), ['o1', 'o2', 'o3']);
  assert.deepEqual(ids(l.sched), ['f1', 'f2']);
  const bill = sd => l.stmts.find(s => s.sd === sd);
  assert.equal(l.stmts[0].sd, '2026-11-05', 'the bills start at the baseline\'s own bill');
  assert.equal(bill('2026-11-05').billed, 40750); assert.equal(bill('2026-11-05').left, 0); assert.ok(bill('2026-11-05').base);
  assert.equal(bill('2026-12-05').billed, 2500); assert.equal(bill('2026-12-05').left, 2000);
  assert.equal(l.dueNow, 2000); assert.equal(l.nextSt.sd, '2027-01-05'); assert.equal(l.nextSt.left, 1800);
  // Today's engine on the same entries is far off; the baseline gives what the bank says.
  const noBase = L({}, txns).L;
  assert.notEqual(noBase.owed, 3800);
  assert.equal(L({today: '2027-01-01', bases: [base('2026-11-05', 41250)]}, txns).L.owed, 700, 'after the scheduled dates');
});

test('Q1: an entry dated on the baseline day is inside it; the next day counts', () => {
  const {L: l} = L({bases: [base('2026-11-05', 1000)]}, [spend('on', '2026-11-05', 300), spend('next', '2026-11-06', 200), pay('pon', '2026-11-05', 1000)]);
  assert.deepEqual(ids(l.inside), ['on', 'pon']);
  assert.equal(l.owed, 1200);
  assert.equal(l.stmts.find(s => s.sd === '2026-12-05').billed, 200);
});

test('R3: a baseline between Stmt Dates puts "of which billed" on the bill before and the rest on the next', () => {
  const {L: l} = L({bases: [base('2026-11-20', 10000, {billed: 6000})]}, [spend('in', '2026-11-15', 999), spend('after', '2026-11-25', 400)]);
  assert.equal(l.stmts[0].sd, '2026-11-05');
  assert.equal(l.stmts[0].billed, 6000);
  assert.equal(l.stmts.find(s => s.sd === '2026-12-05').billed, 4400);
  assert.equal(l.owed, 10400);
  // With no billed figure the whole amount is billed.
  assert.equal(L({bases: [base('2026-11-20', 10000)]}, []).L.stmts[0].billed, 10000);
});

test('R2 lands an adjustment on the baseline\'s own bill; an adjustment made before it is inside', () => {
  const b = base('2026-11-20', 10000, {billed: 6000});
  let l = L({bases: [b]}, [adj('x', '2026-10-01', 300, SET + 1000), adj('y', '2026-11-12', 50, SET + 1000), adj('z', '2026-11-12', 70, SET - 1000)]).L;
  assert.equal(l.stmts.find(s => s.sd === '2026-11-05').billed, 6300, 'dated before the bill before: on that bill');
  assert.equal(l.stmts.find(s => s.sd === '2026-12-05').billed, 4050, 'dated between: on the next');
  assert.deepEqual(ids(l.inside), ['z']);
  assert.equal(l.owed, 10350);
  // A later-dated adjustment (after the baseline) counts by its own date (R4); a future one is scheduled (R5, Q3).
  l = L({bases: [b]}, [adj('later', '2026-12-01', 25, SET + 1000), adj('fut', '2026-12-20', 40, SET + 1000)]).L;
  assert.equal(l.owed, 10025); assert.deepEqual(ids(l.sched), ['fut']);
});

test('R1 for typed bill figures: on or before the baseline they are inside it; later ones apply', () => {
  const cardfix = {c1: {card: 'c1', fix: {'2026-10-05': 99999, '2026-11-05': 5, '2026-12-05': 2600}}};
  const {L: l} = L({cardfix, bases: [base('2026-11-05', 41250)]}, [spend('s', '2026-11-10', 2500)]);
  const bill = sd => l.stmts.find(s => s.sd === sd);
  assert.equal(bill('2026-11-05').own, false); assert.equal(bill('2026-11-05').billed, 41250);
  assert.equal(bill('2026-12-05').own, true); assert.equal(bill('2026-12-05').billed, 2600);
  assert.equal(l.owed, 43850);
});

test('R6 for history, R7 when removed: before the baseline the old figures; removing it gives today\'s numbers exactly', () => {
  const txns = [spend('a', '2026-09-10', 4000), pay('b', '2026-10-15', 1000), spend('c', '2026-11-10', 2500), pay('d', '2026-12-01', 500)];
  const card = Object.assign({}, CARD, {openBilled: 3000, openUnbilled: 0, openDate: '2026-10-01', openAt: 1});
  const old = L({card}, txns);
  const withB = L({card, bases: [base('2026-11-05', 9000)]}, txns);
  for (const d of ['2026-09-30', '2026-10-01', '2026-10-20', '2026-11-04']) assert.equal(withB.sb.cardOwedAsOf(withB.L, d), old.sb.cardOwedAsOf(old.L, d), d);
  assert.equal(withB.sb.cardOwedAsOf(withB.L, '2026-11-05'), 9000);
  const removed = L({card, bases: [base('2026-11-05', 9000, {removed: true})]}, txns).L;
  assert.deepEqual(JSON.parse(JSON.stringify({o: removed.owed, s: removed.stmts.map(s => [s.sd, s.billed, s.left]), b: removed.before.map(t => t.id)})),
    JSON.parse(JSON.stringify({o: old.L.owed, s: old.L.stmts.map(s => [s.sd, s.billed, s.left]), b: old.L.before.map(t => t.id)})));
  assert.equal(removed.base, null);
  // The starting figures are not used while a baseline exists.
  assert.equal(withB.L.before.length, 0);
});

test('a baseline dated after today counts only from its own day', () => {
  const txns = [spend('a', '2026-12-01', 700)];
  assert.equal(L({bases: [base('2026-12-20', 5000)]}, txns).L.owed, 700);
  assert.equal(L({today: '2026-12-20', bases: [base('2026-12-20', 5000)]}, txns).L.owed, 5000);
});

test('random entry lists: owed is always what is owed as of today, and agrees with the bills', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const day = n => { const d = new Date(Date.UTC(2026, 6, 1) + n * 864e5); return d.toISOString().slice(0, 10); };
  for (let k = 0; k < 150; k++) {
    const txns = [];
    for (let i = 0, n = 2 + Math.floor(rnd() * 25); i < n; i++) {
      const date = day(Math.floor(rnd() * 200)), amount = Math.round(rnd() * 500000) / 100, at = ms('2026-07-01T00:00:00') + Math.floor(rnd() * 200) * 864e5, r = rnd();
      txns.push(r < 0.5 ? spend('t' + i, date, amount, at) : r < 0.6 ? refund('t' + i, date, amount, at) : r < 0.85 ? pay('t' + i, date, amount, at) : adj('t' + i, date, amount, at, rnd() < 0.5));
    }
    const bases = rnd() < 0.7 ? [base(day(Math.floor(rnd() * 170)), Math.round(rnd() * 3000000) / 100, rnd() < 0.5 ? {billed: Math.round(rnd() * 1000000) / 100, at: ms('2026-07-01T00:00:00') + Math.floor(rnd() * 200) * 864e5} : {})] : [];
    const card = rnd() < 0.3 ? Object.assign({}, CARD, {openBilled: 1000, openUnbilled: 200, openDate: day(Math.floor(rnd() * 100)), openAt: 1}) : CARD;
    const {L: l, sb} = L({card, bases}, txns);
    assert.equal(l.owed, Math.round(sb.cardOwedAsOf(l, '2026-12-11') * 100) / 100, 'R6, case ' + k);
    const fromBills = Math.round((l.stmts.reduce((a, s) => a + s.left, 0) - l.credit) * 100) / 100;
    assert.ok(Math.abs(fromBills - l.owed) < 0.02, `bills agree with owed, case ${k}: ${fromBills} vs ${l.owed}`);
    if (l.base) { // every entry is either inside, counted or scheduled, once
      const seen = ids(l.inside).concat(ids(l.charges), ids(l.pays), ids(l.sched)).sort();
      assert.deepEqual(seen, ids(txns), 'each entry once, case ' + k);
      assert.ok(l.inside.every(t => t.date <= l.base.date));
    }
  }
});

test('the card\'s breakdown starts from the baseline and lists what is inside it', () => {
  const l = ledger({cards: [CARD], bases: [base('2026-11-05', 41250, {note: 'Nov statement'})], names: ['whyCard', 'isRedeem', 'rdCost', 'rdProfit', 'invRoute', 'rdGainText', 'entLine', 'stStatus', 'schedText', 'dayDiff', 'isSched', 'byDateDesc', 'sum'],
    sandbox: {fmtDate: d => d, fmtDM: d => d, rs: v => '₹' + Math.round(v), isEntry: () => false, cardName: () => 'HDFC Regalia'}});
  const txns = [spend('o1', '2026-10-20', 5000), spend('s1', '2026-11-10', 2500), pay('p1', '2026-11-20', 41250)];
  l.sb.ctx = () => l.ctx(txns);
  const d = l.sb.whyCard('c1', l.ctx(txns));
  const first = d.sections[0].lines[0];
  assert.equal(first.label, 'Baseline: owed on 2026-11-05');
  assert.equal(first.v, 41250);
  assert.match(first.sub, /1 entry dated on or before it is inside it/);
  assert.equal(first.items.length, 1);
  const total = d.sections[0].lines.reduce((a, x) => a + (typeof x.v === 'number' ? x.v : 0), 0);
  assert.equal(Math.round(total), 2500, 'the lines add up to the total owed');
  assert.equal(d.value, '₹2500');
});
