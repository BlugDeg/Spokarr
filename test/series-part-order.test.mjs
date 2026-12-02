// A series sorted by part: box sets sort with their first part, books without a number come last
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const prod = (asin, title, sequence) => ({ asin, title, language: 'english', content_delivery_type: 'SinglePartBook',
  authors: [{ name: 'Brandon Sanderson' }], series: [{ title: 'Mistborn', ...(sequence !== undefined ? { sequence } : {}) }] });
const products = [
  prod('B000000003', 'The Hero of Ages', '3'), prod('B000000010', 'Mistborn Trilogy Boxed Set', '1-3'),
  prod('B000000011', 'Mistborn: Secret History', undefined), prod('B000000001', 'The Final Empire', '1'),
  prod('B000000005', 'Mistborn 0.5', '0.5'), prod('B000000004', 'The Alloy of Law', '4'), prod('B000000002', 'The Well of Ascension', '2'),
];
globalThis.fetch = async (u) => {
  const page = Number(new URL(String(u)).searchParams.get('page') || 0);
  return Response.json({ products: page ? [] : products });
};
const { listBy } = await import('../src/audible.mjs');

test('order by part', async () => {
  const items = await listBy('series', 'Mistborn', { sort: 'part' });
  const titles = items.map((b) => b.title);
  assert.equal(titles[0], 'Mistborn 0.5');
  assert.ok(titles.indexOf('Mistborn Trilogy Boxed Set') > titles.indexOf('Mistborn 0.5'), 'box set not before part 0.5');
  assert.ok(titles.indexOf('Mistborn Trilogy Boxed Set') < titles.indexOf('The Well of Ascension'), 'box set with part 1');
  assert.deepEqual(titles.filter((t) => !/Boxed|Secret/.test(t)),
    ['Mistborn 0.5', 'The Final Empire', 'The Well of Ascension', 'The Hero of Ages', 'The Alloy of Law']);
  assert.equal(titles.at(-1), 'Mistborn: Secret History', 'no number: last');
});
