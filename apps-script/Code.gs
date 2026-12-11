/**
 * Budget Tracker: Google Sheets back end.
 *
 * Paste this whole file into Extensions > Apps Script of the
 * "Budget Tracker data" spreadsheet and deploy it as a Web app
 * (Execute as: Me, Who has access: Anyone).
 * Before the first deploy, run setupTestCopy() (on a test copy) or keepThisSheet() (on the live sheet) once from the
 * editor: until then the script answers every request with setup_needed. See "Step 0" at the end of this file.
 *
 * Sign-in: a person types their email; if it is on the Users tab, the script emails
 * them a one-time link. Opening the link gives the phone a session it keeps for good.
 * (Sign in with Google also works once a Client ID is set in the Config tab.)
 * Removing someone from the Users tab locks them out at once.
 *
 * Entry links: the owner makes a link (Setup > Entry-only links) that opens the app with no sign-in.
 * Whoever holds it can add entries, read everyone's entries, fix or delete only the ones they added, and keep
 * their own notes. This script refuses everything else for that link, and sends it no budgets or balances.
 * Removing the link in Setup switches it off at once.
 *
 * Kill switch: the owner sets a kill code in Setup. That code closes the app for everyone, on every
 * phone, until the same code reopens it. Backup: run killApp() or reviveApp() from the script editor.
 *
 * The app sends one POST per sync: {session, ops: [...]}. Each op is an
 * upsert or a delete, so sending the same op twice is harmless.
 * The reply is the full, current data set and its version (rev). A request with no ops and
 * {since: rev} for the current version gets a tiny {same: true} reply instead.
 * A request with no ops and {lite: true} gets the notes only (list, and text for noteIds), without the budget data.
 * A request with {contacts: {...}} is the Contacts page: it gets only contacts (from their own spreadsheet), never
 * budget data, after the same kill-switch and sign-in checks. See "contacts" near the end of this file.
 */

var TABS = {
  Entries: ['ID', 'Date', 'Cycle', 'Type', 'Category', 'Amount', 'Account', 'Card', 'Note', 'For whom', 'Tag', 'Refund',
            'Category ID', 'Account ID', 'Card ID', 'Created at', 'Saved at'],
  Balances: ['Date', 'Account ID', 'Account', 'Balance'],
  CardFix: ['Card ID', 'Card', 'Statement date', 'Your figure'],
  Config: ['Key', 'Value', 'Note'],
  Users: ['Email', 'Name', 'Role', 'Added by', 'Added at'],
  // Encrypted on the phone before it arrives. This script never sees readable vault data.
  Vault: ['ID', 'Encrypted data', 'Saved at'],
  // Notes live as real files in Drive (folder "Budget Tracker notes"); this tab is only the list.
  Notes: ['ID', 'Title', 'Type', 'Owner', 'Drive file ID', 'Updated at', 'Size', 'Preview', 'Label', 'Pinned', 'Pin order', 'Shared'],
  // One row per person per shared note they did not write: that person's own label, pin and "removed from my list".
  NotePrefs: ['Note ID', 'Person', 'Label', 'Pinned', 'Pin order', 'Hidden'],
  // Which entries came from an entry link, so that link can see and change only those.
  EntryLog: ['Entry ID', 'Link ID', 'Link name', 'Added at'],
  // Card baselines (Phase 2): what you owed on a card at the end of a day you picked. A journal: each change adds a row,
  // nothing is edited; removing one sets Removed to Yes. The newest row of a card that is not removed is its baseline.
  CardBaselines: ['ID', 'Card ID', 'Card', 'Baseline date', 'Owed', 'Of which billed', 'Set at', 'Set by', 'Note', 'Removed']
};
var ENTRY_OPS = {txn: 1, deltxn: 1, nput: 1, ndel: 1, ndelall: 1, nmeta: 1};
var E = {id: 0, date: 1, cycle: 2, type: 3, catName: 4, amount: 5, acctName: 6, cardName: 7, note: 8, member: 9, tag: 10,
         refund: 11, cat: 12, acct: 13, card: 14, at: 15, saved: 16};
var CHUNK = 40000; // characters per Config cell
/* P3.1: this file's version. Every reply carries it as gs (out()), so the app knows when the pasted script is older than
   it needs and says "paste the new Code.gs". Raise it whenever the app needs something new from the script:
   1 (Phase 3) the version check itself · 2 reminder problems come back in remErrors · 3 remitem / remitemdel · 4 balset ·
   5 cfgpatch, CFG_REV and a stale whole config refused. */
var GS_VERSION = 5;
// The app address for emailed links is a Script Property now: appUrl(), in the Step 0 section at the end.
var LINK_MINUTES = 30;

function doGet() {
  if (!boundHere()) return out({ok: false, error: 'setup_needed'}); // Step 0: not set up for this spreadsheet
  return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<div style="font:16px/1.5 Arial,sans-serif;max-width:560px;margin:24px auto;padding:0 16px">' +
    '<h2>Budget Tracker back end is running</h2><p>Open the app and tap <b>Sign in with Google</b>.</p></div>')
    .setTitle('Budget Tracker');
}

function doPost(e) {
  if (!boundHere()) return out({ok: false, error: 'setup_needed'}); // Step 0: not set up for this spreadsheet
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return out({ok: false, error: 'bad_json'}); }
  if (!req) return out({ok: false, error: 'bad_json'});
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return out({ok: false, error: 'busy'});
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureTabs(ss);
    var props = PropertiesService.getScriptProperties();
    if (req.kill || req.revive) return out(killSwitch(props, req));
    if (props.getProperty('KILLED')) return out({ok: false, error: 'app_killed'});
    if (req.emailLink) return out(sendLoginLink(ss, req.emailLink));
    var who = authorise(ss, req);
    if (!who.ok) return out(who);
    if (req.contacts) return out(contactsSync(req.contacts, who.user)); // Contacts page: its own spreadsheet, nothing else
    var ops = Array.isArray(req.ops) ? req.ops : [], vaultOps = [], noteErrors = [], remErrors = [], role = who.user.role, killErr = '', restore = null;
    var cfgAt = {start: role === 'Entry' ? '' : cfgRevOf(props), refused: false, merged: false}; // P3.5: the settings version this request started from
    var rev = props.getProperty('REV') || '';
    if (!ops.length && req.since && rev && req.since === rev && !req.vault && !(Array.isArray(req.noteIds) && req.noteIds.length) && !who.session)
      return out({ok: true, same: true, rev: rev, me: who.user, at: Date.now(), lastBackup: role === 'Entry' ? undefined : lastBackup(props)});
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i] || {};
      if (role === 'Entry') {
        if (!ENTRY_OPS[op.t]) continue; // everything else is refused for an entry link
        if (op.t === 'txn' || op.t === 'deltxn') { entryTxnOp(ss, op, who.user); continue; }
      }
      if (op.t === 'elinkadd' || op.t === 'elinkdel') { if (role === 'Owner') entryLinkOp(props, op); continue; }
      if (op.t === 'killcode') { if (role === 'Owner') killErr = setKillCode(props, op); continue; }
      if (op.t === 'signout') { if (req.session) PropertiesService.getScriptProperties().deleteProperty('sess:' + req.session); return out({ok: true, signedOut: true}); }
      if (op.t === 'adduser' || op.t === 'deluser') { userOp(ss, op, who.user); continue; }
      if (op.t === 'vput' || op.t === 'vdel') { vaultOps.push(op); continue; }
      if (REM_OPS[op.t]) { try { remOp(ss, props, op, who.user); } catch (x) { remErrors.push(remErr(op, x)); } continue; } // P3.2: the app is told
      if (op.t === 'replace') { restore = replaceAll(ss, op); if (restore && restore.ok) newCfgRev(props); continue; } // the app is told how it went (reply.restore)
      if (op.t === 'config' || op.t === 'cfgpatch') { cfgOp(ss, op, cfgAt); continue; } // P3.5: a patch, or a whole copy refused if it is stale
      if (op.t === 'cbase' || op.t === 'cbasedel') { baseOp(ss, op, who.user); continue; } // card baselines (never from an entry link: see ENTRY_OPS)
      if (op.t === 'nput' || op.t === 'ndel' || op.t === 'ndelall' || op.t === 'nmeta') { try { noteOp(ss, op, who.user); } catch (x) { noteErrors.push({id: (op.note || op).id, error: String(x && x.message || x)}); } continue; }
      applyOp(ss, op);
    }
    vaultApply(ss, vaultOps, who.user);
    if (ops.length) { SpreadsheetApp.flush(); rev = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); props.setProperty('REV', rev); }
    if (!rev) { rev = Date.now().toString(36); props.setProperty('REV', rev); }
    // remOnly: the service worker sent a snooze from a notification; it needs nothing back but the reminders.
    if (req.remOnly) return out({ok: true, rev: rev, rem: readRem(ss), remErrors: remErrors.length ? remErrors : undefined});
    // lite: the app only wants notes (their list or text), so the budget data is not read or sent. Much faster.
    var lite = !!req.lite && !ops.length;
    var reply = {ok: true, applied: ops.length, rev: rev, me: who.user, at: Date.now()};
    if (!lite) reply.data = role === 'Entry' ? entryData(ss, who.user) : readAll(ss);
    if (who.session) reply.session = who.session;
    if (restore) reply.restore = restore;
    if (role === 'Owner') { reply.users = listUsers(ss); reply.entryLinks = listEntryLinks(props); reply.killCode = !!props.getProperty('KILL_CODE'); if (killErr) reply.killErr = killErr; }
    if (req.vault && who.user.role === 'Owner') reply.vault = readVault(ss);
    if (!lite && role !== 'Entry') { try { reply.rem = readRem(ss); } catch (x) {} }
    if (role !== 'Entry') reply.lastBackup = lastBackup(props); // Setup → Backup shows it
    if (role !== 'Entry') { reply.cfgRev = cfgRevOf(props); if (cfgAt.refused) reply.cfgRefused = true; if (cfgAt.merged) reply.cfgMerged = true; } // P3.5
    if (req.pushKey && role !== 'Entry') { try { reply.vapid = vapidKeys(props).pub; } catch (x) { reply.vapidErr = String(x && x.message || x); } }
    // Notes can never stop the budget from syncing: if anything in them fails, the budget still goes through and the app is told.
    try {
      reply.notes = readNotes(ss, who.user); reply.notesV = 7; // 3: notes can be Shared · 4: anyone can edit a Shared note · 5: shared with chosen people · 6: guests pin, label and remove for themselves · 7: guests change who it is shared with, and delete for everyone
      reply.people = notePeople(ss).map(function (p) { return {id: p.id, name: p.name, me: p.key === noteOwner(who.user)}; });
    } catch (x) { delete reply.notes; delete reply.notesV; noteErrors.push({id: '', error: String(x && x.message || x)}); }
    if (noteErrors.length) reply.noteErrors = noteErrors;
    if (remErrors.length) reply.remErrors = remErrors;
    if (Array.isArray(req.noteIds) && req.noteIds.length) { try { reply.noteBodies = noteBodies(ss, req.noteIds, who.user); } catch (x) { reply.noteErrors = (reply.noteErrors || []).concat([{id: '', error: String(x && x.message || x)}]); } }
    return out(reply);
  } catch (err) {
    return out({ok: false, error: String(err && err.message || err)});
  } finally {
    lock.releaseLock();
  }
}

