'use strict';
/* Step 0 (S0.4, S0.5): apps-script/Code.gs, run in fake Apps Script services (tests/lib/fakegas.js).
   A copied spreadsheet brings its script, and maybe its Script Properties, with it. These tests prove that a copy does
   nothing until it is set up, that setupTestCopy() leaves it nothing of the live app's (sign-ins, phones, keys, notes,
   contacts), and that a note file outside the sheet's own notes folder is never written to or binned. */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {loadCode} = require('./lib/fakegas');

const LIVE_APP = 'https://efrahdev.github.io/budget/';
const TEST_APP = 'https://efrahdev.github.io/new-budget/';
const LIVE_CONTACTS = '1id_yHFGNqmjM1KZf-epryRAVmXHvEtsKnLN-ppf8pj8';
const TEST_CONTACTS = 'contacts_test_copy_1234567890';
const NOTES_HEAD = ['ID', 'Title', 'Type', 'Owner', 'Drive file ID', 'Updated at', 'Size', 'Preview', 'Label', 'Pinned', 'Pin order', 'Shared'];
const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
const CT_BOOK = {Contacts: [['ID', 'Name', 'Phones', 'Emails', 'Tags', 'Notes', 'Favourite', 'Created', 'Updated', 'Deleted', 'Rev']], _contacts_meta: [['lastRev', 0], ['tagLibrary', '']]};

// Everything the live sheet's script keeps in its properties, as a copy might inherit it.
const LIVE_PROPS = {
  'sess:livesession': JSON.stringify({email: 'owner@example.com', at: 1}),
  'login:abc123': JSON.stringify({email: 'owner@example.com', exp: Date.now() + 6e5}),
  'rate:owner@example.com': JSON.stringify({n: 1, t: Date.now()}),
  'elink:entrytoken': JSON.stringify({id: 'link01', name: 'Maid', at: 1}),
  PUSH_SUBS: JSON.stringify([{endpoint: 'https://fcm.googleapis.com/fcm/send/live-phone', keys: {}}]),
  VAPID: JSON.stringify({pub: 'p', d: 'd', x: 'x', y: 'y'}),
  KILL_CODE: JSON.stringify({salt: 's', hash: 'h', at: 1}), KILL_TRIES: '{"n":1,"t":1}', KILLED: '',
  REV: 'liverev', APP_KEY: 'old-setup-key', notesFolder: 'folder_live',
  SOME_OTHER_THING: 'whatever'
};

/* A test copy whose Notes tab still points at the live note files (in the live folder), as a fresh copy does. */
function liveNotes(drive, ss, extraProps) {
  const live = drive.addFolder('Budget Tracker notes');
  const mk = (id, name) => drive.addFile(name, 'live text of ' + id, 'text/markdown', live.id);
  const a = mk('A', 'a.md'), b = mk('B', 'b.md'), c = mk('C', 'c.md'), bad = mk('X', 'x.md');
  bad.failCopy = true;
  const row = (id, f) => [id, 'Note ' + id, 'md', 'owner@example.com', f ? f.id : '', '2026-12-01T10:00:00+05:30', 10, 'p', 'other', '', 0, ''];
  ss.insertSheet('Notes').data = [NOTES_HEAD, row('A', a), row('B', b), row('E', null), row('C', c), row('X', bad)];
  ss.insertSheet('Users').data = USERS.map(r => r.slice());
  return Object.assign({notesFolder: live.id}, extraProps || {});
}
const liveFiles = gas => Object.values(gas.drive.files).filter(f => [...f.parents].some(p => gas.drive.folders[p].name === 'Budget Tracker notes'));

