'use strict';
/* Wealth (Dec 2026): the FD growth view, its interest rate box and the Net worth / FD growth switch were removed at the
   owner's wish. Nothing of it may linger: no switch, no FD growth screen or breakdown, no stored rate. */
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('./lib/extract');

const SRC = X.read('index.html');

test('no FD growth code, switch or style is left', () => {
  for (const s of ['fdHtml', 'fdRate', 'monthsTo', 'wealthView', 'data-act="w-view"', "kind === 'fd'", '.fdgrid', '.fdv', 'fdcard', 'wx-seg', 'FD growth'])
    assert.ok(!SRC.includes(s), s + ' is gone');
});

test('Wealth draws one view: hero, the credit cards shortcut, then the account tiles', () => {
  const body = X.findFunction(SRC, 'renderWealth');
  assert.ok(body, 'renderWealth is there');
  const src = SRC.slice(body.start, body.end);
  assert.ok(!/\bview\b/.test(src), 'no view switch');
  assert.match(src, /<div class="wx">\$\{hero\}\$\{ccHtml\}\n\s*<div class="wx-cols">/);
});
