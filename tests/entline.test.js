'use strict';
/* Phase 2 (P2.12): a line in a breakdown says where an investment's money went: "HDFC Arhaan → PPF". */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const f = X.load(X.read('index.html'), ['entLine'], {cardName: id => 'Card ' + id, fmtDM: d => d.slice(5)});
const Xc = {cm: {invest: {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'}, groc: {id: 'groc', name: 'Groceries', type: 'Expense'}},
  am: {b1: {id: 'b1', name: 'HDFC Arhaan'}, ppf: {id: 'ppf', name: 'PPF'}}};

test('an investment line names the bank and where the money went', () => {
  assert.equal(f.entLine({date: '2026-12-01', cat: 'invest', acct: 'b1', inv: 'ppf', amount: 5000}, Xc, 5000).sub, '12-01 · HDFC Arhaan → PPF');
});
test('with no bank, only the arrow and the investment; other lines as before', () => {
  assert.equal(f.entLine({date: '2026-12-01', cat: 'invest', acct: '', inv: 'ppf', amount: 1}, Xc, 1).sub, '12-01 · → PPF');
  assert.equal(f.entLine({date: '2026-12-01', cat: 'groc', acct: 'b1', amount: 1}, Xc, 1).sub, '12-01 · HDFC Arhaan');
  assert.equal(f.entLine({date: '2026-12-01', cat: 'groc', acct: 'cash', amount: 1}, Xc, 1).sub, '12-01 · Cash');
  assert.equal(f.entLine({date: '2026-12-01', cat: 'groc', acct: '', card: 'c1', amount: 1, note: 'Milk'}, Xc, 1).sub, '12-01 · Groceries · Card c1');
});