function out(obj) {
  if (obj && typeof obj === 'object' && obj.gs === undefined) obj.gs = GS_VERSION; // P3.1: every reply, errors too
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- sign-in ---------- */
function authorise(ss, req) {
  var props = PropertiesService.getScriptProperties();
  if (req.loginCode) {
    var lk = 'login:' + String(req.loginCode).replace(/[^a-f0-9]/g, ''), lraw = props.getProperty(lk);
    if (!lraw) return {ok: false, error: 'link_used'};
    props.deleteProperty(lk); // each link works once
    var L = JSON.parse(lraw);
    if (L.exp < Date.now()) return {ok: false, error: 'link_expired'};
    var lu = findUser(ss, L.email);
    if (!lu) return {ok: false, error: 'not_allowed'};
    return {ok: true, user: lu, session: newSession(props, lu.email)};
  }
  if (req.idToken) {
    var g = verifyGoogle(ss, req.idToken);
    if (!g.ok) return g;
    return {ok: true, user: g.user, session: newSession(props, g.user.email)};
  }
  if (req.session) {
    var raw = props.getProperty('sess:' + req.session);
    if (!raw) { var el = entryUser(props, req.session); return el ? {ok: true, user: el} : {ok: false, error: 'signed_out'}; }
    var u = findUser(ss, JSON.parse(raw).email);
    if (!u) { props.deleteProperty('sess:' + req.session); return {ok: false, error: 'not_allowed'}; }
    return {ok: true, user: u};
  }
  // Older set-up links. Delete the APP_KEY script property to switch these off.
  var key = props.getProperty('APP_KEY');
  if (key && req.key && req.key === key) return {ok: true, user: {email: '', name: 'Set-up link', role: 'Owner'}};
  return {ok: false, error: req.key ? 'bad_key' : 'signed_out'};
}
function newToken() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
function newSession(props, email) {
  var tok = newToken();
  props.setProperty('sess:' + tok, JSON.stringify({email: email, at: Date.now()}));
  return tok;
}
// Always answers the same way, so nobody can use it to find out who is on the list.
function sendLoginLink(ss, email) {
  var base = appUrl();
  if (!base) return {ok: false, error: 'setup_needed'};
  var u = findUser(ss, email);
  if (!u) return {ok: true, sent: true};
  var props = PropertiesService.getScriptProperties(), rk = 'rate:' + u.email;
  var r = JSON.parse(props.getProperty(rk) || '{"n":0,"t":0}');
  if (Date.now() - r.t > 3600000) r = {n: 0, t: Date.now()};
  if (r.n >= 5) return {ok: false, error: 'too_many'};
  r.n++; props.setProperty(rk, JSON.stringify(r));
  var code = newToken();
  props.setProperty('login:' + code, JSON.stringify({email: u.email, exp: Date.now() + LINK_MINUTES * 60000}));
  var link = base + '#login=' + code;
  MailApp.sendEmail({
    to: u.email, name: 'Budget Tracker', subject: 'Your Budget Tracker sign-in link',
    body: 'Open this link on the phone you want to sign in on:\n\n' + link + '\n\nIt works once and expires in ' + LINK_MINUTES + ' minutes. If you did not ask for it, ignore this email.',
    htmlBody: '<div style="font:16px/1.5 Arial,sans-serif;max-width:520px">' +
      '<p>Tap the button on the phone you want to sign in on. That phone then stays signed in.</p>' +
      '<p><a href="' + link + '" style="display:inline-block;background:#2c3a8c;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Sign in to Budget Tracker</a></p>' +
      '<p style="color:#666;font-size:13px">The link works once and expires in ' + LINK_MINUTES + ' minutes. If you did not ask for it, ignore this email.</p></div>'
  });
  return {ok: true, sent: true};
}
function verifyGoogle(ss, idToken) {
  var cid = configValue(ss, 'google client id');
  if (!cid) return {ok: false, error: 'no_client_id'};
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), {muteHttpExceptions: true});
  if (r.getResponseCode() !== 200) return {ok: false, error: 'bad_token'};
  var p = JSON.parse(r.getContentText());
  var issuerOk = p.iss === 'accounts.google.com' || p.iss === 'https://accounts.google.com';
  if (p.aud !== cid || !issuerOk || String(p.email_verified) !== 'true' || +p.exp * 1000 < Date.now()) return {ok: false, error: 'bad_token'};
  var u = findUser(ss, p.email);
  if (!u) return {ok: false, error: 'not_allowed', email: p.email};
  if (!u.name && p.name) { ss.getSheetByName('Users').getRange(u.row, 2).setValue(p.name); u.name = p.name; }
  return {ok: true, user: u};
}
function configValue(ss, name) {
  var r = rows(ss.getSheetByName('Config'));
  for (var i = 0; i < r.length; i++) if (String(r[i][0]).trim().toLowerCase() === name) return String(r[i][1]).trim();
  return '';
}
function listUsers(ss) {
  return rows(ss.getSheetByName('Users')).map(function (row, i) {
    return {email: String(row[0]).trim().toLowerCase(), name: txt(row[1]), role: /^owner$/i.test(String(row[2]).trim()) ? 'Owner' : 'Member', row: i + 2};
  }).filter(function (u) { return /@/.test(u.email); });
}
function findUser(ss, email) {
  email = String(email || '').trim().toLowerCase();
  var all = listUsers(ss);
  for (var i = 0; i < all.length; i++) if (all[i].email === email) return all[i];
  return null;
}
function userOp(ss, op, me) {
  if (!me || me.role !== 'Owner') return;
  var sh = ss.getSheetByName('Users'), email = String(op.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;
  var u = findUser(ss, email);
  if (op.t === 'adduser') {
    if (u) return;
    sh.getRange(sh.getLastRow() + 1, 1, 1, 5).setNumberFormat('@')
      .setValues([[email, txt(op.name), op.role === 'Owner' ? 'Owner' : 'Member', me.email || 'Set-up link', stamp()]]);
  } else if (u) {
    var owners = listUsers(ss).filter(function (x) { return x.role === 'Owner'; });
    if (u.role === 'Owner' && owners.length < 2) return; // never remove the last owner
    sh.deleteRow(u.row);
  }
}

/* ---------- entry links: add entries and keep notes, nothing else ---------- */
function entryUser(props, tok) {
  tok = String(tok || '');
  if (!/^[a-f0-9]{40,80}$/.test(tok)) return null;
  var raw = props.getProperty('elink:' + tok); if (!raw) return null;
  var L = JSON.parse(raw);
  return {email: 'entry-' + L.id, name: L.name || 'Entry link', role: 'Entry', link: L.id};
}
function listEntryLinks(props) {
  var all = props.getProperties(), list = [], base = appUrl();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('elink:') !== 0) return;
    try { var L = JSON.parse(all[k]); list.push({id: L.id, name: L.name, at: L.at, link: base + '#entry=' + k.slice(6)}); } catch (e) {}
  });
  return list.sort(function (a, b) { return a.at - b.at; });
}
function entryLinkOp(props, op) {
  var id = String(op.id || '');
  if (!/^[a-z0-9]{6,16}$/.test(id)) return;
  var all = props.getProperties(), key = '';
  Object.keys(all).forEach(function (k) { if (k.indexOf('elink:') === 0) { try { if (JSON.parse(all[k]).id === id) key = k; } catch (e) {} } });
  if (op.t === 'elinkdel') { if (key) props.deleteProperty(key); return; }
  if (key) return; // the same request sent twice
  var name = String(op.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Entry link';
  props.setProperty('elink:' + newToken(), JSON.stringify({id: id, name: name, at: Date.now()}));
}
function entryLog(ss) { return rows(ss.getSheetByName('EntryLog')); }
function entryIds(ss, user) {
  var mine = {};
  entryLog(ss).forEach(function (r) { if (String(r[1]) === user.link) mine[String(r[0])] = true; });
  return mine;
}
// An entry link may add new entries, and change or delete only the ones it added.
function entryTxnOp(ss, op, user) {
  var id = String(op.t === 'txn' ? (op.txn || {}).id : op.id || '');
  if (!/^[A-Za-z0-9_\-]{1,64}$/.test(id)) return;
  var mine = entryIds(ss, user);
  if (op.t === 'deltxn') {
    if (mine[id]) deleteRowsWhere(ss.getSheetByName('Entries'), function (row) { return String(row[0]) === id; });
    return;
  }
  var t = op.txn, cfg = readConfig(ss);
  if (!cfg || !t || !dstr(t.date) || !(+t.amount > 0) || !maps(cfg).cat[t.cat]) return;
  if (!mine[id]) {
    var sh = ss.getSheetByName('Entries'), n = sh.getLastRow() - 1;
    var taken = n > 0 && sh.getRange(2, 1, n, 1).getValues().some(function (r) { return String(r[0]) === id; });
    if (taken) return; // someone else's entry
    var log = ss.getSheetByName('EntryLog');
    log.getRange(log.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([[id, user.link, user.name, stamp()]]);
  }
  putTxn(ss, t, cfg);
}
// What an entry link gets back: the lists the Add entry form needs, and its own recent entries. No budgets, no
// balances, no card limits, nobody else's entries.
function entryData(ss, user) {
  var cfg = readConfig(ss);
  if (!cfg) return {config: null, txns: [], balances: {}, cardfix: {}};
  var pick = function (o, keys) { var r = {}; keys.forEach(function (k) { if (o[k] !== undefined) r[k] = o[k]; }); return r; };
  var c = {
    cycleStartDay: cfg.cycleStartDay, chips: cfg.chips || [], payBanks: cfg.payBanks || [],
    categories: (cfg.categories || []).map(function (x) { return pick(x, ['id', 'name', 'short', 'type', 'group', 'role', 'icon', 'emoji', 'color', 'hidden', 'archived']); }),
    accounts: (cfg.accounts || []).filter(function (a) { return a.cls === 'Bank' || a.cls === 'Cash'; })
      .map(function (a) { return pick(a, ['id', 'name', 'cls', 'pay', 'vault', 'into', 'owner']); }),
    cards: (cfg.cards || []).map(function (k) { return pick(k, ['id', 'name', 'stmtDay', 'dueDay']); }),
    cardsRemoved: (cfg.cardsRemoved || []).map(function (k) { return pick(k, ['id', 'name']); }),
    migrations: cfg.migrations || {} // the roles update (P2.1): this phone then reads card payments by role too
  };
  // Everyone's entries, to read; "mine" lists the ones this link added, the only ones it may change.
  return {config: c, txns: readTxns(ss, cfg), mine: Object.keys(entryIds(ss, user)), balances: {}, cardfix: {}};
}

/* ---------- kill switch ---------- */
// The kill code is never stored, only a salted, slow fingerprint of it. Five wrong tries lock it for an hour.
function codeHash(salt, code) {
  var h = salt + '|' + code;
  for (var i = 0; i < 1000; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  return h;
}
function checkKillCode(props, code) {
  var saved = props.getProperty('KILL_CODE');
  if (!saved) return {ok: false, error: 'no_kill_code'};
  var tr = JSON.parse(props.getProperty('KILL_TRIES') || '{"n":0,"t":0}');
  if (Date.now() - tr.t > 3600000) tr = {n: 0, t: Date.now()};
  if (tr.n >= 5) return {ok: false, error: 'too_many'};
  var s = JSON.parse(saved);
  if (codeHash(s.salt, String(code || '')) !== s.hash) { tr.n++; props.setProperty('KILL_TRIES', JSON.stringify(tr)); return {ok: false, error: 'bad_code'}; }
  props.deleteProperty('KILL_TRIES');
  return {ok: true};
}
function setKillCode(props, op) {
  var code = String(op.code || '');
  if (code.length < 8) return 'short';
  if (props.getProperty('KILL_CODE')) { var c = checkKillCode(props, op.old); if (!c.ok) return c.error; }
  var salt = newToken();
  props.setProperty('KILL_CODE', JSON.stringify({salt: salt, hash: codeHash(salt, code), at: Date.now()}));
  return '';
}
// Needs only the kill code, not a sign-in, so it works from any phone, even one that was never signed in.
function killSwitch(props, req) {
  var kill = !!req.kill, c = checkKillCode(props, kill ? req.kill : req.revive);
  if (!c.ok) return c;
  if (kill) props.setProperty('KILLED', JSON.stringify({at: Date.now()})); else props.deleteProperty('KILLED');
  return {ok: true, killed: kill};
}
/* Backup, from the script editor (Run): close or reopen the app without the kill code. */
function killApp() { PropertiesService.getScriptProperties().setProperty('KILLED', JSON.stringify({at: Date.now()})); Logger.log('App closed for everyone.'); }
function reviveApp() { var p = PropertiesService.getScriptProperties(); p.deleteProperty('KILLED'); p.deleteProperty('KILL_TRIES'); Logger.log('App open again.'); }

/* ---------- vault (owners only; holds only encrypted text) ---------- */
// Applies all vault changes in one read and one write.
function vaultApply(ss, ops, me) {
  if (!ops.length || !me || me.role !== 'Owner') return;
  var sh = ss.getSheetByName('Vault'), old = rows(sh), map = {}, list = [];
  old.forEach(function (r) { if (r[0]) { map[String(r[0])] = list.length; list.push([String(r[0]), String(r[1]), r[2]]); } });
  ops.forEach(function (op) {
    var id = String(op.id || '');
    if (!/^[A-Za-z0-9_\-]{1,64}$/.test(id)) return;
    if (op.t === 'vdel') { if (id in map) { list[map[id]] = null; delete map[id]; } return; }
    var data = String(op.data || '');
    if (!/^v1\.[A-Za-z0-9+\/=]+\.[A-Za-z0-9+\/=]+$/.test(data) && !/^meta\.[A-Za-z0-9+\/=]+$/.test(data)) return; // only encrypted text
    var row = [id, data, stamp()];
    if (id in map) list[map[id]] = row; else { map[id] = list.length; list.push(row); }
  });
  list = list.filter(Boolean);
  if (list.length) sh.getRange(2, 1, list.length, 3).setNumberFormat('@').setValues(list);
  if (old.length > list.length) sh.getRange(2 + list.length, 1, old.length - list.length, 3).clearContent();
}
function readVault(ss) {
  return rows(ss.getSheetByName('Vault')).filter(function (r) { return r[0] && r[1]; })
    .map(function (r) { return {id: String(r[0]), data: String(r[1])}; });
}


/* ---------- notes: one real file per note in Drive ----------
   Each person sees their own notes, plus every note someone shared with them. A note is shared with everyone
   who can open the app, or with chosen people (Users tab and entry links); anyone it is shared with can change
   its text and title. Anyone it is shared with can edit it, change who it is shared with, delete it for everyone, and pin, label or remove it for themselves only (NotePrefs tab); it stays
   the author's (Owner column) whoever edits it. The Shared column holds Yes (everyone) or the chosen people,
   separated by commas (an email, or entry-<id> for an entry link). Files sit in the owner's Drive, folder "Budget Tracker notes".
   Run setupNotes() once from the editor after pasting this file: Google then asks to allow Drive access. */
var NOTE_TYPES = {md: ['md', 'text/markdown'], html: ['html', 'text/html'], txt: ['txt', 'text/plain'], json: ['json', 'application/json'],
  mmd: ['mmd', 'text/plain'], ascii: ['txt', 'text/plain'], svg: ['svg', 'image/svg+xml']}; // Mermaid, ASCII diagram and SVG notes (Nov 2026)
var NOTES_FOLDER = 'Budget Tracker notes';
function setupNotes() {
  if (!boundHere()) return notBoundLog('setupNotes');
  var ss = SpreadsheetApp.getActiveSpreadsheet(); ensureTabs(ss);
  Logger.log('Notes folder ready: ' + notesFolder().getUrl());
}
// Step 0: the folder is the NOTES_FOLDER_ID script property (set by setupTestCopy or keepThisSheet), never looked up by name.
function notesFolder() {
  var id = PropertiesService.getScriptProperties().getProperty('NOTES_FOLDER_ID');
  if (!id) throw new Error('No notes folder set (NOTES_FOLDER_ID). Run setupTestCopy() or keepThisSheet() in the script editor.');
  var f = DriveApp.getFolderById(id);
  if (f.isTrashed()) throw new Error('The notes folder is in the Drive bin. Restore it from the bin.');
  return f;
}
function noteOwner(user) { return String((user && user.email) || 'owner').toLowerCase(); }
function noteFileName(title, type) {
  var t = String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';
  return t + '.' + NOTE_TYPES[type][0];
}
var NOTE_LABELS = {arhaan: 1, efrah: 1, other: 1};
// Built-in labels, or a name the person added (letters, numbers, spaces; up to 24 characters).
function okLabel(v) { v = String(v == null ? '' : v); return NOTE_LABELS[v] || /^[^\u0000-\u001f<>"]{1,24}$/.test(v) && v.trim() === v ? v : ''; }
function notesHead(sh) { // older Notes tabs get the label/pin/shared columns added
  if (sh.getLastColumn() < TABS.Notes.length || String(sh.getRange(1, 9).getValue()) !== 'Label' || String(sh.getRange(1, 12).getValue()) !== 'Shared') sh.getRange(1, 1, 1, TABS.Notes.length).setValues([TABS.Notes]).setFontWeight('bold');
}
function isYes(v) { return /^(yes|true|1)$/i.test(txt(v)); }
// The people a note can be shared with: everyone on the Users tab and every entry link. The app sees a short id
// for each (never the email), the sheet keeps the email / entry-<id>.
function personId(key) { // plain JavaScript (two small string hashes), so it needs no Google service that could fail
  key = String(key); var h1 = 2166136261, h2 = 5381;
  for (var i = 0; i < key.length; i++) {
    var c = key.charCodeAt(i);
    h1 = ((h1 ^ c) * 16777619) >>> 0;
    h2 = (((h2 << 5) + h2) ^ c) >>> 0;
  }
  return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
}
function notePeople(ss) {
  var list = [];
  listUsers(ss).forEach(function (u) { list.push({key: u.email, name: u.name || u.email.replace(/@.*/, '')}); });
  listEntryLinks(PropertiesService.getScriptProperties()).forEach(function (L) { list.push({key: 'entry-' + L.id, name: L.name || 'Entry link'}); });
  list.forEach(function (p) { p.id = personId(p.key); });
  return list;
}
// What the Shared cell holds: '' (private), 'Yes' (everyone) or "key,key".
function sharedList(v) { return isYes(v) ? 'all' : txt(v).split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean); }
function sharedWith(row, me) { var s = sharedList(row[11]); return s === 'all' || s.indexOf(me) >= 0; }
// n.share: 'all', a list of person ids, or '' (private). An older app sends only n.shared (true = everyone).
// Nothing sent keeps what the sheet has.
function shareCell(n, old, ss, me) {
  if (n.share === 'all') return 'Yes';
  if (Array.isArray(n.share)) {
    var want = {}; n.share.forEach(function (id) { want[String(id)] = 1; });
    return notePeople(ss).filter(function (p) { return want[p.id] && p.key !== me; }).map(function (p) { return p.key; }).join(',');
  }
  if (n.share === '' || n.share === 'none') return '';
  if (n.shared != null) return n.shared ? 'Yes' : '';
  return old ? txt(old[11]) : '';
}
// Label, pin, pin order, shared.
function noteMeta(n, old, ss, me) {
  return [okLabel(n.cat) || (old && okLabel(old[8])) || 'other', n.pinned ? 'Yes' : '', isFinite(+n.order) ? +n.order : 0, shareCell(n, old, ss, me)];
}
// Who wrote a shared note: the name on the Users tab, or the entry link's name.
function noteAuthors(ss) {
  var m = {};
  listUsers(ss).forEach(function (u) { m[u.email] = u.name || u.email; });
  listEntryLinks(PropertiesService.getScriptProperties()).forEach(function (L) { m['entry-' + L.id] = L.name || 'Entry link'; });
  return m;
}
// A person's own label, pin and "removed" mark for notes they did not write. Never changes the author's note.
function prefsMap(ss, me) {
  var m = {};
  rows(ss.getSheetByName('NotePrefs')).forEach(function (r) { if (String(r[1]).toLowerCase() === me) m[String(r[0])] = r; });
  return m;
}
function prefPut(ss, id, me, label, pinned, order, hidden) {
  var sh = ss.getSheetByName('NotePrefs'), r = rows(sh), row = [id, me, label, pinned ? 'Yes' : '', order, hidden ? 'Yes' : ''];
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === id && String(r[i][1]).toLowerCase() === me) { sh.getRange(i + 2, 1, 1, 6).setNumberFormat('@').setValues([row]); return; }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 6).setNumberFormat('@').setValues([row]);
}
function prefsDrop(ss, id) { deleteRowsWhere(ss.getSheetByName('NotePrefs'), function (row) { return String(row[0]) === id; }); }
function noteOp(ss, op, user) {
  var sh = ss.getSheetByName('Notes'); notesHead(sh);
  var r = rows(sh), me = noteOwner(user);
  var id = String((op.t === 'nput' ? (op.note || {}).id : op.id) || '');
  if (op.t === 'nmeta') { // label, pin and pin order only: the file in Drive is untouched
    for (var k = 0; k < r.length; k++) if (String(r[k][0]) === id && String(r[k][3]).toLowerCase() === me) { sh.getRange(k + 2, 9, 1, 4).setNumberFormat('@').setValues([noteMeta(op, r[k], ss, me)]); return; }
    var g = -1; for (var q = 0; q < r.length; q++) if (String(r[q][0]) === id) { g = q; break; }
    if (g >= 0 && sharedWith(r[g], me)) { // someone else's note, shared with me: my own label and pin, and who else it is shared with
      prefPut(ss, id, me, okLabel(op.cat) || 'other', op.pinned, isFinite(+op.order) ? +op.order : 0, false);
      if (op.share !== undefined) {
        var cell = shareCell(op, r[g], ss, ''); // I never drop myself from the list (that is "remove from my notes"); the author always keeps it
        if (cell !== 'Yes') cell = cell.split(',').filter(function (x) { return x && x !== String(r[g][3]).toLowerCase(); }).concat(me).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(',');
        sh.getRange(g + 2, 12).setNumberFormat('@').setValue(cell);
      }
    }
    return;
  }
  if (!/^[A-Za-z0-9_\-]{1,64}$/.test(id)) return;
  var at = -1;
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === id) { at = i; break; }
  var guest = at >= 0 && String(r[at][3]).toLowerCase() !== me;
  if (guest && !sharedWith(r[at], me)) return; // someone else's note: only while it is shared with you
  if (guest && op.t === 'ndel') { prefPut(ss, id, me, '', false, 0, true); return; } // not the author: it leaves my list only, everyone else keeps it
  // ndelall: delete for everyone. The author may, and so may anyone it is shared with (the file goes to the Drive bin).
  var oldFile = at >= 0 ? String(r[at][4] || '') : '';
  if (op.t === 'ndel' || op.t === 'ndelall') {
    binNoteFile(oldFile); // Step 0: only from this sheet's own notes folder
    if (at >= 0) sh.deleteRow(at + 2);
    prefsDrop(ss, id);
    return;
  }
  var n = op.note, type = NOTE_TYPES[n.type] ? n.type : 'txt', content = String(n.content == null ? '' : n.content), title = String(n.title || '').slice(0, 200);
  var name = noteFileName(title || content.split('\n')[0], type), file = null;
  if (at >= 0 && String(r[at][2]) === type && oldFile) { try { file = DriveApp.getFileById(oldFile); if (file.isTrashed()) file = null; } catch (e) { file = null; } }
  if (file && !inNotesFolder(file)) file = file.makeCopy(name, notesFolder()); // Step 0: a file outside this sheet's notes folder is never written to; its copy is used from now on
  if (file) { file.setContent(content); if (file.getName() !== name) file.setName(name); }
  else {
    file = notesFolder().createFile(name, content, NOTE_TYPES[type][1]);
    binNoteFile(oldFile); // the type changed: new file, old one to the bin (Step 0: only from this sheet's own notes folder)
  }
  var preview = content.replace(/<[^>]*>/g, ' ').replace(/```[^\n]*/g, ' ').replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '').replace(/\[( |x|X)\]\s+/g, '')
    .replace(/(\*\*|__|~~|`)/g, '').replace(/[ \t]*\n+[ \t]*/g, ' · ').replace(/\s+/g, ' ').trim().slice(0, 140);
  // A guest's edit keeps the author as owner, and the author's label, pin and sharing.
  var meta = guest ? [txt(r[at][8]) || 'other', txt(r[at][9]), +r[at][10] || 0, txt(r[at][11])] : noteMeta(n, at >= 0 ? r[at] : null, ss, me);
  var row = [id, title, type, guest ? String(r[at][3]) : me, file.getId(), stamp(+n.updatedAt || Date.now()), content.length, preview].concat(meta);
  if (at >= 0) sh.getRange(at + 2, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  else sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
}
function readNotes(ss, user) {
  var me = noteOwner(user), names = null, people = null, prefs = prefsMap(ss, me);
  return rows(ss.getSheetByName('Notes')).filter(function (r) { return r[0] && (String(r[3]).toLowerCase() === me || (sharedWith(r, me) && !(prefs[String(r[0])] && isYes(prefs[String(r[0])][5])))); }).map(function (r) {
    var owner = String(r[3]).toLowerCase(), mine = owner === me, sl = sharedList(r[11]), n = {id: String(r[0]), title: txt(r[1]), type: NOTE_TYPES[r[2]] ? String(r[2]) : 'txt', fileId: txt(r[4]),
      updatedAt: Date.parse(txt(r[5])) || 0, size: +r[6] || 0, preview: txt(r[7]), cat: okLabel(txt(r[8])) || 'other', mine: mine,
      pinned: mine && isYes(r[9]), order: mine ? +r[10] || 0 : 0}; // an author's pins are theirs; a guest's come from NotePrefs
    people = people || notePeople(ss);
    n.all = sl === 'all'; n.with = n.all ? [] : people.filter(function (p) { return p.key !== me && sl.indexOf(p.key) >= 0; }).map(function (p) { return p.id; });
    if (mine) n.shared = n.all || n.with.length > 0;
    else {
      n.shared = true; var ow = people.filter(function (p) { return p.key === owner; })[0]; n.ownerId = ow ? ow.id : ''; names = names || noteAuthors(ss); n.by = names[owner] || owner.replace(/@.*/, ''); n.fileId = '';
      var pf = prefs[n.id]; // my own label and pin for someone else's note
      if (pf) { n.cat = okLabel(txt(pf[2])) || n.cat; n.pinned = isYes(pf[3]); n.order = +pf[4] || 0; }
    }
    return n;
  });
}
// Note text from Drive, for your own notes and the ones shared with you only.
function noteBodies(ss, ids, user) {
  var me = noteOwner(user), ok = {}, out = {};
  rows(ss.getSheetByName('Notes')).forEach(function (r) { if (r[0] && r[4] && (String(r[3]).toLowerCase() === me || sharedWith(r, me))) ok[String(r[0])] = String(r[4]); });
  ids.slice(0, 20).forEach(function (id) { var f = ok[String(id)]; if (!f) return;
    try { out[String(id)] = DriveApp.getFileById(f).getBlob().getDataAsString('UTF-8'); } catch (e) {} });
  return out;
}

/* ---------- sheet helpers ---------- */
function ensureTabs(ss) {
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sh.getRange('A:Z').setNumberFormat('@');
    }
  });
}
function tz() { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Asia/Kolkata'; }
function rows(sh) {
  var n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues();
}
function dstr(v) { // any cell value -> 'yyyy-MM-dd' or ''
  if (v instanceof Date) return Utilities.formatDate(v, tz(), 'yyyy-MM-dd');
  v = String(v == null ? '' : v).trim();
  var m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/); // dd/mm/yyyy as typed in India
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
function num(v) {
  if (typeof v === 'number') return v;
  var n = parseFloat(String(v == null ? '' : v).replace(/[,\s₹]/g, '').replace('−', '-'));
  return isFinite(n) ? n : NaN;
}
function stamp(ms) { return Utilities.formatDate(new Date(ms || Date.now()), tz(), "yyyy-MM-dd'T'HH:mm:ssXXX"); }
function txt(v) { return v == null ? '' : String(v); }
function deleteRowsWhere(sh, test) {
  var r = rows(sh);
  for (var i = r.length - 1; i >= 0; i--) if (test(r[i])) sh.deleteRow(i + 2);
}

/* ---------- config ---------- */
function readConfig(ss) {
  var sh = ss.getSheetByName('Config'), r = rows(sh), parts = [];
  r.forEach(function (row) { var m = String(row[0]).match(/^config part (\d+)$/); if (m) parts[+m[1] - 1] = String(row[1]); });
  if (!parts.length) return null;
  try { return JSON.parse(parts.join('')); } catch (e) { return null; }
}
function writeConfig(ss, cfg) {
  var sh = ss.getSheetByName('Config');
  deleteRowsWhere(sh, function (row) { return /^config part \d+$/.test(String(row[0])); });
  var s = JSON.stringify(cfg), data = [];
  for (var i = 0, p = 1; i < s.length; i += CHUNK, p++) {
    data.push(['config part ' + p, s.slice(i, i + CHUNK), p === 1 ? 'Categories, budgets, accounts and cards. Change these in the app, not here.' : '']);
  }
  if (data.length) sh.getRange(sh.getLastRow() + 1, 1, data.length, 3).setNumberFormat('@').setValues(data);
  refreshNames(ss, cfg);
  newCfgRev(PropertiesService.getScriptProperties()); // P3.5: every change to the settings gets a new version
}
/* ---------- settings: just the change (P3.5) ----------
   The settings have their own version, CFG_REV (Script Properties), new on every write. The app sends what it changed
   as cfgpatch {base, patch}: list items by their id (categories, accounts, cards, cardsRemoved: set, del, order), checkOk
   as a set (add, rm), and any other field whole (set, unset). A patch applies to the settings as they are now, so two
   phones that change different things both keep their change; if it was made on an older copy (base is not the version
   this request started from), the app is told (cfgMerged). A whole config op still works (older apps send no base), but
   one made on an older copy (base given and stale) is refused (cfgRefused): the app applies its own change again to the
   fresh copy and sends it as a patch. A patch sent twice changes nothing the second time. */
var CFG_LISTS = ['categories', 'accounts', 'cards', 'cardsRemoved'], CFG_SETS = ['checkOk'];
function cfgRevOf(props) { var r = props.getProperty('CFG_REV'); return r || newCfgRev(props); }
function newCfgRev(props) { var r = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); props.setProperty('CFG_REV', r); return r; }
function cfgCopy(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
// Items of a list in the order given; an item the order doesn't know (added on another phone) stays after the one before it.
function cfgOrder(list, order) {
  var pos = {}, head = [], groups = [];
  order.forEach(function (id, i) { if (pos[id] === undefined) pos[id] = i; });
  list.forEach(function (x) { if (pos[x.id] !== undefined) groups.push([x]); else if (groups.length) groups[groups.length - 1].push(x); else head.push(x); });
  groups.sort(function (a, b) { return pos[a[0].id] - pos[b[0].id]; });
  return head.concat.apply(head, groups);
}
function cfgApply(cur, p) {
  var out = cfgCopy(cur || {}) || {}, plain = function (k) { return CFG_LISTS.indexOf(k) < 0 && CFG_SETS.indexOf(k) < 0; };
  p = p || {};
  Object.keys(p.set || {}).forEach(function (k) { if (plain(k)) out[k] = cfgCopy(p.set[k]); });
  (p.unset || []).forEach(function (k) { if (plain(k)) delete out[k]; });
  CFG_LISTS.forEach(function (k) {
    var d = p.lists && p.lists[k]; if (!d) return;
    var del = {}; (d.del || []).forEach(function (id) { del[id] = 1; });
    var list = (Array.isArray(out[k]) ? out[k] : []).filter(function (x) { return x && !del[x.id]; });
    (d.set || []).forEach(function (it) {
      if (!it || it.id === undefined || it.id === null || it.id === '') return;
      for (var i = 0; i < list.length; i++) if (list[i].id === it.id) { list[i] = cfgCopy(it); return; }
      list.push(cfgCopy(it));
    });
    out[k] = Array.isArray(d.order) ? cfgOrder(list, d.order) : list;
  });
  CFG_SETS.forEach(function (k) {
    var d = p.sets && p.sets[k]; if (!d) return;
    var rm = {}; (d.rm || []).forEach(function (v) { rm[v] = 1; });
    var list = (Array.isArray(out[k]) ? out[k] : []).filter(function (v) { return !rm[v]; });
    (d.add || []).forEach(function (v) { if (list.indexOf(v) < 0) list.push(v); });
    out[k] = list;
  });
  return out;
}
function cfgOp(ss, op, at) {
  var stale = !!op.base && op.base !== at.start, cur = readConfig(ss);
  if (op.t === 'config') {
    if (!op.config || !Array.isArray(op.config.categories)) return;
    if (cur && JSON.stringify(cur) === JSON.stringify(op.config)) return; // already so (sent twice)
    if (stale) { at.refused = true; return; } // made on an older copy: it would undo another phone's change
    writeConfig(ss, op.config); return;
  }
  if (!op.patch || typeof op.patch !== 'object') return;
  var next = cfgApply(cur, op.patch);
  if (!Array.isArray(next.categories)) return;
  if (cur && JSON.stringify(cur) === JSON.stringify(next)) return; // nothing changes (the same patch again)
  writeConfig(ss, next);
  if (stale) at.merged = true;
}
function maps(cfg) {
  var m = {cat: {}, catByName: {}, acct: {}, card: {}};
  if (!cfg) return m;
  (cfg.categories || []).forEach(function (c) { m.cat[c.id] = c; m.catByName[String(c.name).toLowerCase()] = c; });
  (cfg.accounts || []).forEach(function (a) { m.acct[a.id] = a; });
  (cfg.cards || []).forEach(function (c) { m.card[c.id] = c; });
  return m;
}
function cycleOf(date, cfg) {
  var S = Math.min(28, Math.max(1, +(cfg && cfg.cycleStartDay) || 25));
  var p = date.split('-').map(Number), y = p[0], mo = p[1];
  if (S > 1 && p[2] >= S) { mo++; if (mo > 12) { mo = 1; y++; } }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return MON[mo - 1] + '-' + String(y).slice(2);
}
// Keep the human-readable columns in step when names change in Setup.
function refreshNames(ss, cfg) {
  var M = maps(cfg);
  var sh = ss.getSheetByName('Entries'), r = rows(sh);
  if (r.length) {
    var block = r.map(function (row) {
      var c = M.cat[row[E.cat]], d = dstr(row[E.date]);
      return [d ? cycleOf(d, cfg) : row[E.cycle], c ? c.type : row[E.type], c ? c.name : row[E.catName], row[E.amount],
              M.acct[row[E.acct]] ? M.acct[row[E.acct]].name : (row[E.acct] ? row[E.acctName] : ''),
              M.card[row[E.card]] ? M.card[row[E.card]].name : (row[E.card] ? row[E.cardName] : '')];
    });
    sh.getRange(2, E.cycle + 1, block.length, 6).setValues(block);
  }
  var bs = ss.getSheetByName('Balances'), br = rows(bs);
  if (br.length) bs.getRange(2, 3, br.length, 1).setValues(br.map(function (row) { return [M.acct[row[1]] ? M.acct[row[1]].name : row[2]]; }));
  var fs = ss.getSheetByName('CardFix'), fr = rows(fs);
  if (fr.length) fs.getRange(2, 2, fr.length, 1).setValues(fr.map(function (row) { return [M.card[row[0]] ? M.card[row[0]].name : row[1]]; }));
  var cb = ss.getSheetByName('CardBaselines'), cr = cb ? rows(cb) : [];
  if (cr.length) cb.getRange(2, 3, cr.length, 1).setValues(cr.map(function (row) { return [M.card[row[1]] ? M.card[row[1]].name : row[2]]; }));
}

/* ---------- entries ---------- */
function txnRow(t, cfg) {
  var M = maps(cfg), c = M.cat[t.cat] || {}, a = M.acct[t.acct], k = M.card[t.card];
  return [txt(t.id), txt(t.date), cycleOf(t.date, cfg), txt(c.type || 'Expense'), txt(c.name || ''), +t.amount || 0,
          a ? a.name : '', k ? k.name : '', txt(t.note), txt(t.member), txt(t.tag), t.refund ? 'Yes' : '',
          txt(t.cat), txt(t.acct), txt(t.card), stamp(t.at), stamp()];
}
function putTxn(ss, t, cfg) {
  if (!t || !t.id || !dstr(t.date) || !isFinite(+t.amount)) return;
  var sh = ss.getSheetByName('Entries'), ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
  var row = txnRow(t, cfg);
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(t.id)) {
      var old = sh.getRange(i + 2, E.at + 1).getValue();
      if (old) row[E.at] = old; // keep the original "Created at"
      sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
      return;
    }
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  sh.getRange(sh.getLastRow(), E.amount + 1).setNumberFormat('#,##0.00');
}
function readTxns(ss, cfg) {
  var sh = ss.getSheetByName('Entries'), r = rows(sh), M = maps(cfg), list = [], fixes = [];
  r.forEach(function (row, i) {
    var date = dstr(row[E.date]), amount = num(row[E.amount]);
    if (!date || !isFinite(amount) || amount === 0) return;
    var id = txt(row[E.id]).trim(), cat = txt(row[E.cat]).trim();
    // Rows typed straight into the sheet: give them an ID and match the category by name.
    if (!cat && row[E.catName]) { var byName = M.catByName[String(row[E.catName]).trim().toLowerCase()]; if (byName) { cat = byName.id; fixes.push([i + 2, E.cat + 1, cat]); } }
    if (!id) { id = 's' + Date.now().toString(36) + i; fixes.push([i + 2, E.id + 1, id]); }
    var at = Date.parse(txt(row[E.at])) || 0;
    list.push({id: id, date: date, amount: Math.abs(amount), cat: cat, acct: txt(row[E.acct]), note: txt(row[E.note]),
               member: txt(row[E.member]), tag: txt(row[E.tag]), at: at, refund: /^(yes|y|true|1)$/i.test(txt(row[E.refund])) || amount < 0,
               card: txt(row[E.card])});
  });
  fixes.forEach(function (f) { sh.getRange(f[0], f[1]).setNumberFormat('@').setValue(f[2]); });
  return list;
}

