// One new book seen by several follows is announced once, and not at all once it is requested (#137)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-follow-dup-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { runWatchJobs } = await import('../src/watch.mjs');

const prod = (asin, title, seq) => ({ asin, title, language: 'english', content_delivery_type: 'SinglePartBook',
  authors: [{ name: 'Brandon Sanderson' }], narrators: [{ name: 'Kate Reading' }], release_date: '2026-11-20',
  series: [{ title: 'The Stormlight Archive', sequence: String(seq) }] });
const OLD = [prod('B000000001', 'The Way of Kings', 1), prod('B000000002', 'Words of Radiance', 2)];
const NEW = prod('B000000005', 'Wind and Truth', 5);

const posts = [];
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.startsWith('https://discord.test/')) { posts.push(JSON.parse(o.body).embeds[0].description); return new Response(null, { status: 204 }); }
  if (u.startsWith('https://api.audible.com/1.0/catalog/products/B000000005')) return Response.json({ product: NEW });
  if (u.startsWith('https://api.audible.com/1.0/catalog/products')) return Response.json({ products: [NEW, ...OLD] });
  throw new Error('network blocked: ' + u);
};
state.settings.notifications.discord = { enabled: true, webhook: 'https://discord.test/hook', events: ['new_book'] };
state.users.push({ id: 'ua', username: 'alice', role: 'user', permissions: { request: true } },
  { id: 'ub', username: 'bob', role: 'user', permissions: { request: true } });
const follow = (id, userId, kind, name, auto = false) => ({ id, userId, kind, name, auto, createdAt: '2026-01-01T00:00:00Z',
  checkedAt: '2026-01-01T00:00:00Z', seen: OLD.map((b) => b.asin), found: [] });
const settle = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => { posts.length = 0; state.follows.length = 0; state.requests.length = 0; });

test('a book found by an author follow, a series follow and a second person is announced once', async () => {
  state.follows.push(follow('f1', 'ua', 'author', 'Brandon Sanderson'), follow('f2', 'ua', 'series', 'The Stormlight Archive'),
    follow('f3', 'ub', 'author', 'Brandon Sanderson'));
  await runWatchJobs();
  await settle();
  assert.equal(posts.length, 1, posts.join('\n'));
  // every follow still shows the book in its own row
  for (const f of state.follows) assert.deepEqual(f.found.map((b) => b.asin), [NEW.asin]);
});

test('a later check of another follow does not announce the same book again', async () => {
  state.follows.push(follow('f1', 'ua', 'author', 'Brandon Sanderson'), { ...follow('f3', 'ub', 'author', 'Brandon Sanderson'), checkedAt: new Date().toISOString() });
  await runWatchJobs();
  await settle();
  assert.equal(posts.length, 1);
  state.follows[1].checkedAt = '2026-01-01T00:00:00Z';
  await runWatchJobs();
  await settle();
  assert.equal(posts.length, 1, posts.join('\n'));
});

test('a book that was requested automatically is not announced as "New book" by the second follow', async () => {
  state.follows.push(follow('f1', 'ua', 'author', 'Brandon Sanderson', true), follow('f2', 'ua', 'series', 'The Stormlight Archive', true));
  await runWatchJobs();
  await settle();
  assert.equal(state.requests.length, 1);
  assert.equal(posts.length, 0, posts.join('\n'));
});
