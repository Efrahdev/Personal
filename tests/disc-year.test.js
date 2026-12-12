'use strict';
/* Item 3 (Dec 2026): Discretionary has a yearly budget (January to December), kept point in time by year like
   budgetHist. Its spending leaves the month (Spent, the month's budget, Saved), has its own yearly spent so far against
   the yearly budget, and what is still to spend this year comes off liquid money and net worth. Banks, cash and cards
   still move with each spend. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const ENGINE = ['pad', 'ymd', 'parseYmd', 'dayDiff', 'r2', 'lastDay', 'clampDay', 'dayOf', 'addDays', 'startDay', 'cycleKeyOf', 'cycleRange', 'elapsed', 'TIME_KEY', 'owedVal',
  'isLiveAcct', 'afterRecord', 'isSched', 'countsLive', 'acctResolver', 'namesDecide', 'isCardPay', 'isInvest', 'isRedeem', 'rdCost', 'rdTake', 'rdProfit', 'isAtm',
  'moneyMoves', 'isDisc', 'cycleTotals', 'ctx', 'isLumpy', 'budgetVer', 'budgetFor', 'budgetOf', 'cycleOutlook', 'DISC_YEAR', 'discBudget', 'discHistNext', 'discYear',
  'budgetLeft', 'avgSpend', 'wealthCalc', 'yearFrac', 'discSt'];
const CATS = () => [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 10000, group: 'Variable'}, {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0},
  {id: 'sal', name: 'Salary', type: 'Income', budget: 0}];
function engine(o) {
  const cfg = {cycleStartDay: 25, migrations: {roles: 1}, categories: CATS(), accounts: [{id: 'b1', name: 'HDFC', cls: 'Bank', liquid: true}, {id: 'fd', name: 'FD', cls: 'FD'}],
    discHist: o.hist, budgetHist: [{from: '', b: {groc: 10000, disc: 0}}]};
  const cycles = {x: {txns: {}}}; (o.txns || []).forEach(t => { cycles.x.txns[t.id] = Object.assign({acct: 'b1', at: 1}, t); });
  const sb = {state: {config: cfg, cycles, balances: o.balances || {'2026-01-01': {date: '2026-01-01', values: {b1: 500000, fd: 300000}}}}, todayStr: () => o.today || '2026-12-11',
    cardList: () => [], cardLedger: () => null, cardOwedAsOf: () => 0, Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt, Set, Map};
  const f = X.load(SRC, ENGINE, sb); Object.assign(sb, f);
  return {f, X: f.ctx(), sb};
}
const e = (id, date, amount, cat, extra) => Object.assign({id, date, amount, cat: cat || 'disc'}, extra || {});

test('the yearly budget is kept by year: a year uses the newest amount from that year or before', () => {
  const {f} = engine({});
  let h = f.discHistNext([], '2026', 200000);
  assert.deepEqual(plain(h), [{from: '2026', v: 200000}]);
  const cfg = hist => ({discHist: hist});
  assert.equal(f.discBudget('2026', cfg(h)), 200000);
  assert.equal(f.discBudget('2027', cfg(h)), 200000, 'it also covers later years until changed');
  assert.equal(f.discBudget('2025', cfg(h)), null, 'an earlier year has none');
  h = f.discHistNext(h, '2027', 250000);
  assert.equal(f.discBudget('2026', cfg(h)), 200000, 'changing 2027 never changes 2026');
  assert.equal(f.discBudget('2027', cfg(h)), 250000);
  h = f.discHistNext(h, '2026', 180000);
  assert.deepEqual(plain(h), [{from: '2026', v: 180000}, {from: '2027', v: 250000}], 'setting 2026 again replaces only 2026');
});

test('Discretionary leaves the month: not in Spent, the month\'s budget or Saved', () => {
  const {f, X: Xc} = engine({hist: [{from: '2026', v: 200000}], txns: [e('g', '2026-11-28', 4000, 'groc'), e('d1', '2026-11-30', 30000), e('d2', '2026-12-02', 5000, 'disc', {refund: true}),
    e('s', '2026-12-01', 100000, 'sal')]});
  const T = f.cycleTotals(Xc.byCycle['2026-12'], Xc);
  assert.equal(T.exp, 4000, 'only groceries are Spent');
  assert.equal(T.disc, 25000, 'Discretionary is its own figure (refunds take off)');
  assert.equal(T.byCat.disc, undefined);
  assert.equal(T.discByCat.disc, 25000);
  const O = f.cycleOutlook(T, '2026-12');
  assert.equal(O.budget, 10000, 'the month\'s budget is the budgeted categories only');
  assert.equal(O.saved, 100000 - 4000 - 6000, 'Saved: income − spent − budget still to spend, with no Discretionary in it');
  // A closed month too: income − spent.
  const {f: f2, X: X2} = engine({today: '2027-01-05', txns: [e('g', '2026-11-28', 4000, 'groc'), e('d1', '2026-11-30', 30000), e('s', '2026-12-01', 100000, 'sal')]});
  assert.equal(f2.cycleOutlook(f2.cycleTotals(X2.byCycle['2026-12'], X2), '2026-12').saved, 96000);
});

test('the bank still moves with every Discretionary spend', () => {
  const {X: Xc} = engine({txns: [e('d1', '2026-11-30', 30000), e('d2', '2026-12-02', 5000, 'disc', {refund: true}), e('c', '2026-12-03', 700, 'disc', {acct: 'cash'})]});
  assert.equal(Xc.latest.b1.v, 500000 - 30000 + 5000);
});

test('an entry counts toward the calendar year of its date, not its budget month', () => {
  // With cycle day 25, 28 Dec 2026 is in the January 2027 month but counts in 2026; 2 Jan 2027 counts in 2027.
  const {f, X: Xc} = engine({today: '2027-01-10', hist: [{from: '2026', v: 200000}], txns: [e('a', '2026-03-10', 50000), e('b', '2026-12-28', 20000), e('c', '2027-01-02', 9000)]});
  assert.equal(f.cycleKeyOf('2026-12-28'), '2027-01');
  const y26 = f.discYear(Xc, '2026'), y27 = f.discYear(Xc, '2027');
  assert.equal(y26.spent, 70000); assert.equal(y26.budget, 200000); assert.equal(y26.left, 130000);
  assert.equal(y27.spent, 9000); assert.equal(y27.budget, 200000, '2026\'s amount carries into 2027 until changed');
  assert.equal(y27.reserve, 191000);
});

test('spent so far is up to today; a scheduled one waits; the reserve is never below 0', () => {
  const {f, X: Xc} = engine({hist: [{from: '2026', v: 50000}], txns: [e('a', '2026-05-01', 30000), e('later', '2026-12-20', 8000)]});
  let D = f.discYear(Xc, '2026');
  assert.equal(D.spent, 30000); assert.equal(D.sched, 8000); assert.equal(D.reserve, 20000);
  const over = engine({hist: [{from: '2026', v: 50000}], txns: [e('a', '2026-05-01', 60000)]});
  D = over.f.discYear(over.X, '2026');
  assert.equal(D.left, -10000, 'over budget shows as over');
  assert.equal(D.reserve, 0, 'but nothing negative comes off liquid money');
  assert.equal(over.f.discSt(D), 'bad');
});

test('liquid money and net worth take off what is still to spend of this year\'s budget', () => {
  const none = engine({txns: [e('a', '2026-05-01', 30000)]}), set = engine({hist: [{from: '2026', v: 200000}], txns: [e('a', '2026-05-01', 30000)]});
  const W0 = none.f.wealthCalc(none.X), W1 = set.f.wealthCalc(set.X);
  assert.equal(W0.dy.reserve, 0, 'no yearly budget: nothing set aside');
  assert.equal(W1.dy.reserve, 170000);
  assert.equal(W0.liquid - W1.liquid, 170000, 'liquid money');
  assert.equal(W0.nw - W1.nw, 170000, 'and net worth');
  assert.equal(W1.liquid, 470000 - W1.bl.left - 170000, 'bank − this month\'s budget still to spend − Discretionary still to spend');
  // Next year with no change of amount: the new year starts with the whole amount set aside.
  const jan = engine({today: '2027-01-03', hist: [{from: '2026', v: 200000}], txns: [e('a', '2026-05-01', 30000)]});
  assert.equal(jan.f.wealthCalc(jan.X).dy.reserve, 200000);
});

test('tags stay labels: they change nothing in the yearly figures', () => {
  const a = engine({hist: [{from: '2026', v: 100000}], txns: [e('a', '2026-05-01', 30000, 'disc', {tag: 'Kashmir trip'}), e('b', '2026-06-01', 10000)]});
  assert.equal(a.f.discYear(a.X, '2026').spent, 40000);
});

test('the yearly amount goes to the sheet with the settings and the sheet keeps it', () => {
  const p = (from, to) => X.load(SRC, ['CFG_LISTS', 'cjson', 'cfgCopy', 'cfgOrder', 'cfgApply', 'cfgDiff'], {JSON, Object, Array, Set, Map, String, clone: plain}).cfgDiff(from, to);
  const {f} = engine({});
  const before = {cycleStartDay: 25, categories: CATS()}, after = Object.assign(plain(before), {discHist: f.discHistNext(undefined, '2026', 200000)});
  const patch = p(before, after);
  assert.deepEqual(plain(patch), {set: {discHist: [{from: '2026', v: 200000}]}});
  const gas = loadCode({tabs: {Users: [['Email', 'Name', 'Role'], ['owner@example.com', 'Owner', 'Owner']]},
    props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/', 'sess:a': JSON.stringify({email: 'owner@example.com', at: 1})}});
  assert.equal(gas.post({session: 'a', ops: [{t: 'config', config: before}]}).ok, true);
  const r = gas.post({session: 'a', ops: [{t: 'cfgpatch', base: '', patch}]});
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.config.discHist, [{from: '2026', v: 200000}]);
});

test('one place to set it: the Discretionary tab\'s yearly card; a past year is read only; Data check asks once', () => {
  const st = {config: {categories: CATS(), discHist: []}, discYear: null, discEdit: null};
  const sb = {state: st, todayStr: () => '2026-12-11', isEntry: () => false, rs: v => '₹' + Math.round(v), esc: s => String(s), sdot: () => '', whyAttr: () => '',
    INR: new Intl.NumberFormat('en-IN'), Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt, Set};
  const f = X.load(SRC, ['pad', 'parseYmd', 'dayDiff', 'r2', 'isDisc', 'discIds', 'DISC_YEAR', 'discBudget', 'discYear', 'yearFrac', 'discSt', 'discYearHtml'], sb);
  const Xc = {cm: Object.fromEntries(CATS().map(c => [c.id, c])), txns: [e('old', '2025-07-01', 9000), e('a', '2026-05-01', 30000)]};
  let h = f.discYearHtml(Xc);
  assert.match(h, /2026 yearly budget/);
  assert.match(h, /data-act="dy-edit" data-y="2026">Set 2026 budget/);
  assert.match(h, /data-y="2025"/, 'years with entries can be looked at');
  assert.match(h, /data-y="2027"/, 'next year can be set ahead');
  st.discEdit = '2026'; h = f.discYearHtml(Xc);
  assert.match(h, /id="dyIn"/); assert.match(h, /data-act="dy-save" data-y="2026"/);
  st.config.discHist = [{from: '2025', v: 100000}]; st.discYear = '2025'; st.discEdit = '2025'; h = f.discYearHtml(Xc);
  assert.doesNotMatch(h, /dy-edit|id="dyIn"/, 'a past year keeps its budget');
  assert.match(h, /A past year keeps the budget it had/);
  const save = SRC.slice(SRC.indexOf("else if (a === 'dy-save')"), SRC.indexOf("else if (a === 'dy-save')") + 600);
  assert.match(save, /y < todayStr\(\)\.slice\(0, 4\)\) return; \/\/ a past year keeps its budget/);
  assert.match(save, /cfg\.discHist = discHistNext\(cfg\.discHist, y, v\)/);
  assert.match(X.fn(SRC, 'dataCheck'), /disc: discIds\(\)\.length && discBudget\(today\.slice\(0, 4\), cfg\) == null/);
  assert.match(X.fn(SRC, 'budgetChart'), /discYear\(X, todayStr\(\)\.slice\(0, 4\)\)/, 'Overview shows the year\'s Discretionary as one bar');
});
