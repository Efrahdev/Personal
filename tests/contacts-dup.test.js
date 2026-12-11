'use strict';
/* Phase 1 (P1.6): Merge all merges only contacts that each share a mobile number or an email directly. A shared name, a
   number on 3 or more contacts, or an Indian landline never links contacts into a Merge-all group; those are listed
   for review instead, and the review list still works. Runs the Contacts page's real dupGroups(). */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('contacts/index.html');
let n = 0;
const C = (name, phones, emails) => ({id: 'c' + (++n), name, phones: (phones || []).map(v => ({label: 'Mobile', value: v})),
  emails: (emails || []).map(v => ({label: 'Work', value: v})), tags: [], notes: '', fav: false, createdAt: n, updatedAt: n, deleted: false});

function groups(list, ignore) {
  const all = new Map(list.map(c => [c.id, c]));
  const sb = {all, cfg: {cc: ''}, dupIgnore: new Set(ignore || []), Intl, Map, Set, String, Number, Array, Object, JSON};
  const names = ['collator', 'norm', 'digits', 'live', 'disp', 'defaultCC', 'myCC', 'CC2', 'splitCC', 'phoneKey'];
  if (X.findFunction(SRC, 'personalNumber')) names.push('phoneParts', 'personalNumber');
  names.push('dupGroups');
  const f = X.load(SRC, names, sb);
  return JSON.parse(JSON.stringify(f.dupGroups().map(g => ({names: g.items.map(c => c.name), ids: g.ids, strong: g.strong, kind: g.kind, reason: g.reason}))));
}
const mergeAll = gs => gs.filter(g => g.strong);
const OFFICE = '+91 33 2287 1234'; // a Kolkata office landline

test('an office landline and a repeated name never make one Merge-all group', () => {
  const list = [C('Ravi Kumar', [OFFICE]), C('Sunita Kumar', [OFFICE]), C('Sunita K', [OFFICE]), C('Office Reception', [OFFICE]), C('Ravi Kumar', [OFFICE])];
  const gs = groups(list);
  assert.deepEqual(mergeAll(gs), [], 'nothing for Merge all: ' + JSON.stringify(gs));
  const office = gs.find(g => g.names.length === 5);
  assert.ok(office, 'the five are still listed together for review');
  assert.equal(office.strong, false);
  assert.match(office.reason, /check before merging/);
});

test('true duplicates sharing a mobile still merge, even when they also share the office landline', () => {
  const list = [C('Ravi Kumar', [OFFICE, '+91 98300 12345']), C('Sunita Kumar', [OFFICE]), C('Sunita K', [OFFICE]), C('Office Reception', [OFFICE]),
    C('Ravi Kumar', [OFFICE, '98300 12345'])];
  const gs = groups(list);
  const m = mergeAll(gs);
  assert.equal(m.length, 1, JSON.stringify(gs));
  assert.deepEqual(m[0].names, ['Ravi Kumar', 'Ravi Kumar']);
  assert.equal(m[0].reason, 'Same number');
});

test('a landline shared by just two contacts is for review, not Merge all', () => {
  const gs = groups([C('Anil Shah', ['033 2287 9999']), C('Bina Shah', ['+91 33 2287 9999'])]);
  assert.deepEqual(mergeAll(gs), []);
  assert.equal(gs.length, 1);
  assert.equal(gs[0].kind, 'review');
});

test('a mobile number saved on 3 or more contacts never links them for Merge all', () => {
  const driver = '+91 99030 55555';
  const gs = groups([C('Driver Raju', [driver]), C('Raju Car', [driver]), C('School van', [driver])]);
  assert.deepEqual(mergeAll(gs), []);
  assert.equal(gs[0].names.length, 3);
});

test('a shared name alone is a separate "same name only" list', () => {
  const gs = groups([C('Priya Nair', ['+91 90000 11111']), C('Priya Nair', ['+91 90000 22222'])]);
  assert.deepEqual(mergeAll(gs), []);
  assert.equal(gs.length, 1);
  assert.equal(gs[0].kind, 'name');
});

test('Merge all only takes groups where every contact shares a mobile or email directly', () => {
  // A and B share a mobile, B and C share an email, A and C share nothing: a chain, for review.
  const chain = [C('Amit Roy', ['+91 91234 00001']), C('Amit R', ['+91 91234 00001'], ['amit@example.com']), C('A Roy', [], ['amit@example.com'])];
  // D, E, F each share something with each other: all three merge.
  const tri = [C('Dev Sen', ['+91 92222 00001', '+91 92222 00002']), C('Dev', ['+91 92222 00001'], ['dev@example.com']), C('D Sen', ['+91 92222 00002'], ['dev@example.com'])];
  const gs = groups([...chain, ...tri]);
  const m = mergeAll(gs);
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].names.sort(), ['D Sen', 'Dev', 'Dev Sen']);
  assert.equal(m[0].reason, 'Same number or email');
  const review = gs.find(g => g.names.includes('Amit Roy'));
  assert.equal(review.strong, false);
  assert.equal(review.names.length, 3);
});

test('numbers abroad and emails still link pairs; "Not duplicates" still hides a group', () => {
  const list = [C('Tom Hill', ['+44 20 7946 0000']), C('Thomas Hill', ['+44 20 7946 0000']), C('Ana Paz', [], ['ana@example.com']), C('Ana P', [], ['ANA@example.com '])];
  const gs = groups(list);
  assert.equal(mergeAll(gs).length, 2);
  const tom = gs.find(g => g.names.includes('Tom Hill'));
  assert.equal(groups(list, [tom.ids]).length, 1);
});

test('the review list keeps its buttons and Merge all merges only the strong groups', () => {
  const html = X.fn(SRC, 'dupsHTML');
  for (const k of ['data-dg="merge"', 'data-dg="ignore"', 'data-dg="del"', 'data-dg="mergeall"']) assert.ok(html.includes(k), k);
  assert.match(html, /Same name only/);
  assert.ok((SRC.match(/mergeGroups\(dupGroups\(\)\.filter\(g=>g\.strong\)\)/g) || []).length >= 2, 'both Merge all buttons use strong groups only');
});
