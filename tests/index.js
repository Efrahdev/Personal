'use strict';
/* `node --test tests/` on Node 22+ runs this file (newer Node reads a folder name as a module, not as "every test in
   it"), so it loads every *.test.js here. Older Node finds the *.test.js files by itself and skips this file. */
const fs = require('node:fs');
const path = require('node:path');
for (const f of fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).sort()) require(path.join(__dirname, f));
