// A release without <guid> found through Prowlarr can be picked: Prowlarr gives it a new random UUID on
// every search, so the pick has to be found again by something stable (#249)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-prowlarr-guid-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://px.test', apiKey: 'k' });
state.settings.indexers = [];
const { findReleases } = await import('../src/indexers.mjs');
const book = { asin: 'B000000001', title: 'Momo', authors: ['Michael Ende'], narrators: [], series: [], language: 'german', minutes: 300 };
// what Prowlarr 3.1 answers: the item without <guid> has a fresh UUID and a re-encrypted link each time
const answer = () => [
  { guid: crypto.randomUUID(), title: 'Michael Ende - Momo (Ungekürzt) MP3', size: 300000000, protocol: 'torrent', seeders: 4, indexerId: 3, indexer: 'Tracker',
    downloadUrl: `http://px.test/3/download?apikey=k&link=${crypto.randomBytes(8).toString('hex')}`, infoHash: '', categories: [{ id: 3030 }] },
  { guid: 'http://tracker/details/1', title: 'Michael Ende - Momo [GER]', size: 250000000, protocol: 'torrent', seeders: 2, indexerId: 3, indexer: 'Tracker',
    downloadUrl: `http://px.test/3/download?apikey=k&link=${crypto.randomBytes(8).toString('hex')}`, categories: [{ id: 3030 }] },
];
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('http://px.test/api/v1/search')) throw new Error('blocked ' + u);
  return Response.json(answer());
};

test('the same release has the same guid in the next search', async () => {
  const first = await findReleases(book);
  const second = await findReleases(book);
  for (const r of first) assert.ok(second.some((x) => x.guid === r.guid), `${r.title}: ${r.guid} not found again`);
  // and a real <guid> is kept as it is
  assert.ok(first.some((r) => r.guid === 'http://tracker/details/1'));
  // the key never carries Prowlarr's apikey
  assert.ok(first.every((r) => !String(r.guid).includes('apikey')));
});
