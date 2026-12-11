'use strict';
/* Phase 1 (P1.1, P1.2): the outbox (changes not yet in the sheet) must survive a full phone. localStorage holds about
   5 MB and fails without a word when full; the big sheet copy (cache) is what fills it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const NB = {bt: 'newBudget.'};
const LS_OUT = 'newBudget.outbox.v1', LS_CACHE = 'newBudget.cache.v1', LS_VAULT = 'newBudget.vault.v1';
const SRC = X.read('index.html');
const SAVE_FNS = ['SAVED', 'outSig', 'stampOps', 'outboxToIdb', 'memOnly', 'memCheck', 'saveCache'];

/* A localStorage with room for `room` characters in all. Writes that do not fit throw, like a full phone. */
function fakeStorage(room, start) {
  const m = new Map(Object.entries(start || {})), writes = [];
  const used = (skip) => [...m].reduce((a, [k, v]) => a + (k === skip ? 0 : k.length + v.length), 0);
  return {
    writes, map: m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { v = String(v); writes.push(k); if (used(k) + k.length + v.length > room) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } m.set(k, v); },
    removeItem: k => { m.delete(k); }
  };
}

test('saveCache writes the outbox before the big cache', () => {
  const ls = fakeStorage(1e9);
  const sb = {localStorage: ls, JSON, Object, Sync: {outbox: [{t: 'txn', u: 'u1'}], seen: new Set(), last: 0}, state: {mine: {}, config: {}, cycles: {}, balances: {}, cardfix: {}},
    LS_OUT, LS_CACHE, newId: () => 'id', storageFull() {}, IDB: {db: null}, console, Math, renderBanner() {}};
  const f = X.load(X.read('index.html'), SAVE_FNS, sb);
  f.saveCache();
  assert.ok(ls.writes.indexOf(LS_OUT) >= 0 && ls.writes.indexOf(LS_OUT) < ls.writes.indexOf(LS_CACHE), 'outbox first: ' + ls.writes.join(', '));
});

test('when the phone is nearly full, the outbox gets the room before the cache does', () => {
  // The saved copies take most of the room. The new outbox and the new cache each need a little more; there is room
  // for one of them only. The outbox must win: the cache can be fetched again from the sheet, the outbox cannot.
  const config = {big: 'x'.repeat(3000)};
  const oldCache = JSON.stringify({mine: [], config, cycles: {}, balances: {}, cardfix: {}, rem: null, last: 0});
  const ls = fakeStorage(oldCache.length + LS_CACHE.length + LS_OUT.length + 2 + 150, {[LS_CACHE]: oldCache, [LS_OUT]: '[]'});
  const sb = {localStorage: ls, JSON, Object, Sync: {outbox: [{t: 'txn', txn: {id: 'a', note: 'y'.repeat(60)}}], seen: new Set(), last: 0},
    state: {mine: {}, config: {big: config.big + 'z'.repeat(100)}, cycles: {}, balances: {}, cardfix: {}}, LS_OUT, LS_CACHE,
    newId: (() => { let n = 0; return () => 'u' + (++n); })(), storageFull() { sb.full = (sb.full || 0) + 1; }, IDB: {db: null}, console, Math, renderBanner() {}};
  const f = X.load(X.read('index.html'), SAVE_FNS, sb);
  f.saveCache();
  const out = JSON.parse(ls.getItem(LS_OUT));
  assert.deepEqual(out.map(o => o.txn.id), ['a'], 'the outbox was saved');
  assert.ok(sb.full >= 1, 'the full store is reported');
});

/* ---------- P1.2: the outbox and the Vault copy live in IndexedDB; the outbox is also kept in localStorage ---------- */
/* IndexedDB as the app's idbGet/idbPut/idbDel see it: a Map, with switches to make writes or reads fail. */
function fakeIdb(start) {
  const m = new Map(Object.entries(start || {})), db = {m, failPut: false, failGet: false, puts: [], dels: []};
  const copy = v => JSON.parse(JSON.stringify(v)); // put() stores a copy, as IndexedDB does
  db.idbPut = (k, v) => { db.puts.push(k); if (db.failPut) return Promise.reject(new Error('QuotaExceededError')); m.set(k, copy(v)); return Promise.resolve(); };
  db.idbGet = k => db.failGet ? Promise.reject(new Error('read failed')) : Promise.resolve(m.has(k) ? copy(m.get(k)) : undefined);
  db.idbDel = k => { db.dels.push(k); m.delete(k); return Promise.resolve(); };
  return db;
}
const tick = () => new Promise(r => setTimeout(r, 0));
function app(opt = {}) {
  const ls = opt.ls || fakeStorage(1e9), db = opt.db || fakeIdb(), errors = [];
  const sb = {localStorage: ls, JSON, Object, Math, Array, Set, Date, Promise, String, setTimeout: opt.setTimeout || (() => 0),
    console: {error: (...a) => errors.push(a.join(' ')), log() {}},
    Sync: {outbox: opt.outbox || [], seen: new Set(), last: 0}, state: {mine: {}, config: {}, cycles: {}, balances: {}, cardfix: {}},
    LS_OUT, LS_CACHE, LS_VAULT, IDB: {db: opt.noIdb ? null : {}, outbox: opt.rec || null, vault: opt.vault || null},
    idbPut: db.idbPut, idbGet: db.idbGet, idbDel: db.idbDel,
    newId: (() => { let n = 0; return () => 'n' + (++n); })(), storageFull() { sb.full = (sb.full || 0) + 1; },
    renderBanner() { sb.banners = (sb.banners || 0) + 1; }, signedIn: () => true, applyLocal: op => { (sb.applied = sb.applied || []).push(op.u); }, render() {}, flush() {},
    V: {pending: opt.pending || [], meta: {mode: 'open'}, enc: {a: 'x'}}, isOpenMode: () => true};
  const f = X.load(SRC, [...SAVE_FNS, 'loadOutbox', 'lateOutbox', 'dropSavedCopies', 'vSaveCache', 'vSaveLs', 'vDropCache', 'vLoadCache'], sb);
  return {sb, f, ls, db, errors};
}
const ops = (...us) => us.map(u => ({t: 'txn', txn: {id: 't' + u}, u}));
const us = list => list.map(o => o.u);

