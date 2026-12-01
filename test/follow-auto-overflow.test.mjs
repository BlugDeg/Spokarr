// Following with automatic requests: books beyond the per-run limit are requested on later checks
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

// Fake Audible: an author with `n` books; product lookups fail for ASINs in `broken`
let n = 0;
const broken = new Set();
const prod = (i) => ({ asin: `B0000000${String(i).padStart(2, '0')}`, title: `Book ${i}`, authors: [{ name: 'Jane Doe' }], narrators: [], language: 'english', content_delivery_type: 'SinglePartBook', release_date: '2026-01-01' });
globalThis.fetch = async (url) => {
  const u = String(url);
  if (!u.includes('audible')) throw new Error('no network: ' + u);
  const one = u.match(/products\/(B0\w+)/);
  if (one) {
    if (broken.has(one[1])) throw new Error('audible down');
    return new Response(JSON.stringify({ product: prod(Number(one[1].slice(-2))) }));
  }
  return new Response(JSON.stringify({ products: Array.from({ length: n }, (_, i) => prod(i)) }));
};
const util = await import('../src/util.mjs');
const watch = await import('../src/watch.mjs');
const user = { id: 'u1', username: 'alice', role: 'user', permissions: { request: true, autoApprove: false } };
state.users.push(user);
await watch.follow(user, { kind: 'author', name: 'Jane Doe', auto: true });
const f = state.follows[0];
async function check() {
  util.uncache('list:');
  f.checkedAt = '2000-01-01T00:00:00Z';
  await watch.runWatchJobs();
}

test('eight new books: five now, the other three on the next check', async () => {
  n = 8;
  await check();
  assert.equal(state.requests.length, 5);
  await check();
  assert.equal(state.requests.length, 8, 'all eight requested');
  assert.equal(new Set(state.requests.map((r) => r.asin)).size, 8, 'no doubles');
  assert.equal(f.found.length, 8, 'each new book listed once');
  await check();
  assert.equal(state.requests.length, 8, 'nothing more');
});

test('a failed request is retried, and given up after three checks', async () => {
  n = 10;
  broken.add(prod(8).asin).add(prod(9).asin);
  await check();
  assert.equal(state.requests.length, 8);
  broken.delete(prod(8).asin);
  await check();
  assert.ok(state.requests.some((r) => r.asin === prod(8).asin), 'book 8 requested once Audible answers');
  await check();
  assert.ok(!state.requests.some((r) => r.asin === prod(9).asin));
  assert.ok(f.seen.includes(prod(9).asin), 'book 9 given up after three failures');
  assert.equal(f.tries, undefined);
});
