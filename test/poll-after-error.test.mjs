// The Book and Requests pages keep refreshing after one failed look (Spokarr restarting) (#183)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The real pages in a sandbox, with lib/i18n/session stubbed, a minimal DOM and the 5 s timer shortened
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-poll-'));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
for (const f of ['book.js', 'requests.js']) fs.copyFileSync(path.join(root, 'public/pages', f), path.join(sb, 'pages', f));
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), "export const session = { user: { id: 'u1', role: 'admin', permissions: {} } }; export const can = () => true;");
fs.writeFileSync(path.join(sb, 'pages/manual.js'), 'export const openManualRequest = () => {};');
fs.writeFileSync(path.join(sb, 'lib.js'), `
  const H = globalThis.__H;
  export const esc = (s) => String(s ?? ''), icon = new Proxy({}, { get: () => '' }), empty = (i, t) => t, errText = (e) => e.message, msgText = () => '';
  export const toast = () => {}, busy = async (b, f) => f(), badge = () => '', coverOf = () => '', avatar = () => '', confirmDialog = async () => true;
  export const date = () => '', releaseRows = () => '', duration = () => '', languageName = (l) => l, since = () => '', size = () => '', spinner = '', when = () => '', year = () => '';
  export const del = async () => ({}), post = async () => ({});
  export const view = () => document.getElementById('view');
  export const api = (p) => H.api(p);`);

const el = () => ({ value: '', innerHTML: '', hidden: true, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
const els = { view: el() };
globalThis.document = { getElementById: (id) => (els[id] ||= el()), querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = { scrollY: 0, scrollTo() {} };
globalThis.location = { hash: '' };
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (f, ms) => realSetTimeout(f, ms >= 5000 ? 5 : ms);
const wait = (ms) => new Promise((r) => realSetTimeout(r, ms));

let outage = null; // null, or the error the server gives meanwhile
const calls = [];
const book = { asin: 'B000000001', title: 'T', authors: ['A'], narrators: [], series: [], status: { state: 'downloading', progress: 10 }, request: null };
globalThis.__H = {
  api: async (p) => {
    calls.push(p);
    if (outage) throw outage;
    if (p.startsWith('/api/book/')) return book;
    return [{ id: 'r1', asin: book.asin, status: 'downloading', progress: 10, book, createdAt: '', requestedBy: { id: 'u1' } }];
  },
};
const down = () => Object.assign(new TypeError('Failed to fetch'));
const signedOut = () => Object.assign(new Error('unauthorized'), { status: 401 });

async function outageThenBack(err) {
  await wait(40);
  outage = err; await wait(30); outage = null;
  calls.length = 0;
  await wait(60);
  return calls.length;
}

test('Book page: progress keeps updating after the server was briefly gone', async () => {
  const { pageBook, stopBook } = await import(pathToFileURL(path.join(sb, 'pages/book.js')).href);
  location.hash = '#/book/B000000001';
  await pageBook('B000000001');
  const after = await outageThenBack(down());
  stopBook();
  assert.ok(after > 0, 'looks again once the server is back');
});

test('Requests page: keeps updating after the server was briefly gone, stops when signed out', async () => {
  const { pageRequests, stopRequests } = await import(pathToFileURL(path.join(sb, 'pages/requests.js')).href);
  location.hash = '#/requests';
  await pageRequests();
  assert.ok(await outageThenBack(down()) > 0, 'looks again once the server is back');
  assert.equal(await outageThenBack(signedOut()), 0, 'no looks behind the login page');
  stopRequests();
});