/* ---------- balances and card figures ---------- */
function putBalance(ss, date, values, cfg) {
  var sh = ss.getSheetByName('Balances'), M = maps(cfg);
  deleteRowsWhere(sh, function (row) { return dstr(row[0]) === date; });
  var data = Object.keys(values || {}).filter(function (id) { return isFinite(+values[id]); })
    .map(function (id) { return [date, id, M.acct[id] ? M.acct[id].name : '', +values[id]]; });
  if (data.length) {
    var start = sh.getLastRow() + 1;
    sh.getRange(start, 1, data.length, 3).setNumberFormat('@');
    sh.getRange(start, 4, data.length, 1).setNumberFormat('#,##0.00');
    sh.getRange(start, 1, data.length, 4).setValues(data);
  }
}
/* P3.3: balset {date, values, del} changes only the accounts it names on that date: each value updates that account's row
   (or adds one), each id in del loses its row, and every other account recorded that day stays. So two phones recording
   different accounts on the same day no longer wipe each other. The old bal op (the whole date) stays for older apps. */
function setBalances(ss, date, values, del, cfg) {
  var sh = ss.getSheetByName('Balances'), M = maps(cfg), r = rows(sh), want = {}, drop = {}, seen = {}, kill = [];
  Object.keys(values || {}).forEach(function (id) { var v = values[id]; if (v !== null && v !== '' && typeof v !== 'boolean' && isFinite(+v)) want[String(id)] = +v; });
  (Array.isArray(del) ? del : []).forEach(function (id) { if (!(String(id) in want)) drop[String(id)] = 1; });
  for (var i = 0; i < r.length; i++) {
    if (dstr(r[i][0]) !== date) continue;
    var id = String(r[i][1]);
    if (drop[id] || (want.hasOwnProperty(id) && seen[id])) { kill.push(i + 2); continue; } // removed, or a second row for one account
    if (want.hasOwnProperty(id)) { seen[id] = 1; sh.getRange(i + 2, 3, 1, 2).setValues([[M.acct[id] ? M.acct[id].name : txt(r[i][2]), want[id]]]); }
  }
  for (var k = kill.length - 1; k >= 0; k--) sh.deleteRow(kill[k]);
  var data = Object.keys(want).filter(function (id) { return !seen[id]; }).map(function (id) { return [date, id, M.acct[id] ? M.acct[id].name : '', want[id]]; });
  if (data.length) {
    var start = sh.getLastRow() + 1;
    sh.getRange(start, 1, data.length, 3).setNumberFormat('@');
    sh.getRange(start, 4, data.length, 1).setNumberFormat('#,##0.00');
    sh.getRange(start, 1, data.length, 4).setValues(data);
  }
}
function readBalances(ss) {
  var b = {};
  rows(ss.getSheetByName('Balances')).forEach(function (row) {
    var d = dstr(row[0]), v = num(row[3]); if (!d || !row[1] || !isFinite(v)) return;
    (b[d] = b[d] || {date: d, values: {}}).values[String(row[1])] = v;
  });
  return b;
}
function putFix(ss, card, sd, v, cfg) {
  var sh = ss.getSheetByName('CardFix'), M = maps(cfg);
  deleteRowsWhere(sh, function (row) { return String(row[0]) === String(card) && dstr(row[2]) === sd; });
  if (v === null || v === undefined || !isFinite(+v)) return;
  var start = sh.getLastRow() + 1;
  sh.getRange(start, 1, 1, 3).setNumberFormat('@');
  sh.getRange(start, 1, 1, 4).setValues([[card, M.card[card] ? M.card[card].name : '', sd, +v]]);
}
function readFixes(ss) {
  var f = {};
  rows(ss.getSheetByName('CardFix')).forEach(function (row) {
    var sd = dstr(row[2]), v = num(row[3]); if (!row[0] || !sd || !isFinite(v)) return;
    (f[row[0]] = f[row[0]] || {card: String(row[0]), fix: {}}).fix[sd] = v;
  });
  return f;
}

