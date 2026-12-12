'use strict';
/* Going live (Dec 2026): the new code replaces the live app at efrahdev.github.io/budget/. Every phone there already
   holds what the live app (git afdaf22) saved: the sign-in, the sheet copy, changes not yet sent, the Vault copy, notes,
   settings on this phone, Contacts and the Reader's library. These tests load data exactly as afdaf22 wrote it, using
   afdaf22's own code, and read it with the new code under the /budget/ names: nothing may be lost or left unread. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const X = require('./lib/extract');

const OLD = f => execFileSync('git', ['show', 'afdaf22:' + f], {cwd: X.ROOT, encoding: 'utf8', maxBuffer: 64 << 20});
const SRC = X.read('index.html'), OLD_APP = OLD('index.html');
const NB = X.load(SRC, ['nbNames']).nbNames('/budget/');
const plain = o => JSON.parse(JSON.stringify(o));

/* ---------- 1. Every name afdaf22 stores under is one the new code reads on /budget/ ---------- */
const STORE_NAME = /['"`](budgetTracker\.[\w.]*|gharKhata\.[\w.]*|budgetContacts\.[\w.]*|budgetReader\.[\w.]*|budget-app|budget-contacts|budget-reader|budget-sw|budget-tracker-v\d+|reader-vendor-v\d+)['"`]/g;
function namesBuilt(src, nb) {
  const out = new Set();
  for (const m of src.matchAll(/\bNB\.(bt|gk|bc|br)\s*\+\s*(['"])([^'"]*)\2/g)) out.add(nb[m[1]] + m[3]);
  for (const m of src.matchAll(/\bNB\.appCache\s*\+\s*['"]?(\d+)/g)) out.add(nb.appCache + m[1]);
  for (const m of src.matchAll(/\bNB\.(appDb|contactsDb|readerDb|readerChan|vendorCache|swSrc|readerSrc|contactsSrc)\b/g)) out.add(nb[m[1]]);
  return out;
}
const FILES = execFileSync('git', ['ls-tree', '-r', '--name-only', 'afdaf22'], {cwd: X.ROOT, encoding: 'utf8'}).split('\n')
  .filter(f => /\.(html|js)$/.test(f) && !/^(tests|reader\/vendor)\//.test(f));
test('every storage name in the live app (afdaf22) is built by the same file of the new code on /budget/', () => {
  for (const f of FILES) {
    const old = new Set([...OLD(f).matchAll(STORE_NAME)].map(m => m[1].replace(/^budget-tracker-v\d+$/, 'budget-tracker-v*')));
    assert.ok(require('node:fs').existsSync(require('node:path').join(X.ROOT, f)), f + ' is still there');
    const now = new Set([...namesBuilt(X.without(X.read(f), ['nbNames']), NB)].map(n => n.replace(/^budget-tracker-v\d+$/, 'budget-tracker-v*')));
    const missing = [...old].filter(n => !now.has(n));
    assert.deepEqual(missing, [], f + ': the live app stored these, the new code no longer reads them');
  }
});

test('the databases open with the same name, version and stores, so no phone runs an upgrade', () => {
  assert.match(OLD_APP, /indexedDB\.open\('budget-app', 1\)/);
  assert.match(X.fn(SRC, 'idbOpen'), /indexedDB\.open\(NB\.appDb, 1\)[\s\S]*createObjectStore\('kv'\)/);
  assert.equal(NB.appDb, 'budget-app');
  assert.match(X.read('reader/js/store.js'), /const DB = NB\.readerDb, VER = 1;/);
  assert.match(OLD('reader/js/store.js'), /const DB = 'budget-reader', VER = 1/);
  assert.match(X.read('contacts/index.html'), /indexedDB\.open\(NB\.contactsDb,1\)/);
  // The keys the live app wrote in budget-app/kv are read by the new start-up.
  const boot = X.fn(SRC, 'bootStore');
  for (const k of ['conn', 'notes']) { assert.match(OLD_APP, new RegExp("idbGet\\('" + k + "'\\)")); assert.match(boot, new RegExp("idbGet\\('" + k + "'\\)")); }
});

test('the Vault keys and note format are unchanged, so the Vault opens and notes read as before', () => {
  for (const n of ['vDerive', 'vSeal', 'vOpen', 'vOpenKey', 'b64e', 'b64d', 'notesJson', 'mergeNotes', 'setNotes', 'stampOps', 'remNorm', 'readPref', 'writePref', 'idbDo', 'readConn']) {
    const a = X.findFunction(OLD_APP, n) || X.findDecl(OLD_APP, n), b = X.findFunction(SRC, n) || X.findDecl(SRC, n);
    assert.ok(a && b, n);
    assert.equal(b.text, a.text, n + ' changed');
  }
  assert.equal(X.decl(SRC, 'VAULT_ROUNDS').match(/VAULT_ROUNDS = (\d+)/)[1], X.decl(OLD_APP, 'VAULT_ROUNDS').match(/VAULT_ROUNDS = (\d+)/)[1]);
});

/* ---------- 2. Data the live app wrote, read by the new app ---------- */
function storage(start) {
  const m = new Map(Object.entries(start || {}));
  return {map: m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }};
}
function idb(start) {
  const m = new Map(Object.entries(start || {})), copy = v => JSON.parse(JSON.stringify(v));
  return {m, idbPut: (k, v) => { m.set(k, copy(v)); return Promise.resolve(); }, idbGet: k => Promise.resolve(m.has(k) ? copy(m.get(k)) : undefined), idbDel: k => { m.delete(k); return Promise.resolve(); }};
}
const tick = () => new Promise(r => setTimeout(r, 0));
// A live phone's data, as the live app holds it in memory.
const CONFIG = {cycleStartDay: 25, categories: [{id: 'groc', name: 'Groceries', type: 'Expense', budget: 12000, group: 'Variable'}, {id: 'disc', name: 'Discretionary', type: 'Expense', unplanned: true, budget: 0},
  {id: 'sal', name: 'Salary', type: 'Income'}, {id: 'cardpay', name: 'Card payment', type: 'Transfer'}, {id: 'invest', name: 'Investment', type: 'Transfer', role: 'invest'}],
  accounts: [{id: 'hdfc', name: 'HDFC Arhaan', cls: 'Bank', liquid: true, vault: 'r01'}, {id: 'pay1', name: 'HDFC ARHAAN', cls: 'Bank', pay: true, vault: 'r01'}, {id: 'fd', name: 'SBI FD', cls: 'FD'}, {id: 'cash', name: 'Cash', cls: 'Cash', liquid: true}],
  cards: [{id: 'k1', name: 'Regalia', stmtDay: 5, dueDay: 25, src: 'vault'}], payBanks: ['pay1']};
const CYCLES = {'2026-12': {key: '2026-12', txns: {
  t1: {date: '2026-12-01', amount: 450, cat: 'groc', acct: 'cash', note: 'veg', at: 1764556800000},
  t2: {date: '2026-12-02', amount: 25000, cat: 'invest', acct: 'pay1', inv: 'fd', at: 1764643200000},
  t3: {date: '2026-12-03', amount: 900, cat: 'groc', card: 'k1', at: 1764729600000},
  t4: {date: '2026-12-04', amount: 18000, cat: 'disc', card: 'k1', tag: 'Kashmir trip', at: 1764816000000}}}};
const OUTBOX = [{t: 'txn', txn: {id: 't5', date: '2026-12-10', amount: 300, cat: 'groc', acct: 'pay1', at: 1765324800000}}, {t: 'deltxn', id: 't0'},
  {t: 'bal', date: '2026-12-10', values: {hdfc: 80000, 'time:hdfc': 1765330000000}}, {t: 'fix', card: 'k1', sd: '2026-12-05', v: 5000},
  {t: 'txn', txn: {id: 't6', date: '2026-12-10', amount: 1000, cat: 'invest', acct: 'pay1', inv: 'fd', at: 1765330000000}},
  {t: 'remput', items: [{id: 'r1', kind: 'once', title: 'Insurance', due: '2026-12-20'}]}, {t: 'config', config: CONFIG}];
const VAULT = {enc: {r01: 'v1.aaa.bbb', r02: 'v1.ccc.ddd'}, meta: {mode: 'open', v: 1}, pending: [{t: 'vput', id: 'r02', data: 'v1.ccc.ddd'}]};
function livePhone() {
  const ls = storage(), db = idb();
  let n = 0;
  const sb = {localStorage: ls, JSON, Object, Date, Math, Array, Set, String,
    state: {mine: {t1: 1}, config: plain(CONFIG), cycles: plain(CYCLES), balances: {'2026-11-30': {date: '2026-11-30', values: {hdfc: 90000, fd: 300000}}},
      cardfix: {k1: {card: 'k1', fix: {'2026-11-05': 4200}}}, rem: {items: [{id: 'r1', kind: 'once', title: 'Insurance', due: '2026-12-20'}], auto: [], st: {}}},
    Sync: {url: '', key: '', session: 'sess-tok', me: {email: 'owner@example.com', role: 'Owner'}, outbox: plain(OUTBOX), seen: new Set(), last: 1765330000000},
    IDB: {db: {}, conn: null}, idbPut: db.idbPut, storageFull() {}, newId: () => 'u' + (++n),
    V: plain(VAULT), isOpenMode: () => true, signedIn: () => true};
  const f = X.load(OLD_APP, ['LS_CONN', 'LS_VAULT', 'stampOps', 'saveCache', 'writeConn', 'saveConn', 'vSaveCache'], sb);
  f.saveCache(); f.saveConn(); f.vSaveCache();
  return {ls, db, sb};
}

test('the live app\'s sheet copy, waiting changes and sign-in are all read by the new app', async () => {
  const {ls, db, sb: old} = livePhone();
  assert.ok(ls.getItem('budgetTracker.cache.v1') && ls.getItem('budgetTracker.outbox.v1') && ls.getItem('budgetTracker.conn.v1') && ls.getItem('budgetTracker.vault.v1'));
  assert.ok(db.m.get('conn'), 'the live app also kept the sign-in in IndexedDB');
  assert.equal(db.m.has('outbox'), false, 'the live app never wrote an IndexedDB outbox');
  const sb = {NB, localStorage: ls, JSON, Object, Date, Math, Array, Set, String, console, Promise, setTimeout,
    state: {}, Sync: {outbox: [], seen: new Set()}, IDB: {db: {}, outbox: (await db.idbGet('outbox')) || null, vault: (await db.idbGet('vault')) || null},
    idbPut: db.idbPut, idbGet: db.idbGet, idbDel: db.idbDel, newId: () => 'new', storageFull() {}, renderBanner() {}, signedIn: () => true, V: {pending: []}, isOpenMode: () => true};
  const f = X.load(SRC, ['LS_CONN', 'LS_VAULT', 'readLsJson', 'remNorm', 'SAVED', 'outSig', 'stampOps', 'loadOutbox', 'loadCache', 'memOnly', 'memCheck', 'outboxToIdb', 'saveCache',
    'vSaveCache', 'vSaveLs', 'vDropCache', 'vLoadCache'], sb);
  Object.assign(sb, f);
  f.loadCache();
  assert.deepEqual(plain(sb.state.config), CONFIG, 'settings');
  assert.deepEqual(plain(sb.state.cycles), CYCLES, 'every entry');
  assert.deepEqual(plain(sb.state.balances), plain(old.state.balances), 'balances');
  assert.deepEqual(plain(sb.state.cardfix), plain(old.state.cardfix), 'card figures');
  assert.deepEqual(plain(sb.state.rem.items), plain(old.state.rem.items), 'reminders');
  assert.deepEqual(Object.keys(sb.state.mine), ['t1']);
  assert.equal(sb.Sync.last, 1765330000000);
  assert.equal(sb.Sync.gs, -1, 'the script version is not known yet, so nothing waits on it');
  assert.deepEqual(plain(sb.state.bases), [], 'no card baselines yet');
  // Every waiting change, in order, with the change ids the live app gave them, nothing twice.
  assert.deepEqual(plain(sb.Sync.outbox), plain(old.Sync.outbox));
  assert.deepEqual(sb.Sync.outbox.map(o => o.t), ['txn', 'deltxn', 'bal', 'fix', 'txn', 'remput', 'config']);
  // The sign-in: the same key, in both stores, as the new start-up reads it.
  assert.equal(f.readLsJson(sb.LS_CONN || 'budgetTracker.conn.v1').session, 'sess-tok');
  assert.equal((await db.idbGet('conn')).session, 'sess-tok');
  // The new app's next save keeps the outbox where the live app kept it, and adds the IndexedDB copy.
  f.saveCache(); await tick();
  assert.deepEqual(JSON.parse(ls.getItem('budgetTracker.outbox.v1')), plain(old.Sync.outbox), 'same localStorage outbox, same format');
  assert.deepEqual(plain((await db.idbGet('outbox')).list), plain(old.Sync.outbox), 'and now also in IndexedDB');
  // The Vault copy: read from localStorage, moved into IndexedDB, and the localStorage copy goes only after it reads back.
  assert.equal(f.vLoadCache(), true);
  assert.deepEqual(plain({enc: sb.V.enc, meta: sb.V.meta, pending: sb.V.pending}), VAULT);
  await new Promise(r => setTimeout(r, 5)); await tick();
  assert.deepEqual(plain((await db.idbGet('vault')).enc), VAULT.enc, 'the Vault copy is in IndexedDB');
  assert.equal(ls.getItem('budgetTracker.vault.v1'), null, 'and only then left localStorage');
});

test('going back is safe too: the live app reads what the new app saved', async () => {
  const {ls, db} = livePhone();
  const sb = {NB, localStorage: ls, JSON, Object, Date, Math, Array, Set, String, console, Promise, setTimeout, state: {}, Sync: {outbox: [], seen: new Set()},
    IDB: {db: {}, outbox: null, vault: null}, idbPut: db.idbPut, idbGet: db.idbGet, idbDel: db.idbDel, newId: () => 'new', storageFull() {}, renderBanner() {}, signedIn: () => true, V: {pending: []}};
  const f = X.load(SRC, ['LS_CONN', 'remNorm', 'SAVED', 'outSig', 'stampOps', 'loadOutbox', 'loadCache', 'memOnly', 'memCheck', 'outboxToIdb', 'saveCache'], sb);
  f.loadCache(); f.saveCache();
  const ob = {localStorage: ls, JSON, Object, state: {}, Sync: {outbox: [], seen: new Set()}, newId: () => 'x', remNorm: null};
  const g = X.load(OLD_APP, ['LS_CONN', 'remNorm', 'stampOps', 'loadCache'], ob);
  g.loadCache();
  assert.deepEqual(plain(ob.state.config), CONFIG);
  assert.deepEqual(plain(ob.state.cycles), CYCLES);
  assert.equal(ob.Sync.outbox.length, OUTBOX.length);
});

test('an investment entry waiting in the live outbox goes to the sheet exactly as the live app sends it', () => {
  const f = X.load(SRC, ['r2', 'INV_PFX', 'invPack'], {});
  assert.equal(f.invPack(OUTBOX[4].txn), 'inv:fd', 'the same Card column as afdaf22 ("inv:" + id)');
  assert.match(X.fn(OLD_APP, 'flush'), /card: INV_PFX \+ o\.txn\.inv/);
});

test('the service worker on /budget/ takes over from the live one: a higher cache number, old live caches cleared, test caches kept', () => {
  const oldN = +OLD('sw.js').match(/const CACHE = 'budget-tracker-v(\d+)'/)[1];
  const src = X.read('sw.js'), newN = +src.match(/const CACHE = NB\.appCache \+ (\d+);/)[1];
  assert.ok(newN > oldN, `new cache ${newN} must be above the live ${oldN}`);
  const CACHE = NB.appCache + newN, VENDOR = NB.vendorCache;
  const f = X.load(src, ['oldCaches'], {NB, CACHE, VENDOR, String});
  const all = ['budget-tracker-v' + oldN, CACHE, 'reader-vendor-v1', 'nb-budget-tracker-v' + newN, 'nb-reader-vendor-v1'];
  assert.deepEqual(plain(f.oldCaches(all)), ['budget-tracker-v' + oldN], 'only the live app\'s old cache goes; the Reader files and the test copy stay');
  assert.equal(VENDOR, 'reader-vendor-v1', 'the Reader\'s pinned files keep their cache, so they are not fetched again');
});

test('on /budget/ nothing names the test copy: the set-up step is the live one, the test-only screens never show', () => {
  // setupTestCopy is named only where the address is not /budget/.
  assert.deepEqual(SRC.split('\n').filter(l => /setupTestCopy/.test(l) && !/^\s*\/\//.test(l)), ["const SETUP_FN = NB.live ? 'keepThisSheet' : 'setupTestCopy';"]);
  assert.match(X.read('contacts/index.html'), /run "\+\(NB\.live\?'keepThisSheet':'setupTestCopy'\)\+"\(\)/);
  assert.equal(X.load(SRC, ['SETUP_FN'], {NB}).SETUP_FN, 'keepThisSheet');
  // The script-address box, and the screen that refuses the live script, are for the test copy only.
  assert.match(X.fn(SRC, 'apiBoxHtml'), /^function apiBoxHtml\(\) \{\n  if \(NB\.live\) return '';/);
  assert.match(X.fn(SRC, 'renderSignIn'), /if \(!NB\.live && !apiUrl\(\)\)/);
  // The name and look stay New Budget's (the owner's choice), on the live address too, as the same installed app.
  assert.match(SRC, /<title>New Budget<\/title>/);
  const man = JSON.parse(X.read('manifest.webmanifest')), was = JSON.parse(OLD('manifest.webmanifest'));
  assert.equal(man.name, 'New Budget'); assert.equal(man.id, was.id, 'same app id: phones update the installed app, no second icon');
  assert.equal(man.start_url, was.start_url); assert.equal(man.scope, was.scope);
  assert.match(X.read('contacts/index.html'), /--accent:#1f7a4d/);
});

/* 12 Dec 2026: the live address keeps its own name, icon and blue look; New Budget stays green. */
test('live (/budget/) gets Budget Tracker, the old icons and the blue look; New Budget keeps its own', () => {
  const v1 = JSON.parse(X.read('manifest-v1.webmanifest')), was = JSON.parse(OLD('manifest.webmanifest')), nb = JSON.parse(X.read('manifest.webmanifest'));
  assert.equal(v1.name, was.name); assert.equal(v1.short_name, was.short_name);
  assert.equal(v1.id, nb.id); assert.equal(v1.start_url, was.start_url); assert.equal(v1.scope, was.scope);
  for (const i of v1.icons) assert.match(i.src, /^icons\/v1\//);
  for (const f of ['icon-192', 'icon-512', 'maskable-512', 'apple-touch-icon'])
    assert.ok(require('fs').readFileSync(require('path').join(__dirname, '..', 'icons/v1/' + f + '.png')).length > 1000, f);
  assert.match(SRC, /var v1 = NB\.live/);
  assert.match(SRC, /v1 \? 'manifest-v1\.webmanifest' : 'manifest\.webmanifest'/);
  assert.doesNotMatch(SRC, /<link rel="manifest"/);
  assert.match(SRC, /html\.v1\{--accent:#2563eb;/);
  assert.match(SRC, /html\.v1\[data-theme="dark"\]\{--accent:#7aa2ff;/);
  assert.match(SRC, /<span class="lw-v1">Budget <b>Tracker<\/b><\/span>/);
  assert.match(X.read('contacts/index.html'), /if \(NB\.live\) document\.documentElement\.classList\.add\('v1'\)/);
  assert.match(X.read('contacts/index.html'), /html\.v1\{--accent:#2563eb;/);
  assert.match(X.read('sw.js'), /'\.\/manifest-v1\.webmanifest'/);
});
