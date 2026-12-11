'use strict';
/* Phase 1 (P1.5): the Contacts page never loses changes to the sheet's per-request cap. It sends at most 500 changes a
   request and goes round until none are left; Code.gs says how many it took; only those are marked sent; a full sync
   removes local contacts only when nothing is left to send. The page's real sync() and post() talk to the real
   Code.gs (in fake Apps Script services, tests/lib/fakegas.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');
const {loadCode} = require('./lib/fakegas');

const SRC = X.read('contacts/index.html');
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];

function server() {
  return loadCode({tabs: {Users: USERS}, books: {contacts_copy: {}},
    props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/', CONTACTS_SHEET_ID: 'contacts_copy',
      'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})}});
}
const rows = gas => gas.books.contacts_copy.tab('Contacts').slice(1).filter(r => r[0]);

/* The page: its real sync() and post(), with the phone's storage and screen stubbed. shape(body) may change what reaches
   the sheet (to stand for a tighter cap). */
function page(gas, contacts, opt = {}) {
  const requests = [];
  const sb = {
    cfg: Object.assign({cursor: 0, lastSync: 0, lastFull: 0, cc: '91', locked: ''}, opt.cfg || {}),
    all: new Map(), tagLib: {list: [], updatedAt: 1}, syncing: false, again: false, syncTimer: 0, status: 'idle', statusMsg: '', failCount: 0, dataVer: 0,
    navigator: {onLine: true}, crypto: require('node:crypto'), Date, Math, Number, String, Array, JSON, Map, Set, Object, Error,
    setTimeout: () => 0, clearTimeout: () => {}, AbortController,
    setStatus(s, m) { sb.status = s; sb.statusMsg = m || ''; },
    budgetAuth: async () => ({session: 'tok', key: '', url: 'https://script.example/exec'}),
    lockdown: async code => { throw new Error('locked: ' + code); },
    idb: {put: async () => {}, del: async () => {}, set: async () => {}},
    logAdd: async () => {}, diffLines: () => [], scheduleRender: () => {}, queueSync: () => {},
    fetch: async (url, o) => {
      const body = JSON.parse(o.body);
      requests.push(body.contacts.changes.length);
      if (opt.shape) opt.shape(body);
      const text = gas.gs.doPost({postData: {contents: JSON.stringify(body)}}).getContent();
      return {text: async () => text};
    }
  };
  const f = X.load(SRC, ['uid', 'str', 'digits', 'phoneKey', 'vals', 'tagList', 'clean', 'disp', 'wire', 'pending', 'AUTH_ERR', 'post', 'SYNC_BATCH', 'sync'], sb);
  for (const c of contacts) { const x = f.clean(c); sb.all.set(x.id, x); }
  return {sb, f, requests};
}
const person = (i, extra) => Object.assign({id: 'p' + i, name: 'Person ' + i, phones: [{label: 'Mobile', value: '+91 9' + String(800000000 + i)}], updatedAt: 1765400000000 + i, dirty: true}, extra);
const many = n => Array.from({length: n}, (_, i) => person(i));

test('3,500 new contacts all reach the sheet, 500 at a time, and none is lost on this phone', async () => {
  const gas = server();
  const {sb, f, requests} = page(gas, many(3500));
  await f.sync({full: true});
  assert.equal(sb.status, 'idle', sb.statusMsg);
  assert.equal(rows(gas).length, 3500, 'every contact is in the sheet');
  assert.equal(sb.all.size, 3500, 'the full sync removed nothing on the phone');
  assert.equal(f.pending(), 0, 'nothing left waiting');
  assert.ok(requests.every(n => n <= 500), 'no request carries more than 500: ' + requests);
  assert.equal(requests.length, 7);
});

test('only the changes the sheet took are marked sent; the rest go next and a full sync deletes nothing unsent', async () => {
  const gas = server();
  // Stand for a sheet that takes only 120 a request: Code.gs answers took: 120 for it.
  const {sb, f, requests} = page(gas, many(3500), {shape: body => { body.contacts.changes = body.contacts.changes.slice(0, 120); }});
  await f.sync({full: true});
  assert.equal(sb.status, 'idle', sb.statusMsg);
  assert.equal(rows(gas).length, 3500);
  assert.equal(sb.all.size, 3500, 'contacts still waiting to be sent were never removed');
  assert.equal(f.pending(), 0);
  assert.equal(requests.length, Math.ceil(3500 / 120));
});

test('Code.gs answers took and never cuts silently', () => {
  const gas = server();
  const r = gas.post({session: 'tok', contacts: {cursor: 0, changes: many(3200).map(c => Object.assign(c, {dirty: undefined}))}});
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200));
  assert.equal(r.contacts.took, 3000, 'the cap is reported');
  assert.equal(rows(gas).length, 3000);
  const r2 = gas.post({session: 'tok', contacts: {cursor: r.contacts.cursor, changes: []}});
  assert.equal(r2.contacts.took, 0);
});

test('a full sync still removes a contact deleted from the sheet once nothing is waiting', async () => {
  const gas = server();
  const first = page(gas, many(3));
  await first.f.sync({full: true});
  assert.equal(rows(gas).length, 3);
  // Someone removes Person 1's row from the sheet by hand.
  const tab = gas.books.contacts_copy.sheets.Contacts.data;
  tab.splice(tab.findIndex(r => r[0] === 'p1'), 1);
  const {sb, f} = page(gas, many(3).map(c => Object.assign(c, {dirty: false})), {cfg: {cursor: first.sb.cfg.cursor}});
  await f.sync({full: true});
  assert.deepEqual([...sb.all.keys()].sort(), ['p0', 'p2']);
});