/* ---------- card baselines (Phase 2) ----------
   cbase {base: {id, card, date, owed, billed, at, note}} adds one row (the same id twice is harmless). cbasedel {id} marks
   that row removed. Rows are never edited otherwise, so an old copy of the settings on another phone can never undo a
   baseline. The app works out each card from the newest row that is not removed. */
var CB = {id: 0, card: 1, cardName: 2, date: 3, owed: 4, billed: 5, at: 6, by: 7, note: 8, removed: 9};
function baseRow(b, cfg, user) {
  var M = maps(cfg), billed = b.billed === '' || b.billed === null || b.billed === undefined ? '' : num(b.billed);
  return [txt(b.id).slice(0, 60), txt(b.card).slice(0, 80), M.card[b.card] ? M.card[b.card].name : txt(b.cardName).slice(0, 80), dstr(b.date), num(b.owed),
          billed === '' || !isFinite(billed) ? '' : billed, stamp(+b.at || Date.now()), txt((user && (user.email || user.name)) || b.by || '').slice(0, 120),
          txt(b.note).slice(0, 300), b.removed ? 'Yes' : ''];
}
function baseOp(ss, op, user) {
  var sh = ss.getSheetByName('CardBaselines'), r = rows(sh);
  if (op.t === 'cbasedel') {
    for (var i = 0; i < r.length; i++) if (String(r[i][CB.id]) === String(op.id) && !isYes(r[i][CB.removed])) sh.getRange(i + 2, CB.removed + 1).setValue('Yes');
    return;
  }
  var b = op.base || {};
  if (!b.id || !b.card || !dstr(b.date) || !isFinite(num(b.owed))) return;
  for (var j = 0; j < r.length; j++) if (String(r[j][CB.id]) === String(b.id)) return; // already saved
  var row = baseRow(b, readConfig(ss), user), at = sh.getLastRow() + 1;
  sh.getRange(at, 1, 1, row.length).setNumberFormat('@');
  sh.getRange(at, CB.owed + 1, 1, 2).setNumberFormat('#,##0.00');
  sh.getRange(at, 1, 1, row.length).setValues([row]);
}
function readBases(ss) {
  var sh = ss.getSheetByName('CardBaselines'); if (!sh) return [];
  var out = [];
  rows(sh).forEach(function (row) {
    var date = dstr(row[CB.date]), owed = num(row[CB.owed]), billed = row[CB.billed] === '' ? '' : num(row[CB.billed]);
    if (!row[CB.id] || !row[CB.card] || !date || !isFinite(owed)) return;
    out.push({id: txt(row[CB.id]), card: txt(row[CB.card]), date: date, owed: owed, billed: billed === '' || !isFinite(billed) ? '' : billed,
              at: Date.parse(txt(row[CB.at])) || 0, by: txt(row[CB.by]), note: txt(row[CB.note]), removed: isYes(row[CB.removed])});
  });
  return out;
}

