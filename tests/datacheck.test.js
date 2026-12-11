'use strict';
/* Phase 3 (P3.6): Data check gathers everything that needs a tap. Each check is seeded with its own problem and must
   find it (and nothing on clean data): card baselines missing or old, entries whose category or account is gone, the
   category roles (asked once), card adjustments dated after today, guessed bank links, this phone's unsent changes,
   last failed save and script version. Runs the real functions from index.html with the real card ledger. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ledger, CM} = require('./lib/ledger');

const CARD = {id: 'c1', name: 'HDFC Regalia', stmtDay: 5, dueDay: 25};
const C2 = {id: 'c2', name: 'Amex', stmtDay: 10, dueDay: 28};
const ms = s => Date.parse(s + '+05:30');
const spend = (id, date, amount, extra) => Object.assign({id, date, amount, cat: 'groc', card: 'c1', acct: '', tag: '', at: ms('2026-12-01T09:00:00')}, extra);
const adj = (id, date, amount) => ({id, date, amount, cat: 'cardadj', card: 'c1', acct: '', tag: 'Adjustment', note: 'Owed now', at: ms('2026-10-01T09:00:00')});
const NAMES = ['INR', 'rs', 'MON', 'fmtDay', 'fmtDate', 'fmtDM', 'esc', 'byDateDesc', 'INV_CLASSES', 'INV_PFX', 'cnorm', 'nkey', 'isLiveAcct', 'isInvest', 'cardName',
  'cardFixUnused', 'cardCheck', 'guessedLinks', 'vaultBankIds', 'bankLinks', 'GS_NEED', 'gsOld', 'DC_OLD_STMTS', 'stmtsSince', 'dcBaseItems', 'dcGoneItems', 'dcRoleList', 'dcAdjItems', 'dcPhone',
  'discIds', 'DISC_YEAR', 'discBudget', 'dataCheck', 'DC_ROLE', 'dcFailText', 'dcSec', 'dcItem', 'dcGoneHtml', 'dcRolesHtml', 'dcAdjHtml', 'dcLinksHtml', 'dcPhoneHtml', 'dcCardsHtml'];
const ACCTS = [{id: 'b1', name: 'HDFC Savings', cls: 'Bank'}, {id: 'cash', name: 'Cash', cls: 'Cash'}];
const CATS = Object.values(CM).concat([{id: 'atm', name: 'ATM', type: 'Transfer', role: 'atm'}, {id: 'move', name: 'Move money', type: 'Transfer'}]);

function mk(opt = {}) {
  const Sync = Object.assign({outbox: [], last: ms('2026-12-11T09:00:00'), err: '', gs: 5, me: {role: 'Owner'}, failed: null}, opt.sync);
  const l = ledger({cards: opt.cards || [CARD], bases: opt.bases || [], names: NAMES, sandbox: {Intl, Set, Sync, memOnly: () => opt.mem || 0, vaultBankLabel: () => 'HDFC ARHAAN'}});
  const cfg = l.sb.state.config;
  cfg.categories = CATS.slice(); cfg.accounts = (opt.accounts || ACCTS).slice(); cfg.checkOk = opt.ok || [];
  const cm = {}; cfg.categories.forEach(c => { cm[c.id] = c; });
  const am = {}; cfg.accounts.forEach(a => { am[a.id] = a; });
  const X = txns => ({txns, cm, am, latest: {b1: {v: 0, date: '2026-01-01', at: 0}, cash: {v: 0, date: '2026-01-01', at: 0}}, typeOf: t => (cm[t.cat] || {}).type || 'Expense'});
  return {sb: l.sb, X, cfg, Sync};
}

test('card baselines: a card with entries and none is listed; an empty card is not; Not needed hides it', () => {
  const {sb, X} = mk({cards: [CARD, C2]});
  const items = sb.dcBaseItems(X([spend('a', '2026-11-20', 300)]), new Set(), '2026-12-11');
  assert.equal(items.length, 1); assert.equal(items[0].k, 'nobase'); assert.equal(items[0].card.id, 'c1');
  assert.equal(sb.dcBaseItems(X([spend('a', '2026-11-20', 300)]), new Set(['nobase:c1']), '2026-12-11').length, 0);
  const C3 = Object.assign({}, C2, {openBilled: 500, openDate: '2026-10-10'});
  assert.equal(mk({cards: [C3]}).sb.dcBaseItems(X([]), new Set(), '2026-12-11')[0].k, 'nobase', 'starting figures and no baseline: listed too');
});

test('card baselines: one six or more statements old is offered a newer one, once', () => {
  const old = {id: 'B1', card: 'c1', date: '2026-05-05', owed: 1000, at: ms('2026-05-06T09:00:00')};
  const {sb, X} = mk({bases: [old]});
  const items = sb.dcBaseItems(X([]), new Set(), '2026-12-11');
  assert.equal(items.length, 1); assert.equal(items[0].k, 'oldbase'); assert.equal(items[0].n, 7, '5 Jun … 5 Dec');
  assert.equal(sb.dcBaseItems(X([]), new Set(['oldbase:B1']), '2026-12-11').length, 0, 'Leave it');
  const recent = Object.assign({}, old, {id: 'B2', date: '2026-11-05'});
  assert.equal(mk({bases: [recent]}).sb.dcBaseItems(X([]), new Set(), '2026-12-11').length, 0);
  assert.equal(sb.stmtsSince('2026-11-05', CARD, '2026-12-04'), 0); assert.equal(sb.stmtsSince('2026-11-05', CARD, '2026-12-05'), 1);
  assert.equal(sb.stmtsSince('2026-11-06', CARD, '2026-12-05'), 1, 'off a Stmt Date: the next one counts');
});

test('entries whose category, account or investment is gone are found, grouped, newest first', () => {
  const {sb, X} = mk();
  const ts = [spend('a', '2026-11-01', 100, {cat: 'zz', card: ''}), spend('b', '2026-11-09', 200, {cat: 'zz', card: ''}), spend('c', '2026-11-02', 50, {acct: 'gone', card: ''}),
    spend('d', '2026-11-03', 70, {acct: 'cash', card: ''}), spend('e', '2026-11-04', 90, {cat: 'move', acct: 'b1', inv: 'fd9', card: ''}), spend('f', '2026-11-05', 10, {acct: 'b1', card: ''})];
  const g = sb.dcGoneItems(X(ts)), by = k => g.find(x => x.k === k);
  assert.equal(g.length, 3);
  assert.equal(by('gonecat').id, 'zz'); assert.deepEqual(Array.from(by('gonecat').ts, t => t.id), ['b', 'a']);
  assert.equal(by('goneacct').id, 'gone'); assert.equal(by('goneacct').ts.length, 1, '"cash" is never gone');
  assert.equal(by('goneinv').id, 'fd9');
  const html = sb.dcGoneHtml({gone: g});
  assert.match(html, /2 entries in a category that is gone/); assert.match(html, /data-act="dc-move" data-k="gonecat" data-id="zz"/);
  assert.equal(sb.dcGoneItems(X([spend('x', '2026-11-01', 1, {acct: 'b1'})])).length, 0, 'nothing on clean data');
});

test('the category roles are listed once, with Not a card payment, until All correct', () => {
  const {sb, cfg} = mk();
  const list = sb.dcRoleList(cfg, new Set());
  assert.deepEqual(Array.from(list, x => x.cat.id + ':' + x.role), ['cardpay:cardpay', 'atm:atm', 'move:'], 'card adjustments are not asked about');
  const html = sb.dcRolesHtml({roles: list});
  assert.match(html, /data-act="dc-role-no" data-cat="cardpay">Not a card payment/);
  assert.match(html, /data-act="ck-ok" data-key="roles">All correct/);
  assert.equal(sb.dcRoleList(cfg, new Set(['roles'])).length, 0);
});

test('card adjustments dated after today are listed with Count from today; Leave it hides one', () => {
  const {sb, X} = mk();
  const ts = [adj('p', '2027-01-05', 800), adj('q', '2026-12-11', 50), adj('r', '2026-12-20', 10), spend('s', '2026-12-30', 5)];
  const list = sb.dcAdjItems(X(ts), new Set(), '2026-12-11');
  assert.deepEqual(Array.from(list, t => t.id), ['r', 'p'], 'today is not later; a spend is not an adjustment');
  assert.equal(sb.dcAdjItems(X(ts), new Set(['adj:p']), '2026-12-11').length, 1);
  const html = sb.dcAdjHtml({adj: list});
  assert.match(html, /data-act="dc-now" data-id="p">Count from today/); assert.match(html, /data-key="adj:p">Leave it/);
});

test('guessed bank links are listed with Right and Change, and All correct when there are two', () => {
  const accts = ACCTS.concat([{id: 'a1', name: 'HDFC Savings Arhaan', cls: 'Bank', vault: 'v1', vaultName: 'HDFC ARHAAN', vaultGuess: true}]);
  const {sb, cfg} = mk({accounts: accts});
  const links = sb.guessedLinks(cfg);
  assert.equal(links.length, 1);
  const html = sb.dcLinksHtml({links});
  assert.match(html, /Vault HDFC ARHAAN → HDFC Savings Arhaan/); assert.match(html, /data-act="dc-link-ok" data-id="a1">Right/); assert.match(html, /data-k="accts">Change/);
  assert.doesNotMatch(html, /All correct/);
});

test('this phone: changes stuck after a failed save count; offline does not; memory and an old script count', () => {
  const fail = {at: ms('2026-12-11T10:00:00'), code: 'no_answer', n: 2};
  assert.deepEqual(Object.assign({}, mk({sync: {outbox: [{t: 'txn'}, {t: 'txn'}], failed: fail}}).sb.dcPhone(), {failed: null}), {out: 2, mem: 0, failed: null, stuck: true, gs: 5, need: 5, old: false, n: 1});
  assert.equal(mk({sync: {outbox: [{t: 'txn'}], failed: Object.assign({}, fail, {code: 'offline'})}}).sb.dcPhone().n, 0, 'offline is not a problem to fix');
  assert.equal(mk({sync: {outbox: [{t: 'txn'}], failed: Object.assign({}, fail, {at: ms('2026-12-11T08:00:00')})}}).sb.dcPhone().stuck, false, 'saved fine since');
  assert.equal(mk({mem: 3}).sb.dcPhone().n, 1);
  const old = mk({sync: {gs: 2}}), p = old.sb.dcPhone();
  assert.equal(p.old, true); assert.equal(p.n, 1);
  const html = old.sb.dcPhoneHtml(p);
  assert.match(html, /Version 2\. This app needs version 5\. Paste the new Code\.gs/);
  assert.match(mk({sync: {gs: -1}}).sb.dcPhoneHtml(mk({sync: {gs: -1}}).sb.dcPhone()), /Not known yet/);
  assert.match(mk().sb.dcPhoneHtml(mk().sb.dcPhone()), /Version 5, up to date/);
  const f2 = mk({sync: {outbox: [{t: 'txn'}], failed: fail}}); assert.match(f2.sb.dcPhoneHtml(f2.sb.dcPhone()), /Last failed save.*the sheet&#39;s script didn&#39;t answer/);
});

test('dataCheck adds it all up once per screen, and Card check keeps its own items', () => {
  const accts = ACCTS.concat([{id: 'a1', name: 'HDFC Savings Arhaan', cls: 'Bank', vault: 'v1', vaultName: 'HDFC ARHAAN', vaultGuess: true}]);
  const {sb, X} = mk({accounts: accts, sync: {gs: 3}});
  const x = X([spend('a', '2026-11-20', 300), spend('o', '2026-11-21', 40, {card: 'gonecard'}), adj('p', '2027-01-05', 800), spend('z', '2026-11-01', 5, {cat: 'zz', card: ''})]);
  const r = sb.dataCheck(x);
  assert.equal(r.card.length, 1, 'Card check: the entry on a card not in the list'); assert.equal(r.card[0].k, 'orphan');
  assert.equal(r.base.length, 1); assert.equal(r.adj.length, 1); assert.equal(r.gone.length, 1); assert.equal(r.roles.length, 3); assert.equal(r.links.length, 1); assert.equal(r.phone.n, 1);
  assert.equal(r.cardN, 3); assert.equal(r.n, 3 + 1 + 1 + 1 + 1);
  assert.equal(sb.dataCheck(x), r, 'worked out once per screen');
  assert.match(sb.dcCardsHtml(x), /Data check · 3 to look at/);
});

test('Card check: a category you said is not a card payment is not flagged again by its name', () => {
  const {sb, X, cfg} = mk();
  cfg.categories.push({id: 'cc', name: 'CC bill', type: 'Transfer'});
  sb.state.config.migrations = {roles: 1};
  const x = () => X([{id: 'm', date: '2026-11-03', amount: 100, cat: 'cc', acct: 'b1', card: '', tag: '', at: 1}]);
  const cm = x().cm; cm.cc = cfg.categories[cfg.categories.length - 1];
  const px = Object.assign(x(), {cm});
  assert.equal(sb.cardCheck(px).filter(c => c.k === 'cat').length, 1);
  cfg.checkOk = ['cat:cc'];
  assert.equal(sb.cardCheck(px).filter(c => c.k === 'cat').length, 0);
});