test('a copy that is not set up answers only setup_needed, and its timed jobs do nothing', () => {
  for (const props of [LIVE_PROPS, Object.assign({}, LIVE_PROPS, {BOUND_SHEET: 'sheet_live', SHEET_MODE: 'live', APP_URL: LIVE_APP, CONTACTS_SHEET_ID: LIVE_CONTACTS})]) {
    const gas = loadCode({props, tabs: {Users: USERS}, books: {[LIVE_CONTACTS]: CT_BOOK}});
    for (const body of [{emailLink: 'owner@example.com'}, {session: 'livesession'}, {session: 'livesession', ops: [{t: 'pushtest'}]},
      {session: 'livesession', contacts: {cursor: 0, changes: []}}, {revive: 'code'}, {key: 'old-setup-key'}]) {
      assert.deepEqual(gas.post(body), {ok: false, error: 'setup_needed'}, JSON.stringify(body));
    }
    assert.equal(gas.gs.doPost({postData: {contents: 'not json'}}).getContent(), JSON.stringify({ok: false, error: 'setup_needed'}));
    assert.deepEqual(JSON.parse(gas.get()), {ok: false, error: 'setup_needed'});
    gas.gs.remindTick();
    gas.gs.testReminder();
    gas.gs.setupReminders();
    gas.gs.contactsSelfTest();
    gas.gs.setupNotes();
    assert.equal(gas.mail.length, 0, 'no email sent');
    assert.equal(gas.fetches.length, 0, 'no phone told');
    assert.equal(gas.triggers.length, 0, 'no timed job made');
    assert.deepEqual(gas.opened, [], 'no other spreadsheet opened');
    assert.deepEqual(Object.keys(gas.drive.folders), [], 'no folder made');
    assert.equal(gas.store['sess:livesession'], props['sess:livesession'], 'nothing changed');
    assert.equal(gas.ss.getSheetByName('Config'), null, 'the sheet was not touched');
  }
});

test('setupTestCopy clears every inherited property, copies the notes and binds the copy last', () => {
  const gas = loadCode({
    props: Object.assign({}, LIVE_PROPS, {BOUND_SHEET: 'sheet_live', SHEET_MODE: 'live', APP_URL: LIVE_APP, CONTACTS_SHEET_ID: LIVE_CONTACTS, NOTES_FOLDER_ID: 'folder_live'}),
    setup: liveNotes
  });
  const before = JSON.stringify(liveFiles(gas));
  gas.gs.setupTestCopy();
  const folder = Object.values(gas.drive.folders).find(f => f.name === 'Budget Tracker notes (TEST COPY)');
  assert.ok(folder, 'the test notes folder exists');
  assert.deepEqual(gas.store, {SHEET_MODE: 'test', APP_URL: TEST_APP, NOTES_FOLDER_ID: folder.id, BOUND_SHEET: 'sheet_test_copy'});
  // The live note files: never changed, renamed, binned or moved.
  assert.deepEqual(gas.drive.writes, []);
  assert.equal(JSON.stringify(liveFiles(gas)), before);
  // The Notes tab points at the copies, each in the test folder; the row that could not be copied keeps its ID.
  const notes = gas.ss.tab('Notes').slice(1), byId = Object.fromEntries(notes.map(r => [r[0], r[4]]));
  for (const id of ['A', 'B', 'C']) {
    const f = gas.drive.files[byId[id]];
    assert.ok([...f.parents].includes(folder.id), id + ' points at a copy in the test folder');
    assert.equal(f.content, 'live text of ' + id);
  }
  assert.equal(byId.E, '');
  assert.ok(liveFiles(gas).some(f => f.id === byId.X), 'the row that failed still names the original');
  assert.ok(gas.logs.some(l => /^done: 3 note file\(s\) copied/.test(l) && /1 could not be copied/.test(l) && /Contacts: off/.test(l)), gas.logs.join('\n'));
  // Safe to run again: nothing more is copied.
  const n = Object.keys(gas.drive.files).length;
  gas.gs.setupTestCopy();
  assert.equal(Object.keys(gas.drive.files).length, n);
  assert.ok(gas.logs[gas.logs.length - 1].startsWith('done'));
  // Emailed links now go to the test copy's app, and the old live session is gone.
  assert.deepEqual(gas.post({session: 'livesession'}), {ok: false, error: 'signed_out'});
  assert.equal(gas.post({emailLink: 'owner@example.com'}).ok, true);
  assert.equal(gas.mail.length, 1);
  assert.ok(gas.mail[0].body.includes(TEST_APP + '#login='));
  assert.ok(!gas.mail[0].body.includes(LIVE_APP));
});

