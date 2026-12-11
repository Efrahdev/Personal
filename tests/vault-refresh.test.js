'use strict';
/* Phase 3 (P3.8): the Vault fetches the sheet's copy again when it comes on screen and the last fetch is over 2 minutes
   old, so a change made on another phone shows up (before: once per app start). */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
const tick = () => new Promise(r => setTimeout(r, 0));
function vault(o = {}) {
  const sb = {
    V: Object.assign({pending: [], epoch: 0, loaded: true, loading: false, meta: {mode: 'open'}, enc: {old: 'x'}, key: {}, fetched: Date.now() - 5 * 60000}, o.V),
    Sync: {me: {role: 'Owner'}}, signedIn: () => true, isOpenMode: () => true, vFlushing: false,
    calls: [], decrypted: 0, drawn: 0, flushed: 0, Date, Array, JSON, atob: s => Buffer.from(s, 'base64').toString('binary'),
    vApplyLocal() {}, vSaveCache() {}, async vDecryptAll() { sb.decrypted++; }, renderVaultLists() { sb.drawn++; }, vFlush() { sb.flushed++; }
  };
  sb.call = (ops, auth) => new Promise(res => { sb.calls.push({ops, auth, res}); });
  const f = X.load(SRC, ['V_FRESH', 'vCall', 'vRefresh'], sb);
  // vFlushing is a top-level let in the page; here it is the sandbox's own.
  return {sb, f};
}

test('opening the Vault fetches it again when the last fetch is over 2 minutes old', async () => {
  const {sb, f} = vault();
  assert.equal(f.vRefresh(), true);
  assert.equal(sb.calls.length, 1); assert.equal(sb.calls[0].auth.vault, true); assert.equal(sb.calls[0].auth.lite, true, 'no budget data needed');
  assert.equal(f.vRefresh(), false, 'one at a time');
  sb.calls[0].res({ok: true, vault: [{id: 'r1', data: 'enc1'}]});
  await tick(); await tick();
  assert.deepEqual(Object.keys(sb.V.enc), ['r1'], "the other phone's change is here");
  assert.equal(sb.decrypted, 1); assert.equal(sb.drawn, 1);
  assert.ok(Date.now() - sb.V.fetched < 1000);
  assert.equal(f.vRefresh(), false, 'fetched just now: not again');
});

test('fresh enough, not loaded, or not the owner: nothing is fetched', () => {
  for (const o of [{V: {fetched: Date.now() - 60000}}, {V: {loaded: false}}, {V: {loading: true}}]) {
    const {sb, f} = vault(o); assert.equal(f.vRefresh(), false); assert.equal(sb.calls.length, 0);
  }
  const {sb, f} = vault(); sb.Sync.me = {role: 'Member'};
  assert.equal(f.vRefresh(), false);
});

test('changes waiting to be saved are sent instead (the save brings the sheet copy back)', () => {
  const {sb, f} = vault({V: {pending: [{t: 'vput', id: 'a'}]}});
  assert.equal(f.vRefresh(), true); assert.equal(sb.flushed, 1); assert.equal(sb.calls.length, 0);
});

test('a refresh overtaken by a save leaves the newer copy alone', async () => {
  const {sb, f} = vault();
  f.vRefresh();
  sb.V.saves = 1; sb.V.enc = {saved: 'new'}; // a save reached the sheet while the refresh was on its way
  sb.calls[0].res({ok: true, vault: [{id: 'r1', data: 'old copy'}]});
  await tick(); await tick();
  assert.deepEqual(Object.keys(sb.V.enc), ['saved']);
  assert.equal(sb.V.refreshing, false, 'ready for the next one');
});

test('the Vault screen and the app coming back to it ask for a refresh; a save records the fetch', () => {
  assert.match(X.fn(SRC, 'setView'), /state\.view === 'vault' && prev !== 'vault'\) vRefresh\(\)/);
  assert.match(SRC, /visibilityState === 'visible' && state\.view === 'vault' && state\.config\) vRefresh\(\)/);
  assert.match(X.fn(SRC, 'vFlush'), /V\.fetched = Date\.now\(\); V\.saves = /);
});
