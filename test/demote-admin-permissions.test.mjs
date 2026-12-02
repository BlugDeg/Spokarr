// Making an admin a "User" does not hand them every permission (#185)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The real users page in a sandbox, with lib/i18n/session stubbed and a minimal DOM
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-users-'));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(root, 'public/pages/users.js'), path.join(sb, 'pages/users.js'));
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), "export const session = { user: { id: 'owner', role: 'admin', owner: true }, config: {} };");
fs.writeFileSync(path.join(sb, 'lib.js'), `
  const H = globalThis.__H;
  export const esc = (s) => String(s ?? ''), icon = new Proxy({}, { get: () => '' }), avatar = () => '', empty = () => '', errText = (e) => e.message;
  export const toast = () => {}, busy = async (b, f) => f(), date = () => '', since = () => '', copyText = async () => true, confirmDialog = async () => true;
  export const del = async () => ({}), post = async () => ({});
  export const view = () => H.view;
  export const api = async (p) => (p === '/api/users' ? H.users : []);
  export const put = async (p, body) => { H.sent.push([p, body]); return {}; };
  export const modal = () => ({ querySelector: (s) => (s === '#userForm' ? H.form : null), remove() {} });`);

const on = () => ({ listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); } });
const field = (value = '') => ({ ...on(), value, checked: false, disabled: false });
const H = globalThis.__H = { sent: [] };
globalThis.location = { hash: '#/users', origin: 'http://127.0.0.1' };
const { pageUsers } = await import(pathToFileURL(path.join(sb, 'pages/users.js')).href);

// opens "Edit user" for the given user, as the page does on a click
async function edit(user) {
  const btn = { ...on(), dataset: { user: user.id } };
  H.users = [user];
  H.view = { innerHTML: '', querySelector: () => on(), querySelectorAll: (s) => (s === '[data-user]' ? [btn] : []) };
  H.form = { ...on(), role: field(user.role), request: field(), autoApprove: field(), manageRequests: field(), disabled: field(), querySelector: () => ({}) };
  for (const p of ['request', 'autoApprove', 'manageRequests']) H.form[p].checked = !!user.permissions[p];
  await pageUsers();
  btn.listeners.click[0]();
  return H.form;
}
const save = async (f) => { H.sent.length = 0; f.listeners.submit[0]({ preventDefault() {} }); await new Promise((r) => setTimeout(r, 10)); return H.sent[0][1]; };
const choose = (f, role) => { f.role.value = role; f.role.listeners.change.forEach((g) => g()); };
const ALL = { request: true, autoApprove: true, manageRequests: true };

test('an admin made "User" keeps only the request permission', async () => {
  const f = await edit({ id: 'bob', username: 'bob', role: 'admin', permissions: ALL }); // as the API reports an admin
  choose(f, 'user');
  assert.deepEqual([f.request.checked, f.autoApprove.checked, f.manageRequests.checked], [true, false, false]);
  assert.equal(f.manageRequests.disabled, false, 'the switches can be changed before saving');
  assert.deepEqual(await save(f), { role: 'user', permissions: { request: true, autoApprove: false, manageRequests: false }, disabled: false });
});

test("a user's own permissions are left alone", async () => {
  const f = await edit({ id: 'carol', username: 'carol', role: 'user', permissions: { request: true, autoApprove: true, manageRequests: false } });
  assert.deepEqual([f.request.checked, f.autoApprove.checked, f.manageRequests.checked], [true, true, false]);
  choose(f, 'admin');
  assert.deepEqual([f.request.checked, f.autoApprove.checked, f.manageRequests.checked], [true, true, true]);
});
