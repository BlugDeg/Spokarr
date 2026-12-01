// A Prowlarr torrent whose indexer reports no seed count is not treated as "0 seeders"
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const base = { title: 'Brandon Sanderson - The Way of Kings - read by Michael Kramer and Kate Reading - unabridged', size: 2.2e9, protocol: 'torrent', indexer: 'Tracker', indexerId: 7, categories: [{ id: 3030 }], publishDate: '2026-11-01T00:00:00Z' };
let answer = [];
globalThis.fetch = async (u) => {
  if (String(u).startsWith('http://prowlarr.test/api/v1/search')) return Response.json(answer);
  throw new Error('unexpected ' + u);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k', categories: '3030' });
Object.assign(state.settings.qbit, { enabled: true, url: 'http://qbit.test' });
state.settings.indexers = [];
const { findReleases } = await import('../src/indexers.mjs');
const book = { asin: 'B003P2WO5E', title: 'The Way of Kings', subtitle: '', authors: ['Brandon Sanderson'], narrators: ['Michael Kramer', 'Kate Reading'], language: 'english', minutes: 2752, abridged: false, series: [] };
const release = async (seeders, n) => {
  answer = [{ ...base, guid: `pt-${n}`, downloadUrl: `http://prowlarr.test/7/download?link=${n}`, seeders }];
  return (await findReleases(book))[0];
};

test('unknown seeders: usable, no "no seeders" penalty, no count shown', async () => {
  const r = await release(null, 1);
  assert.equal(r.seeders, null);
  assert.ok(!r.minus.includes('no_seeders'));
  assert.equal(r.ok, true);
});

test('a reported 0 is still "no seeders"', async () => {
  const r = await release(0, 2);
  assert.equal(r.seeders, 0);
  assert.ok(r.minus.includes('no_seeders'));
  assert.equal(r.ok, false);
});

test('a reported count is kept', async () => {
  assert.equal((await release(3, 3)).seeders, 3);
});
