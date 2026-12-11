'use strict';
/* Phase 2 (P2.9): past months keep their own budgets. config.budgetHist holds budget versions; a month uses the newest
   version from on or before it. A Setup save that changes a budget adds a version from this month on. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const plain = o => JSON.parse(JSON.stringify(o));
function load(cfg) {
  const sb = {state: {config: cfg}, clone: o => JSON.parse(JSON.stringify(o)), todayStr: () => '2026-12-11', cycleKeyOf: d => d.slice(0, 7), Date, Math, Object, JSON, Array, String};
  const f = X.load(X.read('index.html'), ['budgetVer', 'budgetFor', 'budgetOf', 'budgetSnap', 'sameBudgets', 'budgetHistNext', 'migrateConfig'], sb);
  return {sb, f};
}
const CATS = [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 12000}, {id: 'eat', name: 'Eating out', type: 'Expense', budget: 4000},
  {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0}, {id: 'sal', name: 'Salary', type: 'Income', budget: 0}];
const by = (cats, id) => cats.find(c => c.id === id);

test('the one-time update freezes today\'s budgets as the version every month so far uses, once', () => {
  const {f} = load({categories: plain(CATS)});
  const c = f.migrateConfig({categories: plain(CATS), migrations: {roles: 1}});
  assert.deepEqual(plain(c.budgetHist), [{from: '', b: {groc: 12000, eat: 4000, disc: 0}}], 'Expense categories only; unplanned has 0');
  assert.ok(c.migrations.budgetHist > 0 && c.migrations.roles === 1);
  assert.equal(f.migrateConfig(c), null, 'never twice');
  const kept = f.migrateConfig({categories: plain(CATS), migrations: {roles: 1}, budgetHist: [{from: '2026-10', b: {groc: 1}}]});
  assert.deepEqual(plain(kept.budgetHist), [{from: '2026-10', b: {groc: 1}}], 'a list already there is kept');
});

test('each month uses the version from on or before it; before them all, the first', () => {
  const hist = [{from: '', b: {groc: 10000, eat: 3000}}, {from: '2026-11', b: {groc: 11000, eat: 3000}}, {from: '2026-12', b: {groc: 12000, eat: 4000}}];
  const {f} = load({categories: plain(CATS), budgetHist: hist});
  const g = by(CATS, 'groc'), e = by(CATS, 'eat');
  assert.equal(f.budgetOf(g, 0, '2026-09'), 10000);
  assert.equal(f.budgetOf(g, 0, '2026-10'), 10000);
  assert.equal(f.budgetOf(g, 0, '2026-11'), 11000);
  assert.equal(f.budgetOf(g, 0, '2026-12'), 12000);
  assert.equal(f.budgetOf(g, 0, '2027-02'), 12000, 'later months: the newest');
  assert.equal(f.budgetOf(e, 0, '2026-11'), 3000);
  assert.equal(f.budgetOf(by(CATS, 'disc'), 900, '2026-11'), 0, 'unplanned: no budget');
  assert.equal(f.budgetOf(g, 0), 12000, 'no month: today\'s budget');
  const fresh = {id: 'pet', name: 'Pets', type: 'Expense', budget: 1500};
  assert.equal(f.budgetOf(fresh, 0, '2026-10'), 0, 'a category added later had no budget in earlier months');
  assert.equal(f.budgetOf(fresh, 0, '2026-12'), 1500, 'this month it has its budget');
  const none = load({categories: plain(CATS)});
  assert.equal(none.f.budgetOf(g, 0, '2026-01'), 12000, 'before the update: today\'s budgets, as before');
});

test('a Setup save that changes a budget adds a version from this month; no change adds nothing', () => {
  const {f} = load({categories: plain(CATS)});
  const hist = [{from: '', b: {groc: 12000, eat: 4000, disc: 0}}];
  assert.equal(f.budgetHistNext(hist, CATS, plain(CATS), '2026-12'), null, 'nothing changed');
  const next = plain(CATS); by(next, 'groc').budget = 15000;
  const h2 = f.budgetHistNext(hist, CATS, next, '2026-12');
  assert.deepEqual(plain(h2), [{from: '', b: {groc: 12000, eat: 4000, disc: 0}}, {from: '2026-12', b: {groc: 15000, eat: 4000, disc: 0}}]);
  const again = plain(next); by(again, 'eat').budget = 5000;
  const h3 = f.budgetHistNext(h2, next, again, '2026-12');
  assert.equal(h3.length, 2, 'a second change in the same month replaces that month\'s version');
  assert.deepEqual(plain(h3[1]), {from: '2026-12', b: {groc: 15000, eat: 5000, disc: 0}});
  const h0 = f.budgetHistNext(undefined, CATS, next, '2026-12');
  assert.deepEqual(plain(h0), [{from: '', b: {groc: 12000, eat: 4000, disc: 0}}, {from: '2026-12', b: {groc: 15000, eat: 4000, disc: 0}}], 'no list yet: the budgets before the save are kept for earlier months');
  const later = plain(again); later.push({id: 'pet', name: 'Pets', type: 'Expense', budget: 0});
  assert.equal(f.budgetHistNext(h3, again, later, '2026-12'), null, 'a new category at ₹0 is no change');
});

test('every place that reads a month\'s budget passes the month', () => {
  const src = X.read('index.html');
  const calls = src.match(/budgetOf\([^)]*\)/g).filter(c => !/^budgetOf\(c, spent, key\)$/.test(c));
  calls.forEach(c => assert.match(c, /, (key|mk)\)$/, c));
  assert.match(src, /budgetHistNext\(state\.config\.budgetHist, state\.config\.categories, d\.categories, cycleKeyOf\(todayStr\(\)\)\)/, 'Setup save adds a version');
});
