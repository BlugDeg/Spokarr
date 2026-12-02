// A requested book that Audible no longer lists still opens from the stored request (#131)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-delisted-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { bookFor } = await import('../src/requests.mjs');
state.settings.general.region = 'us';

let calls = 0;
globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ message: 'Product not found' }), { status: 404 }); };

const book = { asin: 'B00TESTBK1', title: 'Gone From The Store', subtitle: '', authors: ['A. Writer'], narrators: ['N. Reader'], language: 'english', minutes: 600, series: [] };
state.requests.push({ id: 'r1', asin: book.asin, book, status: 'failed', requestedBy: 'u1', createdAt: new Date().toISOString() });

test('Audible answers 404: the stored book of the request is used', async () => {
  const b = await bookFor('B00TESTBK1');
  assert.ok(calls > 0, 'Audible is still asked first');
  assert.equal(b.title, 'Gone From The Store');
  assert.deepEqual(b.narrators, ['N. Reader']);
});

test('a book nobody requested is still "not found"', async () => {
  await assert.rejects(bookFor('B00NOSUCH01'), (e) => e.code === 'book_not_found');
});
