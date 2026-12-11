'use strict';
/* Test helper (no packages): pulls named functions out of the app's files and runs them in Node's vm with small
   stand-ins. Functions are found by name and their bodies by matching brackets (strings, template literals,
   comments and regular expressions are skipped), so the tests survive edits elsewhere in a file. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const PAIRS = {'{': '}', '(': ')', '[': ']'};
const REGEX_WORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'void', 'delete', 'instanceof', 'new', 'throw', 'else', 'do', 'yield', 'await']);

function skipString(src, i) {
  const q = src[i];
  for (i++; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === q || src[i] === '\n') return i + 1;
  }
  return i;
}
function skipTemplate(src, i) {
  for (i++; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '`') return i + 1;
    if (c === '$' && src[i + 1] === '{') i = matchClose(src, i + 1);
  }
  return i;
}
function skipRegex(src, i) {
  let cls = false;
  for (i++; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '\n') return i;
    if (c === '[') cls = true;
    else if (c === ']') cls = false;
    else if (c === '/' && !cls) { i++; while (i < src.length && /[a-z]/i.test(src[i])) i++; return i; }
  }
  return i;
}
// Is a "/" at i the start of a regular expression (rather than a division)?
function regexAllowed(src, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(src[j])) j--;
  if (j < 0) return true;
  const c = src[j];
  if (/[\w$]/.test(c)) {
    let k = j; while (k >= 0 && /[\w$]/.test(src[k])) k--;
    return REGEX_WORDS.has(src.slice(k + 1, j + 1));
  }
  return !/[)\]}'"`]/.test(c);
}
// src[i] is an opening bracket; returns the index of its partner.
function matchClose(src, i) {
  const stack = [PAIRS[src[i]]];
  for (i++; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if (c === '"' || c === "'") { i = skipString(src, i) - 1; continue; }
    if (c === '`') { i = skipTemplate(src, i) - 1; continue; }
    if (c === '/' && regexAllowed(src, i)) { i = skipRegex(src, i) - 1; continue; }
    if (PAIRS[c]) stack.push(PAIRS[c]);
    else if (c === '}' || c === ')' || c === ']') {
      const want = stack.pop();
      if (want !== c) throw new Error(`unbalanced "${c}" at ${i} (wanted "${want}")`);
      if (!stack.length) return i;
    }
  }
  throw new Error('no closing bracket');
}

/* The whole text of `function name(...) {...}` (async too), with its position; null if the file has none. */
function findFunction(src, name) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + name.replace(/\$/g, '\\$') + '\\s*\\(', 'g');
  const m = re.exec(src);
  if (!m) return null;
  const paren = m.index + m[0].length - 1;
  const close = matchClose(src, paren);
  const brace = src.indexOf('{', close);
  const end = matchClose(src, brace) + 1;
  return {start: m.index, end, text: src.slice(m.index, end)};
}
/* The whole statement `const name = ...;` (or let/var), with its position; null if the file has none. A declaration at
   the start of a line (the page's top level) is preferred over one indented inside a function. */
function findDecl(src, name) {
  const re = new RegExp('(^|[\\s;{}(])(const|let|var)\\s+' + name.replace(/\$/g, '\\$') + '\\s*=(?!=)', 'gm');
  let m, pick = null;
  while ((m = re.exec(src))) {
    const start = m.index + m[1].length;
    if (!pick) pick = start;
    if (start === 0 || src[start - 1] === '\n') { pick = start; break; }
  }
  if (pick === null) return null;
  const end = statementEnd(src, src.indexOf('=', pick) + 1);
  return {start: pick, end, text: src.slice(pick, end)};
}
// From i, the index just after the ';' that ends the statement (brackets, strings, comments and regexes skipped).
function statementEnd(src, i) {
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if (c === '"' || c === "'") { i = skipString(src, i) - 1; continue; }
    if (c === '`') { i = skipTemplate(src, i) - 1; continue; }
    if (c === '/' && regexAllowed(src, i)) { i = skipRegex(src, i) - 1; continue; }
    if (PAIRS[c]) { i = matchClose(src, i); continue; }
    if (c === ';') return i + 1;
  }
  return i;
}
function decl(src, name) {
  const d = findDecl(src, name);
  if (!d) throw new Error(`declaration ${name} not found`);
  return d.text;
}
function fn(src, name) {
  const f = findFunction(src, name);
  if (!f) throw new Error(`function ${name} not found`);
  return f.text;
}
/* Runs the named functions (or top-level const/let/var declarations, in the order given) in a fresh vm context
   (sandbox = the globals they need) and returns them by name. */
function load(src, names, sandbox = {}) {
  const code = names.map(n => findFunction(src, n) ? fn(src, n) : decl(src, n)).join('\n') + `\n;({${names.join(', ')}})`;
  return vm.runInNewContext(code, sandbox, {filename: 'extracted.js'});
}
/* The text with the given functions cut out (for "nothing outside the helper" checks). */
function without(src, names) {
  let out = src;
  for (const n of names) { const f = findFunction(out, n); if (f) out = out.slice(0, f.start) + out.slice(f.end); }
  return out;
}

module.exports = {ROOT, read, findFunction, findDecl, fn, decl, load, without, matchClose};
