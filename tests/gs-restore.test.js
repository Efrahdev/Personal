'use strict';
/* Phase 1 (P1.9, P1.10): restoring a backup. The app's replaceAll builds one "replace" op; Code.gs (in fake Apps Script
   services, tests/lib/fakegas.js) writes it to the sheet. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
const plain = o => JSON.parse(JSON.stringify(o));

/* The app side: API.replaceAll on a backup file → the op it queues. */
function restoreOp(backup) {
  const queued = [];
  const sb = {queue: op => queued.push(op), clone: o => JSON.parse(JSON.stringify(o)), Date, Object, String, Array, JSON};
  const f = X.load(SRC, ['r2', 'INV_PFX', 'invSplit', 'invPack', 'txnBody', 'API'], sb);
  return f.API.replaceAll(backup).then(() => plain(queued[0]));
}
/* A set-up test copy with a signed-in owner. */
function sheet(extra) {
  return loadCode(Object.assign({tabs: {Users: USERS}, props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/',
    'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})}}, extra || {}));
}
const CONFIG = {cycleStartDay: 25, categories: [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 9000}, {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'},
  {id: 'cardpay', name: 'Card payment', type: 'Transfer', role: 'cardpay'}],
  accounts: [{id: 'b1', name: 'HDFC', cls: 'Bank'}, {id: 'fd1', name: 'SBI FD', cls: 'FD'}], cards: [{id: 'c1', name: 'Regalia', stmtDay: 5}]};
const BACKUP = {app: 'budget-tracker', v: 2, config: CONFIG, balances: {'2026-11-30': {date: '2026-11-30', values: {b1: 50000, fd1: 100000}}},
  cardfix: {c1: {card: 'c1', fix: {'2026-11-05': 1234}}},
  cycles: {'Dec-26': {key: 'Dec-26', txns: {
    t1: {date: '2026-12-01', amount: 450, cat: 'groc', acct: 'cash', note: 'veg', at: 1764556800000},
    t2: {date: '2026-12-02', amount: 25000, cat: 'invest', acct: 'b1', inv: 'fd1', note: 'FD top-up', at: 1764643200000},
    t3: {date: '2026-12-03', amount: 900, cat: 'groc', card: 'c1', at: 1764729600000},
    t4: {date: '2026-12-04', amount: 5000, cat: 'cardpay', acct: 'b1', card: 'c1', at: 1764816000000}}}}};

test('restore sends investment links as inv:<id> in the card column, exactly as flush does', async () => {
  const op = await restoreOp(BACKUP);
  assert.equal(op.t, 'replace');
  const byId = Object.fromEntries(op.txns.map(t => [t.id, t]));
  assert.equal(byId.t2.card, 'inv:fd1', 'the investment link');
  assert.equal(byId.t3.card, 'c1', 'a card stays a card');
  assert.equal(byId.t4.card, 'c1');
  assert.equal(byId.t1.card, '');
  // The same encoding as flush() uses for a single entry.
  assert.match(X.fn(SRC, 'flush'), /card: invPack\(o\.txn\)/);
});

test('inv: survives the round trip through the sheet', async () => {
  const gas = sheet();
  const op = await restoreOp(BACKUP);
  const r = gas.post({session: 'tok', ops: [op]});
  assert.equal(r.ok, true, JSON.stringify(r));
  const t2 = r.data.txns.find(t => t.id === 't2');
  assert.equal(t2.card, 'inv:fd1', 'kept in the sheet');
  const txnBody = X.load(SRC, ['r2', 'INV_PFX', 'invSplit', 'invPack', 'txnBody'], {Date, String}).txnBody;
  const back = plain(txnBody(t2));
  assert.equal(back.inv, 'fd1', 'and read back by the app as an investment');
  assert.equal(back.card, '');
  assert.equal(r.data.txns.length, 4);
});

/* ---------- P1.10: the restore makes a backup copy first and changes nothing until the backup is fully written ---------- */
const OLD_CONFIG = {cycleStartDay: 1, categories: [{id: 'old', name: 'Old category', type: 'Expense'}], accounts: [{id: 'b0', name: 'Old bank', cls: 'Bank'}], cards: []};
/* A test copy that already has data: old entries, a balance, a card figure, reminders and another Config row. */
function filled(extra) {
  const gas = sheet(Object.assign({books: {}}, extra || {}));
  const r = gas.post({session: 'tok', ops: [{t: 'config', config: OLD_CONFIG},
    {t: 'txn', txn: {id: 'o1', date: '2026-11-02', amount: 100, cat: 'old', acct: 'b0'}}, {t: 'txn', txn: {id: 'o2', date: '2026-11-03', amount: 200, cat: 'old', acct: 'b0'}},
    {t: 'bal', date: '2026-10-31', values: {b0: 999}}, {t: 'remput', items: [{id: 'r-old', kind: 'once', title: 'Old reminder', due: '2026-12-20'}]}]});
  assert.equal(r.ok, true, JSON.stringify(r));
  const cfg = gas.ss.getSheetByName('Config'); cfg.getRange(cfg.getLastRow() + 1, 1, 1, 3).setValues([['google client id', 'abc.apps.googleusercontent.com', '']]);
  return gas;
}
const TABS4 = ['Entries', 'Balances', 'CardFix', 'Config'];
const snapshot = gas => JSON.stringify({names: gas.ss.getSheets().map(s => s.getName() + (s.hidden ? ' (hidden)' : '')), tabs: TABS4.map(n => gas.ss.tab(n))});
const backupFiles = gas => Object.values(gas.drive.files).filter(f => gas.store.BACKUP_FOLDER_ID && f.parents.has(gas.store.BACKUP_FOLDER_ID));

test('a restore saves a copy of the sheet first, then swaps in the backup and says so', async () => {
  const gas = filled();
  const events = [];
  const sheetFile = gas.drive.files.sheet_test_copy;
  Object.defineProperty(sheetFile, 'failCopy', {get() { events.push('copy'); return false; }});
  gas.ss.failOn = (what, sh) => { events.push(what + ':' + sh.getName()); return false; };
  const op = await restoreOp(Object.assign({}, BACKUP, {rem: {items: [{id: 'r-new', kind: 'once', title: 'From the backup', due: '2026-12-24'}], auto: [], st: {}}}));
  const r = gas.post({session: 'tok', ops: [op]});
  gas.ss.failOn = null;
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(events[0], 'copy', 'the copy comes before any change: ' + events.slice(0, 4).join(', '));
  assert.equal(r.restore.ok, true, JSON.stringify(r.restore));
  const files = backupFiles(gas);
  assert.equal(files.length, 1, 'one copy, of this spreadsheet only');
  assert.match(files[0].name, /^Budget Tracker data \(TEST COPY\) · backup before restore \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(r.restore.data, files[0].name, 'the reply names the copy');
  // The data is the backup's; the other Config row stays; the reminders are the backup's.
  assert.deepEqual(r.data.txns.map(t => t.id).sort(), ['t1', 't2', 't3', 't4']);
  assert.deepEqual(r.data.balances, {'2026-11-30': {date: '2026-11-30', values: {b1: 50000, fd1: 100000}}});
  assert.deepEqual(r.data.cardfix, {c1: {card: 'c1', fix: {'2026-11-05': 1234}}});
  assert.equal(r.data.config.cycleStartDay, 25);
  assert.ok(gas.ss.tab('Config').some(row => row[0] === 'google client id'), 'other Config rows kept');
  assert.deepEqual(r.rem.items.map(i => i.id), ['r-new']);
  // Tabs: the real names, visible, nothing left over.
  assert.deepEqual(gas.ss.getSheets().map(s => s.getName()).filter(n => /restor/.test(n)), []);
  for (const n of TABS4) assert.equal(gas.ss.getSheetByName(n).hidden, false, n);
  assert.equal(gas.ss.tab('Entries')[0][0], 'ID', 'header kept');
});

test('without reminders in the backup, the sheet keeps its own', async () => {
  const gas = filled();
  const r = gas.post({session: 'tok', ops: [await restoreOp(BACKUP)]});
  assert.equal(r.restore.ok, true);
  assert.deepEqual(r.rem.items.map(i => i.id), ['r-old']);
});

test('when the copy cannot be made, nothing is restored', async () => {
  const gas = filled();
  const before = snapshot(gas);
  gas.drive.files.sheet_test_copy.failCopy = true;
  const r = gas.post({session: 'tok', ops: [await restoreOp(BACKUP)]});
  assert.equal(r.ok, true);
  assert.equal(r.restore.ok, false);
  assert.match(r.restore.error, /could not be saved first/);
  assert.equal(snapshot(gas), before, 'the sheet is exactly as it was');
  assert.deepEqual(r.data.txns.map(t => t.id).sort(), ['o1', 'o2'], 'and the app gets the old data back');
});

test('an error while writing the backup leaves the old tabs as they were', async () => {
  const gas = filled();
  const before = snapshot(gas);
  gas.ss.failOn = (what, sh) => what === 'setValues' && sh.getName() === 'Config (restoring)';
  const r = gas.post({session: 'tok', ops: [await restoreOp(BACKUP)]});
  gas.ss.failOn = null;
  assert.equal(r.restore.ok, false, JSON.stringify(r.restore));
  assert.match(r.restore.error, /Nothing was changed/);
  assert.equal(snapshot(gas), before);
  assert.deepEqual(r.data.txns.map(t => t.id).sort(), ['o1', 'o2']);
  assert.equal(backupFiles(gas).length, 1, 'the copy made first is still there');
});

test('an error halfway through swapping the tabs puts every name back', async () => {
  const gas = filled();
  const before = snapshot(gas);
  // Entries and Balances are already swapped when CardFix fails.
  gas.ss.failOn = (what, sh, arg) => what === 'setName' && sh.getName() === 'CardFix (restoring)' && arg === 'CardFix';
  const r = gas.post({session: 'tok', ops: [await restoreOp(BACKUP)]});
  gas.ss.failOn = null;
  assert.equal(r.restore.ok, false, JSON.stringify(r.restore));
  assert.equal(snapshot(gas), before, 'old tabs back under their own names, staging tabs gone');
  assert.deepEqual(r.data.txns.map(t => t.id).sort(), ['o1', 'o2']);
});

test('if an old tab cannot be deleted at the end, the restore still stands', async () => {
  const gas = filled();
  gas.ss.failOn = (what, sh) => what === 'deleteSheet' && sh.getName() === 'Balances (before restore)';
  const r = gas.post({session: 'tok', ops: [await restoreOp(BACKUP)]});
  gas.ss.failOn = null;
  assert.equal(r.restore.ok, true);
  assert.deepEqual(r.data.txns.map(t => t.id).sort(), ['t1', 't2', 't3', 't4']);
  assert.ok(gas.ss.getSheetByName('Balances (before restore)'), 'left for the owner to delete');
  assert.ok(gas.logs.some(l => /Balances \(before restore\)/.test(l)));
  // A later restore clears what was left.
  const r2 = gas.post({session: 'tok', ops: [await restoreOp(BACKUP)]});
  assert.equal(r2.restore.ok, true);
  assert.equal(gas.ss.getSheetByName('Balances (before restore)'), null);
});

test('the app says the restore saved a copy first, and backups carry reminders', async () => {
  const toasts = [];
  const f = X.load(SRC, ['restoreDone'], {toast: (m, k) => toasts.push([m, k || ''])});
  f.restoreDone({ok: true, backup: 'Budget Tracker backup, before restore 2026-12-11 14:05 (TEST COPY)', data: 'Budget Tracker data (TEST COPY) · backup before restore 2026-12-11 14:05'});
  assert.match(toasts[0][0], /^Backup restored\. A copy of the sheet was saved first, in Google Drive: "Budget Tracker data \(TEST COPY\) · backup before restore 2026-12-11 14:05"\.$/);
  f.restoreDone({ok: false, error: 'The backup could not be written (x). Nothing was changed.', data: 'copy name'});
  assert.equal(toasts[1][1], 'bad'); assert.match(toasts[1][0], /not restored.*Nothing was changed/);
  f.restoreDone(undefined);
  assert.equal(toasts[2][0], 'Backup restored', 'an older script: as before');
  assert.match(X.fn(SRC, 'flush'), /sent\.some\(o => o && o\.t === 'replace'\)\) restoreDone\(j\.restore\)/);
  assert.match(SRC, /function backupObj\(\) \{[^\n]*rem: state\.rem/);
  assert.match(X.fn(SRC, 'checkImport'), /pendingImport\.rem = d\.rem/);
  const op = await restoreOp(Object.assign({}, BACKUP, {rem: {items: [], auto: [], st: {}}}));
  assert.deepEqual(op.rem, {items: [], auto: [], st: {}});
});
