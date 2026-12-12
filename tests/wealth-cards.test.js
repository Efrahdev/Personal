'use strict';
/* Wealth: the credit cards shortcut card (Dec 2026). It sums the cards like the Card bills header, names the bill to pay
   next with its card and date, takes its colour from that bill's urgency, hides with no cards and opens Card bills.
   Runs the real functions from index.html with the real card ledger. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const HDFC = {id: 'c1', name: 'HDFC Regalia ··1234', stmtDay: 5, dueDay: 25};
const AXIS = {id: 'c2', name: 'Axis Magnus', stmtDay: 20, dueDay: 8};
const ms = s => Date.parse(s + '+05:30');
const spend = (id, card, date, amount) => ({id, date, amount, cat: 'groc', card, acct: '', tag: '', at: ms('2026-11-01T09:00:00')});
const pay = (id, card, date, amount) => ({id, date, amount, cat: 'cardpay', card, acct: 'b1', tag: '', at: ms('2026-11-01T09:00:00')});
const NAMES = ['INR', 'rs', 'MON', 'fmtDay', 'fmtDM', 'dayDiff', 'stStatus', 'esc', 'WC_BANK', 'wcSplit', 'BRAND_C', 'BRAND_MARK', 'brandOf', 'ovBadge', 'wxCardSum', 'wxCardHtml'];
function run(cards, txns, today) {
  const {sb, ctx} = ledger({cards, names: NAMES, today, sandbox: {Intl, V: {rows: []}}});
  const X = ctx(txns), Ls = cards.map(c => sb.cardLedger(c, X));
  return {sb, Ls};
}

test('no cards: nothing is drawn', () => {
  const {sb} = run([], [], '2026-12-12');
  assert.equal(sb.wxCardHtml([]), '');
});

test('nothing owed: All clear, green, no bar', () => {
  const {sb, Ls} = run([HDFC], [], '2026-12-12');
  const S = sb.wxCardSum(Ls);
  assert.equal(S.owed, 0); assert.equal(S.tone, 'good'); assert.equal(S.line, 'All clear');
  const h = sb.wxCardHtml(Ls);
  assert.match(h, /href="#cards"/); assert.match(h, /t-good/); assert.doesNotMatch(h, /wx-cc-bar/); assert.doesNotMatch(h, /wx-cc-pill/);
});

test('a bill due within 5 days is amber and names the card without its last four digits', () => {
  // HDFC: 5 Dec statement holds the 20 Nov spend, due 25 Dec. On 21 Dec it is due in 4 days.
  const {sb, Ls} = run([HDFC], [spend('a', 'c1', '2026-11-20', 12400), spend('b', 'c1', '2026-12-10', 600)], '2026-12-21');
  const S = sb.wxCardSum(Ls);
  assert.equal(S.tone, 'warn');
  assert.equal(S.line, 'Pay ₹12,400 to HDFC Regalia by 25 Dec');
  assert.equal(S.dueNow, 12400); assert.equal(S.owed, 13000);
  assert.equal(S.dueNow + S.nextAmt + S.laterAmt, S.owed, 'the bar splits exactly what is owed');
  const h = sb.wxCardHtml(Ls);
  assert.match(h, /t-warn/); assert.match(h, /Due in 4 days/); assert.match(h, /class="b1"/); assert.match(h, /class="b2"/);
});

test('an overdue bill is red; a bill further off is calm; the earliest due bill is the one named', () => {
  const tx = [spend('a', 'c1', '2026-11-20', 5000), spend('b', 'c2', '2026-11-10', 3000)];
  // Axis: 20 Nov statement, due 8 Dec. HDFC: 5 Dec statement, due 25 Dec.
  const late = run([HDFC, AXIS], tx, '2026-12-12');
  const S = late.sb.wxCardSum(late.Ls);
  assert.equal(S.tone, 'bad'); assert.equal(S.line, 'Pay ₹3,000 to Axis Magnus by 8 Dec'); assert.equal(S.more, 1);
  assert.match(late.sb.wxCardHtml(late.Ls), /Overdue by 4 days · \+1 more/);
  const calm = run([HDFC], [tx[0]], '2026-12-12');
  assert.equal(calm.sb.wxCardSum(calm.Ls).tone, 'calm');
});

test('a bill paid off leaves only the next statement building up', () => {
  const {sb, Ls} = run([HDFC], [spend('a', 'c1', '2026-11-20', 5000), pay('p', 'c1', '2026-12-08', 5000), spend('c', 'c1', '2026-12-09', 700)], '2026-12-12');
  const S = sb.wxCardSum(Ls);
  assert.equal(S.tone, 'good'); assert.equal(S.dueNow, 0); assert.equal(S.owed, 700);
  assert.equal(S.line, 'Nothing to pay now · next statement 5 Jan');
});
