// Automatic requests skip a book that is already in Audiobookshelf without an ASIN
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

const ASIN = 'B0TESTASIN';
globalThis.fetch = async (u) => {
  u = String(u);
  // the library item was added by hand: title and author, but no ASIN
  if (u.startsWith('http://abs.test/api/libraries/lib1/items')) return Response.json({ results: [
    { id: 'li1', path: '/audiobooks/Jane Author/The Book', media: { metadata: { title: 'The Book', authorName: 'Jane Author', asin: null } } },
  ] });
  if (u.includes(ASIN)) return Response.json({ product: { asin: ASIN, title: 'The Book', authors: [{ name: 'Jane Author' }], release_date: '2020-01-01' } });
  return Response.json({});
};
const user = { id: 'u1', username: 'alice', role: 'user', permissions: { request: true, autoApprove: false } };
state.users.push(user);
const { autoRequest, statusResolver } = await import('../src/requests.mjs');

test('a followed book already in the library (no ASIN there) is not requested again', async () => {
  const st = await statusResolver();
  assert.equal(st({ asin: ASIN, title: 'The Book', authors: ['Jane Author'] }).state, 'available', 'the UI shows it as owned');
  const req = await autoRequest(user, ASIN, 'follow');
  assert.equal(req, null);
  assert.equal(state.requests.length, 0);
});
