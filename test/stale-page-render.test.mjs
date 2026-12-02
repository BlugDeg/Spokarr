// A late answer for a page the user has left does not replace the page they are on now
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
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k, p) => k + (p ? JSON.stringify(p) : "");');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const can = () => false;');
fs.writeFileSync(path.join(sb, 'pages/manual.js'), 'export const manualHint = () => "", openManualRequest = () => {};');
fs.writeFileSync(path.join(sb, 'lib.js'), `
export const api = (url) => globalThis.fakeApi(url);
export const busy = () => {}, card = (b) => '[' + b.title + ']', del = async () => {}, empty = (i, s) => s, errText = (e) => e.message;
export const esc = (s) => String(s ?? ''), post = async () => ({}), skeletonRow = () => '', toast = () => {};
export const view = () => globalThis.fakeView;
export const icon = new Proxy({}, { get: () => '' });
`);
globalThis.location = { hash: '' };
globalThis.document = { getElementById: () => ({ value: '', focus() {} }) };
globalThis.matchMedia = () => ({ matches: false });
globalThis.fakeView = { innerHTML: '', querySelector: () => null };
const page = await import(path.join(sb, 'pages/catalog.js'));
const later = (ms, value) => new Promise((r) => setTimeout(() => r(value), ms));

test('the search typed first does not replace the results of the search typed on', async () => {
  // "harry" is answered slowly, "harry potter" quickly
  globalThis.fakeApi = (url) => {
    if (url === '/api/config') return Promise.resolve({ genres: [] });
    const q = new URLSearchParams(url.split('?')[1]).get('q');
    return later(q === 'harry' ? 60 : 5, [{ title: `${q} result` }]);
  };
  location.hash = '#/search?q=harry';
  const first = page.pageSearch('harry');
  await later(10);
  location.hash = '#/search?q=harry%20potter';
  await page.pageSearch('harry potter');
  await first;
  assert.match(fakeView.innerHTML, /\[harry potter result\]/);
  assert.doesNotMatch(fakeView.innerHTML, /\[harry result\]/);
});

test('a slow search does not replace Discover after the user went there', async () => {
  globalThis.fakeApi = (url) => {
    if (url.startsWith('/api/search')) return later(40, [{ title: 'dune result' }]);
    if (url.startsWith('/api/discover')) return Promise.resolve([{ id: 'popular', items: [{ title: 'popular book' }] }]);
    if (url === '/api/config') return Promise.resolve({ genres: [] });
    return Promise.resolve([]);
  };
  location.hash = '#/search?q=dune';
  const search = page.pageSearch('dune');
  await later(5);
  location.hash = '#/';
  await page.pageDiscover();
  await search;
  assert.match(fakeView.innerHTML, /\[popular book\]/);
  assert.doesNotMatch(fakeView.innerHTML, /dune result/);
});
