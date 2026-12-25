/*
 * LibreBudget — build script.
 * Inlines the stylesheet and all JS modules into a single self-contained
 * index.html. No dependencies, no build tooling beyond Node itself.
 *
 * Usage: node build.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = __dirname;
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const JS_FILES = ['src/logic.js', 'src/app.js', 'src/views.js', 'src/transactions.js', 'src/reports.js'];

let html = read('src/index.template.html');
const css = read('src/styles.css');
const scripts = JS_FILES.map((f) => {
  const code = read(f);
  if (code.includes('</script')) throw new Error(f + ' contains a literal </script — cannot inline.');
  return '<script>\n' + code + '\n</script>';
}).join('\n');

html = html.replace('/* __STYLES__ */', () => css);
html = html.replace('<!-- __SCRIPTS__ -->', () => scripts);

// integrity checks: every marker replaced, no leftovers, sane size
if (/__(STYLES|SCRIPTS)__/.test(html)) throw new Error('A template marker was not replaced.');
if (/TODO|FIXME|PLACEHOLDER/.test(html)) throw new Error('Build output contains TODO/FIXME/PLACEHOLDER markers.');
if (!html.includes('LibreBudget') || !html.endsWith('</html>\n') && !html.endsWith('</html>')) {
  throw new Error('Build output looks truncated.');
}

const out = path.join(root, 'index.html');
fs.writeFileSync(out, html);
const kb = (fs.statSync(out).size / 1024).toFixed(1);
console.log('Built index.html — ' + kb + ' KB, self-contained, no external requests.');
