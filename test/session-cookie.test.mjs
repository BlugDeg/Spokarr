// Active users stay signed in: when the session is extended, the browser cookie is renewed too
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { sessionUser } = await import('../src/auth.mjs');

const DAY = 864e5;
state.users.push({ id: 'u1', username: 'ann', role: 'user', permissions: {} });
const session = (token, daysLeft) => {
  state.sessions[crypto.createHash('sha256').update(token).digest('hex')] = { userId: 'u1', created: Date.now() - (30 - daysLeft) * DAY, expires: Date.now() + daysLeft * DAY };
};
const call = (token) => {
  const headers = {};
  const res = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; } };
  const user = sessionUser({ headers: { cookie: `spokarr_session=${token}` }, socket: {} }, res);
  return { user, cookie: headers['set-cookie'] };
};

test('a session used after 20 days gets a fresh 30-day cookie', () => {
  session('t-old', 10);
  const { user, cookie } = call('t-old');
  assert.equal(user?.id, 'u1');
  assert.match(String(cookie), /^spokarr_session=t-old;.*Max-Age=2592000/);
  assert.match(cookie, /HttpOnly/);
});

test('a fresh session sends no cookie on every request', () => {
  session('t-new', 29.9);
  const { user, cookie } = call('t-new');
  assert.equal(user?.id, 'u1');
  assert.equal(cookie, undefined);
});
