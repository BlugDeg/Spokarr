// A failed Hardcover sync keeps its reason for the reading-lists page (#191)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-hcerr-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
let mode = 'ok';
globalThis.fetch = async (u) => {
  if (String(u).startsWith('https://api.hardcover.app/')) {
    if (mode === 'down') throw new Error('getaddrinfo ENOTFOUND api.hardcover.app');
    if (mode === '503') return new Response('oops', { status: 503 });
    return Response.json({ data: { me: [{ user_books: [] }] } });
  }
  throw new Error('network blocked: ' + u);
};
const { setLists, syncHardcover, listSettings } = await import('../src/watch.mjs');
const user = { id: 'u1', username: 'anna', role: 'user', permissions: { request: true } };
state.users.push(user);
await setLists(user, { hardcoverToken: 'tok' });

test('the reason of a failed sync is kept with its code, and cleared by the next good sync', async () => {
  mode = 'down';
  const e = await syncHardcover(user).catch((x) => x);
  const hc = listSettings(user).hardcover;
  assert.equal(hc.error, e.code);
  assert.deepEqual(hc.errorParams, e.params);
  assert.match(JSON.stringify(hc.errorParams), /ENOTFOUND|unreachable|fetch/i);
  mode = 'ok';
  await syncHardcover(user);
  assert.equal(listSettings(user).hardcover.error, null);
  assert.equal(listSettings(user).hardcover.errorParams, null);
});

test('the lists page fills the message with that reason', () => {
  const page = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/pages/lists.js'), 'utf8');
  assert.match(page, /t\('err\.' \+ hc\.error, hc\.errorParams \|\| \{\}\)/);
});
