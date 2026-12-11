'use strict';
/* Going live (Dec 2026), the sheet's side. Two moments matter:
   1. The new app is live but the owner has not pasted the new Code.gs yet: the new app talks to the live script as it
      is today (git afdaf22). Every change must still reach the sheet (the older way) or wait with a clear message.
   2. The owner pastes the new Code.gs onto the live sheet. Until keepThisSheet() runs it answers only setup_needed (and
      the app says exactly that, keeping every change on the phone); after it, the live sheet's data, sign-ins, entry
      links, phones, notes and contacts all carry on.
   Each test runs the real scripts in fake Google services (tests/lib/fakegas.js) and the app's own sync code (flush). */
const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const OLD = f => execFileSync('git', ['show', 'afdaf22:' + f], {cwd: X.ROOT, encoding: 'utf8', maxBuffer: 64 << 20});
const OLD_GS = OLD('apps-script/Code.gs'), SRC = X.read('index.html'), NEW_GS = X.read('apps-script/Code.gs');
const NB = X.load(SRC, ['nbNames']).nbNames('/budget/');
const plain = o => JSON.parse(JSON.stringify(o));

const LIVE_SHEET = 'sheet_live', LIVE_CONTACTS = '1id_yHFGNqmjM1KZf-epryRAVmXHvEtsKnLN-ppf8pj8', LIVE_APP = 'https://efrahdev.github.io/budget/';
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Arhaan', 'Owner', '', ''], ['efrah@example.com', 'Efrah', 'Member', '', '']];
const ENTRY_TOK = 'ab'.repeat(24);
// Only the Script Properties the live script (afdaf22) itself uses.
const LIVE_PROPS = () => ({
  APP_KEY: 'old-setup-key', KILL_CODE: JSON.stringify({salt: 's', hash: 'h', at: 1}), KILL_TRIES: JSON.stringify({n: 0, t: 0}),
  PUSH_SUBS: JSON.stringify([{endpoint: 'https://fcm.googleapis.com/fcm/send/live-phone', keys: {p256dh: 'k', auth: 'a'}, at: 1}]),
  REV: 'liverev', VAPID: JSON.stringify({pub: 'p', d: 'd', x: 'x', y: 'y'}),
  ['elink:' + ENTRY_TOK]: JSON.stringify({id: 'link01', name: 'Maid', at: 1}),
  'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1}), 'sess:efr': JSON.stringify({email: 'efrah@example.com', at: 1})
});
const CT_BOOK = {Contacts: [['ID', 'Name', 'Phones', 'Emails', 'Tags', 'Notes', 'Favourite', 'Created', 'Updated', 'Deleted', 'Rev']], _contacts_meta: [['lastRev', 0], ['tagLibrary', '']]};
const CONFIG = {cycleStartDay: 25, migrations: {roles: 1},
  categories: [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 12000, group: 'Variable'}, {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true},
    {id: 'sal', name: 'Salary', type: 'Income'}, {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'}, {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'}],
  accounts: [{id: 'hdfc', name: 'HDFC Arhaan', cls: 'Bank', liquid: true}, {id: 'mf', name: 'Index fund', cls: 'Equity'}, {id: 'cash', name: 'Cash', cls: 'Cash', liquid: true}],
  cards: [{id: 'k1', name: 'Regalia', stmtDay: 5, dueDay: 25}]};

/* The live sheet as the live app and script left it: settings, entries (one an investment), balances, a card figure,
   reminders and a note, all written by the live script from the live app's own requests. */
