'use strict';
/* Item 4 (Dec 2026): budgets are a point in time. The owner changes budgets month to month (electricity, groceries), so
   each month must keep the budget it had: config.budgetHist holds one version per month a budget changed in, a closed
   month never moves when a budget changes later, and a change made mid-month counts for that whole month and every
   later one. Uses the app's real cycle functions (cycle day 25) and, for the trip to the sheet, the real Code.gs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const NAMES = ['pad', 'startDay', 'cycleKeyOf', 'budgetVer', 'budgetFor', 'budgetOf', 'budgetSnap', 'sameBudgets', 'budgetHistNext', 'migrateConfig'];
function app(cfg, today) {
  const sb = {state: {config: cfg}, today, clone: v => JSON.parse(JSON.stringify(v)), Date, Math, Object, JSON, Array, String, Number};
  sb.todayStr = () => sb.today;
  const f = X.load(SRC, NAMES, sb);
  Object.assign(sb, f);
  return {sb, f};
}
const CATS = () => [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 10000}, {id: 'elec', name: 'Electricity', type: 'Expense', budget: 3000},
  {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0}, {id: 'sal', name: 'Salary', type: 'Income', budget: 0}];
// Setup's Save, as saveSetup does it: a new version from the current month when a budget changed, then the new budgets.
function setupSave(a, edit) {
  const cfg = a.sb.state.config, next = plain(cfg.categories); edit(next);
  const bh = a.f.budgetHistNext(cfg.budgetHist, cfg.categories, next, a.f.cycleKeyOf(a.sb.today));
  a.sb.state.config = Object.assign({}, cfg, {categories: next}, bh ? {budgetHist: bh} : {});
}
const cat = (a, id) => a.sb.state.config.categories.find(c => c.id === id);
const bud = (a, id, key) => a.f.budgetOf(cat(a, id), 0, key);

test('a month runs from the cycle day: with cycle day 25, 11 Dec is in the December cycle and 25 Dec in January', () => {
  const a = app({cycleStartDay: 25, categories: CATS()}, '2026-12-11');
  assert.equal(a.f.cycleKeyOf('2026-11-24'), '2026-11');
  assert.equal(a.f.cycleKeyOf('2026-11-25'), '2026-12');
  assert.equal(a.f.cycleKeyOf('2026-12-11'), '2026-12');
  assert.equal(a.f.cycleKeyOf('2026-12-25'), '2027-01');
});

test('budgets changed in three months: each month keeps its own, and later changes never move a closed month', () => {
  const a = app({cycleStartDay: 25, categories: CATS(), migrations: {roles: 1, guess: 1}}, '2026-09-10');
  a.sb.state.config = a.f.migrateConfig(a.sb.state.config); // the one-time update freezes the budgets so far
  a.sb.today = '2026-10-05'; setupSave(a, cs => { cs[0].budget = 11000; });                 // October: groceries up
  a.sb.today = '2026-11-20'; setupSave(a, cs => { cs[1].budget = 4500; });                  // November: electricity up (summer bill)
  a.sb.today = '2026-12-11'; setupSave(a, cs => { cs[0].budget = 12500; cs[1].budget = 2500; }); // December: both change
  assert.deepEqual(plain(a.sb.state.config.budgetHist).map(v => v.from), ['', '2026-10', '2026-11', '2026-12'], 'one version per month a budget changed in');
  assert.deepEqual([bud(a, 'groc', '2026-09'), bud(a, 'elec', '2026-09')], [10000, 3000], 'before any change');
  assert.deepEqual([bud(a, 'groc', '2026-10'), bud(a, 'elec', '2026-10')], [11000, 3000], 'October');
  assert.deepEqual([bud(a, 'groc', '2026-11'), bud(a, 'elec', '2026-11')], [11000, 4500], 'November');
  assert.deepEqual([bud(a, 'groc', '2026-12'), bud(a, 'elec', '2026-12')], [12500, 2500], 'December, this month');
  assert.deepEqual([bud(a, 'groc', '2027-03'), bud(a, 'elec', '2027-03')], [12500, 2500], 'later months use the newest');
  // A year on, the closed months still read the same.
  a.sb.today = '2027-12-01'; setupSave(a, cs => { cs[0].budget = 20000; });
  assert.deepEqual([bud(a, 'groc', '2026-10'), bud(a, 'groc', '2026-11'), bud(a, 'groc', '2026-12'), bud(a, 'groc', '2027-11'), bud(a, 'groc', '2027-12')], [11000, 11000, 12500, 12500, 20000]);
  assert.equal(bud(a, 'disc', '2026-12'), 0, 'Discretionary has no monthly budget (its budget is yearly)');
});

test('a change made mid-month counts for that whole month and later, never for the month before', () => {
  const a = app({cycleStartDay: 25, categories: CATS(), budgetHist: [{from: '', b: {groc: 10000, elec: 3000, disc: 0}}], migrations: {roles: 1, guess: 1, budgetHist: 1}}, '2026-12-11');
  setupSave(a, cs => { cs[1].budget = 5000; }); // 11 Dec, in the cycle 25 Nov – 24 Dec
  assert.equal(bud(a, 'elec', a.f.cycleKeyOf('2026-11-26')), 5000, 'an entry on 26 Nov (same cycle, before the change) is measured against the new budget');
  assert.equal(bud(a, 'elec', a.f.cycleKeyOf('2026-12-24')), 5000, 'last day of the cycle');
  assert.equal(bud(a, 'elec', a.f.cycleKeyOf('2026-11-24')), 3000, 'the cycle before keeps its budget');
  assert.equal(bud(a, 'elec', '2027-01'), 5000, 'and the next one has the new budget');
  // A second change in the same month replaces that month's version only.
  setupSave(a, cs => { cs[1].budget = 4000; });
  assert.equal(a.sb.state.config.budgetHist.length, 2);
  assert.deepEqual([bud(a, 'elec', '2026-11'), bud(a, 'elec', '2026-12')], [3000, 4000]);
  // On the cycle day itself the new cycle has begun: a change on 25 Dec is January's, December keeps 4000.
  a.sb.today = '2026-12-25'; setupSave(a, cs => { cs[1].budget = 3500; });
  assert.deepEqual([bud(a, 'elec', '2026-12'), bud(a, 'elec', '2027-01')], [4000, 3500]);
  assert.deepEqual(plain(a.sb.state.config.budgetHist).map(v => v.from), ['', '2026-12', '2027-01']);
});

test('a budget changed without a version counts this month at once, and the Owner\'s phone gives it a version', () => {
  // An older copy of the app on another phone (or a figure typed into the sheet) changes the budget but not the list.
  const cfg = {cycleStartDay: 25, categories: CATS(), budgetHist: [{from: '', b: {groc: 10000, elec: 3000, disc: 0}}], migrations: {roles: 1, guess: 1, budgetHist: 1}};
  cfg.categories[0].budget = 14000;
  const a = app(cfg, '2026-12-11');
  assert.equal(bud(a, 'groc', '2026-12'), 14000, 'this month: the budget Setup shows');
  assert.equal(bud(a, 'groc', '2026-11'), 10000, 'last month: unchanged');
  const healed = a.f.migrateConfig(a.sb.state.config);
  assert.ok(healed, 'the Owner\'s phone adds the missing version');
  assert.deepEqual(plain(healed.budgetHist), [{from: '', b: {groc: 10000, elec: 3000, disc: 0}}, {from: '2026-12', b: {groc: 14000, elec: 3000, disc: 0}}]);
  a.sb.state.config = healed;
  assert.equal(a.f.migrateConfig(healed), null, 'nothing more to do');
  a.sb.today = '2027-02-01'; a.sb.state.config.categories[0].budget = 9000; a.sb.state.config = a.f.migrateConfig(a.sb.state.config);
  assert.deepEqual([bud(a, 'groc', '2026-11'), bud(a, 'groc', '2026-12'), bud(a, 'groc', '2027-01'), bud(a, 'groc', '2027-02')], [10000, 14000, 14000, 9000], 'once December closes it keeps 14000');
});

test('the versions travel with the settings change and the sheet keeps them', () => {
  const p = (from, to) => X.load(SRC, ['CFG_LISTS', 'cjson', 'cfgCopy', 'cfgOrder', 'cfgApply', 'cfgDiff'], {JSON, Object, Array, Set, Map, String, clone: plain}).cfgDiff(from, to);
  const before = {cycleStartDay: 25, categories: CATS(), budgetHist: [{from: '', b: {groc: 10000, elec: 3000, disc: 0}}]};
  const a = app(plain(before), '2026-12-11'); setupSave(a, cs => { cs[0].budget = 12000; });
  const patch = p(before, a.sb.state.config);
  const gas = loadCode({tabs: {Users: [['Email', 'Name', 'Role'], ['owner@example.com', 'Owner', 'Owner']]},
    props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/', 'sess:a': JSON.stringify({email: 'owner@example.com', at: 1})}});
  assert.equal(gas.post({session: 'a', ops: [{t: 'config', config: before}]}).ok, true);
  const r = gas.post({session: 'a', ops: [{t: 'cfgpatch', base: '', patch}]});
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.config.budgetHist, [{from: '', b: {groc: 10000, elec: 3000, disc: 0}}, {from: '2026-12', b: {groc: 12000, elec: 3000, disc: 0}}]);
  assert.equal(r.data.config.categories.find(c => c.id === 'groc').budget, 12000);
});
