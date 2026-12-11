'use strict';
/* Phase 3 (P3.1): the script says its version in every reply (gs). The app knows the version it needs; below it, a
   banner says exactly what to paste and where, and an older script (no gs) counts as version 0. A script that is not
   set up yet (setup_needed) gets its own banner instead of "Can't reach Google Sheets". */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('index.html');
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
const PROPS = {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/', 'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})};

test('every reply of the script carries its version, errors and the quick "nothing new" reply too', () => {
  const gas = loadCode({tabs: {Users: USERS}, props: PROPS});
  const v = gas.gs.GS_VERSION;
  assert.ok(Number.isInteger(v) && v >= 1, 'GS_VERSION is a whole number');
  const full = gas.post({session: 'tok', ops: [{t: 'config', config: {categories: []}}]});
  assert.equal(full.ok, true); assert.equal(full.gs, v);
  assert.equal(gas.post({session: 'tok', ops: [], since: full.rev}).same, true);
  assert.equal(gas.post({session: 'tok', ops: [], since: full.rev}).gs, v);
  assert.equal(gas.post({session: 'nobody', ops: []}).gs, v, 'a sign-in error');
  assert.equal(JSON.parse(gas.gs.doPost({postData: {contents: '{'}}).getContent()).gs, v, 'bad JSON');
  const unbound = loadCode({tabs: {Users: USERS}, props: {}});
  const r = unbound.post({session: 'tok', ops: []});
  assert.equal(r.error, 'setup_needed'); assert.equal(r.gs, v, 'setup_needed says the version too');
});

test('the app needs exactly the version this Code.gs has', () => {
  const gas = loadCode({tabs: {Users: USERS}, props: PROPS});
  const f = X.load(SRC, ['GS_NEED'], {});
  assert.equal(f.GS_NEED, gas.gs.GS_VERSION, 'raise GS_NEED in index.html and GS_VERSION in Code.gs together');
});

function callSandbox(reply) {
  const sb = {Sync: {session: 's', gs: -1}, apiUrl: () => 'https://script.google.com/macros/s/x/exec', AbortController, setTimeout, clearTimeout, JSON, Object, navigator: {onLine: true},
    fetch: async () => ({json: async () => reply})};
  return {sb, f: X.load(SRC, ['call'], sb)};
}

test('call() keeps the version the script sent; no version means an older script (0)', async () => {
  let {sb, f} = callSandbox({ok: true, gs: 3});
  await f.call([]); assert.equal(sb.Sync.gs, 3);
  ({sb, f} = callSandbox({ok: true}));
  await f.call([]); assert.equal(sb.Sync.gs, 0, 'an older Code.gs');
  ({sb, f} = callSandbox({ok: false, error: 'setup_needed', gs: 2}));
  await assert.rejects(f.call([]), e => e.code === 'setup_needed'); assert.equal(sb.Sync.gs, 2);
  ({sb, f} = callSandbox({ok: false, error: 'busy'}));
  await assert.rejects(f.call([])); assert.equal(sb.Sync.gs, -1, 'an error with no version tells nothing');
});

test('the version is kept with the saved copy, so the banner is right before the first sync', () => {
  assert.match(X.fn(SRC, 'saveCache'), /gs: Sync\.gs/);
  assert.match(X.fn(SRC, 'loadCache'), /Sync\.gs = typeof d\.gs === 'number' \? d\.gs : -1/);
  assert.match(X.fn(SRC, 'saveApi'), /Sync\.gs = -1/, 'another script address: version unknown');
});

function banner(o) {
  const sb = Object.assign({
    $: () => sb.el, el: {hidden: true}, paint(el, h) { sb.html = h; }, esc: s => String(s), agoText: () => '1 min ago', memOnly: () => 0, readUnsent: () => [],
    signedIn: () => true, isEntry: () => false, Date, Math, Number, String
  }, o);
  sb.Sync = Object.assign({outbox: [], last: Date.now(), err: '', me: {role: 'Owner'}, gs: 0}, o.Sync);
  sb.state = Object.assign({config: {}, stale: false, connErr: ''}, o.state);
  sb.NB = sb.NB || {live: false};
  const f = X.load(SRC, ['GS_NEED', 'SETUP_FN', 'gsOld', 'renderBanner'], sb);
  f.renderBanner();
  return sb.html || '';
}

test('an older script: the owner is told exactly what to paste and where; others are told to ask the owner', () => {
  const h = banner({Sync: {gs: 0}});
  assert.match(h, /Paste the new Code\.gs/);
  assert.match(h, /Extensions → Apps Script/); assert.match(h, /Manage deployments/); assert.match(h, /New version/);
  assert.match(h, /an older version/); assert.match(h, /data-act="gs-later"/);
  assert.match(banner({Sync: {gs: 0, me: {role: 'Member'}}}), /Ask the owner to paste the new Code\.gs/);
  assert.doesNotMatch(banner({Sync: {gs: 0}, isEntry: () => true}), /Code\.gs/, 'an entry link is not told');
  assert.doesNotMatch(banner({Sync: {gs: -1}}), /Code\.gs/, 'not known yet: no banner');
  const f = X.load(SRC, ['GS_NEED'], {});
  assert.doesNotMatch(banner({Sync: {gs: f.GS_NEED}}), /Code\.gs/, 'new enough: no banner');
  assert.doesNotMatch(banner({Sync: {gs: 0}, state: {gsLater: true}}), /Code\.gs/, 'Later hides it for this opening');
});

test('setup_needed gets its own banner, with the function to run', () => {
  const h = banner({Sync: {gs: 1, err: 'setup_needed', outbox: [{t: 'txn'}, {t: 'txn'}]}, state: {stale: true}});
  assert.match(h, /isn't set up yet/); assert.match(h, /<b>setupTestCopy<\/b>/); assert.doesNotMatch(h, /keepThisSheet/); assert.match(h, /2 changes are saved on this phone/);
  // On the live address the owner is told the live sheet's one-time step, and the test copy's is never named.
  const live = banner({NB: {live: true}, Sync: {gs: 1, err: 'setup_needed', outbox: []}, state: {stale: true}});
  assert.match(live, /<b>keepThisSheet<\/b>/); assert.doesNotMatch(live, /setupTestCopy|TEST|test copy/);
  assert.doesNotMatch(h, /Can't reach Google Sheets/);
  assert.doesNotMatch(h, /TEST|test copy/, 'no test-copy wording');
  assert.match(banner({Sync: {err: 'no_answer', last: 0, gs: 1}, state: {stale: true}}), /Can't reach Google Sheets/, 'other failures as before');
});
