// Following a long series must report its new parts (#36)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
process.env.AUDIBLE_REGION = 'us';
const { loadState, state } = await import('../src/store.mjs');
const { uncache } = await import('../src/util.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Fake Audible catalog: a series of 150 parts, one a month. Older parts have sold more, so the newest
// ones come last in a bestseller search - like "Die drei ???" (240+ parts) on audible.de.
const SERIES = 'Long Saga';
const day = (i) => new Date(Date.UTC(2014, 0, 1) + i * 30 * 864e5).toISOString().slice(0, 10);
let parts = [];
const setParts = (n) => {
  uncache('list:'); // listBy caches for 10 minutes
  parts = Array.from({ length: n }, (_, i) => ({
    asin: `B0SAGA${String(i + 1).padStart(4, '0')}`, title: `Long Saga ${i + 1}`, language: 'english',
    authors: [{ name: 'Ann Author' }], narrators: [{ name: 'Ned Reader' }],
    series: [{ title: SERIES, sequence: String(i + 1) }], release_date: day(i), sales: 1000 - i,
  }));
};
globalThis.fetch = async (u) => {
  const url = new URL(u);
  assert.match(url.pathname, /\/1\.0\/catalog\/products$/);
  const sort = url.searchParams.get('products_sort_by');
  const ranked = [...parts].sort(sort === '-ReleaseDate' ? (a, b) => b.release_date.localeCompare(a.release_date) : (a, b) => b.sales - a.sales);
  const n = Number(url.searchParams.get('num_results')) || 30;
  const page = Number(url.searchParams.get('page') || 0);
  return new Response(JSON.stringify({ products: ranked.slice(page * n, page * n + n) }), { headers: { 'content-type': 'application/json' } });
};
const { listBy } = await import('../src/audible.mjs');
const { follow, runWatchJobs } = await import('../src/watch.mjs');

const user = { id: 'u1', username: 'reader', role: 'user', permissions: { request: true } };
state.users.push(user);

test('the newest parts of a long series are in the list a follow checks', async () => {
  setParts(150);
  const newest = await listBy('series', SERIES, { limit: 100, newest: true });
  assert.equal(newest[0].asin, 'B0SAGA0150');
  // the list sorted by part number (the series page) still starts at part 1
  const byPart = await listBy('series', SERIES, { limit: 100, sort: 'part' });
  assert.equal(byPart[0].asin, 'B0SAGA0001');
});

test('a part that comes out after following a long series is reported once, and old parts are not', async () => {
  setParts(150);
  const f = await follow(user, { kind: 'series', name: SERIES });
  const stored = state.follows.find((x) => x.id === f.id);
  // a follow from an older version: it saw only the 100 best-selling parts (1-100), a year ago
  stored.seen = parts.slice(0, 100).map((p) => p.asin);
  stored.createdAt = new Date(Date.parse(day(149)) + 864e5).toISOString();
  stored.checkedAt = new Date(Date.now() - 13 * 3600e3).toISOString();
  // part 151 comes out
  setParts(151);
  await runWatchJobs();
  assert.deepEqual(stored.found.map((b) => b.asin), ['B0SAGA0151']);
  assert.ok(stored.seen.includes('B0SAGA0150'), 'parts from before the follow count as known');
  // the next check finds nothing new
  stored.checkedAt = new Date(Date.now() - 13 * 3600e3).toISOString();
  await runWatchJobs();
  assert.equal(stored.found.length, 1);
});
