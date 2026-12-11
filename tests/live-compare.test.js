'use strict';
/* Going live (Dec 2026): the old engine (git afdaf22, what the live app runs today) and the new one, on one backup shaped
   like the live app's export (no card baselines, no budget history, no yearly Discretionary budget), as of 11 Dec 2026.
   Only the intended figures may move, each for a reason named here. Uses tests/compare.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {compare} = require('./compare');

const TODAY = '2026-12-11';
function liveBackup() {
  const cfg = {cycleStartDay: 25, migrations: {roles: 1},
    categories: [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 12000, group: 'Variable'}, {id: 'rent', name: 'Rent', type: 'Expense', budget: 30000, group: 'Fixed'},
      {id: 'dine', name: 'Dining out', type: 'Expense', budget: 5000, group: 'Variable'}, {id: 'fuel', name: 'Fuel', type: 'Expense', budget: 4000, group: 'Variable'},
      {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0}, {id: 'sal', name: 'Salary', type: 'Income'}, {id: 'int', name: 'Interest', type: 'Income'},
      {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'}, {id: 'atm', name: 'Cash withdrawal', type: 'Transfer', role: 'atm'},
      {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'}],
    accounts: [{id: 'hdfc', name: 'HDFC Arhaan', cls: 'Bank', liquid: true}, {id: 'sbi', name: 'SBI Efrah', cls: 'Bank', liquid: true}, {id: 'cash', name: 'Cash', cls: 'Cash', liquid: true},
      {id: 'mf', name: 'Index fund', cls: 'Equity'}, {id: 'ppf', name: 'PPF', cls: 'Retirement'}, {id: 'car', name: 'Car loan', cls: 'Loan'}],
    cards: [{id: 'k1', name: 'Regalia', stmtDay: 5, dueDay: 25, limit: 300000}, {id: 'k2', name: 'Amex', stmtDay: 15, dueDay: 5, limit: 200000}]};
  const T = [];
  let n = 0;
  const add = (date, amount, cat, o = {}) => T.push(Object.assign({id: 't' + String(T.length + 1).padStart(3, '0'), date, amount, cat, at: Date.parse(date + 'T10:00:00+05:30') + (n++)}, o));
  for (const m of [9, 10, 11]) {
    const mm = String(m).padStart(2, '0'), m1 = String(m + 1).padStart(2, '0');
    add(`2026-${mm}-26`, 185000, 'sal', {acct: 'hdfc'}); add(`2026-${mm}-27`, 30000, 'rent', {acct: 'hdfc'}); add(`2026-${mm}-28`, 3200, 'groc', {card: 'k1'});
    add(`2026-${m1}-03`, 4100, 'groc', {card: 'k2'}); add(`2026-${m1}-08`, 2600, 'dine', {card: 'k1'}); add(`2026-${m1}-10`, 3000, 'atm', {acct: 'hdfc', into: 'cash'});
    add(`2026-${m1}-11`, 900, 'groc', {acct: 'cash'}); add(`2026-${m1}-14`, 2500, 'fuel', {card: 'k2'});
    add(`2026-${m1}-20`, 11000, 'cardpay', {acct: 'hdfc', card: 'k1'}); add(`2026-${m1}-22`, 7500, 'cardpay', {acct: 'sbi', card: 'k2'});
  }
  add('2026-10-18', 42000, 'disc', {card: 'k1', tag: 'Kashmir trip'}); add('2026-11-12', 65000, 'disc', {acct: 'hdfc', tag: 'Phone'}); add('2026-12-06', 8000, 'disc', {card: 'k2', tag: 'Gift'});
  add('2026-12-02', 50000, 'invest', {acct: 'hdfc', inv: 'mf'}); add('2026-12-04', 3600, 'groc', {card: 'k1'}); add('2026-12-07', 1800, 'dine', {acct: 'sbi'}); add('2026-12-09', 1250, 'int', {acct: 'sbi'});
  add('2026-12-15', 10000, 'invest', {acct: 'hdfc', inv: 'mf', note: 'SIP'}); add('2026-12-20', 2200, 'fuel', {card: 'k2'}); // typed ahead
  const cycles = {}, key = d => { const [y, m, dd] = d.split('-').map(Number); let yy = y, mm = m; if (dd >= 25) { mm++; if (mm > 12) { mm = 1; yy++; } } return yy + '-' + String(mm).padStart(2, '0'); };
  T.forEach(t => { const k = key(t.date), c = cycles[k] || (cycles[k] = {key: k, txns: {}}), b = Object.assign({}, t); delete b.id; c.txns[t.id] = b; });
  const bal = (date, values) => ({date, values});
  return {config: cfg, cycles, cardfix: {k1: {card: 'k1', fix: {'2026-11-05': 15400}}}, balances: {
    '2026-09-25': bal('2026-09-25', {hdfc: 210000, sbi: 64000, cash: 4000, mf: 820000, ppf: 610000, car: -420000}),
    '2026-10-25': bal('2026-10-25', {hdfc: 236000, sbi: 58000, cash: 3500, mf: 845000, ppf: 610000, car: -405000}),
    '2026-11-25': bal('2026-11-25', {hdfc: 228500, sbi: 51000, cash: 4200, mf: 861000, ppf: 640000, car: -390000}),
    '2026-12-01': bal('2026-12-01', {hdfc: 355000, 'time:hdfc': Date.parse('2026-12-01T21:00:00+05:30'), mf: 870000})}};
}
const moved = r => Object.fromEntries(r.diffs.map(d => [d.section + ' | ' + d.key + (d.field ? ' · ' + d.field : ''), Math.round(d.new - (d.old || 0))]));

/* Typed ahead (after 11 Dec): Regalia payment ₹11,000 on 20 Dec (HDFC), Amex payment ₹7,500 on 22 Dec (SBI), Amex
   fuel ₹2,500 on 14 Dec and ₹2,200 on 20 Dec, SIP ₹10,000 on 15 Dec (HDFC → Index fund). The old engine moved
   balances and cards for them already; the new one waits for the day. Discretionary: ₹42,000 (Oct), ₹65,000 (Nov),
   ₹8,000 (Dec) leave Spent. */
