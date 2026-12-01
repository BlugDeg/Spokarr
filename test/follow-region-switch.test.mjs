// Changing the Audible region or content language does not turn a follow's whole backlist into "new" books (#139)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-follow-region-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { follow, runWatchJobs } = await import('../src/watch.mjs');
const { uncache } = await import('../src/util.mjs');

const TITLES = ['The Way of Kings', 'Words of Radiance', 'Oathbringer', 'Rhythm of War', 'Mistborn', 'Elantris'];
const product = (asin, title) => ({ asin, title, language: 'english', content_delivery_type: 'SinglePartBook',
  authors: [{ name: 'Brandon Sanderson' }], narrators: [{ name: 'Michael Kramer' }], release_date: '2015-01-01', series: [] });
// the same books, with other ASINs on the UK marketplace
const catalog = { com: TITLES.map((t, i) => product(`B0${String(i).padStart(8, '0')}`, t)), 'co.uk': TITLES.map((t, i) => product(`B1${String(i).padStart(8, '0')}`, t)) };
const posts = [];
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.startsWith('https://ntfy.test')) { posts.push(JSON.parse(o.body).message); return Response.json({}); }
  const m = u.match(/^https:\/\/api\.audible\.(com|co\.uk)\/1\.0\/catalog\/products(?:\/(\w+))?/);
  if (!m) throw new Error('network blocked: ' + u);
  if (m[2]) return Response.json({ product: catalog[m[1]].find((p) => p.asin === m[2]) });
  return Response.json({ products: catalog[m[1]] });
};
state.settings.notifications.ntfy = { enabled: true, server: 'https://ntfy.test', topic: 't', token: '', events: ['new_book', 'pending'] };
const alice = { id: 'ua', username: 'alice', role: 'user', permissions: { request: true, autoApprove: false } };
state.users.push(alice);
const check = async () => {
  for (const f of state.follows) f.checkedAt = '2026-01-01T00:00:00Z';
  uncache('list:');
  await runWatchJobs();
  await new Promise((r) => setTimeout(r, 50));
};

test('after a region change the old books are not "new", but a really new one still is', async () => {
  await follow(alice, { kind: 'author', name: 'Brandon Sanderson', auto: true });
  await check();
  assert.equal(posts.length, 0);

  state.settings.general.region = 'uk';
  await check();
  await check();
  assert.deepEqual(state.follows[0].found, []);
  assert.equal(state.requests.length, 0, state.requests.map((r) => r.book.title).join(', '));
  assert.equal(posts.length, 0, posts.join('\n'));

  catalog['co.uk'].unshift(product('B199999999', 'Wind and Truth'));
  await check();
  assert.deepEqual(state.follows[0].found.map((b) => b.title), ['Wind and Truth']);
  assert.deepEqual(state.requests.map((r) => r.book.title), ['Wind and Truth']);

  // and back to us: nothing new there either
  state.settings.general.region = 'us';
  posts.length = 0;
  await check();
  await check();
  assert.equal(state.requests.length, 1);
  assert.equal(posts.length, 0, posts.join('\n'));
});

test('a follow saved by an older version (no region stored) keeps working', async () => {
  state.settings.general.region = 'us';
  state.follows.length = 0;
  state.requests.length = 0;
  posts.length = 0;
  state.follows.push({ id: 'old1', userId: 'ua', kind: 'author', name: 'Brandon Sanderson', auto: false, createdAt: '2026-01-01T00:00:00Z',
    checkedAt: '2026-01-01T00:00:00Z', seen: catalog.com.slice(1).map((b) => b.asin), found: [] });
  await check();
  assert.deepEqual(state.follows[0].found.map((b) => b.asin), [catalog.com[0].asin]);
  assert.equal(posts.length, 1);
});
