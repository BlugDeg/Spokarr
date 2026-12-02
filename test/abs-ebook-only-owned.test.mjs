// An ebook-only or missing Audiobookshelf item is not an owned audiobook (#177)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-ebook-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.abs, { url: 'http://abs.test', apiKey: 'k', libraryId: 'lib1' });

// item shapes as Audiobookshelf 2.38 returns them for /api/libraries/:id/items?minified=1
const item = (id, title, asin, extra = {}, media = {}) => ({
  id, path: `/books/Author/${title}`, mediaType: 'book', isMissing: false, isInvalid: false, ...extra,
  media: { metadata: { title, authorName: 'Dan Ariely', asin }, numTracks: 1, numAudioFiles: 1, ebookFormat: null, ...media },
});
const results = [
  item('li_audio', 'Predictably Irrational', 'B000000001'),
  item('li_ebook', 'The Upside of Irrationality', 'B000000002', {}, { numTracks: 0, numAudioFiles: 0, ebookFormat: 'epub' }),
  item('li_gone', 'The Honest Truth', 'B000000003', { isMissing: true }),
  // an older Audiobookshelf without these fields: still counted
  { id: 'li_old', path: '/books/Dan Ariely/Payoff', media: { metadata: { title: 'Payoff', authorName: 'Dan Ariely', asin: 'B000000004' } } },
];
globalThis.fetch = async (u) => {
  if (String(u).startsWith('http://abs.test/api/libraries/lib1/items')) return Response.json({ results });
  throw new Error('network blocked: ' + u);
};
const { statusResolver } = await import('../src/requests.mjs');
const book = (asin, title) => ({ asin, title, authors: ['Dan Ariely'] });

test('only playable audiobooks count as available', async () => {
  const status = await statusResolver();
  assert.equal(status(book('B000000001', 'Predictably Irrational'))?.state, 'available');
  assert.notEqual(status(book('B000000002', 'The Upside of Irrationality'))?.state, 'available', 'ebook only');
  assert.notEqual(status(book('B000000003', 'The Honest Truth'))?.state, 'available', 'folder deleted');
  assert.equal(status(book('B000000004', 'Payoff'))?.state, 'available', 'no audio fields sent');
});