function liveSheet() {
  const gas = loadCode({code: OLD_GS, sheetId: LIVE_SHEET, sheetName: 'Budget Tracker data', tabs: {Users: USERS}, props: LIVE_PROPS(), books: {[LIVE_CONTACTS]: CT_BOOK}});
  const r = gas.post({session: 'tok', ops: [{t: 'config', config: CONFIG},
    {t: 'txn', txn: {id: 't1', date: '2026-12-01', amount: 450, cat: 'groc', acct: 'cash', note: 'veg', at: 1}},
    {t: 'txn', txn: {id: 't2', date: '2026-12-02', amount: 50000, cat: 'invest', acct: 'hdfc', card: 'inv:mf', at: 2}},
    {t: 'txn', txn: {id: 't3', date: '2026-12-04', amount: 18000, cat: 'disc', card: 'k1', tag: 'Kashmir trip', at: 3}},
    {t: 'bal', date: '2026-11-30', values: {hdfc: 90000, mf: 0}}, {t: 'fix', card: 'k1', sd: '2026-11-05', v: 4200},
    {t: 'remput', items: [{id: 'r1', kind: 'once', title: 'Insurance', due: '2026-12-20'}, {id: 'r2', kind: 'once', title: 'Rent', due: '2026-12-28'}]},
    {t: 'nput', note: {id: 'n1', title: 'Wi-Fi', type: 'md', content: 'Router in the hall', updatedAt: 5}}]});
  assert.equal(r.ok, true); assert.equal(r.gs, undefined, 'the live script says no version');
  return gas;
}

/* A phone running the new app, with the app's own sync code. The script answers through fetch, as on a real phone. */
const NAMES = ['pad', 'cycleKeyOf', 'startDay', 'r2', 'INV_PFX', 'invSplit', 'invPack', 'txnBody', 'placeTxn', 'dropTxn', 'remNorm', 'remState',
  'CFG_LISTS', 'cjson', 'cfgCopy', 'cfgOrder', 'cfgApply', 'cfgDiff', 'cfgAfter', 'GS_NEED', 'SETUP_FN', 'gsHas', 'gsOld', 'NEW_OPS', 'oldWay', 'wireOps', 'redoOld',
  'applyLocal', 'fromServer', 'takeReply', 'call', 'REM_TRIES', 'remRetry', 'restoreDone', 'flush', 'RESTORE_GS', 'restoreBlock', 'API'];
function phone(gas, o = {}) {
  const sb = {NB, JSON, Object, Date, Math, Array, Set, String, Number, isFinite, Promise, console, AbortController, navigator: {onLine: true},
    setTimeout: () => 0, clearTimeout() {}, sent: [], toasts: [], V: {loaded: true}, KILL_MSG: {},
    Sync: Object.assign({url: '', key: '', session: 'tok', me: null, users: null, outbox: [], busy: false, again: false, last: 0, err: '', rev: '', full: 0, seen: new Set(), inFlight: 0, gs: -1, failed: null, cfgRev: ''}, o.Sync),
    state: Object.assign({config: null, cycles: {}, balances: {}, cardfix: {}, bases: [], basesOk: false, rem: null, mine: {}, got: {}}, o.state),
    clone: v => JSON.parse(JSON.stringify(v)), toast(m) { sb.toasts.push(m); }, signedIn: () => true, apiUrl: () => NB.liveApi,
    saveCache() {}, saveConn() {}, render() {}, runMigrations() {}, remSoon() {}, notesReply(j) { sb.notes = j.notes; }, loadVault() {}, wipeForKill() {}, forgetSignIn(r) { sb.forgot = r; },
    fetch: async (url, opt) => { assert.equal(url, NB.liveApi); const body = JSON.parse(opt.body); sb.sent.push(body); const j = gas.post(body); return {json: async () => j}; }};
  sb.queue = op => { sb.applyLocal(op); sb.Sync.outbox.push(op); };
  Object.assign(sb, X.load(SRC, NAMES, sb));
  return sb;
}
const sheetNow = gas => gas.post({session: 'tok', ops: []});
const txnsOf = d => Object.fromEntries((d.txns || []).map(t => [t.id, t]));
const REDEEM = {id: 't9', date: '2026-12-10', amount: 60000, cat: 'redeem', acct: 'hdfc', inv: 'mf', cost: 50000, take: 60000, refund: true, at: 9};