test('setupTestCopy works in batches, keeps its progress and never copies a file twice', () => {
  const gas = loadCode({props: LIVE_PROPS, setup: liveNotes});
  gas.gs.SETUP_MS = 250;
  vm.runInContext('var nbTick = 0; Date.now = function () { return (nbTick += 100); };', gas.context); // each row takes "100 ms": about two rows a run
  let runs = 0;
  do { gas.gs.setupTestCopy(); runs++; } while (!gas.store.BOUND_SHEET && runs < 10);
  assert.ok(runs > 1, 'it took more than one run');
  assert.ok(gas.logs.some(l => /^notes: more to copy \(\d+ of 5 rows done\)/.test(l)));
  assert.ok(gas.logs[gas.logs.length - 1].startsWith('done: 3 note file(s) copied'));
  const folder = Object.values(gas.drive.folders).filter(f => f.name === 'Budget Tracker notes (TEST COPY)');
  assert.equal(folder.length, 1, 'one test folder');
  assert.equal(Object.values(gas.drive.files).filter(f => f.parents.has(folder[0].id)).length, 3, 'each file copied once');
  assert.equal(gas.store.SETUP_PROGRESS, undefined);
  assert.deepEqual(gas.drive.writes, []);
});

test('setupTestCopy refuses the live sheet', () => {
  const named = loadCode({sheetName: 'Budget Tracker data', props: LIVE_PROPS, setup: liveNotes});
  named.gs.setupTestCopy();
  assert.ok(/^Stopped: the spreadsheet name must contain TEST/.test(named.logs[0]));
  assert.equal(named.store.APP_KEY, 'old-setup-key', 'nothing deleted');
  const bound = loadCode({props: Object.assign({}, LIVE_PROPS, {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'live'}), setup: liveNotes});
  bound.gs.setupTestCopy();
  assert.ok(/^Stopped: keepThisSheet\(\) was run here/.test(bound.logs[0]));
  assert.equal(bound.store['sess:livesession'], LIVE_PROPS['sess:livesession']);
});

/* A set-up test copy: a few notes whose files are still the live ones, one in its own folder. */
function boundCopy(extra) {
  let live, own;
  const gas = loadCode({
    setup: (drive, ss) => {
      const lf = drive.addFolder('Budget Tracker notes'), tf = drive.addFolder('Budget Tracker notes (TEST COPY)');
      live = id => drive.addFile(id + '.md', 'live ' + id, 'text/markdown', lf.id);
      own = drive.addFile('mine.md', 'mine', 'text/markdown', tf.id);
      const f = {A: live('A'), C: live('C'), D: live('D')};
      const row = (id, fid, type) => [id, 'Note ' + id, type || 'md', 'owner@example.com', fid, '2026-12-01T10:00:00+05:30', 4, 'p', 'other', '', 0, ''];
      ss.insertSheet('Notes').data = [NOTES_HEAD, row('A', f.A.id), row('B', own.id), row('C', f.C.id), row('D', f.D.id)];
      ss.insertSheet('Users').data = USERS.map(r => r.slice());
      return Object.assign({BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: TEST_APP, NOTES_FOLDER_ID: tf.id,
        'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})}, extra || {});
    },
    books: {[LIVE_CONTACTS]: CT_BOOK, [TEST_CONTACTS]: CT_BOOK}
  });
  gas.testFolder = gas.store.NOTES_FOLDER_ID;
  return gas;
}
const fileOf = (gas, id) => gas.ss.tab('Notes').slice(1).find(r => r[0] === id);

test('noteOp never writes to or bins a file outside NOTES_FOLDER_ID', () => {
  const gas = boundCopy();
  const live = Object.values(gas.drive.files).filter(f => !f.parents.has(gas.testFolder));
  const liveBefore = JSON.stringify(live);
  const own = fileOf(gas, 'B')[4];
  const r = gas.post({session: 'tok', ops: [
    {t: 'nput', note: {id: 'A', type: 'md', title: 'Note A', content: 'edited A'}}, // a live file: edited as a copy
    {t: 'nput', note: {id: 'B', type: 'md', title: 'Note B', content: 'edited B'}}, // its own file: edited in place
    {t: 'ndel', id: 'C'},                                                          // a live file: never binned
    {t: 'nput', note: {id: 'D', type: 'html', title: 'Note D', content: '<p>D</p>'}} // type change: the live file is not binned
  ]});
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.noteErrors, undefined, JSON.stringify(r.noteErrors));
  assert.equal(JSON.stringify(live), liveBefore, 'live files untouched');
  for (const w of gas.drive.writes) assert.ok(gas.drive.files[w.id].parents.has(gas.testFolder), 'wrote only inside the notes folder: ' + JSON.stringify(w));
  const a = gas.drive.files[fileOf(gas, 'A')[4]];
  assert.ok(a.parents.has(gas.testFolder) && a.content === 'edited A', 'A now uses a copy in the notes folder');
  assert.equal(fileOf(gas, 'B')[4], own);
  assert.equal(gas.drive.files[own].content, 'edited B');
  assert.equal(fileOf(gas, 'C'), undefined, 'C left the list');
  const d = gas.drive.files[fileOf(gas, 'D')[4]];
  assert.ok(d.parents.has(gas.testFolder) && d.content === '<p>D</p>');
  // Delete for everyone on a note whose file is in the folder: binned as before.
  gas.post({session: 'tok', ops: [{t: 'ndelall', id: 'B'}]});
  assert.equal(gas.drive.files[own].trashed, true);
  assert.equal(JSON.stringify(live), liveBefore);
});

test('Contacts are off without CONTACTS_SHEET_ID, and a test copy refuses the live one', () => {
  const none = boundCopy();
  assert.deepEqual(none.post({session: 'tok', contacts: {cursor: 0, changes: []}}), {ok: false, error: 'contacts_off'});
  const liveId = boundCopy({CONTACTS_SHEET_ID: LIVE_CONTACTS});
  assert.deepEqual(liveId.post({session: 'tok', contacts: {cursor: 0, changes: []}}), {ok: false, error: 'contacts_off'});
  liveId.gs.contactsSelfTest();
  assert.deepEqual([none.opened, liveId.opened], [[], []], 'the live contacts spreadsheet was never opened');
  const own = boundCopy({CONTACTS_SHEET_ID: TEST_CONTACTS});
  const r = own.post({session: 'tok', contacts: {cursor: 0, changes: []}});
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.contacts);
  assert.deepEqual(own.opened, [TEST_CONTACTS]);
});

