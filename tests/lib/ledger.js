'use strict';
/* The app's real card ledger (cardLedger and the date helpers it uses), pulled out of index.html by name and run in
   Node's vm with a fixed "today". Extra names can be loaded into the same sandbox. */
const X = require('./extract');

const BASE = ['pad', 'ymd', 'parseYmd', 'lastDay', 'clampDay', 'dayOf', 'addDays', 'r2', 'stmtFor', 'stepStmt', 'dueFor', 'PAID_EPS', 'dueOf',
  'cardList', 'cardBase', 'ADJ_TAG', 'isCardAdj', 'namesDecide', 'isCardPay', 'cardLedger', 'cardOwedAsOf'];

// cm: categories by id. Card payments and card adjustments as the app makes them.
const CM = {
  groc: {id: 'groc', name: 'Groceries', type: 'Expense'},
  cardpay: {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'},
  cardadj: {id: 'cardadj', name: 'Card bill adjustment', type: 'Transfer', role: 'cardadj'}
};

function ledger(opt = {}) {
  const today = opt.today || '2026-12-11';
  const sb = Object.assign({
    state: {config: {cards: opt.cards || [], categories: Object.values(CM)}, cardfix: opt.cardfix || {}, bases: opt.bases || []},
    ADJ_TAG: 'Adjustment', todayStr: () => today, Math, Date, String, Number, Array, Object, JSON, parseInt, isFinite
  }, opt.sandbox || {});
  const f = X.load(X.read('index.html'), BASE.concat(opt.names || []), sb);
  Object.assign(sb, f);
  const ctx = txns => ({txns, cm: CM, typeOf: t => (CM[t.cat] || {}).type || 'Expense'});
  return {sb, f, ctx, today, CM};
}

module.exports = {ledger, CM};