/* ---------- ops ---------- */
function applyOp(ss, op) {
  if (!op || !op.t) return;
  var cfg = readConfig(ss);
  switch (op.t) {
    case 'config': if (op.config && Array.isArray(op.config.categories)) writeConfig(ss, op.config); break; // doPost sends these to cfgOp (P3.5)
    case 'txn': putTxn(ss, op.txn, cfg); break;
    case 'deltxn': deleteRowsWhere(ss.getSheetByName('Entries'), function (row) { return String(row[0]) === String(op.id); }); break;
    case 'bal': if (dstr(op.date)) putBalance(ss, dstr(op.date), op.values, cfg); break;
    case 'balset': if (dstr(op.date)) setBalances(ss, dstr(op.date), op.values, op.del, cfg); break;
    case 'delbal': deleteRowsWhere(ss.getSheetByName('Balances'), function (row) { return dstr(row[0]) === op.date; }); break;
    case 'fix': putFix(ss, op.card, op.sd, op.v, cfg); break;
  }
}
/* Restore a backup (the app's "Restore a backup"). Nothing is changed until the backup is fully written:
   1. A copy of this spreadsheet goes to the backup folder first (makeBackupSet); if it cannot be made, nothing is restored.
   2. The backup's rows go into hidden staging tabs ("Entries (restoring)" and so on) and their row counts are checked.
   3. The names are swapped: each old tab becomes "… (before restore)", each staging tab takes the real name. A failure
      here puts back every name already swapped.
   4. Only then are the old tabs deleted.
   A failure before step 4 leaves the data as it was. Other Config rows (sign-in settings and the like) are kept; the
   reminders row is replaced only when the backup carries reminders, and the CardBaselines tab only when it carries bases. Returns {ok, backup, data} or {ok: false, error}. */
var RESTORE_TABS = ['Entries', 'Balances', 'CardFix', 'Config'], RESTORE_NEW = ' (restoring)', RESTORE_OLD = ' (before restore)';
function replaceAll(ss, op) {
  if (!op.config || !Array.isArray(op.config.categories)) return {ok: false, error: 'The backup has no categories, so nothing was restored.'};
  var set;
  try { set = makeBackupSet('restore'); }
  catch (e) { return {ok: false, error: 'A copy of the sheet could not be saved first (' + (e && e.message || e) + '), so nothing was restored.'}; }
  var cfg = op.config, M = maps(cfg), want = {}, head = {};
  // Card baselines are replaced only when the backup carries its own (an older backup keeps the sheet's).
  var tabs = RESTORE_TABS.concat(Array.isArray(op.bases) ? ['CardBaselines'] : []);
  if (Array.isArray(op.bases)) want.CardBaselines = op.bases.filter(function (b) { return b && b.id && b.card && dstr(b.date) && isFinite(num(b.owed)); })
    .map(function (b) { return baseRow(b, cfg, null); });
  want.Entries = (op.txns || []).filter(function (t) { return t && t.id && dstr(t.date) && isFinite(+t.amount); }).map(function (t) { return txnRow(t, cfg); });
  want.Balances = [];
  Object.keys(op.balances || {}).forEach(function (d) {
    var dd = dstr(d), v = (op.balances[d] && op.balances[d].values) || {}; if (!dd) return;
    Object.keys(v).forEach(function (id) { if (isFinite(+v[id]) && v[id] !== null && v[id] !== '') want.Balances.push([dd, id, M.acct[id] ? M.acct[id].name : '', +v[id]]); });
  });
  want.CardFix = [];
  Object.keys(op.cardfix || {}).forEach(function (c) {
    var fx = (op.cardfix[c] && op.cardfix[c].fix) || {};
    Object.keys(fx).forEach(function (sd) { var v = fx[sd]; if (dstr(sd) && v !== null && v !== undefined && v !== '' && isFinite(+v)) want.CardFix.push([c, M.card[c] ? M.card[c].name : '', dstr(sd), +v]); });
  });
  var old = {}, width = {}, pad = function (r, w) { r = r.slice(0, w); while (r.length < w) r.push(''); return r; };
  tabs.forEach(function (n) { // each tab keeps its own header row, extra columns too
    old[n] = ss.getSheetByName(n);
    width[n] = Math.max(TABS[n].length, old[n].getLastColumn());
    var h = old[n].getRange(1, 1, 1, width[n]).getValues()[0];
    head[n] = h.some(function (v) { return String(v) !== ''; }) ? h : pad(TABS[n], width[n]);
  });
  var keepRem = !(op.rem && typeof op.rem === 'object');
  want.Config = rows(old.Config).filter(function (r) { var k = String(r[0]); return !/^config part \d+$/.test(k) && (keepRem || k !== 'reminders'); });
  var s = JSON.stringify(cfg);
  for (var i = 0, p = 1; i < s.length; i += CHUNK, p++) want.Config.push(['config part ' + p, s.slice(i, i + CHUNK), p === 1 ? 'Categories, budgets, accounts and cards. Change these in the app, not here.' : '']);
  if (!keepRem) { var rem = remClean(op.rem); remPrune(rem); want.Config.push(['reminders', JSON.stringify(rem), 'Reminders and what you did with them. Set them in the app.']); }
  // 2. Staging tabs, hidden, next to the real ones.
  var staged = {};
  try {
    tabs.forEach(function (n) {
      [n + RESTORE_NEW, n + RESTORE_OLD].forEach(function (x) { var left = ss.getSheetByName(x); if (left) ss.deleteSheet(left); }); // left from an earlier attempt
      var sh = staged[n] = ss.insertSheet(n + RESTORE_NEW, old[n].getIndex());
      sh.hideSheet();
      sh.getRange('A:Z').setNumberFormat('@');
      sh.getRange(1, 1, 1, width[n]).setValues([head[n]]).setFontWeight('bold');
      sh.setFrozenRows(1);
      var data = want[n].map(function (r) { return pad(r, width[n]); });
      if (data.length) {
        if (n === 'Entries') sh.getRange(2, E.amount + 1, data.length, 1).setNumberFormat('#,##0.00');
        if (n === 'Balances') sh.getRange(2, 4, data.length, 1).setNumberFormat('#,##0.00');
        sh.getRange(2, 1, data.length, width[n]).setValues(data);
      }
      var got = Math.max(0, sh.getLastRow() - 1);
      if (got !== data.length) throw new Error(n + ': ' + got + ' rows written, ' + data.length + ' expected');
    });
  } catch (e) {
    Object.keys(staged).forEach(function (n) { try { ss.deleteSheet(staged[n]); } catch (x) {} });
    return {ok: false, error: 'The backup could not be written (' + (e && e.message || e) + '). Nothing was changed.', backup: set.name, data: set.data};
  }
  // 3. Swap the names; on any failure, put back the ones already swapped.
  var swapped = [];
  try {
    tabs.forEach(function (n) {
      old[n].setName(n + RESTORE_OLD); swapped.push(n);
      staged[n].setName(n); staged[n].showSheet();
    });
  } catch (e) {
    swapped.reverse().forEach(function (n) {
      try { if (staged[n].getName() === n) staged[n].setName(n + RESTORE_NEW); } catch (x) {}
      try { old[n].setName(n); } catch (x) {}
    });
    tabs.forEach(function (n) { try { if (ss.getSheetByName(n) === old[n]) ss.deleteSheet(staged[n]); } catch (x) {} });
    return {ok: false, error: 'The restored tabs could not be put in place (' + (e && e.message || e) + '). Nothing was changed.', backup: set.name, data: set.data};
  }
  // 4. The old tabs go.
  tabs.forEach(function (n) { try { ss.deleteSheet(old[n]); } catch (e) { Logger.log('restore: the old ' + n + ' tab could not be deleted; it is still there as "' + n + RESTORE_OLD + '".'); } });
  return {ok: true, backup: set.name, data: set.data};
}
function readAll(ss) {
  var cfg = readConfig(ss);
  return {config: cfg, txns: readTxns(ss, cfg), balances: readBalances(ss), cardfix: readFixes(ss), bases: readBases(ss)};
}

/* Run this once from the editor to check everything is wired up. */
function selfTest() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTabs(ss);
  var d = readAll(ss);
  Logger.log('Google client ID set: ' + !!configValue(ss, 'google client id') + ', users: ' + listUsers(ss).length);
  Logger.log('Config found: ' + !!d.config + ', entries: ' + d.txns.length + ', balance dates: ' + Object.keys(d.balances).length);
}

/* ---------- reminders (Nov 2026) ----------
   The app keeps every reminder in one Config row ("reminders"): JSON {items, auto, st, ran, sent}.
   - items: reminders you set (on an entry: "Remind me", or on a Vault row). auto: card bills still unpaid, worked out by the
     app from the same card maths every screen uses. st: what you did with each one (done, dismissed, snoozed until),
     keyed by "<id>@<due date>", so a new bill or a new date starts fresh.
   - remindTick() runs at 9 am, 3 pm and 9 pm (run setupReminders() once to create those). If anything is due within 72
     hours (or overdue), it wakes the phone with a Web Push message. The message is empty: the phone's service worker
     shows the details from its own copy, so nothing about your money travels through the push service.
   - Web Push needs the message signed (VAPID, ES256 on the P-256 curve). Apps Script has no tool for that, so it is done
     below in plain JavaScript. The private key never leaves Script Properties. */
var REM_OPS = {remput: 1, remst: 1, pushsub: 1, pushdel: 1, pushtest: 1, remitem: 1, remitemdel: 1};
var REM_MAX_ITEMS = 400;
/* P3.2: a reminder change that fails is no longer hidden. Each problem goes back in the reply's remErrors as
   {t, u, error, retry}: u is the change's own id from the app; retry is true when sending it again may work (the sheet
   was busy, say) and false when the script refused it for a reason that won't change. */
