// A usable release is kept when more than 40 releases are found (#153)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-cut-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { findReleases } = await import('../src/indexers.mjs');
const { approveRequest } = await import('../src/requests.mjs');

// Prowlarr with torrent and usenet indexers, but only SABnzbd set up: 45 torrent hits, 1 usenet hit
const list = [];
for (let i = 0; i < 45; i++) list.push({ title: `Andy Weir - Project Hail Mary Ray Porter - Unabridged M4B v${i}`, guid: `t${i}`, downloadUrl: `http://prowlarr.test/t${i}`, size: 900e6, protocol: 'torrent', seeders: 50 + i, indexer: 'Tracker', indexerId: 1, categories: [{ id: 3030 }] });
list.push({ title: 'Andy Weir - Project Hail Mary - Ray Porter - Unabridged M4B', guid: 'u1', downloadUrl: 'http://prowlarr.test/u1', size: 900e6, protocol: 'usenet', indexer: 'NZBgeek', indexerId: 2, categories: [{ id: 3030 }] });
const added = [];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.hostname === 'prowlarr.test' && url.pathname === '/api/v1/search') return Response.json(list);
  if (url.hostname === 'sab.test') {
    if (url.searchParams.get('mode') === 'addurl') { added.push(url.searchParams.get('name')); return Response.json({ status: true, nzo_ids: ['SABnzbd_nzo_1'] }); }
    return Response.json({ queue: { slots: [] }, history: { slots: [] } });
  }
  throw new Error('network blocked: ' + u);
};
state.settings.indexers = [];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k', categories: '3030' });
state.settings.abs.url = '';
const book = { asin: 'B000000001', title: 'Project Hail Mary', subtitle: '', authors: ['Andy Weir'], narrators: ['Ray Porter'], series: [], minutes: 970, language: 'english', abridged: false, genres: [], release: '2021-05-04' };

test('the usable usenet release is in the list, ahead of releases without a client', async () => {
  const rels = await findReleases(book);
  assert.ok(rels.length <= 40);
  assert.equal(rels[0].guid, 'u1');
  assert.equal(rels[0].ok, true);
});

test('approving the request downloads the usable release', async () => {
  const admin = { id: 'adm', username: 'admin', role: 'admin', permissions: {} };
  state.users.push(admin);
  state.requests.push({ id: 'r1', asin: book.asin, book, status: 'pending', requestedBy: 'adm', createdAt: new Date().toISOString() });
  const r = await approveRequest(admin, 'r1');
  assert.equal(r.status, 'downloading', JSON.stringify(r.message));
  assert.equal(r.release.guid, 'u1');
  assert.deepEqual(added, ['http://prowlarr.test/u1']);
});
