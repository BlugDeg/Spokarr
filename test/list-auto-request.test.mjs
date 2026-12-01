// Reading list: an automatic request that fails is tried again (it used to be marked requested first)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Audible: the search answers; the product lookup behind the request fails while `down` is set
let down = true;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (!u.includes('audible')) throw new Error('no network: ' + u);
  const product = { asin: 'B000TEST01', title: 'Dune', authors: [{ name: 'Frank Herbert' }], narrators: [], language: 'english', content_delivery_type: 'SinglePartBook' };
  if (/[?&](keywords|title)=/.test(u)) return new Response(JSON.stringify({ products: [product] }));
  if (down) throw new Error('audible down');
  return new Response(JSON.stringify({ product }));
};
const watch = await import('../src/watch.mjs');
state.users.push({ id: 'u1', username: 'alice', role: 'user', permissions: { request: true, autoApprove: false }, lists: { auto: true } });
state.lists.push({ id: 'l1', userId: 'u1', source: 'goodreads', extId: 'gr:1', title: 'Dune', author: 'Frank Herbert', asin: null, book: null, checkedAt: null, addedAt: new Date().toISOString() });
const entry = state.lists[0];

test('a failed automatic request leaves the entry open and is retried later', async () => {
  await watch.resolveLists();
  assert.equal(entry.asin, 'B000TEST01', 'matched');
  assert.equal(state.requests.length, 0);
  assert.notEqual(entry.requested, true, 'not marked requested after a failure');

  // Audible back, retry delay over
  down = false;
  entry.autoFailedAt = new Date(Date.now() - 7 * 3600e3).toISOString();
  await watch.resolveLists();
  assert.equal(state.requests.length, 1, 'requested on the next run');
  assert.equal(state.requests[0].asin, 'B000TEST01');
  assert.equal(entry.requested, true);
});

test('an entry that was handled is not requested twice', async () => {
  await watch.resolveLists();
  assert.equal(state.requests.length, 1);
});
