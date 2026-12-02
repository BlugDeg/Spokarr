// Discover rows: a first page without titles in the content language does not end the search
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
Object.assign(state.settings.general, { region: 'us', contentLanguage: 'german', discoverRows: [{ title: 'Krimi', keywords: 'krimi', narrator: '' }] });

// Fake Audible catalogue: 4 full pages; page 0 holds only English editions, pages 1-3 German ones.
// `pages` sets how many pages exist (a short last page ends the list).
let pages = 4;
const requested = [];
const prod = (i, language) => ({ asin: `B0${String(i).padStart(8, '0')}`, title: `T${i}`, language, content_delivery_type: 'SinglePartBook', authors: [{ name: 'A' }], narrators: [], series: [{ title: 'Krimi', sequence: String(i) }] });
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (!url.pathname.endsWith('/catalog/products')) return new Response(JSON.stringify({ categories: [] }), { headers: { 'content-type': 'application/json' } });
  const page = Number(url.searchParams.get('page') || 0);
  requested.push(page);
  const n = page < pages - 1 ? 50 : page === pages - 1 ? 20 : 0;
  const products = Array.from({ length: n }, (_, i) => prod(page * 50 + i, page === 0 ? 'english' : 'german'));
  return new Response(JSON.stringify({ products }), { headers: { 'content-type': 'application/json' } });
};
const util = await import('../src/util.mjs');
const { discoverRows, listBy } = await import('../src/audible.mjs');

test('rows fill from the pages after an all-English first page', async () => {
  const rows = await discoverRows();
  const custom = rows.find((r) => r.id === 'custom0');
  assert.ok(custom, 'custom row present');
  assert.ok(custom.items.length > 0, `custom row has ${custom.items.length} items`);
  assert.ok(custom.items.every((b) => b.language === 'german'));
});

test('a short page ends the search: no request beyond the last page', async () => {
  util.uncache('');
  pages = 2; // page 0 full (English), page 1 short (German)
  requested.length = 0;
  await discoverRows();
  assert.ok(Math.max(...requested) <= 1, `requested pages ${[...new Set(requested)]}`);
});

test('a series listing also reads past an all-English first page', async () => {
  util.uncache('');
  pages = 4;
  const parts = await listBy('series', 'Krimi', { limit: 100 });
  assert.ok(parts.length > 0, `${parts.length} parts`);
  assert.ok(parts.every((b) => b.language === 'german'));
});
