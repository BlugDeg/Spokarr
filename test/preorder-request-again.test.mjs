// The book page does not offer "Request again" for an approved pre-order: the server refuses it (#235)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The real page in a sandbox, with lib/i18n/session stubbed and a minimal DOM
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-preorder-'));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(root, 'public/pages/book.js'), path.join(sb, 'pages/book.js'));
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), "export const session = { user: { id: 'u1', role: 'user', permissions: { request: true } }, config: {} }; export const can = (p) => p === 'request';");
fs.writeFileSync(path.join(sb, 'pages/manual.js'), 'export const openManualRequest = () => {};');
fs.writeFileSync(path.join(sb, 'lib.js'), `
  export const esc = (s) => String(s ?? ''), icon = new Proxy({}, { get: () => '' }), empty = (i, t) => t, errText = (e) => e.message, msgText = () => '';
  export const toast = () => {}, busy = async (b, f) => f(), badge = () => '', coverOf = () => '', avatar = () => '', confirmDialog = async () => true;
  export const date = () => '', releaseRows = () => '', duration = () => '', languageName = (l) => l, since = () => '', size = () => '', spinner = '', when = () => '', year = () => '';
  export const del = async () => ({}), post = async () => ({});
  export const view = () => document.getElementById('view');
  export const api = async () => globalThis.__book;`);
const el = () => ({ value: '', innerHTML: '', hidden: true, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
const els = {};
globalThis.document = { getElementById: (id) => (els[id] ||= el()), querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = { scrollY: 0, scrollTo() {} };
globalThis.location = { hash: '' };

const page = async (request) => {
  globalThis.__book = { asin: 'B0PREORDER', title: 'Future Book', authors: ['A'], narrators: [], series: [],
    status: { state: request.status }, request: { id: 'r1', asin: 'B0PREORDER', createdAt: '', requestedBy: { id: 'u1', username: 'u' }, ...request } };
  const { pageBook, stopBook } = await import(pathToFileURL(path.join(sb, 'pages/book.js')).href);
  location.hash = '#/book/B0PREORDER';
  await pageBook('B0PREORDER');
  stopBook();
  return els.view.innerHTML;
};

test('approved pre-order: no "Request again", a disabled "Pre-ordered" instead', async () => {
  const html = await page({ status: 'not_found', decidedBy: { id: 'adm', username: 'admin' }, message: { code: 'not_released', params: { date: '2030-01-01' } } });
  assert.ok(!html.includes('book.requestAgain'), 'the server answers 409 to this button');
  assert.ok(html.includes('book.preorderBtn'));
});

test('a released book that was not found can still be requested again', async () => {
  const html = await page({ status: 'not_found', decidedBy: { id: 'adm', username: 'admin' }, message: { code: 'nothing_found', params: {} } });
  assert.ok(html.includes('book.requestAgain'));
});
