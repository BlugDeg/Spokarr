// Requests must never get stuck in a state nobody can leave: no status, "downloading" with nothing in a
// client, or "processing" after a restart.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
process.env.LIBRARY_DIR = path.join(dir, 'library');
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { approveRequest, createManualRequest, recoverInterrupted } = await import('../src/requests.mjs');

// nothing listens on port 9 (discard): connection refused, like a client or indexer that is down
const DOWN = 'http://127.0.0.1:9';
const admin = { id: 'u1', username: 'admin', role: 'admin', permissions: {} };
state.users.push(admin);

const xml = `<rss><channel><item><title>Brandon Sanderson - The Way of Kings (Unabridged) M4B</title><guid>g1</guid>
<enclosure url="http://127.0.0.1:9/nzb" length="900000000" type="application/x-nzb"/>
<newznab:attr name="category" value="3030"/><newznab:attr name="size" value="900000000"/></item></channel></rss>`;
const indexer = http.createServer((q, s) => s.end(xml)).listen(0, '127.0.0.1');
await new Promise((r) => indexer.once('listening', r));
after(() => { indexer.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const useIndexer = (url) => { state.settings.indexers = [{ id: 'x', name: 'ix', url, apiKey: 'k', categories: '3030', enabled: true }]; };

test('a new request whose search fails is failed, and can be requested again', async () => {
  useIndexer(DOWN);
  const input = { title: 'Some Book', author: 'Some Author' };
  await assert.rejects(createManualRequest(admin, input), { message: 'indexer_unreachable' });
  const req = state.requests.find((r) => r.book.title === 'Some Book');
  assert.equal(req.status, 'failed');
  assert.equal(req.message.code, 'download_failed');
  // before the fix: "already_requested" forever
  await assert.rejects(createManualRequest(admin, input), { message: 'indexer_unreachable' });
});

test('"search again" on a stalled download is failed, not stuck, when the client is down', async () => {
  useIndexer(`http://127.0.0.1:${indexer.address().port}`);
  Object.assign(state.settings.sab, { enabled: true, url: DOWN, apiKey: 'k' });
  const book = { asin: 'B000000001', title: 'The Way of Kings', subtitle: '', authors: ['Brandon Sanderson'], narrators: ['Michael Kramer'],
    series: [], minutes: 2700, language: 'english', release: '2010-08-31' };
  state.requests.push({ id: 'r-stalled', asin: book.asin, book, status: 'downloading', stalled: true, decidedBy: 'u1', requestedBy: 'u1',
    download: { client: 'sab', ref: 'SABnzbd_nzo_old' }, release: { title: 'old' }, progress: 40 });
  await assert.rejects(approveRequest(admin, 'r-stalled'), { message: 'sab_unreachable' });
  const req = state.requests.find((r) => r.id === 'r-stalled');
  assert.equal(req.status, 'failed');
  assert.equal(req.download, null);
  // can be tried again instead of "already_requested"
  await assert.rejects(approveRequest(admin, 'r-stalled'), { message: 'sab_unreachable' });
});

test('after a restart, interrupted imports are picked up again and stranded requests are failed', () => {
  const book = { title: 'T', authors: ['A'], narrators: [], series: [] };
  const dl = { client: 'sab', ref: 'nzo1' };
  state.requests = [
    { id: 'imported', status: 'processing', path: '/library/A/T', download: dl, book },
    { id: 'not-imported', status: 'processing', download: dl, book },
    { id: 'no-status', book },
    { id: 'empty-download', status: 'downloading', download: null, book },
    { id: 'healthy', status: 'downloading', download: dl, book },
  ];
  assert.equal(recoverInterrupted(), true);
  const by = Object.fromEntries(state.requests.map((r) => [r.id, r]));
  assert.equal(by.imported.status, 'available');
  assert.equal(by.imported.message.code, 'not_scanned_yet');
  assert.equal(by['not-imported'].status, 'downloading');
  assert.equal(by['no-status'].status, 'failed');
  assert.equal(by['empty-download'].status, 'failed');
  assert.equal(by.healthy.status, 'downloading');
  assert.equal(recoverInterrupted(), false);
});