const SCHEDULED_AND_DISC = {
  'Cards | Regalia · owed': 11000, // the 20 Dec payment is not made yet
  'Cards | Regalia · dueNow': 6000, 'Cards | Regalia · next': 2600, // so the 5 Dec bill is still to pay, and the next one builds
  'Cards | Amex · owed': 2800, // +7,500 payment not made, −2,500 −2,200 spends not made
  'Cards | Amex · next': 5000,
  'Bank and cash balances | HDFC Arhaan': 21000, // 11,000 card payment + 10,000 SIP not out yet
  'Bank and cash balances | SBI Efrah': 7500, // card payment not out yet
  'Bank and cash balances | Index fund': -10000, // the SIP not in yet
  'Months | 2026-10 · spent': -42000, 'Months | 2026-10 · saved': 42000, 'Months | 2026-10 · Discretionary kept out of Spent': 42000,
  'Months | 2026-11 · spent': -65000, 'Months | 2026-11 · saved': 65000, 'Months | 2026-11 · Discretionary kept out of Spent': 65000,
  'Months | 2026-12 · spent': -8000, 'Months | 2026-12 · Discretionary kept out of Spent': 8000,
  'Months | 2026-12 · saved': 7200, // +8,000 Discretionary, −800: the open month now holds back what each category has left (₹800), not the whole budget
  'Overview totals, as of today | Average monthly spend (months of cover)': -53500, // the two closed months without Discretionary
  'Overview totals, as of today | Liabilities (incl. cards)': -13800, // the cards above
  'Overview totals, as of today | Liquid money': 14700, // +21,000 +7,500 banks −13,800 cards
  'Overview totals, as of today | Net worth': 4700 // liquid +14,700, Index fund −10,000
};

test('the live data as it is: only typed-ahead entries, Discretionary and the open month\'s savings move', () => {
  assert.deepEqual(moved(compare(liveBackup(), {today: TODAY})), SCHEDULED_AND_DISC);
});

test('once the owner sets a 2026 Discretionary budget, what is left of it comes off Liquid money and Net worth', () => {
  const b = liveBackup(); b.config.discHist = [{from: '2026', v: 150000}]; // spent in 2026: 42,000 + 65,000 + 8,000 = 1,15,000
  assert.deepEqual(moved(compare(b, {today: TODAY})), Object.assign({}, SCHEDULED_AND_DISC, {
    'Overview totals, as of today | Discretionary still to spend this year': 35000,
    'Overview totals, as of today | Liquid money': 14700 - 35000, 'Overview totals, as of today | Net worth': 4700 - 35000}));
});

test('a redeem entry made in the new app: profit in that month\'s income, the investment down by the share sold', () => {
  const b = liveBackup(); b.config.discHist = [{from: '2026', v: 150000}];
  b.config.categories.push({id: 'redeem', name: 'Investment redeemed', type: 'Transfer', role: 'redeem', group: '', budget: 0});
  b.cycles['2026-12'].txns.t900 = {date: '2026-12-10', amount: 27000, cat: 'redeem', acct: 'hdfc', inv: 'mf', cost: 25000, take: 26600, refund: true, at: Date.parse('2026-12-10T12:00:00+05:30')};
  const r = moved(compare(b, {today: TODAY}));
  // Both engines put ₹27,000 into HDFC. The old one never takes it out of the fund and counts no profit.
  assert.equal(r['Bank and cash balances | HDFC Arhaan'], 21000, 'HDFC moves only for the typed-ahead entries');
  assert.equal(r['Bank and cash balances | Index fund'], -10000 - 26600);
  assert.equal(r['Months | 2026-12 · income'], 2000, '₹27,000 received for ₹25,000 put in');
  assert.equal(r['Months | 2026-12 · saved'], 7200 + 2000);
  assert.equal(r['Overview totals, as of today | Net worth'], 4700 - 35000 - 26600);
  assert.equal(r['Overview totals, as of today | Liquid money'], 14700 - 35000, 'liquid money as without it: the bank got the money in both');
});
