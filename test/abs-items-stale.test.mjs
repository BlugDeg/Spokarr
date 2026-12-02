// An Audiobookshelf that fails to list the library (too slow, restarting) does not make owned books
// look missing: the last good list is used, and with none, automatic requests wait instead of requesting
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

const OWNED = 'B0OWNED001';
let abs = 'down'; // 'up' | 'down' | 'timeout'
let listTimeout = 0;
const realTimeout = AbortSignal.timeout;
globalThis.fetch = async (u, opts = {}) => {
  u = String(u);
  if (u.startsWith('http://abs.test/api/libraries/lib1/items')) {
    listTimeout = opts.signal?.timeoutMs ?? 0;
    if (abs === 'down') throw new TypeError('fetch failed');
    if (abs === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    return Response.json({ results: [
      { id: 'li1', path: '/audiobooks/Jane Author/Owned Book', media: { numAudioFiles: 3, metadata: { title: 'Owned Book', authorName: 'Jane Author', asin: OWNED } } },
    ] });
  }
  if (u.includes(OWNED)) return Response.json({ product: { asin: OWNED, title: 'Owned Book', authors: [{ name: 'Jane Author' }], release_date: '2020-01-01' } });
  return Response.json({});
};
// remember the timeout each signal was made with, to check the one of the library list
AbortSignal.timeout = (ms) => Object.assign(realTimeout.call(AbortSignal, ms), { timeoutMs: ms });
after(() => { AbortSignal.timeout = realTimeout; });

const user = { id: 'u1', username: 'alice', role: 'admin', permissions: { request: true, autoApprove: true } };
state.users.push(user);
const { autoRequest, statusResolver } = await import('../src/requests.mjs');
const { uncache } = await import('../src/util.mjs');
const book = { asin: OWNED, title: 'Owned Book', authors: ['Jane Author'] };

// runs first: this process has never seen a good list yet
test('no good list ever and Audiobookshelf down: no automatic request, the caller tries again later', async () => {
  abs = 'down';
  uncache('abs:items');
  await assert.rejects(autoRequest(user, OWNED, 'follow'), 'unknown library is reported, not taken as empty');
  assert.equal(state.requests.length, 0, 'no request for a book that may be in the library');
  // the book page keeps showing what it showed before: nothing known
  assert.equal((await statusResolver())(book), null);
});

test('after one good list, a failing or timing-out Audiobookshelf still reports owned books as owned', async () => {
  state.requests.length = 0; // independent of the test before
  abs = 'up';
  uncache('abs:items');
  assert.equal((await statusResolver())(book)?.state, 'available');
  for (const mode of ['down', 'timeout']) {
    abs = mode;
    uncache('abs:items'); // the minute is over
    assert.equal((await statusResolver())(book)?.state, 'available', `book page (${mode})`);
    uncache('abs:items');
    assert.equal(await autoRequest(user, OWNED, 'follow'), null, `follow (${mode})`);
    assert.equal(state.requests.length, 0, `no second download (${mode})`);
  }
  assert.ok(listTimeout >= 60000, `the whole library gets more than the usual 20 s (got ${listTimeout})`);
});