test('the outbox is written to IndexedDB too, so a full localStorage loses nothing at the next start', async () => {
  const ls = fakeStorage(1e9), db = fakeIdb();
  const a = app({ls, db, outbox: ops('a')});
  a.f.saveCache(); await tick();
  ls.setItem = () => { throw new Error('QuotaExceededError'); }; // localStorage is full from now on
  a.sb.Sync.outbox.push(...ops('b', 'c'));
  a.f.saveCache(); await tick();
  assert.deepEqual(JSON.parse(ls.map.get(LS_OUT)).map(o => o.u), ['a'], 'localStorage still has the old copy');
  assert.deepEqual(us(db.m.get('outbox').list), ['a', 'b', 'c']);
  assert.equal(a.sb.banners || 0, 0, 'no banner: the changes are saved in IndexedDB');
  // Next start.
  const b = app({ls, db, rec: db.m.get('outbox')});
  assert.deepEqual(us(b.f.loadOutbox()), ['a', 'b', 'c']);
});

test('when localStorage was written after the IndexedDB copy, localStorage is the newer copy', async () => {
  const ls = fakeStorage(1e9), db = fakeIdb();
  const a = app({ls, db, outbox: ops('a', 'b')});
  a.f.saveCache(); await tick();
  db.failPut = true; // the IndexedDB write is lost (the app was closed before it landed)
  a.sb.Sync.outbox.splice(0, 1); a.sb.Sync.outbox.push(...ops('c')); // a was sent; c is new
  a.f.saveCache(); await tick();
  const b = app({ls, db, rec: db.m.get('outbox')});
  assert.deepEqual(us(b.f.loadOutbox()), ['b', 'c'], 'c kept, and a (already in the sheet) is not sent again');
});

test('start-up joins the two copies by change id, in order, with nothing twice and nothing lost', () => {
  const lsList = ops('a', 'b', 'c'), raw = JSON.stringify(lsList);
  const ls = () => fakeStorage(1e9, {[LS_OUT]: raw});
  const sig = app({}).f.outSig(raw);
  // IndexedDB saw this same localStorage copy, then got d: IndexedDB is newer.
  assert.deepEqual(us(app({ls: ls(), rec: {v: 1, ls: sig, list: [...lsList, ...ops('d'), ...ops('d')]}}).f.loadOutbox()), ['a', 'b', 'c', 'd']);
  // IndexedDB saw an older localStorage copy: localStorage is newer.
  assert.deepEqual(us(app({ls: ls(), rec: {v: 1, ls: 'old', list: ops('a', 'b')}}).f.loadOutbox()), ['a', 'b', 'c']);
  // Only one copy: that one (the first start after this update has only localStorage).
  assert.deepEqual(us(app({ls: ls()}).f.loadOutbox()), ['a', 'b', 'c']);
  assert.deepEqual(us(app({ls: fakeStorage(1e9), rec: {v: 1, ls: '', list: ops('x')}}).f.loadOutbox()), ['x']);
  assert.deepEqual(us(app({ls: fakeStorage(1e9, {[LS_OUT]: '{broken'}), rec: {v: 1, ls: 'other', list: ops('x')}}).f.loadOutbox()), ['x'], 'an unreadable localStorage copy');
});

test('a slow database that opens after start still gives up changes only it held', () => {
  const lsList = ops('a'), raw = JSON.stringify(lsList);
  const a = app({ls: fakeStorage(1e9, {[LS_OUT]: raw})});
  a.sb.Sync.outbox = a.f.loadOutbox(); a.f.stampOps();
  a.f.lateOutbox({v: 1, ls: a.f.outSig(raw), list: ops('a', 'b')});
  assert.deepEqual(us(a.sb.Sync.outbox), ['a', 'b']);
  assert.deepEqual(a.sb.applied, ['b']);
  a.f.lateOutbox({v: 1, ls: 'older', list: ops('a', 'z')}); // an older IndexedDB copy: nothing from it
  assert.deepEqual(us(a.sb.Sync.outbox), ['a', 'b']);
});

