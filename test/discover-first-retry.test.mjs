// A Discover row that failed while the page was built is not fetched a second time in the same page
// load: its first retry is a minute later (#231)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-disc1-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib1-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { discoverRows } = await import('../src/audible.mjs');
state.settings.general.region = 'us';
state.settings.general.discoverRows = [{ title: 'Rufus Beck', keywords: 'rufus beck' }];
state.settings.general.rowItems = 10;

const today = new Date().toISOString().slice(0, 10);
const products = Array.from({ length: 20 }, (_, i) => ({
  asin: 'B0000001' + String(i).padStart(2, '0'), title: 'Book ' + i, language: 'english',
  release_date: today, content_delivery_type: 'SinglePartBook',
}));
let keywordCalls = 0;
globalThis.fetch = async (u) => {
  if (String(u).includes('keywords=')) { keywordCalls++; throw new TypeError('fetch failed'); }
  return new Response(JSON.stringify({ products }), { status: 200 });
};

test('the failing row is asked once per page load, and again only after a minute', async () => {
  const first = await discoverRows();
  assert.ok(first.find((r) => r.id === 'custom0').error, 'the keyword row failed');
  const perLoad = keywordCalls;
  assert.ok(perLoad > 0);

  const realNow = Date.now;
  try {
    keywordCalls = 0;
    Date.now = () => realNow() + 30e3;
    await discoverRows();
    assert.equal(keywordCalls, 0, 'not within the first minute');

    Date.now = () => realNow() + 61e3;
    await discoverRows();
    const perRetry = keywordCalls;
    assert.ok(perRetry > 0, 'asked again after a minute');
    assert.equal(perLoad, perRetry, `the first page load fetched the failing row ${perLoad / perRetry}x`);
  } finally {
    Date.now = realNow;
  }
});
