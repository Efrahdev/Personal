'use strict';
/* Phase 3 (P3.9): the Reader keeps 40 items on the device. It used to drop the oldest without a word. Now the store
   says what it removed, the library counts "36 of 40" from 35 on, and adding the 41st asks first. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const STORE = X.read('reader/js/store.js'), APP = X.read('reader/js/app.js'), HTML = X.read('reader/index.html');
const docs = n => Array.from({length: n}, (_, i) => ({id: 'd' + i, title: 'Doc ' + i, openedAt: 1000 - i})); // newest first

test('trim removes only what is over 40, the oldest opened, and says which', async () => {
  const deleted = [];
  const sb = {listDocs: async () => docs(42), deleteDoc: async id => { deleted.push(id); }};
  const f = X.load(STORE, ['MAX_DOCS', 'WARN_DOCS', 'trim'], sb);
  assert.equal(f.MAX_DOCS, 40); assert.equal(f.WARN_DOCS, 35);
  const gone = await f.trim();
  assert.deepEqual(Array.from(gone, d => d.id), ['d40', 'd41']); assert.deepEqual(deleted, ['d40', 'd41']);
  sb.listDocs = async () => docs(40); deleted.length = 0;
  assert.equal((await f.trim()).length, 0); assert.equal(deleted.length, 0);
});

test('putDoc waits for the trim and returns what went', () => {
  const p = X.fn(STORE, 'putDoc');
  assert.match(p, /gone = await trim\(\)/); assert.match(p, /return gone/);
  assert.match(STORE, /export async function countDocs/);
});

function app(n, choice) {
  const sb = {toasts: [], asked: [], stored: [], Promise,
    store: {MAX_DOCS: 40, WARN_DOCS: 35, countDocs: async () => n, listDocs: async () => docs(n),
      putDoc: async meta => { sb.stored.push(meta.id); const over = n + 1 - 40; return over > 0 ? docs(n).slice(40 - 1) : []; }},
    roomAsk: async (meta, out) => { sb.asked.push(out); return choice; },
    toast(m) { sb.toasts.push(m); }};
  return {sb, f: X.load(APP, ['keepDoc'], sb)};
}

test('below 40: kept with no question and nothing removed', async () => {
  const {sb, f} = app(39);
  assert.equal(await f.keepDoc({id: 'new', title: 'New'}, 'b'), true);
  assert.deepEqual(sb.stored, ['new']); assert.equal(sb.asked.length, 0); assert.equal(sb.toasts.length, 0);
});

test('the 41st asks first, naming what would make room; "Keep it" keeps it and says what went', async () => {
  let {sb, f} = app(40, true);
  assert.equal(await f.keepDoc({id: 'new', title: 'New'}, 'b'), true);
  assert.deepEqual(sb.asked, [['“Doc 39”']]);
  assert.deepEqual(sb.stored, ['new']);
  assert.match(sb.toasts[0], /Removed from this device to make room: “Doc 39”/);
  ({sb, f} = app(40, false));
  const meta = {id: 'new', title: 'New'};
  assert.equal(await f.keepDoc(meta, 'b'), false, '"Just read it"');
  assert.deepEqual(sb.stored, [], 'nothing stored, nothing removed'); assert.equal(meta.unkept, true);
});

test('every way in goes through keepDoc, and the library counts from 35', () => {
  assert.equal((APP.match(/store\.putDoc\(/g) || []).length, 1, 'only keepDoc calls putDoc');
  assert.equal((APP.match(/await keepDoc\(/g) || []).length, 3, 'open a file, paste, open from Notes');
  const f = X.load(APP, ['libCount'], {store: {MAX_DOCS: 40, WARN_DOCS: 35}, bytes: n => n + ' B'});
  assert.equal(f.libCount(34, 0), '');
  assert.equal(f.libCount(34, 10), '34 items · 10 B on this device');
  assert.equal(f.libCount(36, 0), '36 of 40 kept on this device');
  assert.equal(f.libCount(40, 10), '40 of 40 kept on this device · 10 B');
  assert.match(HTML, /id="fullDlg"/); assert.match(HTML, /value="keep">Keep it/);
});
