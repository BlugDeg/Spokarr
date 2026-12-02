// Retry after a failed torrent removes the broken one, so the client does not hand it back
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
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k' });
Object.assign(state.settings.transmission, { enabled: true, url: 'http://tr.test:9091', label: '' });
state.settings.sab.enabled = false;

const HASH = 'a'.repeat(40);
const torrents = new Map();
const calls = [];
globalThis.fetch = async (u, opts = {}) => {
  const url = String(u);
  if (url.startsWith('http://prowlarr.test/api/v1/search')) {
    return Response.json([{ title: 'Some Book - A Writer - Read by Jim Reader (Unabridged) m4b', guid: 'g1', magnetUrl: `magnet:?xt=urn:btih:${HASH}`,
      size: 400e6, protocol: 'torrent', seeders: 20, indexer: 'T', indexerId: 1, categories: [{ id: 3030 }] }]);
  }
  const { method, arguments: a } = JSON.parse(opts.body);
  calls.push(method);
  if (method === 'torrent-add') {
    // Transmission answers a release it already has with the existing torrent
    if (torrents.has(HASH)) return Response.json({ result: 'success', arguments: { 'torrent-duplicate': { hashString: HASH } } });
    torrents.set(HASH, { hashString: HASH, name: 'Some Book', status: 4, percentDone: 0.3, leftUntilDone: 1, eta: 100, error: 0, errorString: '', downloadDir: '/dl' });
    return Response.json({ result: 'success', arguments: { 'torrent-added': { hashString: HASH } } });
  }
  if (method === 'torrent-get') return Response.json({ result: 'success', arguments: { torrents: a.ids.map((h) => torrents.get(h)).filter(Boolean) } });
  if (method === 'torrent-remove') { a.ids.forEach((h) => torrents.delete(h)); return Response.json({ result: 'success', arguments: {} }); }
  return Response.json({ result: 'success', arguments: {} });
};
const { approveRequest, poll } = await import('../src/requests.mjs');
const admin = { id: 'adm', username: 'admin', role: 'admin', permissions: {} };
state.users.push(admin);
state.requests.push({ id: 'r1', asin: 'B000000001', status: 'pending', requestedBy: 'adm', createdAt: new Date().toISOString(),
  book: { asin: 'B000000001', title: 'Some Book', authors: ['A Writer'], narrators: ['Jim Reader'], series: [], release: '2020-01-01', language: 'english', minutes: 600 } });

test('Retry after a failed torrent starts a fresh one', async () => {
  const req = state.requests[0];
  await approveRequest(admin, 'r1');
  assert.equal(req.status, 'downloading');
  Object.assign(torrents.get(HASH), { error: 3, errorString: 'No space left on device', status: 0 }); // the disk filled up
  await poll();
  assert.equal(req.status, 'failed');
  calls.length = 0;
  await approveRequest(admin, 'r1'); // space freed, the admin presses Retry
  assert.deepEqual(calls.filter((m) => m !== 'session-get'), ['torrent-remove', 'torrent-add']);
  await poll();
  assert.equal(req.status, 'downloading');
  assert.equal(torrents.get(HASH).error, 0);
});

test('Retry after a failed import keeps the finished download', async () => {
  const req = state.requests[0];
  torrents.set(HASH, { hashString: HASH, name: 'Some Book', status: 6, percentDone: 1, leftUntilDone: 0, eta: -1, error: 0, errorString: '', downloadDir: '/dl' });
  Object.assign(req, { status: 'failed', message: { code: 'import_failed', params: { error: 'EACCES' } } });
  calls.length = 0;
  await approveRequest(admin, 'r1');
  assert.ok(!calls.includes('torrent-remove'), calls.join(', '));
  assert.ok(torrents.has(HASH));
});