test('when neither copy can be written, a banner stays until the changes are saved or sent', async () => {
  const ls = fakeStorage(1e9), db = fakeIdb();
  ls.setItem = () => { throw new Error('QuotaExceededError'); }; db.failPut = true;
  const a = app({ls, db, outbox: ops('a', 'b', 'c')});
  a.f.saveCache(); await tick();
  assert.equal(a.f.memOnly(), 3);
  assert.ok(a.sb.banners >= 1, 'the banner was drawn');
  const html = X.fn(SRC, 'renderBanner');
  assert.match(html, /only in this phone's memory;<\/b> keep the app open until it syncs/);
  a.f.saveCache(); await tick();
  assert.equal(a.f.memOnly(), 3, 'still up on the next save');
  db.failPut = false; a.f.saveCache(); await tick();
  assert.equal(a.f.memOnly(), 0, 'gone once IndexedDB holds them');
  db.failPut = true; a.f.saveCache(); await tick();
  a.sb.Sync.outbox.length = 0; a.f.saveCache(); await tick();
  assert.equal(a.f.memOnly(), 0, 'gone once they are sent');
  assert.ok(a.errors.length >= 1, 'the failure is logged, not hidden');
});

test('the Vault copy moves to IndexedDB; the old localStorage copy goes only after the new one reads back', async () => {
  const old = JSON.stringify({enc: {a: 'old'}, meta: {mode: 'open'}, pending: []});
  // Read back fails: the old copy stays.
  let ls = fakeStorage(1e9, {[LS_VAULT]: old}), db = fakeIdb();
  db.failGet = true;
  let a = app({ls, db}); a.f.vSaveCache(); await tick(); await tick();
  assert.ok(ls.map.has(LS_VAULT), 'kept: the new copy did not read back');
  // Read back works: the old copy goes, and the new one is in IndexedDB.
  db.failGet = false;
  a.f.vSaveCache(); await tick(); await tick();
  assert.equal(ls.map.has(LS_VAULT), false);
  assert.deepEqual(db.m.get('vault').enc, {a: 'x'});
});

test('vSaveCache no longer hides a failure: with both stores full, waiting Vault changes show in the banner', async () => {
  const ls = fakeStorage(1e9), db = fakeIdb();
  ls.setItem = () => { throw new Error('QuotaExceededError'); }; db.failPut = true;
  const a = app({ls, db, pending: [{t: 'vput', id: 'r1'}, {t: 'vput', id: 'r2'}]});
  a.f.vSaveCache(); await tick(); await tick();
  assert.equal(a.f.memOnly(), 2);
  assert.ok(a.errors.some(e => /Vault copy/.test(e)), 'logged');
  assert.ok(a.sb.full >= 1, 'and said');
});

test('the Vault opens from the newer copy, and an old localStorage copy is moved into IndexedDB', () => {
  const later = [];
  const lsCopy = JSON.stringify({enc: {a: 'ls'}, meta: {mode: 'open'}, pending: []}); // from before this update: no time
  let a = app({ls: fakeStorage(1e9, {[LS_VAULT]: lsCopy}), vault: {t: 5, enc: {a: 'idb'}, meta: {mode: 'open'}, pending: []}});
  assert.equal(a.f.vLoadCache(), true); assert.equal(a.sb.V.enc.a, 'idb');
  a = app({ls: fakeStorage(1e9, {[LS_VAULT]: lsCopy}), setTimeout: fn => later.push(fn)});
  assert.equal(a.f.vLoadCache(), true); assert.equal(a.sb.V.enc.a, 'ls');
  assert.equal(later.length, 1, 'a move into IndexedDB is scheduled');
});

test('signing out and the kill switch remove both saved copies', () => {
  const db = fakeIdb({outbox: {list: ops('a')}, vault: {t: 1}});
  const a = app({db}); a.f.dropSavedCopies();
  assert.deepEqual(db.dels.sort(), ['outbox', 'vault']);
  for (const [name, re] of [['wipeForKill', /dropSavedCopies\(\)/], ['forgetSignIn', /vDropCache\(\)/]]) assert.match(X.fn(SRC, name), re, name);
  assert.match(SRC, /dataset\.act === 'disconnect'[^\n]*\n(?:[^\n]*\n){0,6}\s*dropSavedCopies\(\);/, 'Disconnect');
  assert.match(X.fn(SRC, 'loadCache'), /Sync\.outbox = loadOutbox\(\)/);
  assert.match(X.fn(SRC, 'bootStore'), /idbGet\('outbox'\)[\s\S]*idbGet\('vault'\)/);
});
