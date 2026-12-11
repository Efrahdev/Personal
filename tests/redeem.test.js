'use strict';
/* Item 2 (Dec 2026): money back from an investment. One Transfer entry of role "redeem", from the investment into a
   bank: the bank goes up by what you received, once; the investment goes down by the share sold; the difference between
   what you received and what you originally put in is profit (or a loss) in that month's income. Stored in the existing
   Entries tab, readable by the live app and the live script. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const plain = o => JSON.parse(JSON.stringify(o));
const NAMES = ['pad', 'ymd', 'parseYmd', 'r2', 'cycleKeyOf', 'TIME_KEY', 'owedVal', 'isLiveAcct', 'afterRecord', 'isSched', 'countsLive',
  'acctResolver', 'namesDecide', 'isCardPay', 'isInvest', 'isRedeem', 'rdCost', 'rdTake', 'rdProfit', 'isAtm', 'moneyMoves', 'cycleTotals', 'ctx',
  'invCost', 'redeemPlan', 'INV_PFX', 'invSplit', 'invPack', 'txnBody', 'invRoute', 'rdGainText', 'entLine'];
const CFG = () => ({cycleStartDay: 25, migrations: {roles: 1}, categories: [{id: 'groc', name: 'Groceries', type: 'Expense'}, {id: 'sal', name: 'Salary', type: 'Income'},
  {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'}, {id: 'redeem', name: 'Investment redeemed', type: 'Transfer', role: 'redeem'}],
  accounts: [{id: 'b1', name: 'HDFC', cls: 'Bank', liquid: true}, {id: 'mf', name: 'Index fund', cls: 'Equity'}, {id: 'ppf', name: 'PPF', cls: 'Retirement'}]});
const TODAY = '2026-12-11';
function engine(txns, balances, today) {
  const cycles = {x: {txns: {}}}; txns.forEach(t => { cycles.x.txns[t.id] = t; });
  const sb = {state: {config: CFG(), cycles, balances: balances || {}}, todayStr: () => today || TODAY, startDay: () => 25, cardName: () => '', fmtDM: d => d.slice(5),
    rs: v => '₹' + Math.round(v).toLocaleString('en-IN'), Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt};
  const f = X.load(SRC, NAMES, sb); Object.assign(sb, f);
  return {f, X: f.ctx()};
}
const at0 = Date.parse('2026-11-30T09:00:00+05:30');
const bank = {'2026-11-30': {date: '2026-11-30', values: {b1: 100000}}};
const putIn = (id, date, amount, inv) => ({id, date, amount, cat: 'invest', acct: 'b1', inv: inv || 'mf', at: at0 + 1000});
// What saveEntry builds: the take is worked out from the investment as it stands before the sale.
function sell(txns, balances, o) {
  const {f, X: X0} = engine(txns, balances);
  const plan = f.redeemPlan(X0, o.inv || 'mf', o.cost, !!o.all);
  const t = {id: o.id || 'r1', date: o.date || '2026-12-10', amount: o.got, cat: 'redeem', acct: 'b1', inv: o.inv || 'mf', cost: o.cost, take: plan.take, refund: true, at: Date.parse('2026-12-10T12:00:00+05:30')};
  const after = engine(txns.concat([t]), balances);
  return {plan, t, X: after.X, T: after.f.cycleTotals(after.X.byCycle[f.cycleKeyOf(t.date)], after.X), f: after.f};
}

test('value never updated: ₹50,000 in, ₹60,000 back. Bank +60,000 once, fund ends at 0, ₹10,000 profit is income', () => {
  const r = sell([putIn('p1', '2026-12-01', 50000)], bank, {got: 60000, cost: 50000});
  assert.deepEqual(plain(r.plan), {V: 50000, B: 50000, take: 50000, left: 0});
  assert.equal(r.X.latest.b1.v, 100000 - 50000 + 60000, 'the bank moves by what was received, once');
  assert.equal(r.X.latest.mf.v, 0, 'the fund is empty');
  assert.equal(r.T.inc, 10000, 'only the profit is income');
  assert.equal(r.T.exp, 0, 'nothing is spending');
  assert.equal(r.T.trf, 110000, 'the money moved between accounts: 50,000 in and 60,000 back');
});

test('value updated to ₹60,000 before the sale: the fund still ends at 0 and the profit is the same', () => {
  const bal = Object.assign({}, bank, {'2026-12-05': {date: '2026-12-05', values: {mf: 60000}}});
  const r = sell([putIn('p1', '2026-12-01', 50000)], bal, {got: 60000, cost: 50000});
  assert.deepEqual(plain(r.plan), {V: 60000, B: 50000, take: 60000, left: 0}, 'it goes down by its value, not by what was put in');
  assert.equal(r.X.latest.mf.v, 0);
  assert.equal(r.X.latest.b1.v, 110000);
  assert.equal(r.T.inc, 10000);
  // Net worth: the 10,000 gain was already counted when the value was updated; the sale only moves it into the bank.
  const before = engine([putIn('p1', '2026-12-01', 50000)], bal).X;
  assert.equal(before.latest.b1.v + before.latest.mf.v, r.X.latest.b1.v + r.X.latest.mf.v, 'net worth is unchanged by the sale itself');
});

test('a partial sale leaves the share not sold, valued or not', () => {
  // Valued: 1,00,000 put in, now worth 1,20,000. Selling what cost 50,000 for 60,000 takes 60,000 and leaves 60,000.
  const bal = Object.assign({}, bank, {'2026-12-05': {date: '2026-12-05', values: {mf: 120000}}});
  let r = sell([putIn('p1', '2026-12-01', 100000)], bal, {got: 60000, cost: 50000});
  assert.deepEqual(plain(r.plan), {V: 120000, B: 100000, take: 60000, left: 60000});
  assert.equal(r.X.latest.mf.v, 60000);
  assert.equal(r.T.inc, 10000);
  // Never valued: 1,00,000 put in; selling half for 55,000 takes 50,000 and leaves 50,000 at cost.
  r = sell([putIn('p1', '2026-12-01', 100000)], bank, {got: 55000, cost: 50000});
  assert.deepEqual(plain(r.plan), {V: 100000, B: 100000, take: 50000, left: 50000});
  assert.equal(r.X.latest.mf.v, 50000);
  assert.equal(r.T.inc, 5000);
  // A second sale of the rest empties it: the money in at cost is now 50,000.
  const r2 = sell([putIn('p1', '2026-12-01', 100000), r.t], bank, {id: 'r2', got: 52000, cost: 50000});
  assert.equal(r2.plan.B, 50000);
  assert.equal(r2.X.latest.mf.v, 0);
  assert.equal(r2.T.inc, 7000, 'both sales count in the month: 5,000 + 2,000');
});

test('a loss is negative income', () => {
  const r = sell([putIn('p1', '2026-12-01', 50000)], bank, {got: 45000, cost: 50000});
  assert.equal(r.X.latest.mf.v, 0);
  assert.equal(r.X.latest.b1.v, 95000);
  assert.equal(r.T.inc, -5000);
  const line = r.f.entLine(r.t, r.X, r.t.amount);
  assert.match(line.sub, /Index fund → HDFC/);
  assert.match(line.sub, /loss ₹5,000/);
  assert.doesNotMatch(line.sub, /refund/);
});

test('an investment held before tracking: "Took it all out" empties it whatever its first balance held', () => {
  const bal = Object.assign({}, bank, {'2026-11-01': {date: '2026-11-01', values: {ppf: 500000}}});
  let r = sell([], bal, {inv: 'ppf', got: 600000, cost: 400000});
  assert.deepEqual(plain(r.plan), {V: 500000, B: 500000, take: 400000, left: 100000}, 'without the tick, the first balance counts as money put in');
  r = sell([], bal, {inv: 'ppf', got: 600000, cost: 400000, all: true});
  assert.equal(r.X.latest.ppf.v, 0);
  assert.equal(r.T.inc, 200000);
  assert.equal(r.X.latest.b1.v, 700000);
});

test('editing a sale works from the value before it, so the figures do not shift', () => {
  const bal = Object.assign({}, bank, {'2026-12-05': {date: '2026-12-05', values: {mf: 60000}}});
  const r = sell([putIn('p1', '2026-12-01', 50000)], bal, {got: 60000, cost: 50000});
  const again = r.f.redeemPlan(r.X, 'mf', 50000, false, r.t.id);
  assert.deepEqual(plain(again), plain(r.plan));
});

test('a sale typed before the value was recorded is inside that record (the override rule)', () => {
  // Sold on 10 Dec at noon; on 11 Dec the fund's value was recorded as 0. The sale is inside the record: no double take.
  const bal = Object.assign({}, bank, {'2026-12-11': {date: '2026-12-11', values: {mf: 0, 'time:mf': Date.parse('2026-12-11T09:00:00+05:30')}}});
  const r = sell([putIn('p1', '2026-12-01', 50000)], bal, {got: 60000, cost: 50000});
  assert.equal(r.X.latest.mf.v, 0);
});

test('storage: one row in the Entries tab, Card column "inv:<id>|<put in>|<taken off>"', () => {
  const f = X.load(SRC, ['r2', 'INV_PFX', 'invSplit', 'invPack', 'txnBody'], {Date, String});
  const t = {id: 'r1', date: '2026-12-10', amount: 60000, cat: 'redeem', acct: 'b1', inv: 'mf', cost: 50000, take: 60000, refund: true, at: 5};
  assert.equal(f.invPack(t), 'inv:mf|50000|60000');
  assert.equal(f.invPack({inv: 'mf'}), 'inv:mf', 'money put in is stored exactly as before');
  const back = plain(f.txnBody({id: 'r1', date: '2026-12-10', amount: 60000, cat: 'redeem', acct: 'b1', card: 'inv:mf|50000|60000', refund: true, at: 5}));
  assert.equal(back.inv, 'mf'); assert.equal(back.cost, 50000); assert.equal(back.take, 60000); assert.equal(back.card, '');
  assert.equal(plain(f.txnBody(back)).cost, 50000, 'reading it twice changes nothing');
  assert.equal(plain(f.txnBody({id: 'x', card: 'inv:mf'})).cost, undefined, 'an older investment entry has no extra figures');
  assert.match(X.fn(SRC, 'flush'), /card: invPack\(o\.txn\)/, 'flush sends it in the Card column');
  assert.match(X.fn(SRC, 'saveEntry'), /refund: inv \? false : rd \? true : refund/, 'saved with refund on, which older apps read as money coming in');
});

const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
const OLD_GS = require('node:child_process').execFileSync('git', ['show', 'afdaf22:apps-script/Code.gs'], {cwd: X.ROOT, encoding: 'utf8'});
const OLD_APP = require('node:child_process').execFileSync('git', ['show', 'afdaf22:index.html'], {cwd: X.ROOT, encoding: 'utf8', maxBuffer: 64 << 20});
const ROW = {id: 'r1', date: '2026-12-10', amount: 60000, cat: 'redeem', acct: 'b1', card: 'inv:mf|50000|60000', refund: true, note: 'sold', at: Date.parse('2026-12-10T12:00:00+05:30')};

test('the row goes through the new script and the live (afdaf22) script unchanged', () => {
  for (const [label, code, props] of [['new', null, {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/'}], ['live', OLD_GS, {}]]) {
    const gas = loadCode({code, tabs: {Users: USERS}, props: Object.assign({'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})}, props)});
    const r = gas.post({session: 'tok', ops: [{t: 'config', config: CFG()}, {t: 'txn', txn: ROW}]});
    assert.equal(r.ok, true, label + ': ' + JSON.stringify(r));
    const back = r.data.txns.find(t => t.id === 'r1');
    assert.equal(back.card, 'inv:mf|50000|60000', label + ' script keeps the Card column');
    assert.equal(back.refund, true, label);
    assert.equal(back.amount, 60000, label);
    const row = gas.ss.tab('Entries').find(x => x[0] === 'r1');
    assert.equal(row[4], 'Investment redeemed', label + ': the sheet shows the category by name');
  }
});

test('the live app (afdaf22) reads the row: the bank goes up by what was received, nothing breaks, and it sends the row back unchanged', () => {
  const names = ['pad', 'ymd', 'parseYmd', 'r2', 'cycleKeyOf', 'TIME_KEY', 'owedVal', 'isLiveAcct', 'afterRecord', 'countsLive', 'acctResolver',
    'isCardPay', 'isInvest', 'isAtm', 'moneyMoves', 'cycleTotals', 'ctx', 'INV_PFX', 'txnBody'].filter(n => X.findFunction(OLD_APP, n) || X.findDecl(OLD_APP, n));
  const old = X.load(OLD_APP, ['INV_PFX', 'txnBody'], {Date, String});
  const t = plain(old.txnBody(ROW));
  assert.equal(t.inv, 'mf|50000|60000', 'the live app keeps everything after "inv:" as it is');
  assert.equal('inv:' + t.inv, ROW.card, 'and its flush sends back exactly the same Card column');
  assert.match(X.fn(OLD_APP, 'flush'), /card: INV_PFX \+ o\.txn\.inv/);
  const cfg = CFG(); cfg.categories = cfg.categories.filter(c => true);
  const sb = {state: {config: cfg, cycles: {x: {txns: {r1: t, p1: putIn('p1', '2026-12-01', 50000)}}}, balances: bank}, todayStr: () => TODAY, startDay: () => 25,
    Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt};
  const f = X.load(OLD_APP, names, sb); Object.assign(sb, f);
  const Xo = f.ctx();
  assert.equal(Xo.latest.b1.v, 110000, 'the live app moves the bank the same way');
  const T = f.cycleTotals(Xo.byCycle['2026-12'], Xo);
  assert.equal(T.exp, 0, 'nothing counts as spending on the live app');
  assert.equal(T.inc, 0, 'the live app shows no profit (it does not know the figures)');
});

test('the Add entry form: the investment, the bank it went into and what was put in', () => {
  const save = X.fn(SRC, 'saveEntry'), pay = X.fn(SRC, 'renderPay');
  assert.match(save, /Choose the investment the money came from/);
  assert.match(save, /Type the amount you originally put in/);
  assert.match(save, /redeemPlan\(X, payInv, rdC, \$\('#eRdAll'\)\.checked, editing && editing\.id\)\.take/);
  assert.match(pay, /\$\('#eRdBox'\)\.hidden = !rd/);
  assert.match(pay, /rdHint\(X, invA, date\)/);
  assert.match(SRC, /id="eRdCost"/);
  assert.match(SRC, /Took it all out \(nothing left in it\)/);
  // The Income breakdown lists the profit, so its lines add up to the Income figure.
  assert.match(X.fn(SRC, 'whyBuild'), /'Profit on ' : 'Loss on '/);
});

test('the Owner\'s phone adds the category once, next to Investment', () => {
  const saved = [];
  const state = {config: {categories: [{id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'}], accounts: []}, dirty: false};
  const sb = {state, Sync: {me: {role: 'Owner'}}, API: {saveConfig: c => { saved.push(c); state.config = c; }}, clone: o => JSON.parse(JSON.stringify(o)), newId: () => 'n1'};
  const f = X.load(SRC, ['ensureInvestCat'], sb);
  f.ensureInvestCat(); f.ensureInvestCat();
  assert.equal(saved.length, 1);
  const c = plain(saved[0].categories.find(x => x.role === 'redeem'));
  assert.deepEqual(c, {id: 'redeem', name: 'Investment redeemed', type: 'Transfer', role: 'redeem', group: '', budget: 0});
  assert.doesNotMatch(c.name, /card|\batm\b|cash withdraw/i, 'the live app’s name rules must not take it for a card payment or ATM cash');
});
