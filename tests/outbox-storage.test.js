'use strict';
/* Phase 1 (P1.1, P1.2): the outbox (changes not yet in the sheet) must survive a full phone. localStorage holds about
   5 MB and fails without a word when full; the big sheet copy (cache) is what fills it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const NB = {bt: 'newBudget.'};
const LS_OUT = 'newBudget.outbox.v1', LS_CACHE = 'newBudget.cache.v1';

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
    LS_OUT, LS_CACHE, newId: () => 'id', storageFull() {}, IDB: {db: null}};
  const f = X.load(X.read('index.html'), ['stampOps', 'saveCache'], sb);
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
    newId: (() => { let n = 0; return () => 'u' + (++n); })(), storageFull() { sb.full = (sb.full || 0) + 1; }, IDB: {db: null}};
  const f = X.load(X.read('index.html'), ['stampOps', 'saveCache'], sb);
  f.saveCache();
  const out = JSON.parse(ls.getItem(LS_OUT));
  assert.deepEqual(out.map(o => o.txn.id), ['a'], 'the outbox was saved');
  assert.ok(sb.full >= 1, 'the full store is reported');
});
