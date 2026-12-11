'use strict';
/* Phase 1 (P1.3, P1.4): a deleted note must not come back, and typing must not be lost when the app is hidden.
   deleteNote() runs on its own with small stand-ins for the app's state. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
function app(o = {}) {
  const sb = {
    state: {notes: o.list || []},
    N: {local: o.local || {}, meta: o.meta || {}, del: {}, timer: 0},
    Sync: {outbox: o.outbox || [], busy: !!o.busy, inFlight: o.inFlight || 0, notesOk: true},
    canGuestShare: () => true, canGuestMeta: () => true, toast() {}, saveNotes() {}, flush() {},
    setTimeout: () => 0, clearTimeout() {}, saved: 0
  };
  sb.saveCache = () => { sb.saved++; };
  return Object.assign(sb, X.load(SRC, ['noteUnqueue', 'deleteNote'], sb));
}
const ops = sb => sb.Sync.outbox.map(o => o.t + ':' + (o.id || (o.note || o.txn || {}).id));
const nput = (id, extra) => Object.assign({t: 'nput', note: {id, title: 'T', content: 'text'}}, extra || {});

test('a new note queued and deleted before it was sent: nothing is sent for it', () => {
  const sb = app({local: {n1: {id: 'n1'}}, outbox: [{t: 'txn', txn: {id: 'e1'}}, nput('n1'), {t: 'nmeta', id: 'n1', cat: 'other'}, nput('n2')]});
  sb.deleteNote('n1');
  assert.deepEqual(ops(sb), ['txn:e1', 'nput:n2']);
  assert.equal(sb.N.local.n1, undefined);
  assert.equal(sb.N.del.n1, undefined, 'never in the list, nothing on its way: nothing to delete');
  assert.ok(sb.saved > 0, 'the shorter outbox is saved');
});

test('a note in the list with a waiting upload: the upload goes, only the delete is sent', () => {
  const sb = app({list: [{id: 'n1', mine: true}], local: {n1: {id: 'n1'}}, outbox: [nput('n1'), {t: 'nmeta', id: 'n1'}]});
  sb.deleteNote('n1');
  assert.deepEqual(ops(sb), ['ndel:n1']);
  assert.equal(sb.N.del.n1, 1);
});

test('an upload already on its way: a delete always follows it, even for a note the list never showed', () => {
  // The running request carries the first upload; a newer copy waits behind it.
  const sb = app({local: {n1: {id: 'n1'}}, outbox: [nput('n1'), {t: 'txn', txn: {id: 'e1'}}, nput('n1', {u: 'newer'})], busy: true, inFlight: 2});
  sb.deleteNote('n1');
  assert.deepEqual(ops(sb), ['nput:n1', 'txn:e1', 'ndel:n1'], 'the copy on its way stays (it cannot be called back), the waiting one goes, ndel follows');
  assert.equal(sb.N.del.n1, 1);
});

test('never a lone upload: whatever is waiting, every upload left for a deleted note is followed by its delete', () => {
  const cases = [
    {local: {a: {id: 'a'}}, outbox: [nput('a')]},
    {local: {a: {id: 'a'}}, outbox: [nput('a'), nput('a')], busy: true, inFlight: 1},
    {list: [{id: 'a', mine: true}], outbox: [{t: 'nmeta', id: 'a'}, nput('a')], busy: true, inFlight: 1},
    {list: [{id: 'a', mine: true}], local: {a: {id: 'a'}}, outbox: [nput('a')]}
  ];
  for (const c of cases) {
    const sb = app(c);
    sb.deleteNote('a');
    const o = ops(sb), lastPut = o.lastIndexOf('nput:a'), del = o.lastIndexOf('ndel:a');
    assert.ok(lastPut < 0 || del > lastPut, JSON.stringify(c) + ' → ' + o.join(', '));
  }
});

test('hiding the app saves the note being typed, then the notes and the outbox', () => {
  const calls = [];
  const sb = {N: {open: {id: 'n1'}}, noteChanged: () => calls.push('read the boxes'), commitNote: () => calls.push('commit'),
    writeNotes: () => calls.push('write notes'), saveCache: () => calls.push('save outbox'), signedIn: () => true, console};
  X.load(SRC, ['saveOnHide'], sb).saveOnHide();
  assert.deepEqual(calls, ['read the boxes', 'commit', 'write notes', 'save outbox']);
  // No note open: nothing to commit. Not signed in yet (start-up still loading): the saved outbox is left alone.
  calls.length = 0; sb.N.open = null; sb.signedIn = () => false;
  X.load(SRC, ['saveOnHide'], sb).saveOnHide();
  assert.deepEqual(calls, ['write notes']);
  // Both ways the page can be hidden call it.
  assert.match(SRC, /addEventListener\('visibilitychange', \(\) => \{ if \(document\.visibilityState === 'hidden'\) saveOnHide\(\); \}\)/);
  assert.match(SRC, /addEventListener\('pagehide', saveOnHide\)/);
});
