// Every sort on Discover can be chosen, whatever the admin's default is
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// public/pages/catalog.js runs in the browser: load it next to small stand-ins for its imports
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.mkdirSync(path.join(sb, 'pages'));
fs.copyFileSync(path.join(root, 'public/pages/catalog.js'), path.join(sb, 'pages/catalog.js'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const can = () => true;');
fs.writeFileSync(path.join(sb, 'pages/manual.js'), 'export const manualHint = () => "", openManualRequest = () => {};');
fs.writeFileSync(path.join(sb, 'lib.js'), `
export const api = async () => ({}), busy = () => {}, card = () => '', del = async () => {}, empty = () => '', errText = () => '';
export const esc = (s) => String(s ?? ''), post = async () => ({}), skeletonRow = () => '', toast = () => {}, view = () => ({});
export const icon = new Proxy({}, { get: () => '' });
`);
const page = await import(path.join(sb, 'pages/catalog.js'));
// what pageDiscover reads back from the address: no ?sort means the admin's default
const shownSort = (hash, defaultSort) => new URLSearchParams(hash.split('?')[1] || '').get('sort') || defaultSort || 'popular';

test('every sort leads to itself, whatever the default', () => {
  assert.equal(typeof page.discoverHash, 'function', '"popular" is always sent as #/');
  for (const def of ['popular', 'rating', 'new', undefined]) {
    for (const s of ['popular', 'hot', 'new', 'rating', 'old', 'long']) {
      assert.equal(shownSort(page.discoverHash(s, def), def), s, `default ${def}, picked ${s}`);
    }
  }
});

test('the default sort keeps the plain address', () => {
  assert.equal(page.discoverHash('rating', 'rating'), '#/');
  assert.equal(page.discoverHash('popular', undefined), '#/');
  assert.equal(page.discoverHash('popular', 'rating'), '#/?sort=popular');
});
