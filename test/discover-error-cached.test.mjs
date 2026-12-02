// A short Audible failure must not leave Discover empty for 30 minutes (#127).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-disc-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { discoverRows } = await import('../src/audible.mjs');
state.settings.general.region = 'us';

const today = new Date().toISOString().slice(0, 10);
const products = Array.from({ length: 50 }, (_, i) => ({
  asin: 'B0000000' + String(i).padStart(2, '0'), title: 'Book ' + i, language: 'english',
  release_date: today, content_delivery_type: 'SinglePartBook',
}));
let down = true;
let downKeywords = false; // only the custom (keyword) row fails
let calls = 0;
globalThis.fetch = async (u) => {
  calls++;
  if (down || (downKeywords && String(u).includes('keywords='))) throw new TypeError('fetch failed');
  return new Response(JSON.stringify({ products }), { status: 200 });
};

test('rows that failed are loaded again after a minute, good rows are kept for 30 minutes', async () => {
  const failed = await discoverRows();
  assert.ok(failed.every((r) => r.error && !r.items.length), 'rows fail while Audible is down');

  down = false;
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 2 * 60e3;
    calls = 0;
    const back = await discoverRows();
    assert.ok(calls > 0, 'Audible is asked again');
    assert.ok(back.every((r) => !r.error && r.items.length), 'rows are filled once Audible answers');

    Date.now = () => realNow() + 20 * 60e3;
    calls = 0;
    const later = await discoverRows();
    assert.equal(calls, 0, 'a good result is still served from the cache');
    assert.ok(later.every((r) => r.items.length));
  } finally {
    Date.now = realNow;
  }
});

test('only the failed row is asked again, the good rows are not', async () => {
  state.settings.general.discoverRows = [{ title: 'Rufus Beck', keywords: 'rufus beck' }];
  state.settings.general.rowItems = 10;
  downKeywords = true;
  const first = await discoverRows();
  const custom = first.find((r) => r.id === 'custom0');
  assert.ok(custom.error, 'the keyword row failed');
  assert.ok(first.filter((r) => r.id !== 'custom0').every((r) => !r.error && r.items.length), 'the other rows are fine');

  const realNow = Date.now;
  try {
    calls = 0;
    Date.now = () => realNow() + 30e3;
    await discoverRows();
    assert.equal(calls, 0, 'not asked again within the first minute');

    downKeywords = false;
    Date.now = () => realNow() + 2 * 60e3;
    const back = await discoverRows();
    assert.ok(calls > 0 && calls <= 3, `only the failed row is fetched (${calls} calls)`);
    assert.ok(back.every((r) => !r.error && r.items.length));
  } finally {
    Date.now = realNow;
  }
});