var REM_CELL_MAX = 49000; // a sheet cell holds 50,000 characters
function remRefuse(msg) { var e = new Error(msg); e.refused = true; throw e; }
function remErr(op, x) {
  var msg = String(x && x.message || x);
  Logger.log('reminders: ' + op.t + ': ' + msg);
  return {t: String(op.t || ''), u: String(op.u || '').slice(0, 60), error: msg.slice(0, 300), retry: !(x && x.refused)};
}
var REM_WINDOW_H = 72, REM_KEEP_DAYS = 45, REM_HOURS = [9, 15, 21];

function readRem(ss) {
  var r = rows(ss.getSheetByName('Config'));
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === 'reminders') { try { return remClean(JSON.parse(String(r[i][1] || '{}'))); } catch (e) { break; } }
  return remClean({});
}
function remClean(o) {
  o = o || {};
  return {items: Array.isArray(o.items) ? o.items : [], auto: Array.isArray(o.auto) ? o.auto : [],
    st: o.st && typeof o.st === 'object' && !Array.isArray(o.st) ? o.st : {}, ran: +o.ran || 0, sent: +o.sent || 0, due: +o.due || 0};
}
function writeRem(ss, rem) {
  remPrune(rem);
  var sh = ss.getSheetByName('Config'), r = rows(sh), s = JSON.stringify(rem);
  if (s.length > REM_CELL_MAX) remRefuse('The reminders list is too long for one cell of the sheet (' + s.length + ' characters). Delete some old reminders and try again.');
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === 'reminders') { sh.getRange(i + 2, 2).setNumberFormat('@').setValue(s); return; }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setNumberFormat('@').setValues([['reminders', s, 'Reminders and what you did with them. Set them in the app.']]);
}
// Old states go: anything due more than 90 days ago, so the cell stays small.
function remPrune(rem) {
  var cut = Utilities.formatDate(new Date(Date.now() - 90 * 864e5), tz(), 'yyyy-MM-dd');
  Object.keys(rem.st).forEach(function (k) { var d = k.split('@').pop(); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < cut) delete rem.st[k]; });
}
function remStr(v, n) { return String(v == null ? '' : v).slice(0, n); }
function remItem(x) {
  x = x || {};
  var o = {id: remStr(x.id, 120), kind: remStr(x.kind, 12), title: remStr(x.title, 140), due: dstr(x.due)};
  if (isFinite(+x.amount) && x.amount !== null && x.amount !== '') o.amount = +x.amount;
  ['tag', 'card', 'vt', 'note', 'src'].forEach(function (k) { if (x[k]) o[k] = remStr(x[k], 140); });
  if (+x.every > 0) o.every = Math.min(3650, Math.round(+x.every));
  if (x.pay && typeof x.pay === 'object') { var p = {}; Object.keys(x.pay).slice(0, 12).forEach(function (k) { var v = x.pay[k]; p[remStr(k, 20)] = typeof v === 'number' || typeof v === 'boolean' ? v : remStr(v, 200); }); o.pay = p; }
  return o;
}
function remOp(ss, props, op, user) {
  if (op.t === 'remput') {
    var rem = readRem(ss);
    if (Array.isArray(op.items)) rem.items = op.items.slice(0, REM_MAX_ITEMS).map(remItem).filter(function (x) { return x.id && x.due; });
    if (Array.isArray(op.auto)) rem.auto = op.auto.slice(0, 100).map(remItem).filter(function (x) { return x.id && x.due; });
    writeRem(ss, rem);
  } else if (op.t === 'remitem') {
    // P3.4: one reminder, added or replaced by its id, so reminders set on two phones are both kept (remput replaces
    // the whole list and stays for older apps). Sending the same one twice is harmless.
    var it = remItem(op.item); if (!it.id || !it.due) remRefuse('This reminder has no name or no due date.');
    var ri = readRem(ss), at = -1;
    for (var k = 0; k < ri.items.length; k++) if (ri.items[k] && ri.items[k].id === it.id) { at = k; break; }
    if (at >= 0) ri.items[at] = it;
    else { if (ri.items.length >= REM_MAX_ITEMS) remRefuse('There are already ' + REM_MAX_ITEMS + ' reminders. Delete some old ones and try again.'); ri.items.push(it); }
    writeRem(ss, ri);
  } else if (op.t === 'remitemdel') {
    var rid = remStr(op.id, 120); if (!rid) remRefuse('This reminder change names no reminder.');
    var rd = readRem(ss), was = rd.items.length;
    rd.items = rd.items.filter(function (x) { return !(x && x.id === rid); });
    if (rd.items.length !== was) writeRem(ss, rd); // already gone: nothing to do
  } else if (op.t === 'remst') {
    var key = remStr(op.key, 200); if (!key) remRefuse('This reminder change names no reminder.');
    var rm = readRem(ss);
    if (!op.v) delete rm.st[key];
    else { var v = {}; ['done', 'dis', 'snooze'].forEach(function (k) { if (+op.v[k] > 0) v[k] = +op.v[k]; }); if (op.v.paid) v.paid = remStr(op.v.paid, 60); rm.st[key] = v; }
    writeRem(ss, rm);
  } else if (op.t === 'pushsub') {
    var sub = op.sub || {}; if (!/^https:\/\/[^\s/]+\//.test(String(sub.endpoint || ''))) remRefuse("This phone's alert address is not one the script can use.");
    var list = pushSubs(props).filter(function (x) { return x.endpoint !== sub.endpoint; });
    list.unshift({endpoint: String(sub.endpoint), who: String((user && user.email) || ''), at: Date.now()});
    props.setProperty('PUSH_SUBS', JSON.stringify(list.slice(0, 8)));
  } else if (op.t === 'pushdel') {
    props.setProperty('PUSH_SUBS', JSON.stringify(pushSubs(props).filter(function (x) { return x.endpoint !== op.endpoint; })));
  } else if (op.t === 'pushtest') {
    var n = pushSubs(props).length; if (!n) remRefuse('No phone has alerts turned on yet, so the test went nowhere.');
    var res = pushAll(props); if (!res.sent) remRefuse('The test alert could not reach any phone (' + res.failed + ' tried).');
  }
}
function pushSubs(props) { try { var l = JSON.parse(props.getProperty('PUSH_SUBS') || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
// The end of the due day, in the sheet's time zone: a bill due on the 5th can be paid until midnight.
function remDueMs(due) { return Utilities.parseDate(due + ' 23:59:59', tz(), 'yyyy-MM-dd HH:mm:ss').getTime(); }
function remDue(rem, now) {
  return rem.items.concat(rem.auto).filter(function (r) {
    if (!r || !r.id || !/^\d{4}-\d{2}-\d{2}$/.test(r.due || '')) return false;
    var left = remDueMs(r.due) - now, st = rem.st[r.id + '@' + r.due] || {};
    if (left > REM_WINDOW_H * 36e5 || left < -REM_KEEP_DAYS * 864e5) return false;
    return !st.done && !st.dis && !(+st.snooze > now);
  });
}
// Runs on its own at 9 am, 3 pm and 9 pm.
function remindTick() {
  if (!boundHere()) return; // Step 0: not set up for this spreadsheet
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('KILLED')) return;
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), rem = readRem(ss), due = remDue(rem, Date.now());
    var res = due.length ? pushAll(props) : {sent: 0, failed: 0};
    rem.ran = Date.now(); rem.sent = res.sent; rem.due = due.length;
    writeRem(ss, rem);
    Logger.log(due.length + ' due; ' + res.sent + ' phone(s) told, ' + res.failed + ' failed.');
  } finally { lock.releaseLock(); }
}
// Run this ONCE from the editor (choose setupReminders, then Run, and allow access). It creates the three daily checks.
function setupReminders() {
  if (!boundHere()) return notBoundLog('setupReminders');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'remindTick') ScriptApp.deleteTrigger(t); });
  REM_HOURS.forEach(function (h) { ScriptApp.newTrigger('remindTick').timeBased().atHour(h).everyDays(1).inTimezone(tz()).create(); });
  var props = PropertiesService.getScriptProperties(); vapidKeys(props);
  Logger.log('Reminder checks set for ' + REM_HOURS.join(':00, ') + ':00 (' + tz() + '). Phones signed up for alerts: ' + pushSubs(props).length);
}
// Run from the editor to send a test alert to every phone that turned alerts on.
function testReminder() { if (!boundHere()) return notBoundLog('testReminder'); var r = pushAll(PropertiesService.getScriptProperties()); Logger.log('Sent to ' + r.sent + ', failed ' + r.failed); }

/* Web Push without a payload: POST to each phone's push address with a signed VAPID token. */
function pushAll(props) {
  var list = pushSubs(props), keep = [], sent = 0, failed = 0, keys = vapidKeys(props);
  list.forEach(function (sub) {
    var code = 0;
    try {
      var aud = String(sub.endpoint).match(/^https:\/\/[^\/]+/)[0];
      var jwt = vapidJwt(keys, aud);
      var r = UrlFetchApp.fetch(sub.endpoint, {method: 'post', payload: '', muteHttpExceptions: true,
        headers: {Authorization: 'vapid t=' + jwt + ', k=' + keys.pub, TTL: '43200', Urgency: 'high'}});
      code = r.getResponseCode();
    } catch (e) { code = -1; }
    if (code >= 200 && code < 300) { sent++; keep.push(sub); }
    else { failed++; if (code !== 404 && code !== 410) keep.push(sub); } // 404/410: that phone unsubscribed; forget it
  });
  if (keep.length !== list.length) props.setProperty('PUSH_SUBS', JSON.stringify(keep));
  return {sent: sent, failed: failed};
}
function vapidKeys(props) {
  var raw = props.getProperty('VAPID');
  if (raw) { try { var k = JSON.parse(raw); if (k.d && k.pub) return k; } catch (e) {} }
  var seed = [Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Date.now(), Math.random()].join('|');
  var d = ecMod(bytesToBig(ecSha256(utf8Bytes(seed))), EC.n - BigInt(1)) + BigInt(1);
  var Q = ecMul(d, EC.G);
  var keys = {d: d.toString(16), pub: b64url([4].concat(bigToBytes(Q[0]), bigToBytes(Q[1])))};
  props.setProperty('VAPID', JSON.stringify(keys));
  return keys;
}
function vapidJwt(keys, aud) {
  var enc = function (o) { return b64url(utf8Bytes(JSON.stringify(o))); };
  var head = enc({typ: 'JWT', alg: 'ES256'}) + '.' + enc({aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: appUrl()});
  var sig = ecSign(BigInt('0x' + keys.d), utf8Bytes(head));
  return head + '.' + b64url(bigToBytes(sig[0]).concat(bigToBytes(sig[1])));
}

/* P-256 (secp256r1) in plain JavaScript with BigInt. Signing uses RFC 6979 (the random number k is worked out from the
   key and the message), so a weak random source can never leak the key. */
