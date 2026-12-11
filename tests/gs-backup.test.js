'use strict';
/* Phase 1 (P1.11): Code.gs weeklyBackup() and setupWeeklyBackup(), run in fake Apps Script services (tests/lib/fakegas.js).
   A set is a copy of the data spreadsheet, a copy of the contacts spreadsheet (only when Contacts are on) and one zip of
   the notes folder, all in the backup folder kept by ID. Only the last 8 sets are kept, and nothing outside the backup
   folder is ever binned. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadCode} = require('./lib/fakegas');

const USERS = [['Email', 'Name', 'Role', 'Added by', 'Added at'], ['owner@example.com', 'Owner', 'Owner', '', '']];
function sheet(opt = {}) {
  return loadCode({tabs: {Users: USERS}, books: {contacts_copy: {}},
    setup: drive => {
      const notes = drive.addFolder('Budget Tracker notes (TEST COPY)');
      drive.addFile('a.md', 'note a', 'text/markdown', notes.id);
      drive.addFile('a.md', 'another a', 'text/markdown', notes.id); // the same name twice
      drive.addFile('b.html', '<p>b</p>', 'text/html', notes.id);
      drive.addFile('gone.md', 'binned', 'text/markdown', notes.id).trashed = true;
      return Object.assign({BOUND_SHEET: 'sheet_test_copy', SHEET_MODE: 'test', APP_URL: 'https://efrahdev.github.io/new-budget/', NOTES_FOLDER_ID: notes.id,
        'sess:tok': JSON.stringify({email: 'owner@example.com', at: 1})}, opt.contacts === false ? {} : {CONTACTS_SHEET_ID: 'contacts_copy'}, opt.props || {});
    }});
}
const folderNamed = (gas, name) => Object.values(gas.drive.folders).find(f => f.name === name);
const inside = (gas, folderId) => Object.values(gas.drive.files).filter(f => f.parents.has(folderId));

test('setupWeeklyBackup makes the test copy\'s own folder and one Sunday 03:00 backup, and checks the binding first', () => {
  const gas = sheet();
  gas.gs.setupWeeklyBackup(); gas.gs.setupWeeklyBackup(); // twice: still one timed backup
  const folder = folderNamed(gas, 'Budget Tracker backups (TEST COPY)');
  assert.ok(folder, 'named with (TEST COPY)');
  assert.equal(gas.store.BACKUP_FOLDER_ID, folder.id, 'kept by ID');
  assert.deepEqual(gas.triggers.map(t => t.fn), ['weeklyBackup']);
  // Not bound here: nothing at all.
  const off = sheet({props: {BOUND_SHEET: 'some_other_sheet'}});
  off.gs.setupWeeklyBackup(); off.gs.weeklyBackup();
  assert.deepEqual(off.triggers, []);
  assert.equal(folderNamed(off, 'Budget Tracker backups (TEST COPY)'), undefined);
  assert.equal(off.store.LAST_BACKUP, undefined);
});

test('a backup set copies the data and contacts spreadsheets and zips the notes folder', () => {
  const gas = sheet();
  gas.gs.setupWeeklyBackup();
  gas.gs.weeklyBackup();
  const files = inside(gas, gas.store.BACKUP_FOLDER_ID);
  assert.equal(files.length, 3, files.map(f => f.name).join(' | '));
  assert.ok(files.some(f => /^Budget Tracker data \(TEST COPY\) · backup weekly /.test(f.name) && f.mime === 'sheet'), 'data copy');
  assert.ok(files.some(f => /^Budget Tracker contacts \(TEST COPY\) · backup weekly /.test(f.name) && f.mime === 'sheet'), 'contacts copy');
  const zip = files.find(f => f.mime === 'application/zip');
  const entries = JSON.parse(zip.content);
  assert.deepEqual(entries.map(e => e.name).sort(), ['a (2).md', 'a.md', 'b.html'], 'every live note once, none binned');
  const last = JSON.parse(gas.store.LAST_BACKUP);
  assert.equal(last.kind, 'weekly'); assert.deepEqual(last.errors, []);
  assert.match(last.name, /weekly .*\(TEST COPY\)$/);
  // The app is told when the last one was made.
  const r = gas.post({session: 'tok'});
  assert.equal(r.ok, true); assert.equal(r.lastBackup.at, last.at);
});

test('without CONTACTS_SHEET_ID no contacts copy is made', () => {
  const gas = sheet({contacts: false});
  gas.gs.weeklyBackup();
  const files = inside(gas, gas.store.BACKUP_FOLDER_ID);
  assert.equal(files.length, 2);
  assert.ok(!files.some(f => /contacts/.test(f.name)));
  assert.deepEqual(gas.opened, [], 'the contacts spreadsheet was not opened');
});

test('only the last 8 sets are kept, and nothing outside the backup folder is binned', () => {
  const gas = sheet();
  gas.gs.setupWeeklyBackup();
  const folderId = gas.store.BACKUP_FOLDER_ID;
  gas.gs.weeklyBackup();
  // Someone moves the first set's data copy out of the backup folder: it must never be binned from there.
  const first = JSON.parse(gas.store.BACKUP_SETS)[0];
  const moved = gas.drive.files[first.files[0]]; moved.parents = new Set(['folder_elsewhere']);
  const made = [];
  for (let i = 0; i < 10; i++) { gas.gs.weeklyBackup(); made.push(JSON.parse(gas.store.BACKUP_SETS).slice(-1)[0].files); }
  const sets = JSON.parse(gas.store.BACKUP_SETS);
  assert.equal(sets.length, 8);
  assert.deepEqual(sets.map(s => s.files), made.slice(-8), 'the newest 8 are the ones kept (made within the same millisecond too)');
  const live = inside(gas, folderId).filter(f => !f.trashed);
  assert.equal(live.length, 8 * 3);
  const binned = Object.values(gas.drive.files).filter(f => f.trashed);
  assert.ok(binned.every(f => f.parents.has(folderId) || f.name === 'gone.md'), 'binned only inside the backup folder');
  assert.equal(moved.trashed, false, 'the moved copy was left alone');
  assert.equal(binned.filter(f => f.parents.has(folderId)).length, 3 * 3 - 1);
  for (const w of gas.drive.writes.filter(w => w.op === 'setTrashed')) assert.ok(gas.drive.files[w.id].parents.has(folderId), 'binned outside: ' + w.id);
  assert.equal(gas.drive.files.sheet_test_copy.trashed, false, 'the data spreadsheet itself is never binned');
  assert.equal(gas.drive.files.contacts_copy.trashed, false);
});

test('a test copy never uses an inherited backup folder whose name lacks TEST', () => {
  const gas = sheet({props: {BACKUP_FOLDER_ID: 'x'}});
  const liveFolder = gas.drive.addFolder('Budget Tracker backups');
  gas.store.BACKUP_FOLDER_ID = liveFolder.id;
  gas.store.BACKUP_SETS = JSON.stringify([{at: 1, kind: 'weekly', name: 'live', files: [gas.drive.addFile('live backup', '', 'sheet', liveFolder.id).id]}]);
  for (let i = 0; i < 9; i++) gas.gs.weeklyBackup();
  assert.notEqual(gas.store.BACKUP_FOLDER_ID, liveFolder.id);
  assert.equal(inside(gas, liveFolder.id).filter(f => f.trashed).length, 0, 'the live folder was never pruned');
  assert.equal(inside(gas, liveFolder.id).length, 1, 'nothing was written there');
});

test('Setup → Backup shows when the last backup was made, and the app keeps it with its saved copy', () => {
  const X = require('./lib/extract'), SRC = X.read('index.html');
  const sb = {state: {lastBackup: null}, Date};
  const f = X.load(SRC, ['backupWhen', 'lastBackupText'], sb);
  assert.match(f.lastBackupText(), /No backup copy in Google Drive yet\. .*setupWeeklyBackup\(\)/);
  sb.state.lastBackup = {at: Date.UTC(2026, 11, 13, 21, 32), kind: 'weekly', name: 'Budget Tracker backup, weekly 2026-12-14 03:02 (TEST COPY)', errors: []};
  assert.match(f.lastBackupText(), /^Last backup copy in Google Drive: .*\(Budget Tracker backup, weekly 2026-12-14 03:02 \(TEST COPY\)\)\. A new one is made every Sunday; the last 8 are kept\.$/);
  assert.match(X.fn(SRC, 'takeReply'), /state\.lastBackup = j\.lastBackup[\s\S]*if \(j\.same\) return/);
  assert.match(X.fn(SRC, 'saveCache'), /lastBackup: state\.lastBackup/);
  assert.match(X.fn(SRC, 'loadCache'), /state\.lastBackup = d\.lastBackup/);
  assert.match(SRC, /id="bkLast"[^>]*>\$\{esc\(lastBackupText\(\)\)\}/);
});

test('the backup helpers do nothing on a copy that is not set up, even when run from the editor', () => {
  const off = sheet({props: {BOUND_SHEET: 'some_other_sheet'}});
  assert.throws(() => off.gs.makeBackupSet('weekly'), /setup_needed/);
  assert.throws(() => off.gs.backupFolder(), /setup_needed/);
  assert.deepEqual(Object.values(off.drive.folders).filter(f => /backups/.test(f.name)), []);
  assert.equal(Object.values(off.drive.files).filter(f => /backup/.test(f.name)).length, 0);
});
