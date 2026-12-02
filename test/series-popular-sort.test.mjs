// "Popular" on a series page is the best-seller order, "Part" the order of the parts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const prod = (asin, title, seq) => ({ asin, title, language: 'english', content_delivery_type: 'SinglePartBook', authors: [{ name: 'A' }], series: [{ title: 'Saga', sequence: seq }] });
// Audible's best-seller order: part 3 sells best, then part 1, then part 2
const bestSellers = [prod('B000000003', 'Saga 3', '3'), prod('B000000001', 'Saga 1', '1'), prod('B000000002', 'Saga 2', '2')];
globalThis.fetch = async (u) => Response.json({ products: new URL(String(u)).searchParams.get('page') ? [] : bestSellers });
const { loadState } = await import('../src/store.mjs');
await loadState();
const { listBy } = await import('../src/audible.mjs');
const titles = (list) => list.map((b) => b.title);

test('popular keeps the best-seller order', async () => {
  assert.deepEqual(titles(await listBy('series', 'Saga', { sort: 'popular' })), ['Saga 3', 'Saga 1', 'Saga 2']);
});

test('part is still part order', async () => {
  assert.deepEqual(titles(await listBy('series', 'Saga', { sort: 'part' })), ['Saga 1', 'Saga 2', 'Saga 3']);
});
