// Nothing is requested automatically for a disabled person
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

const prod = (asin, title) => ({ asin, title, authors: [{ name: 'Jane Author' }], narrators: [{ name: 'N R' }], language: 'english',
  content_delivery_type: 'SinglePartBook', release_date: '2020-01-01', runtime_length_min: 600 });
let catalog = [prod('B000000001', 'Old Book')];
const notified = [];
globalThis.fetch = async (u, opts = {}) => {
  const url = new URL(String(u));
  if (url.host === 'ntfy.test') { notified.push(JSON.parse(opts.body).message); return new Response('{}'); }
  const m = url.pathname.match(/products\/([A-Z0-9]{10})$/);
  if (m) return Response.json({ product: catalog.find((p) => p.asin === m[1]) });
  return Response.json({ products: catalog });
};
state.settings.notifications.ntfy = { enabled: true, server: 'http://ntfy.test', topic: 'admins', token: '', events: ['pending', 'new_book'] };
const { follow, runWatchJobs } = await import('../src/watch.mjs');
const { autoRequest } = await import('../src/requests.mjs');
const { uncache } = await import('../src/util.mjs');
const bob = { id: 'bob', username: 'bob', role: 'user', permissions: { request: true, autoApprove: false } };
state.users.push(bob);

test('a disabled person gets no automatic requests', async () => {
  await follow(bob, { kind: 'author', name: 'Jane Author', auto: true });
  bob.disabled = true; // what PUT /api/users/:id { disabled: true } sets
  catalog = [prod('B000000002', 'Brand New Book'), ...catalog];
  state.follows[0].checkedAt = new Date(Date.now() - 13 * 3600e3).toISOString();
  uncache('list:');
  state.lists.push({ id: 'l1', userId: 'bob', title: 'Old Book', author: 'Jane Author', asin: 'B000000001', addedAt: new Date().toISOString() });
  bob.lists = { auto: true };
  await runWatchJobs();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(state.requests.map((r) => r.book.title), []);
  assert.deepEqual(notified, []);
  assert.equal(await autoRequest(bob, 'B000000002', 'follow'), null);
  assert.ok(!state.lists[0].requested, 'the list entry waits for the person to be enabled again');
});

test('enabled again, the new book is requested', async () => {
  bob.disabled = false;
  state.follows[0].checkedAt = null;
  uncache('list:');
  await runWatchJobs();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(state.requests.some((r) => r.asin === 'B000000002' && r.source === 'follow'), JSON.stringify(state.requests.map((r) => [r.asin, r.source])));
});
