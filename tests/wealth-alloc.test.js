'use strict';
/* Dec 2026: "Where it sits" (how today's assets split by kind) moved from Wealth to Trend. The split itself is
   unchanged: counted assets with a positive latest balance, grouped by kind, biggest first. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
const ACCTS = [
  {id: 'hdfc', name: 'HDFC', cls: 'Bank', liquid: true}, {id: 'sbi', name: 'SBI', cls: 'Bank', liquid: true},
  {id: 'fd1', name: 'FD', cls: 'FD'}, {id: 'gold', name: 'Gold', cls: 'Gold'},
  {id: 'loan', name: 'Car loan', cls: 'Loan'}, {id: 'pf', name: 'PF', cls: 'Retirement', counted: false},
  {id: 'upi', name: 'UPI', cls: 'Bank', pay: true}, {id: 'empty', name: 'Old FD', cls: 'FD'}];
const LATEST = {hdfc: {v: 30000, date: '2026-12-01'}, sbi: {v: 20000, date: '2026-12-10'}, fd1: {v: 40000, date: '2026-11-30'},
  gold: {v: 10000, date: '2026-12-05'}, loan: {v: -50000, date: '2026-12-10'}, pf: {v: 900000, date: '2026-12-11'}, upi: {v: 5000, date: '2026-12-12'}, empty: {v: 0, date: '2026-12-12'}};
function load(latest) {
  const sb = {state: {config: {accounts: ACCTS}}, Object, Math, String,
    WK: {Bank: ['Bank accounts', 'i-bank', '#3b82f6'], FD: ['Fixed deposits', 'i-lock', '#8b5cf6'], Gold: ['Gold', 'c-spark', '#eab308']}, KIND_LABEL: {},
    rs: v => 'Rs ' + Math.round(v), esc: s => String(s), fmtDM: d => d.slice(8) + '/' + d.slice(5, 7)};
  const f = X.load(SRC, ['wealthGroups', 'wkOf', 'wxPct', 'wxPctTxt', 'wealthAlloc', 'allocCardHtml'], sb);
  return {f, Xc: {latest}};
}

test('the split counts only counted assets above zero, grouped by kind, biggest first, dated by the newest record used', () => {
  const {f, Xc} = load(LATEST);
  const A = f.wealthAlloc(Xc);
  assert.deepEqual(A.list, [['Bank', 50000], ['FD', 40000], ['Gold', 10000]], 'no loan, no uncounted PF, no payment account, no empty FD');
  assert.equal(A.sum, 100000);
  assert.equal(A.date, '2026-12-10');
});

test('the Trend card shows the bar, each share and the date, and is empty with no balances', () => {
  const {f, Xc} = load(LATEST);
  const h = f.allocCardHtml(Xc);
  assert.match(h, /Where it sits/); assert.match(h, /Rs 100000/);
  assert.match(h, /Bank accounts<b>50%<\/b>/); assert.match(h, /Fixed deposits<b>40%<\/b>/); assert.match(h, /Gold<b>10%<\/b>/);
  assert.match(h, /last recorded 10\/12/);
  assert.equal(load({}).f.allocCardHtml({latest: {}}), '');
});

test('Trend shows the card after Net worth and before Categories; Wealth no longer shows it', () => {
  const trend = X.fn(SRC, 'renderTrend'), wealth = X.fn(SRC, 'renderWealth');
  const nw = trend.indexOf("chartLine(nwPts"), card = trend.indexOf('${allocCardHtml(X)}'), cats = trend.indexOf('Categories, month by month');
  assert.ok(nw > 0 && card > nw && cats > card, 'order: Net worth, Where it sits, Categories');
  assert.ok(!wealth.includes('Where it sits') && !wealth.includes('wx-bar') && !wealth.includes('allocCardHtml'));
});
