// One slow indexer behind Prowlarr must not make every search fail as "Prowlarr unreachable" (#247)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-prowlarr-to-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://px.test', apiKey: 'k' });
state.settings.indexers = [];
const { findReleases } = await import('../src/indexers.mjs');
const book = { asin: 'B000000001', title: 'Momo', authors: ['Michael Ende'], narrators: [], series: [], language: 'german', minutes: 300 };
let answer;
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('http://px.test/api/v1/search')) throw new Error('blocked ' + u);
  return answer();
};

test('the search waits longer than Prowlarr does for its slowest indexer', async (t) => {
  const real = AbortSignal.timeout;
  const waits = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => { waits.push(ms); return real.call(AbortSignal, ms); });
  answer = () => Response.json([]);
  await findReleases(book);
  assert.ok(waits.length && waits.every((ms) => ms >= 120e3), `Prowlarr search timeout ${waits} ms`);
});

test('a search that runs out of time says so, not "unreachable"', async () => {
  answer = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  await assert.rejects(findReleases(book), (e) => e.code === 'prowlarr_timeout');
  answer = () => { throw new TypeError('fetch failed'); };
  await assert.rejects(findReleases(book), (e) => e.code === 'prowlarr_unreachable');
});
