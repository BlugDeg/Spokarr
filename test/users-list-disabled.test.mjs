// The Users page sees who is disabled, and editing such a person keeps them disabled
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { startServer } from './spawn-server.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
const data = path.join(tmp, 'data');
fs.mkdirSync(data);
const token = 'b'.repeat(64);
const perms = { request: true, autoApprove: false, manageRequests: false };
fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify([
  { id: 'o1', username: 'owner', role: 'admin', owner: true, permissions: {} },
  { id: 'bob01', username: 'bob', role: 'user', permissions: perms, disabled: true },
]));
fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [crypto.createHash('sha256').update(token).digest('hex')]: { userId: 'o1', expires: Date.now() + 864e5 * 29.5 } }));
// no network for the server process
const pre = path.join(tmp, 'pre.mjs');
fs.writeFileSync(pre, `const real = globalThis.fetch; globalThis.fetch = (u, o) => /127\\.0\\.0\\.1/.test(String(u)) ? real(u, o) : Promise.reject(new Error('offline'));`);
let PORT;
let child;
before(async () => {
  child = await startServer({ DATA_DIR: data, LIBRARY_DIR: tmp, UPDATE_CHECK: 'false' }, { preload: pre });
  PORT = child.port;
});
// the server saves its state on SIGTERM (#171), so wait for it to exit before removing its folder
after(async () => { await child?.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
const api = (p, opts = {}) => fetch(`http://127.0.0.1:${PORT}${p}`, { ...opts, headers: { 'Content-Type': 'application/json', Cookie: `spokarr_session=${token}` } }).then((r) => r.json());

test('the users list says who is disabled', async () => {
  const bob = (await api('/api/users')).find((u) => u.username === 'bob');
  assert.equal(bob.disabled, true);
});

test('changing a permission of a disabled person, as the edit dialog sends it, keeps them disabled', async () => {
  const bob = (await api('/api/users')).find((u) => u.username === 'bob');
  // public/pages/users.js: the switch is checked from u.disabled and sent back as it is
  const saved = await api('/api/users/bob01', { method: 'PUT', body: JSON.stringify({ role: 'user', permissions: { ...perms, autoApprove: true }, disabled: !!bob.disabled }) });
  assert.equal(saved.disabled, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'users.json'), 'utf8')).find((u) => u.id === 'bob01').disabled, true);
});
