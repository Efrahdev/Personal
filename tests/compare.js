#!/usr/bin/env node
'use strict';
/* A tool, not a test (run by hand, not by `node --test`): runs the OLD engine (index.html at git afdaf22, the code
   the live app runs) and the NEW engine (index.html here) on one backup file, and prints what differs, per card,
   per bank or cash account, and per month. Nothing is written anywhere.
     node tests/compare.js backup.json [--old <git ref>] [--today YYYY-MM-DD]
   Before any baseline is typed, the only differences expected are entries dated after today (scheduled) and the
   savings definition (closed months: income − spent). Anything else is worth a look. */
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const X = require('./lib/extract');

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!file) { console.error('Usage: node tests/compare.js backup.json [--old <git ref>] [--today YYYY-MM-DD]'); process.exit(2); }
const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
const ref = opt('--old') || 'afdaf22', today = opt('--today') || (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date());

// Every name either engine may need; a name one of them does not have is left out for that one.
const NAMES = ['pad', 'ymd', 'parseYmd', 'dayDiff', 'r2', 'lastDay', 'clampDay', 'dayOf', 'addDays', 'startDay', 'cycleKeyOf', 'cycleRange', 'elapsed', 'TIME_KEY', 'owedVal', 'isLiveAcct',
  'afterRecord', 'isSched', 'countsLive', 'acctResolver', 'namesDecide', 'isCardPay', 'isInvest', 'isRedeem', 'rdCost', 'rdTake', 'rdProfit', 'isDisc', 'DISC_YEAR', 'discBudget', 'discYear', 'isAtm', 'moneyMoves', 'cycleTotals', 'ctx',
  'stmtFor', 'stepStmt', 'dueFor', 'PAID_EPS', 'dueOf', 'cardList', 'cardBase', 'ADJ_TAG', 'isCardAdj', 'cardLedger', 'cardOwedAsOf',
  'isLumpy', 'budgetVer', 'budgetFor', 'budgetOf', 'cycleOutlook'];
function engine(src, label) {
  const names = NAMES.filter(n => X.findFunction(src, n) || X.findDecl(src, n));
  const state = {config: backup.config, cycles: backup.cycles || {}, balances: backup.balances || {}, cardfix: backup.cardfix || {}, bases: backup.bases || [], openHist: {}};
  const sb = {state, todayStr: () => today, Math, Date, Object, String, Number, Array, JSON, isFinite, parseInt, parseFloat, Set, Map, console};
  const f = X.load(src, names, sb); Object.assign(sb, f);
  const Xc = f.ctx(), out = {cards: {}, accts: {}, months: {}};
  (f.cardList ? f.cardList() : backup.config.cards || []).forEach(k => { const L = f.cardLedger(k, Xc); out.cards[k.name] = {owed: L.owed, dueNow: L.dueNow, next: L.nextSt ? L.nextSt.left : 0}; });
  Object.entries(Xc.latest).forEach(([id, v]) => { const a = Xc.am[id]; out.accts[a ? a.name : id] = v.v; });
  Object.keys(Xc.byCycle).sort().forEach(k => { const T = f.cycleTotals(Xc.byCycle[k], Xc), O = f.cycleOutlook ? f.cycleOutlook(T, k) : null;
    out.months[k] = {income: T.inc, spent: T.exp, saved: O ? O.saved : null}; });
  out.missing = NAMES.filter(n => !names.includes(n)); out.label = label;
  return out;
}
const oldSrc = execFileSync('git', ['show', ref + ':index.html'], {cwd: X.ROOT, encoding: 'utf8', maxBuffer: 64 << 20});
const A = engine(oldSrc, 'old (' + ref + ')'), B = engine(X.read('index.html'), 'new');
const rs = v => v == null ? '—' : (v < 0 ? '−' : '') + '₹' + Math.round(Math.abs(v)).toLocaleString('en-IN');
let n = 0;
function section(title, a, b, fields) {
  const keys = [...new Set(Object.keys(a).concat(Object.keys(b)))].sort(), rows = [];
  keys.forEach(k => { const x = a[k], y = b[k];
    fields.forEach(fl => { const vx = fl ? x && x[fl] : x, vy = fl ? y && y[fl] : y;
      if (vx == null && vy == null) return;
      if (vx == null || vy == null || Math.abs(vx - vy) >= 0.5) rows.push('  ' + k + (fl ? ' · ' + fl : '') + ': ' + rs(vx) + ' → ' + rs(vy) + (vx != null && vy != null ? '  (' + (vy - vx >= 0 ? '+' : '−') + rs(Math.abs(vy - vx)).slice(1) + ')' : '')); }); });
  console.log('\n' + title + (rows.length ? ' · ' + rows.length + ' differ' : ' · same'));
  rows.forEach(r => console.log(r)); n += rows.length;
}
console.log('Comparing ' + A.label + ' with ' + B.label + ' on ' + file + ', as of ' + today + (B.cards && (backup.bases || []).some(b => !b.removed) ? ' (this backup has card baselines)' : ''));
section('Cards', A.cards, B.cards, ['owed', 'dueNow', 'next']);
section('Bank and cash balances', A.accts, B.accts, ['']);
section('Months', A.months, B.months, ['income', 'spent', 'saved']);
if (A.missing.length) console.log('\n(old engine has no ' + A.missing.join(', ') + ')');
console.log('\n' + (n ? n + ' differences.' : 'No differences.'));
