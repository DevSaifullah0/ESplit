#!/usr/bin/env node
// Lists every English sentence the app translates: the text inside t('...'),
// tk('...') and both forms of tn(n, '...', '...'). With --check, reports each
// language's missing keys and placeholders that don't match English.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) {
      if (f !== 'locales') walk(p);
    } else if (/\.(ts|tsx)$/.test(f)) files.push(p);
  }
})(path.join(root, 'src'));
files.push(path.join(root, 'App.tsx'));

const STR = String.raw`('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")`;
const unquote = s => JSON.parse(s[0] === "'" ? '"' + s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"' : s);
const keys = new Set();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tk)\(\s*` + STR, 'g'))) keys.add(unquote(m[1]));
  for (const m of src.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*` + STR + String.raw`\s*,\s*` + STR, 'g'))) {
    keys.add(unquote(m[1]));
    keys.add(unquote(m[2]));
  }
}
const sorted = [...keys].sort();

if (!process.argv.includes('--check')) {
  sorted.forEach(k => console.log(k));
  console.error(`${sorted.length} keys`);
  process.exit(0);
}

// --check: load each locale (plain object literal) and compare.
const holes = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
let bad = 0;
const dir = path.join(root, 'src/i18n/locales');
for (const f of fs.readdirSync(dir).sort()) {
  const body = fs.readFileSync(path.join(dir, f), 'utf8');
  const obj = body.slice(body.indexOf('{', body.indexOf('const dict')), body.lastIndexOf('}') + 1);
  const dict = JSON.parse(obj.replace(/,\s*}$/, '}'));
  const missing = sorted.filter(k => !dict[k]);
  const wrong = sorted.filter(k => dict[k] && holes(dict[k]) !== holes(k));
  const extra = Object.keys(dict).filter(k => !keys.has(k));
  console.log(`${f.padEnd(8)} missing ${missing.length}, placeholder mismatches ${wrong.length}, unused ${extra.length}`);
  if (process.argv.includes('-v')) {
    missing.forEach(k => console.log('   missing:', k));
    wrong.forEach(k => console.log('   placeholders:', k));
  }
  bad += missing.length + wrong.length;
}
process.exit(bad ? 1 : 0);
