'use strict';
/* Vault (Dec 2026): the totals card is gone. The counts are one quiet line of small labels that filter the Vault:
   tap one to show only that kind, tap it again (or "in all") to show everything. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');
const f = X.load(SRC, ['esc', 'VAULT_FILTERS', 'vFiltHtml'], {String});
const N = {all: 26, cards: 12, banks: 4, personal: 10, aadhaar: 1, voter: 0};
const labels = h => [...h.matchAll(/data-t="(\w+)" aria-pressed="(true|false)"><b>(\d+)<\/b> ([^<]+)<\/button>/g)].map(m => [m[1], m[2] === 'true', +m[3], m[4]]);

test('one label per kind with its number; "in all" is chosen when nothing is filtered', () => {
  const L = labels(f.vFiltHtml('all', N));
  assert.deepEqual(L, [['all', true, 26, 'in all'], ['cards', false, 12, 'cards'], ['banks', false, 4, 'accounts'], ['personal', false, 10, 'personal'], ['aadhaar', false, 1, 'Aadhaar']]);
});

test('the filter showing is marked; Voter is left out with none, but stays while it is the filter', () => {
  assert.deepEqual(labels(f.vFiltHtml('banks', N)).filter(x => x[1]).map(x => x[0]), ['banks']);
  assert.ok(labels(f.vFiltHtml('voter', N)).some(x => x[0] === 'voter' && x[1]));
});

test('one of a kind reads in the singular', () => {
  const L = labels(f.vFiltHtml('all', {all: 2, cards: 1, banks: 1, personal: 0}));
  assert.deepEqual(L.slice(1, 3).map(x => x[3]), ['card', 'account']);
});

test('no totals card is drawn, and tapping the label showing again clears the filter', () => {
  assert.ok(!/class="vhero"/.test(SRC) && !/\.vhero\{/.test(SRC), 'the old totals card and its style are gone');
  assert.match(SRC, /a === 'v-tab'\) \{ const cur = readPref\(\)\.vaultTab \|\| 'all'; writePref\(\{vaultTab: b\.dataset\.t === cur \? 'all' : b\.dataset\.t\}\)/);
});
