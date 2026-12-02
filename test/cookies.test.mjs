// Cookies of other apps on the same host must not break the session lookup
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
const { sessionUser } = await import('../src/auth.mjs');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const user = { id: 'u1', username: 'reader', role: 'user', permissions: {} };
state.users.push(user);
const token = 'a1b2/c3'; // "/" is sent as %2F when encoded
state.sessions[crypto.createHash('sha256').update(token).digest('hex')] = { userId: 'u1', expires: Date.now() + 30 * 864e5 };
const withCookie = (cookie) => ({ headers: { cookie } });

test('a session cookie is found next to cookies of other apps', () => {
  assert.equal(sessionUser(withCookie(`theme=dark; spokarr_session=${token}`)), user);
});

test('a cookie that is not URI-encoded ("100%") does not break the lookup', () => {
  for (const other of ['other_app_pref=100%', 'x=%E0%A4%A', 'y=%']) {
    assert.equal(sessionUser(withCookie(`${other}; spokarr_session=${token}`)), user, other);
    assert.equal(sessionUser(withCookie(other)), null, other);
  }
});

test('encoded values are still decoded', () => {
  assert.equal(sessionUser(withCookie(`spokarr_session=${encodeURIComponent(token)}`)), user);
});
