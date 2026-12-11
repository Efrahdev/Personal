'use strict';
/* In-memory stand-ins for the Google Apps Script services Code.gs uses, so it runs in Node's vm (no packages).
   Only as much as the tests need. Every Drive write is logged in drive.writes, so a test can prove that a file was
   never changed, renamed or binned. */
const crypto = require('node:crypto');
const vm = require('node:vm');
const {read} = require('./extract');

const signed = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));
const toBuf = v => Buffer.isBuffer(v) ? v : Array.isArray(v) ? Buffer.from(v.map(b => b & 255)) : Buffer.from(String(v), 'utf8');
let seq = 0;
const newId = p => p + (++seq).toString(36) + crypto.randomBytes(6).toString('hex');

/* ---------- sheets ---------- */
function colNum(s) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, {sh, r, c, nr, nc}); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.sh.data[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; }
  getValue() { return this.getValues()[0][0]; }
  setValues(vals) {
    this.sh.fail('setValues', vals);
    if (vals.length !== this.nr || vals.some(r => r.length !== this.nc)) throw new Error(`setValues: ${vals.length}x${(vals[0] || []).length} into ${this.nr}x${this.nc}`);
    vals.forEach((row, i) => { const R = this.sh.row(this.r + i); row.forEach((v, j) => { R[this.c - 1 + j] = v; }); });
    return this;
  }
  setValue(v) { this.sh.row(this.r)[this.c - 1] = v; return this; }
  clearContent() { for (let i = 0; i < this.nr; i++) { const R = this.sh.data[this.r - 1 + i]; if (R) for (let j = 0; j < this.nc; j++) R[this.c - 1 + j] = ''; } this.sh.trim(); return this; }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
}
class Sheet {
  constructor(name, data, book) { this.name = name; this.data = (data || []).map(r => r.slice()); this.hidden = false; this.book = book || null; }
  // A test can make one call fail: book.failOn = (what, sheet, arg) => true.
  fail(what, arg) { if (this.book && this.book.failOn && this.book.failOn(what, this, arg)) throw new Error(what + ' failed on ' + this.name); }
  setName(n) {
    this.fail('setName', n);
    const b = this.book;
    if (b) { if (b.sheets[n] && b.sheets[n] !== this) throw new Error('A sheet named ' + n + ' already exists'); delete b.sheets[this.name]; b.sheets[n] = this; }
    this.name = n; return this;
  }
  showSheet() { this.hidden = false; return this; }
  isSheetHidden() { return this.hidden; }
  getIndex() { return this.book ? this.book.list.indexOf(this) + 1 : 1; }
  row(r) { while (this.data.length < r) this.data.push([]); return this.data[r - 1]; }
  trim() { while (this.data.length && this.data[this.data.length - 1].every(v => v === '' || v === undefined)) this.data.pop(); }
  getName() { return this.name; }
  getLastRow() { this.trim(); return this.data.length; }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
  getMaxRows() { return Math.max(1000, this.data.length); }
  getRange(a, c, nr, nc) {
    if (typeof a === 'string') {
      const m = a.match(/^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/);
      if (!m) throw new Error('range ' + a);
      if (!m[3]) return new Range(this, +m[2] || 1, colNum(m[1]), 1, 1); // one cell, like 'B1'
      const r1 = +m[2] || 1, r2 = +m[4] || this.getMaxRows();
      return new Range(this, r1, colNum(m[1]), r2 - r1 + 1, colNum(m[3]) - colNum(m[1]) + 1);
    }
    return new Range(this, a, c, nr || 1, nc || 1);
  }
  deleteRow(r) { this.data.splice(r - 1, 1); }
  deleteRows(r, n) { this.data.splice(r - 1, n); }
  setFrozenRows() {}
  hideSheet() { this.hidden = true; }
}
class Spreadsheet {
  constructor(id, tabs, name) { this.id = id; this.name = name || id; this.sheets = {}; this.list = []; this.failOn = null; Object.keys(tabs || {}).forEach(n => { this.insertSheet(n).data = tabs[n].map(r => r.slice()); }); }
  getId() { return this.id; }
  getName() { return this.name; }
  getSheetByName(n) { return this.sheets[n] || null; }
  getSheets() { return this.list.slice(); }
  insertSheet(n, index) { // index: 0-based position, as in Apps Script; at the end without one
    if (this.sheets[n]) throw new Error('A sheet named ' + n + ' already exists');
    const sh = new Sheet(n, [], this); sh.fail('insertSheet', n);
    this.sheets[n] = sh; if (index === undefined) this.list.push(sh); else this.list.splice(index, 0, sh); return sh;
  }
  deleteSheet(sh) { sh.fail('deleteSheet'); if (this.sheets[sh.name] === sh) delete this.sheets[sh.name]; this.list = this.list.filter(x => x !== sh); }
  getSpreadsheetTimeZone() { return 'Asia/Kolkata'; }
  tab(n) { return (this.sheets[n] || {data: []}).data; }
}

