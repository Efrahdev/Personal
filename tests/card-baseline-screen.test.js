'use strict';
/* Phase 2 (P2.5): the Card baselines screen's own logic. The date it suggests, the figures it pre-fills, the checks on
   what you type, the preview line, and the row it saves. Runs the real functions from index.html. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const ms = s => Date.parse(s + '+05:30');
const spend = (id, date, amount) => ({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: ms('2026-12-01T09:00:00')});
const pay = (id, date, amount) => ({id, date, amount, cat: 'cardpay', card: 'c1', acct: 'b1', tag: '', at: ms('2026-12-01T09:00:00')});
const NAMES = ['INR', 'rs', 'MON', 'fmtDay', 'fmtDate', 'fmtDM', 'parseSigned', 'newId', 'cbDefaultDate', 'cbBilled', 'cbGuess', 'cbRead', 'cbPreview', 'cbRecord', 'cbAmt'];
const mk = (opt = {}) => { const l = ledger(Object.assign({cards: [opt.card || CARD], names: NAMES, sandbox: {Intl}}, opt)); return l; };

test('the suggested day is the last Stmt Date before today', () => {
  const {sb} = mk();
  assert.equal(sb.cbDefaultDate(CARD, '2026-12-11'), '2026-12-05');
  assert.equal(sb.cbDefaultDate(CARD, '2026-12-05'), '2026-11-05', 'on a Stmt Date the bill is still being made, so the one before');
  assert.equal(sb.cbDefaultDate(CARD, '2026-12-04'), '2026-11-05');
  assert.equal(sb.cbDefaultDate(Object.assign({}, CARD, {stmtDay: 31}), '2026-12-11'), '2026-11-30', 'a 31st Stmt Date in a 30-day month');
});

test('the amount is pre-filled with what the app thinks was owed then; billed is split only off a Stmt Date', () => {
  const {sb, ctx} = mk(), X = ctx([spend('a', '2026-10-20', 5000), pay('b', '2026-11-01', 3000), spend('c', '2026-11-07', 900), spend('d', '2026-11-10', 400)]);
  const g = sb.cbGuess(CARD, X, '2026-11-05');
  assert.equal(g.owed, 2000); assert.equal(g.onSd, true); assert.equal(g.billed, 2000);
  const h = sb.cbGuess(CARD, X, '2026-11-08');
  assert.equal(h.owed, 2900); assert.equal(h.onSd, false);
  assert.equal(h.unb, 900, 'spends after the 5 Nov bill, up to and including 8 Nov');
  assert.equal(h.billed, 2000);
  assert.equal(sb.cbBilled(500, 900), 0, 'never below 0');
  assert.equal(sb.cbBilled(-200, 0), -200, 'in credit: all of it on the bill');
});

test('what you type is checked: a day after today, no amount, billed more than owed', () => {
  const {sb} = mk(), T = '2026-12-11';
  assert.match(sb.cbRead(CARD, {date: '2026-12-12', owed: '100'}, T).err, /today or an earlier day/);
  assert.match(sb.cbRead(CARD, {date: '', owed: '100'}, T).err, /Pick the day/);
  assert.match(sb.cbRead(CARD, {date: '2026-12-05', owed: ''}, T).err, /Type what you owed/);
  assert.match(sb.cbRead(CARD, {date: '2026-12-05', owed: 'abc'}, T).err, /Type what you owed/);
  assert.match(sb.cbRead(CARD, {date: '2026-12-08', owed: '1000', billed: '1500'}, T).err, /more than what you owed/);
  const ok = sb.cbRead(CARD, {date: '2026-12-05', owed: '41,250.50', billed: '99'}, T);
  assert.equal(ok.owed, 41250.5); assert.equal(ok.billed, '', 'on a Stmt Date all of it is that bill, whatever is in the billed box');
  assert.equal(sb.cbRead(CARD, {date: '2026-12-08', owed: '₹1,000', billed: '600'}, T).billed, 600);
  assert.equal(sb.cbRead(CARD, {date: '2026-12-08', owed: '-300', billed: '600'}, T).owed, -300, 'a card in credit can have a baseline');
});

test('the preview: owed before and after, entries inside and after, typed figures inside', () => {
  const cardfix = {c1: {fix: {'2026-10-05': 5100, '2026-12-05': 999}}};
  const {sb, ctx} = mk({cardfix}), X = ctx([spend('a', '2026-10-20', 5000), pay('b', '2026-11-01', 3000), spend('c', '2026-11-07', 900), spend('d', '2026-12-08', 400)]);
  const r = sb.cbPreview(CARD, X, {date: '2026-11-05', owed: '41250'}, ms('2026-12-11T10:00:00'));
  assert.ok(!r.err, r.err);
  assert.equal(r.after, 41250 + 999 + 400, 'the baseline, the 5 Dec bill at its typed 999 (after the baseline, so it applies), and 8 Dec');
  assert.match(r.text, /^Owed now ₹[\d,]+ → ₹42,649\./);
  assert.match(r.text, /2 entries dated on or before 5 Nov \(₹5,000 spent, ₹3,000 paid\) are inside the baseline\./);
  assert.match(r.text, /2 entries after it count\./);
  assert.match(r.text, /1 old typed bill figure is now inside the baseline\./);
  const off = sb.cbPreview(CARD, X, {date: '2026-11-08', owed: '3000', billed: '2100'}, ms('2026-12-11T10:00:00'));
  assert.match(off.text, /billed part goes on the bill of 5 Nov, the rest on the bill of 5 Dec/);
  assert.equal(sb.cbPreview(CARD, X, {date: '2027-01-01', owed: '1'}).err.length > 0, true);
});

test('the preview equals what the card shows once the row is saved', () => {
  const txns = [spend('a', '2026-10-20', 5000), pay('b', '2026-11-01', 3000), spend('c', '2026-11-07', 900), pay('p', '2026-11-20', 2000), spend('d', '2026-12-08', 400)];
  const {sb, ctx} = mk(), X = ctx(txns), now = ms('2026-12-11T10:00:00');
  const r = sb.cbPreview(CARD, X, {date: '2026-11-08', owed: '3500', billed: '2600'}, now);
  const rec = sb.cbRecord(CARD, r.v, '  statement  ', now);
  assert.equal(rec.card, 'c1'); assert.equal(rec.date, '2026-11-08'); assert.equal(rec.owed, 3500); assert.equal(rec.billed, 2600); assert.equal(rec.note, 'statement'); assert.equal(rec.at, now);
  assert.ok(rec.id && typeof rec.id === 'string');
  const saved = mk({bases: [rec]}), L = saved.sb.cardLedger(CARD, saved.ctx(txns));
  assert.equal(L.owed, r.after, 'preview after = owed once saved');
  assert.equal(L.owed, 3500 - 2000 + 400);
  assert.equal(L.base.id, rec.id);
});

test('the Card baselines list: a form for a card with none, a button for a card with one', () => {
  const B = {id: 'B1', card: 'c2', date: '2026-11-05', owed: 1200, billed: '', at: ms('2026-12-10T10:00:00'), note: 'Nov statement'};
  const C2 = {id: 'c2', name: 'Amex', stmtDay: 5, dueDay: 25};
  const l = ledger({cards: [CARD, C2], bases: [B], names: NAMES.concat(['esc', 'CB', 'cbDraft', 'cbBaseText', 'DC_OLD_STMTS', 'stmtsSince', 'dcBaseItems', 'cbHtml']), sandbox: {Intl, Set}});
  const html = l.sb.cbHtml(l.ctx([spend('a', '2026-11-20', 300)]));
  assert.match(html, /Card baselines/);
  assert.match(html, /1 card needs one/); // P3.6: a card with entries and no baseline
  assert.match(html, /data-act="ck-ok" data-key="nobase:c1"/, 'Not needed hides it from Data check');
  assert.match(html, /<details id="cbSec" open>/, 'open while a card has none');
  assert.match(html, /id="cb-d-c1"[^>]*value="2026-12-05"/, 'the form for the card with none, on its last Stmt Date');
  assert.match(html, /id="cb-o-c1"[^>]*value="300"/, 'pre-filled with what the app thinks was owed then');
  assert.match(html, /Baseline: ₹1,200 owed on 5 Nov 2026 · set 10 Dec · Nov statement/);
  assert.match(html, /data-act="cb-open" data-card="c2"/);
  assert.doesNotMatch(html, /id="cb-d-c2"/, 'no form for a card that has one until you ask');
  l.sb.CB.open.c2 = true;
  assert.match(l.sb.cbHtml(l.ctx([])), /id="cb-d-c2"[^>]*value="2026-12-05"/);
});
