// The search box keeps the space the person just typed while the search runs (#181)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The real search page in a sandbox, with lib/i18n/session stubbed and a minimal DOM
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-search-'));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(root, 'public/pages/catalog.js'), path.join(sb, 'pages/catalog.js'));
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const can = () => true;');
fs.writeFileSync(path.join(sb, 'pages/manual.js'), 'export const manualHint = () => ""; export const openManualRequest = () => {};');
fs.writeFileSync(path.join(sb, 'lib.js'), `
  export const esc = (s) => String(s ?? ''), icon = new Proxy({}, { get: () => '' }), empty = (i, t) => t, errText = (e) => e.message;
  export const busy = async (b, f) => f(), toast = () => {}, card = (b) => b.title, skeletonRow = () => '', del = async () => ({}), post = async () => ({});
  export const view = () => document.getElementById('view');
  export const api = async (p) => (p.startsWith('/api/search') ? [] : { genres: [] });`);

const el = () => ({ value: '', innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
const els = { searchInput: el(), view: el() };
globalThis.document = { getElementById: (id) => els[id] || null, querySelector: () => null, querySelectorAll: () => [] };
globalThis.location = { hash: '#/search?q=harry' };
const { pageSearch } = await import(pathToFileURL(path.join(sb, 'pages/catalog.js')).href);

test('a search started while typing keeps the trailing space in the box', async () => {
  els.searchInput.value = 'harry '; // the search for "harry" started after a pause behind the space
  await pageSearch('harry');
  assert.equal(els.searchInput.value, 'harry ');
});

test('a search opened from a link or the history still fills the box', async () => {
  els.searchInput.value = 'harry ';
  await pageSearch('dune');
  assert.equal(els.searchInput.value, 'dune');
});