test('keepThisSheet binds the live sheet and keeps every property it had', () => {
  const props = Object.assign({}, LIVE_PROPS);
  delete props.KILLED;
  const gas = loadCode({sheetId: 'sheet_live', sheetName: 'Budget Tracker data', props, setup: liveNotes, books: {[LIVE_CONTACTS]: CT_BOOK}});
  const liveFolder = gas.store.notesFolder;
  gas.gs.keepThisSheet();
  for (const k of Object.keys(props)) assert.equal(gas.store[k], k === 'notesFolder' ? liveFolder : props[k], k + ' kept');
  assert.equal(gas.store.NOTES_FOLDER_ID, liveFolder);
  assert.equal(gas.store.APP_URL, LIVE_APP);
  assert.equal(gas.store.CONTACTS_SHEET_ID, LIVE_CONTACTS);
  assert.equal(gas.store.SHEET_MODE, 'live');
  assert.equal(gas.store.BOUND_SHEET, 'sheet_live');
  assert.equal(gas.post({session: 'livesession'}).ok, true, 'live sign-ins still work');
  assert.equal(gas.post({session: 'livesession', contacts: {cursor: 0, changes: []}}).ok, true, 'live contacts still work');
  gas.post({emailLink: 'owner@example.com'});
  assert.ok(gas.mail[0].body.includes(LIVE_APP + '#login='));
  // A test copy is refused.
  for (const o of [{sheetName: 'Budget Tracker data (TEST COPY)'}, {sheetName: 'Copy of Budget Tracker data'}, {props: {SHEET_MODE: 'test'}}]) {
    const t = loadCode(Object.assign({sheetName: 'Budget Tracker data'}, o));
    t.gs.keepThisSheet();
    assert.ok(/^Stopped: this looks like a test copy/.test(t.logs[0]), JSON.stringify(o));
    assert.equal(t.store.BOUND_SHEET, undefined);
  }
});

test('APP_URL falls back to the live address only on a sheet bound by keepThisSheet', () => {
  const live = loadCode({sheetId: 'sheet_live', tabs: {Users: USERS}, props: {BOUND_SHEET: 'sheet_live', SHEET_MODE: 'live'}});
  live.post({emailLink: 'owner@example.com'});
  assert.ok(live.mail[0].body.includes(LIVE_APP + '#login='));
  const copy = loadCode({tabs: {Users: USERS}, props: {BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test'}});
  assert.deepEqual(copy.post({emailLink: 'owner@example.com'}), {ok: false, error: 'setup_needed'});
  assert.equal(copy.mail.length, 0);
});