var EC = (function () {
  var h = function (x) { return BigInt('0x' + x); };
  return {p: h('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), n: h('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    G: [h('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), h('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')]};
})();
function ecMod(a, m) { var r = a % m; return r < BigInt(0) ? r + m : r; }
function ecInv(a, m) { // extended Euclid
  var t = BigInt(0), nt = BigInt(1), r = m, nr = ecMod(a, m), q, x;
  while (nr !== BigInt(0)) { q = r / nr; x = t - q * nt; t = nt; nt = x; x = r - q * nr; r = nr; nr = x; }
  return ecMod(t, m);
}
function ecAdd(P, Q) { // affine; null is the point at infinity
  if (!P) return Q; if (!Q) return P;
  var p = EC.p, l;
  if (P[0] === Q[0]) {
    if (ecMod(P[1] + Q[1], p) === BigInt(0)) return null;
    l = ecMod(BigInt(3) * P[0] * P[0] - BigInt(3), p) * ecInv(BigInt(2) * P[1], p) % p; // a = -3
  } else l = ecMod(Q[1] - P[1], p) * ecInv(Q[0] - P[0], p) % p;
  var x = ecMod(l * l - P[0] - Q[0], p);
  return [x, ecMod(l * (P[0] - x) - P[1], p)];
}
function ecMul(k, P) { var R = null, A = P; while (k > BigInt(0)) { if (k & BigInt(1)) R = ecAdd(R, A); A = ecAdd(A, A); k >>= BigInt(1); } return R; }
function ecSign(d, msg) {
  var n = EC.n, hb = ecSha256(msg), e = ecMod(bytesToBig(hb), n), x = bigToBytes(d), h1 = bigToBytes(e);
  var V = [], K = [], i; for (i = 0; i < 32; i++) { V.push(1); K.push(0); }
  K = ecHmac(K, V.concat([0], x, h1)); V = ecHmac(K, V);
  K = ecHmac(K, V.concat([1], x, h1)); V = ecHmac(K, V);
  for (var guard = 0; guard < 100; guard++) {
    V = ecHmac(K, V); var k = bytesToBig(V);
    if (k > BigInt(0) && k < n) {
      var R = ecMul(k, EC.G), r = ecMod(R[0], n);
      if (r !== BigInt(0)) { var s = ecMod(ecInv(k, n) * (e + r * d), n); if (s !== BigInt(0)) return [r, s]; }
    }
    K = ecHmac(K, V.concat([0])); V = ecHmac(K, V);
  }
  throw new Error('sign failed');
}
function bytesToBig(b) { var h = '0x'; for (var i = 0; i < b.length; i++) h += ('0' + (b[i] & 255).toString(16)).slice(-2); return BigInt(h === '0x' ? '0' : h); }
function bigToBytes(v) { var h = v.toString(16); while (h.length < 64) h = '0' + h; var o = []; for (var i = 0; i < 64; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; }
function signedBytes(b) { return b.map(function (x) { x &= 255; return x > 127 ? x - 256 : x; }); }
function unsignedBytes(b) { var o = []; for (var i = 0; i < b.length; i++) o.push(b[i] & 255); return o; }
function utf8Bytes(s) { return unsignedBytes(Utilities.newBlob(s).getBytes()); }
function ecSha256(b) { return unsignedBytes(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signedBytes(b))); }
function ecHmac(key, data) { return unsignedBytes(Utilities.computeHmacSha256Signature(signedBytes(data), signedBytes(key))); }
function b64url(b) { return Utilities.base64EncodeWebSafe(signedBytes(b)).replace(/=+$/, ''); }

/* ---------- contacts (Nov 2026): the Contacts page (contacts/) keeps its people in their own spreadsheet ----------
   Same sign-in and the same kill switch as the budget: a contacts request arrives after both checks in doPost.
   {session, contacts: {cursor, changes, tagLib}} touches only the "Budget Tracker contacts" spreadsheet. No budget
   data is read or sent, and the budget's version (REV) does not change. Everyone who can open the app (Owners,
   Members and entry links) can read and edit contacts.
   Rows: one per person. A delete keeps the row with Deleted = TRUE, so a phone that was offline cannot bring the
   contact back. Rev is a counter: a phone asks for every row with a Rev above the last one it saw (its cursor).
   Two phones changing the same contact: the newer Updated time wins. Rows typed straight into the tab get an ID,
   Created, Updated and Rev the next time any phone does a full sync. */
// Step 0: the contacts spreadsheet is the CONTACTS_SHEET_ID script property: contactsId(), in the Step 0 section.
var CT_TAB = 'Contacts', CT_META = '_contacts_meta';
var CT_HEAD = ['ID', 'Name', 'Phones', 'Emails', 'Tags', 'Notes', 'Favourite', 'Created', 'Updated', 'Deleted', 'Rev'];
var CT = {}; CT_HEAD.forEach(function (h, i) { CT[h] = i; });

function ctBook() { var id = contactsId(); if (!id) throw new Error('contacts_off'); return SpreadsheetApp.openById(id); }
function ctSheets(book) {
  var sh = book.getSheetByName(CT_TAB);
  if (!sh) sh = book.insertSheet(CT_TAB);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, sh.getMaxRows(), CT_HEAD.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, CT_HEAD.length).setValues([CT_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  var meta = book.getSheetByName(CT_META);
  if (!meta) {
    meta = book.insertSheet(CT_META);
    meta.getRange('A1:B2').setValues([['lastRev', 0], ['tagLibrary', '']]);
    meta.hideSheet();
  }
  return {sh: sh, meta: meta};
}
function contactsSync(c, user) {
  if (!contactsId()) return {ok: false, error: 'contacts_off'}; // Step 0: no CONTACTS_SHEET_ID (or a test copy given the live one)
  var b = ctSheets(ctBook()), sh = b.sh, meta = b.meta;
  var cursor = Number(c.cursor) || 0;
  // At most 3000 changes per request. `took` in the reply says how many were read, so the page marks only those as
  // sent and sends the rest next (it sends 500 at a time). Nothing is cut without the page knowing.
  var changes = Array.isArray(c.changes) ? c.changes.slice(0, 3000) : [];
  var rev = Number(meta.getRange('B1').getValue()) || 0;
  // Tag library: the tags people created (even ones on no contact yet) and their order. The newest copy wins.
  var tagLib = {list: [], updatedAt: 0};
  try { tagLib = JSON.parse(String(meta.getRange('B2').getValue() || '')) || tagLib; } catch (x) {}
  var inLib = c.tagLib;
  if (inLib && Array.isArray(inLib.list) && (Number(inLib.updatedAt) || 0) > (Number(tagLib.updatedAt) || 0)) {
    tagLib = {list: inLib.list.map(function (t) { return ctStr(t, 60); }).filter(String).slice(0, 300), updatedAt: Number(inLib.updatedAt)};
    meta.getRange('B2').setValue(JSON.stringify(tagLib));
  }
  // Nothing to send and nothing new since this phone's cursor: a tiny reply.
  if (!changes.length && cursor > 0 && cursor >= rev) return {ok: true, contacts: {cursor: rev, changes: [], tagLib: tagLib, took: 0}, me: user};

  var width = CT_HEAD.length, last = sh.getLastRow();
  var values = last > 1 ? sh.getRange(2, 1, last - 1, width).getValues() : [];
  var byId = {}, touched = {}, appended = [], rejected = {}, now = new Date().toISOString();
  values.forEach(function (row, i) { if (row[CT.ID]) byId[String(row[CT.ID])] = i; });
  // Rows typed straight into the tab (no ID yet) join in on a full sync.
  if (cursor === 0) values.forEach(function (row, i) {
    if (row[CT.ID]) return;
    var has = false; for (var k = 1; k <= CT.Notes; k++) if (String(row[k]).trim() !== '') { has = true; break; }
    if (!has) return;
    row[CT.ID] = Utilities.getUuid(); if (!row[CT.Created]) row[CT.Created] = now; row[CT.Updated] = now;
    if (String(row[CT.Deleted]).toUpperCase() !== 'TRUE') row[CT.Deleted] = 'FALSE';
    row[CT.Rev] = ++rev; byId[String(row[CT.ID])] = i; touched[i] = true;
  });
  changes.forEach(function (ch) {
    if (!ch || !ch.id) return;
    var id = String(ch.id).slice(0, 80), at = byId[id];
    if (at !== undefined) {
      if (ctTime(values[at][CT.Updated]) > (Number(ch.updatedAt) || 0)) { rejected[at] = true; return; } // the sheet has a newer copy
      values[at] = ctRow(ch, ++rev); touched[at] = true;
    } else {
      var row = ctRow(ch, ++rev);
      values.push(row); byId[id] = values.length - 1; appended.push(row);
    }
  });
  var nTouched = Object.keys(touched).length;
  if (nTouched > 40) {
    // Many changes (an import, Merge all): one write for the whole block is far faster than one per row.
    var block = values.slice(0, values.length - appended.length);
    if (block.length) sh.getRange(2, 1, block.length, width).setValues(block.map(function (r) { return r.map(ctSafe); }));
  } else {
    Object.keys(touched).forEach(function (k) { var i = Number(k); sh.getRange(i + 2, 1, 1, width).setValues([values[i].map(ctSafe)]); });
  }
  if (appended.length) sh.getRange(Math.max(last, 1) + 1, 1, appended.length, width).setValues(appended.map(function (r) { return r.map(ctSafe); }));
  if (rev !== (Number(meta.getRange('B1').getValue()) || 0)) meta.getRange('B1').setValue(rev);

  var out = [], seen = {};
  values.forEach(function (row, i) {
    if (!row[CT.ID] || seen[row[CT.ID]]) return;
    if ((Number(row[CT.Rev]) || 0) > cursor || rejected[i]) { out.push(ctFrom(row)); seen[row[CT.ID]] = true; }
  });
  return {ok: true, contacts: {cursor: rev, changes: out, tagLib: tagLib, full: cursor === 0, took: changes.length}, me: user};
}
// One contact -> one row. Phones and emails are one per line as "Label: value"; tags are comma separated.
function ctRow(c, rev) {
  var lines = function (list, def) {
    return (Array.isArray(list) ? list : []).filter(function (x) { return x && String(x.value || '').trim(); }).slice(0, 20)
      .map(function (x) { return (ctStr(x.label, 40) || def) + ': ' + ctStr(x.value, 200); }).join('\n');
  };
  return [String(c.id).slice(0, 80), ctStr(c.name, 200), lines(c.phones, 'Mobile'), lines(c.emails, 'Personal'),
    (Array.isArray(c.tags) ? c.tags : []).map(function (t) { return ctStr(t, 60); }).filter(String).slice(0, 30).join(', '),
    ctStr(c.notes, 5000), c.fav ? 'TRUE' : 'FALSE',
    new Date(Number(c.createdAt) || Date.now()).toISOString(), new Date(Number(c.updatedAt) || Date.now()).toISOString(),
    c.deleted ? 'TRUE' : 'FALSE', rev]; // escaped once, when written (ctSafe)
}
function ctFrom(row) {
  var parse = function (text, def) {
    return String(text || '').split(/\n|\s\|\s/).map(function (s) { return s.trim(); }).filter(String).map(function (s) {
      var m = s.match(/^([^:]{1,40}):\s*(.+)$/);
      return m && !/^(https?|mailto|tel)$/i.test(m[1]) ? {label: m[1].trim(), value: m[2].trim()} : {label: def, value: s};
    });
  };
  var yes = function (v) { return v === true || /^(true|yes|1)$/i.test(String(v)); };
  return {id: String(row[CT.ID]), name: String(row[CT.Name] || ''), phones: parse(row[CT.Phones], 'Mobile'), emails: parse(row[CT.Emails], 'Personal'),
    tags: String(row[CT.Tags] || '').split(',').map(function (s) { return s.trim(); }).filter(String),
    notes: String(row[CT.Notes] || ''), fav: yes(row[CT.Favourite]),
    createdAt: ctTime(row[CT.Created]), updatedAt: ctTime(row[CT.Updated]), deleted: yes(row[CT.Deleted])};
}
function ctTime(v) { if (v instanceof Date) return v.getTime(); if (typeof v === 'number') return v; var t = Date.parse(String(v || '')); return isNaN(t) ? 0 : t; }
function ctStr(v, n) { return String(v == null ? '' : v).trim().slice(0, n); }
// Text that starts with = + - @ would be read as a formula; a leading apostrophe keeps it plain text.
function ctSafe(v) { return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; }
/* Run once from the editor (optional) to check the contacts spreadsheet can be reached. */
function contactsSelfTest() {
  if (!boundHere()) return notBoundLog('contactsSelfTest');
  if (!contactsId()) return Logger.log('Contacts are off: set the CONTACTS_SHEET_ID script property (a test copy needs its own copy of the contacts spreadsheet).');
  var b = ctSheets(ctBook());
  Logger.log('Contacts rows: ' + Math.max(0, b.sh.getLastRow() - 1) + ', last rev: ' + b.meta.getRange('B1').getValue());
}

/* ---------- Step 0 (Dec 2026): which sheet this script serves ----------
   The live sheet and its test copy (see TEST-COPY.md) run this same file, and a copied spreadsheet brings its script
   with it. So nothing here may reach the live app's people, phones, notes or contacts by itself. Everything that ties
   the script to one sheet is a Script Property, set once from the editor:
   - setupTestCopy(), on a test copy: clears every property it inherited (sign-ins, phones, kill code, ...), copies the
     note files into the test copy's own Drive folder and points the Notes tab at the copies.
   - keepThisSheet(), on the LIVE sheet, only when Step 0 is merged into the live app: keeps every existing property and
     adds the new ones from today's values.
   Properties: BOUND_SHEET (the ID of the spreadsheet this script serves; until it matches, every request is answered
   with setup_needed and the timed jobs do nothing), SHEET_MODE ('test' or 'live'), APP_URL (the app address used in
   emailed links and push alerts), NOTES_FOLDER_ID (the only Drive folder whose files may be changed or binned) and
   CONTACTS_SHEET_ID (the contacts spreadsheet; without it Contacts are off, and a test copy never opens the live one). */
var LIVE_APP_URL = 'https://efrahdev.github.io/budget/';
var TEST_APP_URL = 'https://efrahdev.github.io/new-budget/';
var LIVE_CONTACTS_SHEET_ID = '1id_yHFGNqmjM1KZf-epryRAVmXHvEtsKnLN-ppf8pj8';
var TEST_NOTES_FOLDER = 'Budget Tracker notes (TEST COPY)';
var SETUP_KEY = 'SETUP_PROGRESS', SETUP_MS = 270000; // stop well before Apps Script's 6-minute limit

function boundHere() {
  try {
    var b = PropertiesService.getScriptProperties().getProperty('BOUND_SHEET');
    return !!b && b === SpreadsheetApp.getActiveSpreadsheet().getId();
  } catch (e) { return false; }
}
function notBoundLog(what) {
  Logger.log(what + ': not done. This script is not set up for this spreadsheet yet. Run setupTestCopy() on a test copy, or keepThisSheet() on the live sheet.');
}
// The app address for emailed links and push alerts. Today's live address only for a sheet bound by keepThisSheet.
function appUrl() {
  var p = PropertiesService.getScriptProperties();
  return p.getProperty('APP_URL') || (p.getProperty('SHEET_MODE') === 'live' ? LIVE_APP_URL : '');
}
// The contacts spreadsheet, or '' when Contacts are off. A test copy never opens the live one.
function contactsId() {
  var p = PropertiesService.getScriptProperties(), id = String(p.getProperty('CONTACTS_SHEET_ID') || '').trim();
  if (id === LIVE_CONTACTS_SHEET_ID && p.getProperty('SHEET_MODE') !== 'live') return '';
  return id;
}
function inFolder(file, folderId) {
  if (!folderId) return false;
  var it = file.getParents();
  while (it.hasNext()) if (it.next().getId() === folderId) return true;
  return false;
}
// The write guard: a note file is changed or binned only while it sits in this sheet's own notes folder.
function inNotesFolder(file) { return inFolder(file, PropertiesService.getScriptProperties().getProperty('NOTES_FOLDER_ID')); }
function binNoteFile(fileId) {
  if (!fileId) return;
  try { var f = DriveApp.getFileById(fileId); if (inNotesFolder(f)) f.setTrashed(true); } catch (e) {}
}

/* Run on the copied spreadsheet that new-budget uses (any name), from its own script editor: choose setupTestCopy,
   then Run. Run it again until the log says "done": a big Notes tab is copied in parts. Safe to run again at any time.
   It never changes, moves or bins the live note files: it only makes copies of them. */
function setupTestCopy() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sheetId = ss.getId(), p = PropertiesService.getScriptProperties();
  if (p.getProperty('BOUND_SHEET') === sheetId) {
    if (p.getProperty('SHEET_MODE') === 'live') { Logger.log('Stopped: keepThisSheet() was run here, so this is the live sheet. setupTestCopy() is only for a test copy.'); return; }
    Logger.log('done: this test copy is already set up.'); return;
  }
  var pr = null;
  try { pr = JSON.parse(p.getProperty(SETUP_KEY) || 'null'); } catch (e) { pr = null; }
  if (!pr || pr.sheet !== sheetId) pr = null; // progress from another spreadsheet means nothing here
  // 1. Every property this copy inherited goes, except the few this set-up owns. The live CONTACTS_SHEET_ID goes too.
  var keep = {APP_URL: 1, SHEET_MODE: 1, CONTACTS_SHEET_ID: 1}, all = p.getProperties(), gone = 0;
  if (pr) keep[SETUP_KEY] = 1;
  Object.keys(all).forEach(function (k) {
    if (keep[k] && !(k === 'CONTACTS_SHEET_ID' && String(all[k]).trim() === LIVE_CONTACTS_SHEET_ID)) return;
    p.deleteProperty(k); gone++;
  });
  if (gone) Logger.log('Removed ' + gone + ' script properties this copy inherited (sign-ins, phones, keys, kill switch and the like).');
  p.setProperty('SHEET_MODE', 'test');
  p.setProperty('APP_URL', TEST_APP_URL);
  // 2. The test copy's own notes folder, made once.
  var folder = null;
  if (pr && pr.folder) { try { folder = DriveApp.getFolderById(pr.folder); if (folder.isTrashed()) folder = null; } catch (e) { folder = null; } }
  if (!folder) { folder = DriveApp.createFolder(TEST_NOTES_FOLDER); pr = {sheet: sheetId, folder: folder.getId(), next: 0, copied: 0, failed: 0}; }
  p.setProperty(SETUP_KEY, JSON.stringify(pr));
  // 3. A copy of every note file, in that folder; the Notes tab's "Drive file ID" column then points at the copies.
  var sh = ss.getSheetByName('Notes'), total = sh ? Math.max(0, sh.getLastRow() - 1) : 0, t0 = Date.now();
  while (pr.next < total) {
    if (Date.now() - t0 > SETUP_MS) {
      Logger.log('notes: more to copy (' + pr.next + ' of ' + total + ' rows done). Run setupTestCopy() again.'); return;
    }
    var cell = sh.getRange(pr.next + 2, 5), fid = String(cell.getValue() || '').trim();
    if (fid) {
      try {
        var f = DriveApp.getFileById(fid);
        if (!inFolder(f, pr.folder)) { var c = f.makeCopy(f.getName(), folder); cell.setNumberFormat('@').setValue(c.getId()); }
        pr.copied++;
      } catch (e) {
        pr.failed++; // the row keeps the original's ID; the write guard in noteOp never changes or bins that file
        Logger.log('notes: row ' + (pr.next + 2) + ' could not be copied (' + (e && e.message || e) + '). It still points at the original, which the app will not change.');
      }
    }
    pr.next++;
    p.setProperty(SETUP_KEY, JSON.stringify(pr));
  }
  // 4. Only now: the notes folder, then the binding (last, so a half-done set-up never answers the app).
  p.setProperty('NOTES_FOLDER_ID', pr.folder);
  p.deleteProperty(SETUP_KEY);
  p.setProperty('BOUND_SHEET', sheetId);
  Logger.log('done: ' + pr.copied + ' note file(s) copied to "' + TEST_NOTES_FOLDER + '"' + (pr.failed ? ', ' + pr.failed + ' could not be copied' : '') +
    '. Contacts: ' + (contactsId() ? 'on.' : 'off (set the CONTACTS_SHEET_ID script property to your copy of the contacts spreadsheet).'));
}

/* LIVE SHEET ONLY, and only once, when Step 0 is merged into the live app (see HANDOFF.md, "Test copy (Step 0)").
   Run it from the live sheet's script editor right after pasting this file, before deploying the new version.
   It keeps every existing property (sign-ins, phones, kill code, keys) and only adds what this version needs, from
   today's values: NOTES_FOLDER_ID (the folder the notes already live in), APP_URL and CONTACTS_SHEET_ID (the live
   ones), SHEET_MODE = live, and BOUND_SHEET last. Never run it on a test copy: it refuses one it can recognise. */
function keepThisSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sheetId = ss.getId(), p = PropertiesService.getScriptProperties();
  if (p.getProperty('SHEET_MODE') === 'test' || p.getProperty(SETUP_KEY) || /\btest\b|^copy of/i.test(ss.getName())) {
    Logger.log('Stopped: this looks like a test copy (its name, or setupTestCopy() was run here). keepThisSheet() is only for the live sheet.'); return;
  }
  if (!p.getProperty('NOTES_FOLDER_ID')) {
    var f = null, old = p.getProperty('notesFolder');
    if (old) { try { f = DriveApp.getFolderById(old); if (f.isTrashed()) f = null; } catch (e) { f = null; } }
    if (!f) { var it = DriveApp.getFoldersByName(NOTES_FOLDER); f = it.hasNext() ? it.next() : DriveApp.createFolder(NOTES_FOLDER); }
    p.setProperty('NOTES_FOLDER_ID', f.getId());
  }
  if (!p.getProperty('APP_URL')) p.setProperty('APP_URL', LIVE_APP_URL);
  if (!p.getProperty('CONTACTS_SHEET_ID')) p.setProperty('CONTACTS_SHEET_ID', LIVE_CONTACTS_SHEET_ID);
  p.setProperty('SHEET_MODE', 'live');
  p.setProperty('BOUND_SHEET', sheetId);
  Logger.log('done: this script now serves this sheet. Notes folder ' + p.getProperty('NOTES_FOLDER_ID') + ', app ' + p.getProperty('APP_URL') + '.');
}

/* ---------- weekly backup (Phase 1, Dec 2026) ----------
   Every Sunday at about 03:00 (the sheet's time zone) weeklyBackup() puts one backup set in this sheet's own backup
   folder: a copy of this spreadsheet, a copy of the contacts spreadsheet (only when Contacts are on) and one zip of the
   notes folder. A restore makes a set first too (replaceAll). The folder is kept by ID (BACKUP_FOLDER_ID, made by
   setupWeeklyBackup or by the first backup), never looked up by name; a test copy's folder is named "(TEST COPY)".
   The last BACKUP_KEEP sets of each kind (weekly, before restore) are kept. Older ones go to the Drive bin, and only
   files that this script made (their IDs are listed in BACKUP_SETS) and that still sit in the backup folder.
   A copied spreadsheet brings this script along, but the copy is not bound (boundHere), so a backup copy does nothing. */
var BACKUP_KEEP = 8, BACKUP_FOLDER = 'Budget Tracker backups';

// Run this ONCE from the editor (choose setupWeeklyBackup, then Run, and allow access). It makes the backup folder
// and the Sunday 03:00 backup. Safe to run again: it never makes a second timed backup.
function setupWeeklyBackup() {
  if (!boundHere()) return notBoundLog('setupWeeklyBackup');
  var folder = backupFolder();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'weeklyBackup') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).inTimezone(tz()).create();
  Logger.log('Weekly backup set for Sundays at about 03:00 (' + tz() + '), into "' + folder.getName() + '": ' + folder.getUrl() +
    '. The last ' + BACKUP_KEEP + ' are kept. Run weeklyBackup() now for a first one.');
}
// The timed backup (also fine to run by hand).
function weeklyBackup() {
  if (!boundHere()) return notBoundLog('weeklyBackup');
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) { Logger.log('weeklyBackup: the sheet was busy; not done this time.'); return; }
  try {
    var set = makeBackupSet('weekly');
    Logger.log('Backup made: ' + set.name + ' (' + set.files.length + ' file(s))' + (set.errors.length ? '. Not included: ' + set.errors.join('; ') : '.'));
  } finally { lock.releaseLock(); }
}
// This sheet's backup folder, made when there is none (or it is in the bin). A test copy never uses a folder whose
// name lacks TEST, so it can never prune the live sheet's backups.
function backupFolder() {
  if (!boundHere()) throw new Error('setup_needed'); // also when run straight from the editor on a copy that is not set up
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('BACKUP_FOLDER_ID'), test = p.getProperty('SHEET_MODE') === 'test', f = null;
  if (id) { try { f = DriveApp.getFolderById(id); if (f.isTrashed() || (test && !/\btest\b/i.test(f.getName()))) f = null; } catch (e) { f = null; } }
  if (!f) {
    f = DriveApp.createFolder(BACKUP_FOLDER + (test ? ' (TEST COPY)' : ''));
    p.setProperty('BACKUP_FOLDER_ID', f.getId());
    p.deleteProperty('BACKUP_SETS'); // the sets listed before were in another folder: never pruned from here
  }
  return f;
}
// One backup set. Throws when this spreadsheet could not be copied (a restore then stops before changing anything);
// the contacts copy and the notes zip are tried on their own, and what failed is noted.
function makeBackupSet(kind) {
  var p = PropertiesService.getScriptProperties(), ss = SpreadsheetApp.getActiveSpreadsheet(), folder = backupFolder();
  var stamp = Utilities.formatDate(new Date(), tz(), 'yyyy-MM-dd HH:mm'), test = p.getProperty('SHEET_MODE') === 'test' ? ' (TEST COPY)' : '';
  var label = (kind === 'restore' ? 'before restore ' : 'weekly ') + stamp;
  var set = {at: Date.now(), kind: kind, name: 'Budget Tracker backup, ' + label + test, files: [], errors: []};
  var data = DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + ' · backup ' + label, folder);
  set.files.push(data.getId()); set.data = data.getName();
  var cid = kind === 'restore' ? '' : contactsId(); // a restore changes only this spreadsheet, so only it is copied first
  if (cid) {
    try { var ct = DriveApp.getFileById(cid).makeCopy('Budget Tracker contacts' + test + ' · backup ' + label, folder); set.files.push(ct.getId()); }
    catch (e) { set.errors.push('contacts (' + (e && e.message || e) + ')'); }
  }
  if (kind !== 'restore') try {
    var blobs = [], names = {}, it = notesFolder().getFiles();
    while (it.hasNext()) {
      var nf = it.next(); if (nf.isTrashed()) continue;
      var n = nf.getName(), base = n, k = 2; while (names[n]) n = base.replace(/(\.[^.]*)?$/, ' (' + (k++) + ')$1'); names[n] = 1;
      blobs.push(nf.getBlob().setName(n));
    }
    if (blobs.length) { var zip = folder.createFile(Utilities.zip(blobs, 'Budget Tracker notes' + test + ' · backup ' + label + '.zip')); set.files.push(zip.getId()); }
  } catch (e) { set.errors.push('notes (' + (e && e.message || e) + ')'); }
  var sets = backupSets(p); sets.push({at: set.at, kind: kind, name: set.name, files: set.files});
  p.setProperty('BACKUP_SETS', JSON.stringify(pruneBackups(sets, folder.getId())));
  if (kind === 'weekly') p.setProperty('LAST_BACKUP', JSON.stringify({at: set.at, kind: kind, name: set.name, data: set.data, errors: set.errors}));
  return set;
}
function backupSets(p) { try { var s = JSON.parse(p.getProperty('BACKUP_SETS') || '[]'); return Array.isArray(s) ? s : []; } catch (e) { return []; } }
// Keeps the newest BACKUP_KEEP sets of each kind; bins the files of older ones, only while they sit in the backup folder.
function pruneBackups(sets, folderId) {
  var keep = [], count = {};
  for (var i = sets.length - 1; i >= 0; i--) { // newest last: sets are added in the order they are made
    var s = sets[i], k = s.kind === 'restore' ? 'restore' : 'weekly';
    count[k] = (count[k] || 0) + 1;
    if (count[k] <= BACKUP_KEEP) { keep.unshift(s); continue; }
    (s.files || []).forEach(function (id) { try { var f = DriveApp.getFileById(id); if (inFolder(f, folderId)) f.setTrashed(true); } catch (e) {} });
  }
  return keep;
}
// For the app's Setup → Backup: when the last backup set was made, and its name.
function lastBackup(props) { try { return JSON.parse(props.getProperty('LAST_BACKUP') || 'null'); } catch (e) { return null; } }
