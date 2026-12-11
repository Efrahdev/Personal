#!/usr/bin/env node
'use strict';
/* A tool, not a test (run by hand, not by `node --test`): runs the OLD engine (index.html at git afdaf22, the code
   the live app runs) and the NEW engine (index.html here) on one backup file, and prints what differs, per card,
   per bank or cash account, and per month. Nothing is written anywhere.
     node tests/compare.js backup.json [--old <git ref>] [--today YYYY-MM-DD]
   tests/live-compare.test.js also uses it (compare()), on a backup shaped like the live app's.
   Before any baseline is typed, the only differences expected are: entries dated after today (scheduled: they move
   no balance or card until their day), Discretionary leaving each month's Spent and Saved (and the average spend
   behind months of cover), the savings definition of the open month, once a yearly Discretionary budget is set what
   is left of it coming off Liquid money and Net worth, and redeem entries (profit in income, the investment down by
   the share sold). Anything else is worth a look. */
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const X = require('./lib/extract');

// Every name either engine may need; a name one of them does not have is left out for that one.
const NAMES = ['pad', 'ymd', 'parseYmd', 'dayDiff', 'r2', 'lastDay', 'clampDay', 'dayOf', 'addDays', 'startDay', 'cycleKeyOf', 'cycleRange', 'elapsed', 'TIME_KEY', 'owedVal', 'isLiveAcct',
  'afterRecord', 'isSched', 'countsLive', 'acctResolver', 'namesDecide', 'isCardPay', 'isInvest', 'isRedeem', 'rdCost', 'rdTake', 'rdProfit', 'isDisc', 'DISC_YEAR', 'discBudget', 'discYear', 'isAtm', 'moneyMoves', 'cycleTotals', 'ctx',
  'stmtFor', 'stepStmt', 'dueFor', 'PAID_EPS', 'dueOf', 'cardList', 'cardBase', 'ADJ_TAG', 'isCardAdj', 'cardLedger', 'cardOwedAsOf',
  'isLumpy', 'budgetVer', 'budgetFor', 'budgetOf', 'cycleOutlook', 'budgetLeft', 'avgSpend', 'wealthCalc'];
function engine(src, label, backup, today) {
  backup = JSON.parse(JSON.stringify(backup)); // each engine its own copy, so neither sees what the other changed
  const names = NAMES.filter(n => X.findFunction(src, n) || X.findDecl(src, n));
  const state = {config: backup.config, cycles: backup.cycles || {}, balances: backup.balances || {}, cardfix: backup.cardfix || {}, bases: backup.bases || [], openHist: {}};
  const sb = {state, todayStr: () => today, Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt, parseFloat, Set, Map, console};
  const f = X.load(src, names, sb); Object.assign(sb, f);
  const Xc = f.ctx(), out = {cards: {}, accts: {}, months: {}};
  (f.cardList ? f.cardList() : backup.config.cards || []).forEach(k => { const L = f.cardLedger(k, Xc); out.cards[k.name] = {owed: L.owed, dueNow: L.dueNow, next: L.nextSt ? L.nextSt.left : 0}; });
  Object.entries(Xc.latest).forEach(([id, v]) => { const a = Xc.am[id]; out.accts[a ? a.name : id] = v.v; });
  Object.keys(Xc.byCycle).sort().forEach(k => { const T = f.cycleTotals(Xc.byCycle[k], Xc), O = f.cycleOutlook ? f.cycleOutlook(T, k) : null;
    out.months[k] = {income: T.inc, spent: T.exp, saved: O ? O.saved : null, 'Discretionary kept out of Spent': T.disc}; });
  // The Overview's headline figures (Liquid money, Net worth) and what goes into them.
  const W = f.wealthCalc(Xc);
  out.totals = {'Liquid money': {v: W.liquid}, 'Net worth': {v: W.nw}, 'Liabilities (incl. cards)': {v: W.debts}, 'Budget still to spend this month': {v: W.bl.left},
    'Discretionary still to spend this year': {v: W.dy ? W.dy.reserve : null}, 'Average monthly spend (months of cover)': {v: W.sp.v}};
  out.missing = NAMES.filter(n => !names.includes(n)); out.label = label;
  return out;
}
const SECTIONS = [['Cards', 'cards', ['owed', 'dueNow', 'next']], ['Bank and cash balances', 'accts', ['']],
  ['Months', 'months', ['income', 'spent', 'saved', 'Discretionary kept out of Spent']], ['Overview totals, as of today', 'totals', ['v']]];
// Every figure that differs: {section, key, field, old, new}. A figure only one engine has, and zero there, did not move.
function compare(backup, o = {}) {
  const ref = o.ref || 'afdaf22', today = o.today;
  const oldSrc = execFileSync('git', ['show', ref + ':index.html'], {cwd: X.ROOT, encoding: 'utf8', maxBuffer: 64 << 20});
  const A = engine(oldSrc, 'old (' + ref + ')', backup, today), B = engine(o.newSrc || X.read('index.html'), 'new', backup, today), diffs = [];
  SECTIONS.forEach(([title, part, fields]) => {
    const a = A[part], b = B[part];
    [...new Set(Object.keys(a).concat(Object.keys(b)))].sort().forEach(k => { const x = a[k], y = b[k];
      fields.forEach(fl => { const vx = fl ? x && x[fl] : x, vy = fl ? y && y[fl] : y;
        if (vx == null && vy == null) return;
        if ((vx == null && !vy) || (vy == null && !vx)) return;
        if (vx == null || vy == null || Math.abs(vx - vy) >= 0.5) diffs.push({section: title, key: k, field: fl && fl !== 'v' ? fl : '', old: vx, new: vy}); }); });
  });
  return {A, B, diffs};
}
module.exports = {compare};

if (require.main === module) {
  const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
  if (!file) { console.error('Usage: node tests/compare.js backup.json [--old <git ref>] [--today YYYY-MM-DD]'); process.exit(2); }
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ref = opt('--old') || 'afdaf22', today = opt('--today') || (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date());
  const {A, B, diffs} = compare(backup, {ref, today});
  const rs = v => v == null ? '—' : (v < 0 ? '−' : '') + '₹' + Math.round(Math.abs(v)).toLocaleString('en-IN');
  console.log('Comparing ' + A.label + ' with ' + B.label + ' on ' + file + ', as of ' + today + ((backup.bases || []).some(b => !b.removed) ? ' (this backup has card baselines)' : ''));
  SECTIONS.forEach(([title]) => {
    const rows = diffs.filter(d => d.section === title);
    console.log('\n' + title + (rows.length ? ' · ' + rows.length + ' differ' : ' · same'));
    rows.forEach(d => console.log('  ' + d.key + (d.field ? ' · ' + d.field : '') + ': ' + rs(d.old) + ' → ' + rs(d.new) + (d.old != null && d.new != null ? '  (' + (d.new - d.old >= 0 ? '+' : '−') + rs(Math.abs(d.new - d.old)).slice(1) + ')' : '')));
  });
  if (A.missing.length) console.log('\n(old engine has no ' + A.missing.join(', ') + ')');
  console.log('\n' + (diffs.length ? diffs.length + ' differences.' : 'No differences.'));
}