test('the live app talks to the same script address as before, and its sign-in links come back to /budget/', () => {
  assert.equal(NB.liveApi, OLD('index.html').match(/const API_URL = '([^']+)'/)[1]);
  assert.equal(X.load(SRC, ['API_URL'], {NB}).API_URL, NB.liveApi);
  const gas = liveSheet();
  assert.equal(gas.post({emailLink: 'owner@example.com'}).ok, true);
  const link = gas.mail[0].body.match(/https:\/\/\S+#login=([a-f0-9]+)/);
  assert.ok(link && link[0].startsWith(LIVE_APP + '#login='));
  assert.match('#login=' + link[1], new RegExp(SRC.match(/location\.hash\.match\(\/(\^#login=[^/]+)\//)[1]), 'the new app reads the emailed link');
  const r = gas.post({loginCode: link[1]});
  assert.equal(r.ok, true); assert.ok(r.session, 'a new sign-in works');
});

test('new app, live script not updated yet: every change reaches the sheet the older way, and nothing is lost', async () => {
  const gas = liveSheet();
  // The phone opens with what the live app saved: version unknown, two changes still waiting from the live app.
  const P = phone(gas, {Sync: {outbox: [{t: 'txn', txn: {id: 't4', date: '2026-12-09', amount: 300, cat: 'groc', acct: 'hdfc', at: 4}}, {t: 'deltxn', id: 't1'}]}});
  await P.flush();
  assert.equal(P.Sync.err, ''); assert.deepEqual(P.Sync.outbox, []);
  assert.equal(P.Sync.gs, 0, 'an answer with no version is an older script');
  assert.equal(P.gsOld(), true, 'so the app asks for the new Code.gs (banner and Data check)');
  assert.equal(P.state.basesOk, false, 'and card baselines wait for it');
  let d = sheetNow(gas).data, T = txnsOf(d);
  assert.ok(T.t4 && !T.t1, "the live app's waiting changes went through");
  assert.equal(T.t2.card, 'inv:mf', 'an old investment entry is untouched');
  assert.equal(P.state.cycles['2026-12'].txns.t2.inv, 'mf', 'and the app reads it as before');
  // Changes made in the new app: settings (with the new yearly Discretionary budget), balances, reminders, a redeem
  // entry, a card figure and a note. The newer kinds go as the whole list, built on this phone.
  const before = P.clone(P.state.config), after = P.clone(before);
  after.discHist = [{from: '2026', v: 100000}]; after.categories.push({id: 'redeem', name: 'Investment redeemed', type: 'Transfer', role: 'redeem', group: '', budget: 0});
  await P.API.saveConfig(after, before);
  await P.API.setBalances('2026-11-30', {mf: 52000, 'time:mf': 7}, []);
  P.queue({t: 'remitem', item: {id: 'r3', kind: 'once', title: 'Car service', due: '2026-12-30'}});
  P.queue({t: 'remitemdel', id: 'r2'});
  await P.API.putTxn(REDEEM);
  await P.API.putFix('k1', '2026-12-05', 5100);
  P.queue({t: 'nput', note: {id: 'n2', title: 'Plumber', type: 'md', content: 'Ravi 98xxxx', updatedAt: 8}});
  assert.deepEqual(P.Sync.outbox.map(o => o.t), ['cfgpatch', 'balset', 'remitem', 'remitemdel', 'txn', 'fix', 'nput']);
  await P.flush();
  const wire = P.sent[1].ops;
  assert.deepEqual(wire.map(o => o.t), ['config', 'bal', 'remput', 'txn', 'fix', 'nput'], 'the two reminder changes go as one whole list');
  assert.equal(P.Sync.err, ''); assert.deepEqual(P.Sync.outbox, [], 'nothing waits, nothing is sent again');
  d = sheetNow(gas).data; T = txnsOf(d);
  assert.deepEqual(plain(d.config.discHist), [{from: '2026', v: 100000}], 'the yearly budget is kept in the settings');
  assert.ok(d.config.categories.some(c => c.role === 'redeem'));
  assert.deepEqual(plain(d.balances['2026-11-30'].values), {hdfc: 90000, mf: 52000, 'time:mf': 7}, 'the other account on that date is kept');
  assert.equal(T.t9.card, 'inv:mf|50000|60000', 'the redeem entry keeps what was put in and what was taken out');
  assert.equal(T.t9.amount, 60000);
  const rem = sheetNow(gas).rem;
  assert.deepEqual(rem.items.map(x => x.id).sort(), ['r1', 'r3']);
  assert.equal(d.cardfix.k1.fix['2026-12-05'], 5100); assert.equal(d.cardfix.k1.fix['2026-11-05'], 4200);
  assert.deepEqual(sheetNow(gas).notes.map(n => n.id).sort(), ['n1', 'n2']);
  // The phone's own copy after the reply: the redeem entry reads back whole.
  const t9 = P.state.cycles['2026-12'].txns.t9;
  assert.deepEqual([t9.inv, t9.cost, t9.take, t9.card], ['mf', 50000, 60000, '']);
  assert.equal(P.state.config.discHist[0].v, 100000);
});

test('a script put back to the live one after the new one: newer changes it ignored go again, the older way', async () => {
  const gas = liveSheet();
  const P = phone(gas, {Sync: {gs: 5}}); // this phone last talked to the new script
  await P.flush(); // the reply has no version: the phone now knows the script is older
  assert.equal(P.Sync.gs, 0);
  const P2 = phone(gas, {Sync: {gs: 5}});
  await P2.flush();
  P2.Sync.gs = 5; // as if the new script were still there when these were made
  const before = P2.clone(P2.state.config), after = P2.clone(before); after.discHist = [{from: '2026', v: 80000}];
  await P2.API.saveConfig(after, before);
  await P2.API.setBalances('2026-12-10', {hdfc: 70000}, []);
  P2.queue({t: 'remitem', item: {id: 'r4', kind: 'once', title: 'Tax', due: '2026-12-31'}});
  await P2.flush();
  assert.deepEqual(P2.sent[1].ops.map(o => o.t), ['cfgpatch', 'balset', 'remitem'], 'sent as the new kinds');
  assert.deepEqual(P2.Sync.outbox.map(o => o.t), ['config', 'bal', 'remput'], 'the older script ignored them: they wait, the older way');
  await P2.flush();
  assert.deepEqual(P2.Sync.outbox, []);
  const d = sheetNow(gas).data;
  assert.equal(d.config.discHist[0].v, 80000);
  assert.equal(d.balances['2026-12-10'].values.hdfc, 70000);
  assert.ok(sheetNow(gas).rem.items.some(x => x.id === 'r4'));
});

test('with the live script, card baselines and restores wait for the new Code.gs, with a clear message', async () => {
  const gas = liveSheet();
  const P = phone(gas);
  assert.match(P.restoreBlock(), /hasn't answered yet/, 'before the first answer nothing is risked');
  await P.flush();
  assert.equal(P.state.basesOk, false);
  // The baseline screen, Set this bill, the remove button and Merge all check basesOk first.
  assert.match(SRC, /if \(!state\.basesOk\) return fail\(CB_OLD_SCRIPT\);/);
  assert.match(SRC, /a === 'cu-basedel'\) \{ const card = cuCard\(\); if \(!card\) return; if \(!state\.basesOk\) \{ toast\(CB_OLD_SCRIPT/);
  assert.match(SRC, /withBase = !!state\.basesOk/);
  assert.match(X.decl(SRC, 'CB_OLD_SCRIPT'), /paste the new Code\.gs/);
  // The live script restored by clearing the tabs, with no copy saved first: the app does not offer that.
  assert.match(P.restoreBlock(), /Restoring needs the updated script.*Nothing was changed\./);
  assert.match(SRC, /const no = restoreBlock\(\); if \(no\) \{ \$\('#impErr'\)\.textContent = no;/);
  P.Sync.gs = 1; assert.equal(P.restoreBlock(), '', 'any script from version 1 saves a copy first');
});

test('with the live script, sign-ins, entry links and Contacts work for the new app', () => {
  const gas = liveSheet();
  assert.equal(gas.post({session: 'efr', ops: []}).me.email, 'efrah@example.com');
  const e = gas.post({session: ENTRY_TOK, ops: [{t: 'txn', txn: {id: 'e1', date: '2026-12-10', amount: 120, cat: 'groc', acct: 'cash', at: 1}}]});
  assert.equal(e.ok, true); assert.equal(e.me.role, 'Entry'); assert.ok(e.data.txns.some(t => t.id === 'e1'));
  // The new Contacts page sends the same request; the live script answers with no "took" (the page then counts all).
  const c = gas.post({session: 'tok', contacts: {cursor: 0, changes: [{id: 'c1', name: 'Ravi', phones: ['+91 98100 00000'], emails: [], tags: [], notes: '', fav: false, createdAt: 1, updatedAt: 2, deleted: false}], tagLib: []}});
  assert.equal(c.ok, true); assert.equal(c.contacts.took, undefined);
  assert.match(X.read('contacts/index.html'), /Number\.isFinite\(j\.took\)\?j\.took:batch\.length/);
  assert.equal(gas.books[LIVE_CONTACTS].tab('Contacts').length, 2, 'the contact is in the live contacts sheet');
});

test('the new Code.gs pasted on the live sheet: setup_needed until keepThisSheet(), with every change kept on the phone', async () => {
  const gas = liveSheet();
  const notesFolder = gas.store.notesFolder;
  assert.ok(notesFolder, 'the live script made its notes folder');
  gas.paste(NEW_GS);
  const P = phone(gas, {Sync: {gs: 0}});
  await P.flush(); // a first look: the live data, before any change
  assert.equal(P.Sync.err, 'setup_needed');
  P.queue({t: 'txn', txn: {id: 't5', date: '2026-12-10', amount: 99, cat: 'groc', acct: 'hdfc', at: 5}});
  await P.flush();
  assert.equal(P.Sync.err, 'setup_needed'); assert.equal(P.Sync.outbox.length, 1, 'the change waits on the phone');
  assert.equal(P.SETUP_FN, 'keepThisSheet', 'the banner names the live step');
  assert.equal(gas.post({emailLink: 'owner@example.com'}).error, 'setup_needed');
  assert.equal(gas.mail.length, 0, 'no sign-in link goes out before it is set up');
  gas.gs.remindTick(); assert.equal(gas.fetches.length, 0, 'no reminder is pushed either');
  // keepThisSheet keeps every live property and adds the new ones.
  const was = plain(gas.store);
  gas.gs.keepThisSheet();
  for (const k of Object.keys(was)) assert.equal(gas.store[k], was[k], k + ' kept');
  assert.equal(gas.store.BOUND_SHEET, LIVE_SHEET); assert.equal(gas.store.SHEET_MODE, 'live');
  assert.equal(gas.store.NOTES_FOLDER_ID, notesFolder, 'the live notes folder');
  assert.equal(gas.store.CONTACTS_SHEET_ID, LIVE_CONTACTS); assert.equal(gas.store.APP_URL, LIVE_APP);
  assert.match(gas.logs[gas.logs.length - 1], /^done: this script now serves this sheet/);
  // The waiting change goes; everything the live script wrote reads back.
  await P.flush();
  assert.equal(P.Sync.err, ''); assert.deepEqual(P.Sync.outbox, []);
  assert.equal(P.Sync.gs, gas.gs.GS_VERSION); assert.equal(P.gsOld(), false);
  assert.equal(P.state.basesOk, true, 'card baselines can be set now');
  const r = sheetNow(gas), T = txnsOf(r.data);
  assert.deepEqual(Object.keys(T).sort(), ['t1', 't2', 't3', 't5']);
  assert.deepEqual(plain(r.data.config), Object.assign(plain(CONFIG)), 'the live settings, unchanged');
  assert.equal(T.t2.card, 'inv:mf');
  assert.deepEqual(plain(r.data.balances['2026-11-30'].values), {hdfc: 90000, mf: 0});
  assert.equal(r.data.cardfix.k1.fix['2026-11-05'], 4200);
  assert.deepEqual(r.rem.items.map(x => x.id), ['r1', 'r2']);
  assert.deepEqual(r.notes.map(n => n.id), ['n1']);
  const body = gas.post({session: 'tok', ops: [], noteIds: ['n1']}).noteBodies;
  assert.equal((body.n1 || {}).content || body.n1, 'Router in the hall', 'the live note opens');
  // Notes are edited in place in the live folder; sign-ins, entry links, kill code and phones carry on.
  gas.post({session: 'tok', ops: [{t: 'nput', note: {id: 'n1', title: 'Wi-Fi', type: 'md', content: 'Router in the hall, password on the box', updatedAt: 9}}]});
  const f = Object.values(gas.drive.files).find(x => x.name.startsWith('Wi-Fi'));
  assert.ok(f.parents.has(notesFolder)); assert.match(f.content, /password on the box/);
  assert.equal(Object.values(gas.drive.files).filter(x => x.name.startsWith('Wi-Fi') && !x.trashed).length, 1, 'no second copy');
  assert.equal(gas.post({session: 'efr', ops: []}).ok, true);
  assert.equal(gas.post({session: ENTRY_TOK, ops: []}).me.role, 'Entry');
  assert.equal(gas.post({session: 'tok', contacts: {cursor: 0, changes: [], tagLib: []}}).ok, true, 'Contacts: the live contacts sheet');
  assert.ok(gas.opened.includes(LIVE_CONTACTS));
  const own = r.killCode; assert.equal(own, true, 'the kill code is still set');
  gas.post({emailLink: 'owner@example.com'});
  assert.ok(gas.mail[0].body.includes(LIVE_APP + '#login='), 'sign-in links still open the live app');
});

test('keepThisSheet keeps a contacts sheet already set, and is safe to run twice', () => {
  const gas = liveSheet();
  gas.paste(NEW_GS);
  gas.store.CONTACTS_SHEET_ID = 'contacts_moved_123';
  gas.gs.keepThisSheet();
  assert.equal(gas.store.CONTACTS_SHEET_ID, 'contacts_moved_123');
  const once = plain(gas.store);
  gas.gs.keepThisSheet();
  assert.deepEqual(plain(gas.store), once);
});

test('the backup the live app exported restores through the new script on the live sheet, with a copy saved first', async () => {
  const gas = liveSheet();
  gas.paste(NEW_GS); gas.gs.keepThisSheet();
  // A backup as the live app exported it (no baselines, no reminders), restored from the new app.
  const P = phone(gas);
  await P.flush();
  const backup = {config: plain(CONFIG), cycles: {'2026-12': {key: '2026-12', txns: {b1: {date: '2026-12-03', amount: 700, cat: 'groc', acct: 'cash', at: 1}, b2: {date: '2026-12-02', amount: 50000, cat: 'invest', acct: 'hdfc', inv: 'mf', at: 2}}}},
    balances: {'2026-11-30': {date: '2026-11-30', values: {hdfc: 1000}}}, cardfix: {}};
  await P.API.replaceAll(backup);
  await P.flush();
  assert.equal(P.Sync.err, '');
  assert.ok(P.toasts.some(m => /A copy of the sheet was saved first/.test(m)), P.toasts.join(' | '));
  const T = txnsOf(sheetNow(gas).data);
  assert.deepEqual(Object.keys(T).sort(), ['b1', 'b2']); assert.equal(T.b2.card, 'inv:mf');
  assert.deepEqual(sheetNow(gas).rem.items.map(x => x.id), ['r1', 'r2'], 'reminders are not in an old backup, so they stay');
});
