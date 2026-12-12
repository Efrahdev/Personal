'use strict';
/* Overview spending chart (Dec 2026, owner): one card of bars instead of a tile per budget. Every bar is the same
   length (full = that month's budget), filled = used, a red piece past the end when over (cut past BC_CAP), one
   even-pace line through all bars, most used first, Discretionary as one more bar "this year", spending with no budget
   and Unlisted on one purple line, Cash in hand as a small tile under the chart, and every row opens its breakdown. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
const CATS = () => [
  {id: 'groc', name: 'Groceries', type: 'Expense', group: 'Variable', budget: 10000},
  {id: 'eat', name: 'Eating out', type: 'Expense', group: 'Variable', budget: 4000},
  {id: 'rent', name: 'Rent', type: 'Expense', group: 'Fixed', budget: 30000},
  {id: 'fuel', name: 'Fuel', type: 'Expense', group: 'Variable', budget: 5000},
  {id: 'gift', name: 'Gifts', type: 'Expense', group: 'Variable', budget: 0},
  {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0},
  {id: 'sal', name: 'Salary', type: 'Income', budget: 0}];
function load(o = {}) {
  const cats = CATS(), cm = Object.fromEntries(cats.map(c => [c.id, c]));
  const sb = {state: {config: {categories: cats, discHist: o.discHist || [{from: '2026', v: 200000}]}}, todayStr: () => '2026-12-11', cycleKeyOf: d => d.slice(0, 7),
    elapsed: k => ({f: k < '2026-12' ? 1 : k > '2026-12' ? 0 : 0.4, days: 30, day: 12}), cycleLabel: k => 'L' + k,
    esc: s => String(s), rs: v => '₹' + Math.round(v), whyAttr: k => k ? ` data-k="${k}"` : '', catIco: () => '<i class="ico"></i>', sdot: st => st ? `<i class="sd ${st}"></i>` : '',
    cashInHand: () => o.cash || {any: false, v: 0, accts: []}, balNote: () => 'note', fmtDM: () => '1 Dec',
    Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt, Set};
  const f = X.load(SRC, ['pad', 'parseYmd', 'dayDiff', 'r2', 'pct', 'STATUS_WORD', 'isLumpy', 'budgetVer', 'budgetFor', 'budgetOf', 'catStatus',
    'isDisc', 'discIds', 'DISC_YEAR', 'discBudget', 'discYear', 'yearFrac', 'discSt', 'BC_CAP', 'budgetChart', 'budgetChartHtml'], sb);
  const Xc = {cm, txns: o.txns || [], latest: {cash: {v: 4200, date: '2026-12-01'}}};
  return {f, Xc};
}
const plain = v => JSON.parse(JSON.stringify(v));
const T = byCat => ({byCat, exp: Object.values(byCat).reduce((a, v) => a + v, 0), inc: 0});

test('most used first; status per budget; over budget sets a shared scale capped at 150%', () => {
  const {f, Xc} = load();
  const M = f.budgetChart(Xc, T({groc: 3000, eat: 9000, rent: 30000, fuel: 2500}), '2026-12');
  assert.deepEqual(plain(M.rows.map(r => r.c.id)), ['eat', 'rent', 'fuel', 'groc'], 'eating out 225%, rent 100%, fuel 50%, groceries 30%');
  assert.deepEqual(plain(M.rows.map(r => r.st)), ['bad', 'good', 'warn', 'good'], 'rent is paid in one go, so never running fast');
  assert.equal(M.scale, 1.5, 'capped at BC_CAP');
  assert.deepEqual(plain(M.n), {bad: 1, warn: 1, good: 2, under: 0});
  assert.equal(f.budgetChart(Xc, T({groc: 11000}), '2026-12').scale, 1.1);
  assert.equal(f.budgetChart(Xc, T({groc: 5000}), '2026-12').scale, 1, 'nothing over: tracks fill the width');
});

test('bars: same length for every budget, used inside, a red piece past the end, cut past the cap; one pace line', () => {
  const {f, Xc} = load();
  const h = f.budgetChartHtml(Xc, T({groc: 3000, eat: 9000, fuel: 5500}), '2026-12');
  const tracks = [...h.matchAll(/class="bc-tr" style="width:([\d.]+)%"/g)].map(m => m[1]);
  assert.ok(tracks.length >= 4 && tracks.every(w => w === '66.67'), 'every track is 100/1.5 of the bar column');
  assert.match(h, /<i class="bc-ov cut" style="left:66\.67%;width:33\.33%"><\/i>/, 'eating out at 225% runs to the edge and is cut');
  assert.match(h, /<i class="bc-ov" style="left:66\.67%;width:6\.67%"><\/i>/, 'fuel at 110%: a tenth more');
  assert.match(h, /data-k="ov-cat:groc"/); assert.match(h, /data-k="ov-cat:rent"/, 'a budget with nothing spent still shows');
  const paces = [...h.matchAll(/class="bc-pace" style="left:([\d.]+)%"/g)].map(m => m[1]);
  assert.equal(paces.filter(x => x === '26.67').length, 4, 'the month pace mark sits in the same place on every bar');
  assert.match(h, /Even pace · day 12/);
  assert.match(h, /₹5000<\/b><small class="bad">over · 225%/);
  assert.match(h, /₹7000<\/b><small class="">left · 30%/);
  assert.match(h, /<b>2<\/b> over/); assert.match(h, /aria-label="Spending in L2026-12: 2 over, 2 on track"/);
});

test('a closed month: no pace line, and budgets under half used say underused', () => {
  const {f, Xc} = load();
  const h = f.budgetChartHtml(Xc, T({groc: 3000, eat: 3900, rent: 30000, fuel: 1000}), '2026-11');
  assert.doesNotMatch(h, /Even pace|class="bc-pace" style="left:26/);
  assert.match(h, /left · underused/); assert.match(h, /<b>2<\/b> underused/);
});

test('Discretionary is the last bar, against its yearly budget, marked this year', () => {
  const {f, Xc} = load({txns: [{id: 'a', date: '2026-05-02', amount: 50000, cat: 'disc'}]});
  const h = f.budgetChartHtml(Xc, T({groc: 3000}), '2026-12');
  assert.match(h, /class="bc-row bc-disc" data-k="disc-year"/);
  assert.match(h, /Discretionary<small>this year<\/small>/);
  assert.match(h, /₹150000<\/b><small class="">left · 25%/);
  assert.ok(h.indexOf('bc-disc') > h.lastIndexOf('ov-cat:'), 'after every monthly budget');
  const n = load({discHist: [], txns: [{id: 'a', date: '2026-05-02', amount: 50000, cat: 'disc'}]});
  assert.match(n.f.budgetChartHtml(n.Xc, T({}), '2026-12'), /spent · no yearly budget/);
});

test('no budget and Unlisted share one purple line; Cash in hand is a small tile under the chart', () => {
  const {f, Xc} = load({cash: {any: true, v: 4200, accts: [{id: 'cash'}], date: '2026-12-01'}});
  const h = f.budgetChartHtml(Xc, T({groc: 1000, gift: 2500, gone: 700}), '2026-12');
  assert.match(h, /class="bc-out"><span class="bc-ol"><i class="sd pur"><\/i>No budget<\/span><span class="bc-oi" data-k="ov-cat:gift">Gifts <b class="num">₹2500<\/b><\/span><span class="bc-oi" data-k="ov-unl">Unlisted <b class="num">₹700<\/b>/);
  assert.match(h, /class="bc-cash" data-k="w-acct:cash"/);
  assert.ok(h.indexOf('bc-cash') > h.indexOf('bc-out'));
});

test('Overview: the chart replaces the Spending tiles and the Still to spend card', () => {
  const ov = X.fn(SRC, 'renderOverview');
  assert.match(ov, /budgetChartHtml\(X, T, key\)/);
  assert.doesNotMatch(ov, /leftStripHtml|discTileHtml|htile|ovSec\('spend'/);
  assert.equal(X.findFunction(SRC, 'leftStripHtml'), null);
});
