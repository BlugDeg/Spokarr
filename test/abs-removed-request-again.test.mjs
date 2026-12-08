// A book removed from Audiobookshelf is no longer "available": a person can request it again, follows and
// reading lists do not. An Audiobookshelf that is down removes nothing (#124)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.LIBRARY_DIR = path.join(dir, 'library');
fs.mkdirSync(process.env.LIBRARY_DIR, { recursive: true });
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
Object.assign(state.settings.abs, { url: 'http://abs.test', apiKey: 'k', libraryId: 'lib1' });
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k' });

const ASIN = 'B0REMOVED1';
const ITEM = { id: 'li_1', path: '/audiobooks/Jane Author/Gone Book', media: { numAudioFiles: 3, metadata: { title: 'Gone Book', authorName: 'Jane Author', asin: ASIN } } };
let library = [ITEM];
let absUp = true;
let searches = 0;
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.startsWith('http://abs.test/api/libraries/lib1/items')) {
    if (!absUp) throw new TypeError('fetch failed');
    return Response.json({ results: library });
  }
  if (u.startsWith('http://prowlarr.test/')) { searches++; return Response.json([]); }
  if (u.includes(ASIN)) return Response.json({ product: { asin: ASIN, title: 'Gone Book', authors: [{ name: 'Jane Author' }], release_date: '2020-01-01' } });
  return Response.json({});
};

const user = { id: 'u1', username: 'alice', role: 'admin', permissions: { request: true, autoApprove: true } };
state.users.push(user);
const { autoRequest, createRequest, statusResolver } = await import('../src/requests.mjs');
const { uncache } = await import('../src/util.mjs');
const book = { asin: ASIN, title: 'Gone Book', authors: ['Jane Author'] };
const imported = () => ({ id: 'req01', asin: ASIN, status: 'available', absId: 'li_1', path: '/library/Jane Author/Gone Book', book: { ...book, narrators: [], series: [] }, requestedBy: 'u1', createdAt: '2026-01-01T00:00:00Z' });
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
after(() => { Date.now = realNow; });
const later = () => { skew += 61e3; uncache('abs:items'); };

test('in the library: available; removed from Audiobookshelf: requestable again', async () => {
  state.requests = [imported()];
  assert.deepEqual((await statusResolver())(book), { state: 'available', absId: 'li_1' });
  library = [];
  later();
  await statusResolver(); // the refresh runs in the background
  await new Promise((r) => setImmediate(r));
  assert.equal((await statusResolver())(book), null, 'no "Listen" button for a book that is gone');
  await assert.rejects(autoRequest(user, ASIN, 'follow').then((r) => { if (r === null) throw new Error('skipped'); }), /skipped/, 'follows leave a removed book alone');
  searches = 0;
  const req = await createRequest(user, ASIN);
  assert.equal(req.id, 'req01');
  assert.ok(searches > 0, 'searched again');
  assert.equal(req.status, 'not_found');
  assert.equal(req.absId, undefined);
  assert.equal(req.path, undefined);
});

test('Audiobookshelf down: the book stays available and cannot be requested twice', async () => {
  library = [ITEM];
  later();
  await statusResolver();
  await new Promise((r) => setImmediate(r));
  state.requests = [imported()];
  absUp = false;
  later();
  assert.equal((await statusResolver())(book)?.state, 'available');
  await assert.rejects(createRequest(user, ASIN), (e) => e.code === 'already_requested');
});

test('imported but not scanned yet (no absId) is not "removed"', async () => {
  absUp = true;
  library = [];
  later();
  await statusResolver();
  await new Promise((r) => setImmediate(r));
  state.requests = [{ ...imported(), absId: undefined }];
  assert.equal((await statusResolver())(book)?.state, 'available');
  await assert.rejects(createRequest(user, ASIN), (e) => e.code === 'already_requested');
});
