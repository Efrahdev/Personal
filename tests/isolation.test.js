'use strict';
/* Step 0: the live app (/budget/) and the test copy (/new-budget/) share one web address, so they share localStorage,
   IndexedDB, Cache Storage and BroadcastChannels. These checks prove that every name the app keeps there comes from
   one helper (nbNames), that the live address gets exactly today's names, that any other address gets its own, that
   the test copy never talks to the live script, and that the service worker deletes only its own caches.
   Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const X = require('./lib/extract');

const LIVE_API = 'https://script.google.com/macros/s/AKfycbzMb_87-nOMCRF10ieNSvUPlBLcIbu6PhpqQHw8riETufRlKF2ZEdBFttyMZc8Rwngg/exec';
const TEST_API = 'https://script.google.com/macros/s/AKfycbTESTdeploymentForTheTestCopy0123456789abcdef/exec';
const HELPER_FILES = ['index.html', 'contacts/index.html', 'reader/js/boot.js', 'sw.js'];
const READER_JS = fs.readdirSync(path.join(X.ROOT, 'reader/js')).filter(f => f.endsWith('.js')).map(f => 'reader/js/' + f);
const SCAN_FILES = ['index.html', 'contacts/index.html', 'sw.js', 'reader/index.html', ...READER_JS];
const LIVE_PATHS = ['/budget/', '/budget/index.html', '/budget/reader/', '/budget/reader/index.html', '/budget/contacts/', '/budget/sw.js'];
const TEST_PATHS = ['/new-budget/', '/new-budget/index.html', '/new-budget/reader/', '/new-budget/contacts/', '/new-budget/sw.js',
  '/', '/index.html', '/budget', '/budgets/', '/budget-x/', '/x/budget/', '/home/someone/budget/index.html', ''];

// Today's names (commit afdaf22), file by file. On /budget/ the code must produce exactly these.
const TODAY = {
  'index.html': ['budget-app', 'budget-contacts', 'budget-reader', 'budget-sw', 'budgetTracker.cache.v1', 'budgetTracker.conn.v1',
    'budgetTracker.email.v1', 'budgetTracker.hand', 'budgetTracker.notes.v1', 'budgetTracker.outbox.v1', 'budgetTracker.push',
    'budgetTracker.rdClaim.', 'budgetTracker.readerInbox.v1', 'budgetTracker.remSeen', 'budgetTracker.setupOpen',
    'budgetTracker.showMoney', 'budgetTracker.text', 'budgetTracker.theme', 'budgetTracker.unsent.v1', 'budgetTracker.vault.v1',
    'gharKhata.data.v1', 'gharKhata.pref.v1'],
  'contacts/index.html': ['budget-app', 'budget-contacts', 'budgetContacts.look', 'budgetTracker.conn.v1', 'budgetTracker.hand',
    'budgetTracker.text', 'budgetTracker.theme'],
  'sw.js': ['budget-app', 'budget-sw', 'budget-tracker-v*', 'reader-vendor-v1'],
  'reader/js/boot.js': ['budgetReader.prefs.v1', 'budgetTracker.theme'],
  'reader/js/bridge.js': ['budget-reader', 'budgetTracker.readerInbox.v1', 'gharKhata.pref.v1'],
  'reader/js/store.js': ['budget-reader'],
  'reader/js/prefs.js': ['budgetReader.prefs.v1', 'budgetTracker.theme']
};
const LIVE_LITERAL = /['"`](?:budgetTracker\.|gharKhata\.|budgetContacts\.|budgetReader\.|budget-app|budget-contacts|budget-reader|budget-sw|budget-tracker-v|reader-vendor-)/;
const LIVE_EXEC = /AKfycbzMb_87-nOMCRF10ieNSvUPlBLcIbu6PhpqQHw8riETufRlKF2ZEdBFttyMZc8Rwngg/;

const helper = file => X.load(X.read(file), ['nbNames']).nbNames;
const plain = o => JSON.parse(JSON.stringify(o)); // drops the functions

/* Every name a file builds from the helper: NB.bt + 'conn.v1', NB.appDb, NB.appCache + 113 … worked out for NB. */
function namesBuilt(src, NB) {
  const out = new Set();
  for (const m of src.matchAll(/\bNB\.(bt|gk|bc|br)\s*\+\s*(['"])([^'"]*)\2/g)) out.add(NB[m[1]] + m[3]);
  for (const m of src.matchAll(/\bNB\.appCache\s*\+\s*['"]?(\d+)/g)) out.add(NB.appCache + m[1]);
  for (const m of src.matchAll(/\bNB\.(appDb|contactsDb|readerDb|readerChan|swSrc|readerSrc|contactsSrc|vendorCache)\b/g)) out.add(NB[m[1]]);
  return out;
}

test('each page and script has the helper, and every copy of it is the same', () => {
  const texts = HELPER_FILES.map(f => { const h = X.findFunction(X.read(f), 'nbNames'); assert.ok(h, 'no nbNames in ' + f); return h.text; });
  texts.forEach((t, i) => assert.equal(t, texts[0], HELPER_FILES[i] + ' has a different nbNames'));
});

test('on /budget/ the helper gives exactly today\'s names', () => {
  for (const f of HELPER_FILES) for (const p of LIVE_PATHS) {
    const NB = helper(f)(p);
    assert.deepEqual(plain(NB), {live: true, bt: 'budgetTracker.', gk: 'gharKhata.', bc: 'budgetContacts.', br: 'budgetReader.',
      appDb: 'budget-app', contactsDb: 'budget-contacts', readerDb: 'budget-reader', readerChan: 'budget-reader',
      swSrc: 'budget-sw', readerSrc: 'budget-reader', contactsSrc: 'budget-contacts',
      appCache: 'budget-tracker-v', vendorCache: 'reader-vendor-v1', liveApi: LIVE_API}, `${f} at ${p}`);
  }
});

test('any other address gets its own names (newBudget. and nb-), never a live one', () => {
  const live = plain(helper('index.html')('/budget/'));
  for (const f of HELPER_FILES) for (const p of TEST_PATHS) {
    const NB = plain(helper(f)(p));
    assert.equal(NB.live, false, `${f} at "${p}"`);
    for (const k of ['bt', 'gk', 'bc', 'br']) assert.equal(NB[k], 'newBudget.', `${f} ${k} at "${p}"`);
    for (const k of ['appDb', 'contactsDb', 'readerDb', 'readerChan', 'swSrc', 'readerSrc', 'contactsSrc', 'appCache', 'vendorCache']) {
      assert.equal(NB[k], 'nb-' + live[k], `${f} ${k} at "${p}"`);
    }
  }
});

test('outside the helper no file names live storage, caches, channels or the live script', () => {
  for (const f of SCAN_FILES) {
    const rest = X.without(X.read(f), ['nbNames']);
    const lines = rest.split('\n');
    lines.forEach((line, i) => {
      assert.ok(!LIVE_LITERAL.test(line), `${f}: live name outside the helper: ${line.trim().slice(0, 140)}`);
      assert.ok(!LIVE_EXEC.test(line), `${f}: live script address outside the helper: ${line.trim().slice(0, 140)}`);
    });
  }
});

test('on /budget/ each file builds exactly today\'s names; elsewhere only test names', () => {
  for (const f of Object.keys(TODAY)) {
    const src = X.without(X.read(f), ['nbNames']);
    // Every localStorage prefix is joined to a fixed key, so the list below is complete.
    const bare = [...src.matchAll(/\bNB\.(bt|gk|bc|br)\b(?!\s*\+\s*['"])/g)];
    assert.equal(bare.length, 0, `${f}: NB.${bare[0] && bare[0][1]} used without a fixed key`);
    const liveNames = [...namesBuilt(src, helper('index.html')('/budget/'))].map(n => n.replace(/^budget-tracker-v\d+$/, 'budget-tracker-v*')).sort();
    assert.deepEqual(liveNames, [...TODAY[f]].sort(), f);
    for (const n of namesBuilt(src, helper('index.html')('/new-budget/'))) assert.match(n, /^(newBudget\.|nb-)/, `${f}: ${n}`);
  }
});

test('the reader modules take their names from boot.js (no names of their own)', () => {
  const boot = X.read('reader/js/boot.js');
  assert.match(boot, /var NB = nbNames\(location\.pathname\)/);
  for (const f of ['reader/js/bridge.js', 'reader/js/store.js', 'reader/js/prefs.js']) assert.match(X.read(f), /const NB = self\.NB;/, f);
});

test('a test copy accepts only a deployed script address, never the live one', () => {
  const NB = helper('index.html')('/new-budget/');
  assert.equal(NB.okApi(TEST_API), true);
  for (const bad of [LIVE_API, '', null, undefined, 42, 'http://script.google.com/macros/s/AKfycbTESTdeploymentForTheTestCopy0123/exec',
    'https://script.google.com/macros/s/AKfycbTESTdeploymentForTheTestCopy0123/dev', TEST_API + '?x=1', ' ' + TEST_API,
    'https://script.google.com.evil.example/macros/s/AKfycbTESTdeploymentForTheTestCopy0123/exec',
    'https://script.googleusercontent.com/macros/s/AKfycbTESTdeploymentForTheTestCopy0123/exec', 'https://example.com/exec']) {
    assert.equal(NB.okApi(bad), false, String(bad));
  }
});

/* index.html: the request function. A test copy with no saved address sends nothing at all. */
function appCall(pathname, api) {
  const fetches = [];
  const sandbox = {
    NB: helper('index.html')(pathname), Sync: {session: 's1', key: '', api}, navigator: {onLine: true},
    AbortController, setTimeout, clearTimeout, JSON, Object,
    fetch: async (url, o) => { fetches.push(url); return {json: async () => ({ok: true, url})}; }
  };
  const code = X.read('index.html');
  sandbox.API_URL = /const API_URL = NB\.live \? NB\.liveApi : '';/.test(code) ? (sandbox.NB.live ? LIVE_API : '') : undefined;
  const f = X.load(code, ['apiUrl', 'call'], sandbox);
  return {f, fetches};
}
test('index.html: call() goes only to the saved test address; with none it makes no request', async () => {
  let a = appCall('/new-budget/', '');
  await assert.rejects(a.f.call([]), e => e.code === 'no_script');
  assert.equal(a.fetches.length, 0);
  a = appCall('/new-budget/', LIVE_API);
  await assert.rejects(a.f.call([]), e => e.code === 'no_script');
  assert.equal(a.fetches.length, 0);
  a = appCall('/new-budget/', TEST_API);
  await a.f.call([]);
  assert.deepEqual(a.fetches, [TEST_API]);
  a = appCall('/budget/', TEST_API); // live always uses the live script, whatever is stored
  await a.f.call([]);
  assert.deepEqual(a.fetches, [LIVE_API]);
});

test('index.html: the live address is used only through apiUrl()', () => {
  const src = X.read('index.html');
  assert.match(src, /const API_URL = NB\.live \? NB\.liveApi : '';/);
  const uses = [...src.matchAll(/\bAPI_URL\b/g)].length;
  const inApiUrl = [...X.fn(src, 'apiUrl').matchAll(/\bAPI_URL\b/g)].length;
  assert.equal(uses - inApiUrl, 1, 'API_URL used outside apiUrl()');
  assert.doesNotMatch(src, /fetch\(\s*API_URL/);
  assert.match(X.fn(src, 'remSnapshot'), /api: apiUrl\(\)/, 'the alert snapshot must carry the saved address');
});

test('index.html: the sign-in screen asks for the script address and shows the one in use', () => {
  const src = X.read('index.html');
  const box = (pathname, api) => X.load(src, ['apiBoxHtml'], {NB: helper('index.html')(pathname), Sync: {api},
    esc: s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')}).apiBoxHtml();
  assert.equal(box('/budget/', ''), '');
  const empty = box('/new-budget/', '');
  assert.match(empty, /Script address/);
  assert.match(empty, /id="nbApiForm"/);
  const set = box('/new-budget/', TEST_API);
  assert.ok(set.includes(TEST_API), 'shows the address in use');
});

/* contacts/index.html: the sign-in and the address come from the budget app's own (prefixed) sign-in. */
async function contactsAuth(pathname, conn) {
  const reads = [];
  const sandbox = {
    NB: helper('contacts/index.html')(pathname), setTimeout, clearTimeout, JSON, Object,
    localStorage: {getItem: k => { reads.push(k); return conn ? JSON.stringify(conn) : null; }},
    indexedDB: {open: () => { throw new Error('no idb in tests'); }}
  };
  const src = X.read('contacts/index.html');
  sandbox.LS_CONN = eval(src.match(/const LS_CONN\s*=\s*([^;]+);/)[1].replace(/\bNB\b/g, 'sandbox.NB'));
  const f = X.load(src, ['budgetConnIDB', 'budgetAuth'], sandbox);
  return {auth: await f.budgetAuth(), reads};
}
test('contacts: reads the sign-in under its own name and uses only the saved test address', async () => {
  let r = await contactsAuth('/new-budget/contacts/', {session: 's1', api: TEST_API, t: 1});
  assert.deepEqual(r.reads, ['newBudget.conn.v1']);
  assert.equal(r.auth.url, TEST_API);
  r = await contactsAuth('/new-budget/contacts/', {session: 's1', t: 1});
  assert.equal(r.auth, null, 'no address: treated as not signed in, nothing is sent');
  r = await contactsAuth('/new-budget/contacts/', {session: 's1', api: LIVE_API, t: 1});
  assert.equal(r.auth, null, 'the live address is refused');
  r = await contactsAuth('/budget/contacts/', {session: 's1', t: 1});
  assert.deepEqual(r.reads, ['budgetTracker.conn.v1']);
  assert.equal(r.auth.url, LIVE_API);
});
test('contacts: post() makes no request without an address', async () => {
  const fetches = [];
  const f = X.load(X.read('contacts/index.html'), ['post'], {AbortController, setTimeout, clearTimeout, JSON, Error, API_URL: LIVE_API,
    fetch: async u => { fetches.push(u); throw new Error('should not fetch'); }});
  await assert.rejects(f.post({}, ''));
  assert.equal(fetches.length, 0);
});

/* sw.js */
function sw(pathname) {
  const src = X.read('sw.js');
  const NB = helper('sw.js')(pathname);
  const val = name => eval(src.match(new RegExp('const ' + name + '\\s*=\\s*([^;]+);'))[1].replace(/\bNB\b/g, 'NB'));
  const CACHE = val('CACHE'), VENDOR = val('VENDOR');
  const f = X.load(src, ['oldCaches', 'remApi'], {NB, CACHE, VENDOR, String});
  return {NB, CACHE, VENDOR, f, src};
}
test('service worker: cache names follow the helper, and it deletes only its own old caches', () => {
  const T = sw('/new-budget/sw.js'), L = sw('/budget/sw.js');
  assert.match(L.CACHE, /^budget-tracker-v\d+$/);
  assert.equal(L.VENDOR, 'reader-vendor-v1');
  assert.equal(T.CACHE, 'nb-' + L.CACHE);
  assert.equal(T.VENDOR, 'nb-reader-vendor-v1');
  const all = ['budget-tracker-v100', L.CACHE, 'reader-vendor-v1', 'nb-budget-tracker-v100', T.CACHE, 'nb-reader-vendor-v1', 'someone-else'];
  assert.deepEqual(T.f.oldCaches(all), ['nb-budget-tracker-v100'], 'the test copy never deletes a live cache');
  assert.deepEqual(L.f.oldCaches(all), ['budget-tracker-v100', 'someone-else'], 'live keeps its own clean-up and leaves nb- caches');
  assert.match(T.src, /addEventListener\('activate'[\s\S]{0,200}oldCaches\(/, 'activate uses oldCaches()');
  assert.doesNotMatch(T.src.replace(X.fn(T.src, 'oldCaches'), ''), /k !== CACHE/, 'no other clean-up rule');
});
test('service worker: a snooze is sent only to this copy\'s own script', () => {
  const T = sw('/new-budget/sw.js'), L = sw('/budget/sw.js');
  assert.equal(T.f.remApi({api: TEST_API}), TEST_API);
  assert.equal(T.f.remApi({api: LIVE_API}), '');
  assert.equal(T.f.remApi({}), '');
  assert.equal(L.f.remApi({api: LIVE_API}), LIVE_API);
  assert.match(X.fn(T.src, 'remSnooze'), /remApi\(snap\)/);
});

test('pages ignore messages from the other copy', () => {
  const app = X.read('index.html');
  assert.match(app, /m\.src !== NB\.swSrc/);
  assert.match(app, /m\.src !== NB\.readerSrc/);
  assert.match(app, /m\.src !== NB\.contactsSrc/);
  assert.match(app, /new BroadcastChannel\(NB\.readerChan\)/);
  assert.match(X.read('reader/js/bridge.js'), /new BroadcastChannel\(NB\.readerChan\)/);
  assert.match(X.read('sw.js'), /src: NB\.swSrc/);
});

/* S0.6: the test copy says so on every screen. */
test('TEST COPY ribbon and title on every page of a test copy (never on live)', () => {
  const files = ['index.html', 'contacts/index.html', 'reader/js/boot.js'];
  const texts = files.map(f => X.fn(X.read(f), 'nbMark'));
  texts.forEach((t, i) => assert.equal(t, texts[0], files[i] + ' has a different nbMark'));
  for (const f of files) assert.match(X.read(f), /if \(!NB\.live[^\n]*\) nbMark\(/, f + ' calls nbMark only on a test copy');
  const body = {kids: [], appendChild(el) { this.kids.push(el); }};
  const doc = {title: 'Budget Tracker', body, getElementById: id => body.kids.find(k => k.id === id) || null,
    createElement: () => ({style: {}}), addEventListener() {}};
  X.load(texts[0], ['nbMark'], {}).nbMark(doc, 'Budget TEST');
  assert.equal(doc.title, 'Budget TEST');
  assert.equal(body.kids.length, 1);
  assert.equal(body.kids[0].textContent, 'TEST COPY');
  assert.match(body.kids[0].style.cssText, /position:fixed/);
  assert.match(body.kids[0].style.cssText, /pointer-events:none/);
  X.load(texts[0], ['nbMark'], {}).nbMark(doc, 'Budget TEST');
  assert.equal(body.kids.length, 1, 'only one ribbon');
  assert.match(X.read('index.html'), /if \(!NB\.live\) nbMark\(document, 'Budget TEST'\)/);
});
