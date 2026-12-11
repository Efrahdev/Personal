'use strict';
/* Phase 2 (P2.10): what "Saved" means. A closed month: income − spent (what you actually kept). This month and later
   ones: income − (spent + the budget still to spend), the same still-to-spend as the net-worth headline. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const CATS = [{id: 'groc', name: 'Groceries', type: 'Expense', group: 'Variable', budget: 12000}, {id: 'eat', name: 'Eating out', type: 'Expense', group: 'Variable', budget: 4000},
  {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0}, {id: 'sal', name: 'Salary', type: 'Income', budget: 0}];
function load(hist) {
  const sb = {state: {config: {categories: CATS, budgetHist: hist}}, todayStr: () => '2026-12-11', cycleKeyOf: d => d.slice(0, 7),
    elapsed: k => ({f: k < '2026-12' ? 1 : k > '2026-12' ? 0 : 0.5, days: 30, day: 15}), Math, Object, JSON, Array, String};
  return X.load(X.read('index.html'), ['isLumpy', 'budgetVer', 'budgetFor', 'budgetOf', 'cycleOutlook', 'savedTitle'], sb);
}
const T = (inc, byCat) => ({inc, exp: Object.values(byCat).reduce((a, v) => a + v, 0), byCat});

test('a closed month saves income − spent, even when spent was under the budget', () => {
  const f = load();
  const O = f.cycleOutlook(T(100000, {groc: 8000, eat: 2000}), '2026-11');
  assert.equal(O.closed, true); assert.equal(O.left, 0);
  assert.equal(O.saved, 90000, 'not 100,000 − the 16,000 budget');
  assert.equal(f.savedTitle(O), 'Income − spent');
  assert.equal(f.cycleOutlook(T(100000, {groc: 9000, eat: 6000, disc: 55000}), '2026-11').saved, 30000);
});

test('this month takes off what each budgeted category still has left; overspending one never shrinks the others', () => {
  const f = load();
  const O = f.cycleOutlook(T(100000, {groc: 8000, eat: 6000, disc: 1000}), '2026-12');
  assert.equal(O.closed, false);
  assert.equal(O.left, 4000, 'groceries has 4,000 left; eating out is over, so 0; Discretionary has no budget');
  assert.equal(O.held, 15000 + 4000);
  assert.equal(O.saved, 81000);
  assert.equal(f.savedTitle(O), 'Income − spent − budget still to spend');
});

test('a month still to come: income − its budget, plus anything already over', () => {
  const f = load();
  assert.equal(f.cycleOutlook(T(100000, {}), '2027-01').saved, 100000 - 16000);
  assert.equal(f.cycleOutlook(T(100000, {groc: 15000}), '2027-01').saved, 100000 - 15000 - 4000);
});

test('each month uses its own budgets (P2.9)', () => {
  const f = load([{from: '', b: {groc: 10000, eat: 3000}}, {from: '2026-12', b: {groc: 12000, eat: 4000}}]);
  const nov = f.cycleOutlook(T(50000, {groc: 11000}), '2026-11');
  assert.equal(nov.budget, 13000); assert.equal(nov.st, 'good');
  assert.equal(nov.saved, 39000);
  assert.equal(f.cycleOutlook(T(50000, {groc: 11000}), '2026-12').left, 1000 + 4000);
});
