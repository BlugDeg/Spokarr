// Genre pages follow a change of the content language right away (not after the 10-minute cache)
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
Object.assign(state.settings.general, { region: 'us', contentLanguage: 'german' });

// Fake Audible: a category tree with "Krimi", and results in German and English for any query
const prod = (i, language) => ({ asin: `B0${String(i).padStart(8, '0')}`, title: `T${i}`, language, content_delivery_type: 'SinglePartBook', authors: [{ name: 'A' }], narrators: [] });
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  const json = (d) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } });
  if (url.pathname.includes('/catalog/categories')) return json({ categories: [{ id: '1', name: 'Krimi', children: [] }], category: { id: '1', name: 'Krimi', children: [] } });
  return json({ products: [...Array.from({ length: 5 }, (_, i) => prod(i, 'german')), ...Array.from({ length: 5 }, (_, i) => prod(100 + i, 'english'))] });
};
const { browseGenre } = await import('../src/audible.mjs');

test('switching the content language shows that language at once', async () => {
  const de = await browseGenre('Krimi');
  assert.ok(de.length > 0 && de.every((b) => b.language === 'german'));
  state.settings.general.contentLanguage = 'english';
  const en = await browseGenre('Krimi');
  assert.ok(en.length > 0 && en.every((b) => b.language === 'english'), `got ${[...new Set(en.map((b) => b.language))]}`);
});
