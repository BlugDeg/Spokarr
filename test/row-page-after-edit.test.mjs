// A row's own page shows the row as it is set now, right after an edit
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  const kw = url.searchParams.get('keywords') || 'bestsellers';
  const products = url.searchParams.get('page') ? [] : [1, 2].map((i) => ({ asin: `B0${kw.toUpperCase().padEnd(6, 'X').slice(0, 6)}0${i}`, title: `${kw} book ${i}`, language: 'english', authors: [{ name: 'A' }] }));
  return Response.json({ products });
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { uncache } = await import('../src/util.mjs');
const { discoverRows, discoverRow } = await import('../src/audible.mjs');

test('after the row is changed, its page lists the new books', async () => {
  state.settings.general.discoverRows = [{ title: 'Dune', keywords: 'Dune', narrator: '' }];
  assert.deepEqual((await discoverRow('custom0')).items.map((b) => b.title), ['Dune book 1', 'Dune book 2']);
  // the admin changes the row; saving the settings clears these caches (server.mjs)
  state.settings.general.discoverRows = [{ title: 'Witcher', keywords: 'Witcher', narrator: '' }];
  uncache('discover:');
  uncache('abs:');
  const row = (await discoverRows()).find((r) => r.id === 'custom0');
  assert.deepEqual(row.items.map((b) => b.title), ['Witcher book 1', 'Witcher book 2']);
  const page = await discoverRow('custom0');
  assert.equal(page.title, 'Witcher');
  assert.deepEqual(page.items.map((b) => b.title), ['Witcher book 1', 'Witcher book 2']);
});
