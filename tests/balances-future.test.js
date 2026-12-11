'use strict';
/* Phase 2 (P2.2): a bank or cash entry dated after today leaves today's balance alone and counts once its date comes,
   even if it was typed before the balance was recorded. Month spending still counts it in its month. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const NAMES = ['pad', 'ymd', 'parseYmd', 'r2', 'cycleKeyOf', 'TIME_KEY', 'owedVal', 'isLiveAcct', 'afterRecord', 'isSched', 'countsLive',
  'acctResolver', 'namesDecide', 'isCardPay', 'isInvest', 'isRedeem', 'rdCost', 'rdTake', 'rdProfit', 'isAtm', 'moneyMoves', 'cycleTotals', 'ctx'];
function run(today, txns, balances) {
  const cfg = {cycleStartDay: 25, migrations: {roles: 1}, categories: [{id: 'groc', name: 'Groceries', type: 'Expense'}, {id: 'sal', name: 'Salary', type: 'Income'},
    {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'}], accounts: [{id: 'b1', name: 'HDFC', cls: 'Bank', liquid: true}, {id: 'cash', name: 'Cash', cls: 'Cash', liquid: true}]};
  const cycles = {}; txns.forEach(t => { (cycles.x = cycles.x || {txns: {}}).txns[t.id] = t; });
  const sb = {state: {config: cfg, cycles, balances}, todayStr: () => today, startDay: () => 25, Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt};
  const f = X.load(X.read('index.html'), NAMES, sb); Object.assign(sb, f);
  return f.ctx();
}
const bal = (date, v, at) => ({[date]: {date, values: Object.assign({b1: v}, at ? {'time:b1': at} : {})}});
const e = (id, date, amount, cat, at) => ({id, date, amount, cat: cat || 'groc', acct: 'b1', at: at || 1});

test('a scheduled spend leaves today\'s balance alone, then counts once its date comes', () => {
  const txns = [e('a', '2026-12-08', 500), e('s', '2026-12-20', 2000)];
  let Xc = run('2026-12-11', txns, bal('2026-12-05', 10000));
  assert.equal(Xc.latest.b1.v, 9500, 'only the spend on 8 Dec moved it');
  Xc = run('2026-12-20', txns, bal('2026-12-05', 10000));
  assert.equal(Xc.latest.b1.v, 7500, 'on 20 Dec the scheduled spend counts');
  Xc = run('2027-01-30', txns, bal('2026-12-05', 10000));
  assert.equal(Xc.latest.b1.v, 7500, 'and only once');
});

test('typed before a balance was recorded, but dated after it: never inside that balance', () => {
  // Recorded on 11 Dec at 10:00. The salary dated 1 Jan was typed on 10 Dec, before the record.
  const at = Date.parse('2026-12-11T10:00:00+05:30'), early = Date.parse('2026-12-10T09:00:00+05:30');
  const txns = [e('s', '2027-01-01', 50000, 'sal', early), e('old', '2026-12-09', 300, 'groc', early)];
  assert.equal(run('2026-12-11', txns, bal('2026-12-11', 20000, at)).latest.b1.v, 20000, 'neither counts today: one is inside the record, one is scheduled');
  assert.equal(run('2027-01-01', txns, bal('2026-12-11', 20000, at)).latest.b1.v, 70000, 'the salary counts on its day; the older spend stays inside the record');
  // The owner's rule still holds for entries added after a record, whatever their past date.
  const late = Date.parse('2026-12-11T12:00:00+05:30');
  assert.equal(run('2026-12-11', [e('x', '2026-12-09', 100, 'groc', late)], bal('2026-12-11', 20000, at)).latest.b1.v, 19900);
});

test('month spending still counts scheduled entries in their month', () => {
  const Xc = run('2026-12-11', [e('a', '2026-12-08', 500), e('s', '2026-12-20', 2000)], bal('2026-12-05', 10000));
  const T = X.load(X.read('index.html'), ['r2', 'isRedeem', 'rdCost', 'rdProfit', 'isDisc', 'cycleTotals'], {}).cycleTotals(Xc.byCycle['2026-12'], Xc);
  assert.equal(T.exp, 2500);
});
