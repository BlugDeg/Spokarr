// Retrying to link an imported book in Audiobookshelf re-reads the items instead of forcing full scans
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
const library = path.join(dir, 'library');
process.env.DATA_DIR = path.join(dir, 'data');
process.env.LIBRARY_DIR = library;
fs.mkdirSync(library, { recursive: true });
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
Object.assign(state.settings.abs, { url: 'http://abs.test', apiKey: 'k', libraryId: 'lib1', libraryMount: '/audiobooks' });

let scans = 0;
let items = [];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.pathname.endsWith('/scan')) { scans++; return Response.json({}); }
  if (url.pathname.endsWith('/items')) return Response.json({ results: items });
  return Response.json({});
};
const book = (t) => ({ asin: `B00000000${t}`, title: `Book ${t}`, authors: ['Ann Author'], narrators: [], series: [], genres: [], manual: true });
const unlinked = (id, t) => ({ id, asin: book(t).asin, book: book(t), status: 'available', path: path.join(library, 'Ann Author', `Book ${t}`),
  message: { code: 'not_scanned_yet' }, updatedAt: new Date().toISOString(), requestedBy: 'u' });
const { poll, linking } = await import('../src/requests.mjs');

async function run() {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let done = false;
    const p = poll().then(linking).finally(() => { done = true; });
    while (!done) { await new Promise((r) => setImmediate(r)); mock.timers.tick(5000); }
    await p;
  } finally { mock.timers.reset(); }
}

test('a book whose path never matches forces one scan on the first retry, none after', async () => {
  state.requests.push(unlinked('r1', 1), unlinked('r2', 2));
  await run();
  assert.equal(scans, 2, 'one scan per book on the first retry');
  for (const r of state.requests) delete r.linkRetryAt;
  await run();
  assert.equal(scans, 2, 'later retries only read the items');
  assert.ok(state.requests.every((r) => r.message?.code === 'not_scanned_yet'));
});

test('a book that shows up later is still linked', async () => {
  for (const r of state.requests) delete r.linkRetryAt;
  items = [{ id: 'li1', path: '/audiobooks/Ann Author/Book 1', media: { metadata: { title: 'Book 1', authorName: 'Ann Author' } } }];
  await run();
  const r1 = state.requests.find((r) => r.id === 'r1');
  assert.equal(r1.absId, 'li1');
  assert.equal(r1.message, null);
});