/* ---------- Drive ---------- */
function makeDrive() {
  const files = {}, folders = {}, writes = [];
  const iter = list => { let i = 0; return {hasNext: () => i < list.length, next: () => list[i++]}; };
  const folderObj = f => ({
    getId: () => f.id, getName: () => f.name, isTrashed: () => f.trashed, getUrl: () => 'https://drive.example/folder/' + f.id,
    // createFile(name, content, mime) or createFile(blob)
    createFile: (name, content, mime) => fileObj(typeof name === 'object' ? addFile(name.getName(), name.getDataAsString(), name.getContentType(), f.id) : addFile(name, content, mime, f.id)),
    getFiles: () => iter(Object.values(files).filter(x => x.parents.has(f.id)).map(fileObj))
  });
  const blobOf = (name, content, mime) => { const b = {name, content: String(content), mime,
    getName: () => b.name, setName: n => { b.name = n; return b; }, getDataAsString: () => b.content, getContentType: () => b.mime}; return b; };
  const fileObj = f => ({
    getId: () => f.id, getName: () => f.name, isTrashed: () => f.trashed,
    setName: n => { writes.push({op: 'setName', id: f.id}); f.name = n; },
    setContent: c => { writes.push({op: 'setContent', id: f.id}); f.content = String(c); },
    setTrashed: t => { writes.push({op: 'setTrashed', id: f.id}); f.trashed = !!t; },
    moveTo: () => { writes.push({op: 'moveTo', id: f.id}); throw new Error('moveTo is not allowed in tests'); },
    getBlob: () => blobOf(f.name, f.content, f.mime),
    getMimeType: () => f.mime,
    getParents: () => iter([...f.parents].map(id => folderObj(folders[id]))),
    makeCopy: (a, b) => { // makeCopy(), (destination), (name) or (name, destination)
      if (f.failCopy) throw new Error('no access');
      const name = typeof a === 'string' ? a : f.name, dest = typeof a === 'string' ? b : a;
      return fileObj(addFile(name, f.content, f.mime, dest ? dest.getId() : null));
    }
  });
  function addFile(name, content, mime, parent, fixedId) { const id = fixedId || newId('file_'); files[id] = {id, name, content: String(content), mime, trashed: false, parents: new Set(parent ? [parent] : [])}; return files[id]; }
  function addFolder(name) { const id = newId('folder_'); folders[id] = {id, name, trashed: false}; return folders[id]; }
  const DriveApp = {
    getFolderById: id => { if (!folders[id]) throw new Error('No folder ' + id); return folderObj(folders[id]); },
    getFoldersByName: name => iter(Object.values(folders).filter(f => f.name === name).map(folderObj)),
    createFolder: name => folderObj(addFolder(name)),
    getFileById: id => { if (!files[id]) throw new Error('No file ' + id); return fileObj(files[id]); }
  };
  return {DriveApp, files, folders, writes, addFile, addFolder, blobOf};
}

/* ---------- the rest ---------- */
function two(n) { return ('0' + n).slice(-2); }
function formatDate(d, tz, fmt) { // Asia/Kolkata only (+05:30), enough for these tests
  const t = new Date(d.getTime() + 5.5 * 36e5);
  return fmt.replace(/'([^']*)'|yyyy|MM|dd|HH|mm|ss|XXX/g, (m, lit) => lit !== undefined ? lit
    : m === 'yyyy' ? t.getUTCFullYear() : m === 'MM' ? two(t.getUTCMonth() + 1) : m === 'dd' ? two(t.getUTCDate())
    : m === 'HH' ? two(t.getUTCHours()) : m === 'mm' ? two(t.getUTCMinutes()) : m === 'ss' ? two(t.getUTCSeconds()) : '+05:30');
}

/* makeGas({sheetId, sheetName, tabs, props, books, setup}) → {context, ss, props, drive, mail, fetches, logs, triggers, books}.
   books: other spreadsheets reachable with SpreadsheetApp.openById (id → tabs). setup(drive): makes files and folders
   before the script loads, and may return more props (for example folder IDs). */
function makeGas(opt = {}) {
  const ss = new Spreadsheet(opt.sheetId || 'sheet_test_copy', opt.tabs || {}, opt.sheetName || 'Budget Tracker data (TEST COPY)');
  const books = {}; Object.keys(opt.books || {}).forEach(id => { books[id] = new Spreadsheet(id, opt.books[id]); });
  const drive = makeDrive();
  // Each spreadsheet is also a Drive file (same ID), so it can be copied (backups); its parent is nobody's folder here.
  drive.addFile(ss.getName(), '', 'sheet', null, ss.getId());
  Object.keys(books).forEach(id => drive.addFile(id, '', 'sheet', null, id));
  const store = Object.assign({}, opt.props || {}, opt.setup ? opt.setup(drive, ss) || {} : {});
  const mail = [], fetches = [], logs = [], triggers = [], opened = [];
  const props = {
    getProperty: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setProperty: (k, v) => { store[k] = String(v); return props; },
    deleteProperty: k => { delete store[k]; return props; },
    getProperties: () => Object.assign({}, store),
    getKeys: () => Object.keys(store)
  };
  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss, flush: () => {},
      openById: id => { opened.push(id); if (!books[id]) throw new Error('No spreadsheet ' + id); return books[id]; }
    },
    PropertiesService: {getScriptProperties: () => props},
    DriveApp: drive.DriveApp,
    LockService: {getScriptLock: () => ({tryLock: () => true, waitLock: () => {}, releaseLock: () => {}})},
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate, parseDate: (s) => new Date(s.replace(' ', 'T') + '+05:30'),
      DigestAlgorithm: {SHA_256: 'sha256'}, Charset: {UTF_8: 'utf8'},
      computeDigest: (alg, v) => signed(crypto.createHash('sha256').update(toBuf(v)).digest()),
      computeHmacSha256Signature: (v, key) => signed(crypto.createHmac('sha256', toBuf(key)).update(toBuf(v)).digest()),
      base64Encode: v => toBuf(v).toString('base64'),
      base64EncodeWebSafe: v => toBuf(v).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      newBlob: s => ({getBytes: () => signed(Buffer.from(String(s), 'utf8'))}),
      zip: (blobs, name) => drive.blobOf(name, JSON.stringify(blobs.map(b => ({name: b.getName(), data: b.getDataAsString()}))), 'application/zip'),
      sleep: () => {}
    },
    ContentService: {
      MimeType: {JSON: 'json'},
      createTextOutput: s => ({content: s, setMimeType() { return this; }, getContent() { return this.content; }})
    },
    HtmlService: {createHtmlOutput: h => ({html: h, setTitle() { return this; }, getContent() { return this.html; }})},
    MailApp: {sendEmail: m => { mail.push(m); }},
    UrlFetchApp: {fetch: (url, o) => { fetches.push({url, o}); return {getResponseCode: () => 201, getContentText: () => '{}'}; }},
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: t => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: fnName => { const t = {fn: fnName, getHandlerFunction: () => fnName}; const chain = {timeBased: () => chain, atHour: () => chain, everyDays: () => chain, everyWeeks: () => chain, onWeekDay: () => chain, inTimezone: () => chain, create: () => { triggers.push(t); return t; }}; return chain; },
      WeekDay: {SUNDAY: 'SUNDAY'}
    },
    Logger: {log: m => { logs.push(String(m)); }},
    console
  };
  context.BigInt = BigInt;
  return {context, ss, books, store, props, drive, mail, fetches, logs, triggers, opened};
}

/* Runs apps-script/Code.gs in the fake services. Returns the gas object with .gs = the script's globals. */
function loadCode(opt) {
  const gas = makeGas(opt);
  gas.services = Object.assign({}, gas.context); // the fake Google services alone, before any script runs
  vm.createContext(gas.context);
  // opt.code: another Code.gs to run instead (the live script at afdaf22, to check the new app against it).
  vm.runInContext(opt && opt.code || read('apps-script/Code.gs'), gas.context, {filename: 'Code.gs'});
  gas.gs = gas.context;
  // POST helper: the parsed JSON reply.
  gas.post = body => JSON.parse(gas.gs.doPost({postData: {contents: JSON.stringify(body)}}).getContent());
  gas.get = () => gas.gs.doGet().getContent();
  // Pasting another Code.gs into the same sheet's editor: the same spreadsheet, Drive, mail and Script Properties, and
  // a fresh script (nothing of the one before stays in memory). No argument: today's apps-script/Code.gs.
  gas.paste = code => {
    const ctx = Object.assign({}, gas.services); vm.createContext(ctx);
    vm.runInContext(code || read('apps-script/Code.gs'), ctx, {filename: 'Code.gs'});
    gas.context = ctx; gas.gs = ctx;
    return gas;
  };
  return gas;
}

module.exports = {makeGas, loadCode, Spreadsheet};
