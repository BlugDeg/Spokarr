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
const asked = [];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.hostname === 'ix.test') {
    asked.push(`ix:${url.searchParams.get('q')}`);
    return new Response('<rss><channel><item><title>Michael Ende - Die unendliche Geschichte</title><guid>g1</guid>'
      + '<enclosure url="http://ix.test/get/1" length="300000000" type="application/x-nzb"/></item></channel></rss>');
  }
  if (!String(u).startsWith('http://px.test/api/v1/search')) throw new Error('blocked ' + u);
  asked.push(`px:${url.searchParams.get('query')}`);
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

test('after a timeout, the same search asks Prowlarr no more; a Newznab indexer is still asked', async () => {
  // four queries: the title and the title with the wanted narrator, each also transliterated
  const three = { ...book, title: 'Die unendliche Geschichte für Kinder', narrators: ['Gert Westphal'], requireNarrator: true };
  answer = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  asked.length = 0;
  await assert.rejects(findReleases(three), (e) => e.code === 'prowlarr_timeout');
  assert.equal(asked.filter((a) => a.startsWith('px:')).length, 1, asked.join('\n'));
  state.settings.indexers = [{ id: 'i1', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
  try {
    asked.length = 0;
    // the releases found elsewhere are kept
    assert.deepEqual((await findReleases(three)).map((r) => r.guid), ['g1']);
    assert.equal(asked.filter((a) => a.startsWith('px:')).length, 1, asked.join('\n'));
    assert.equal(asked.filter((a) => a.startsWith('ix:')).length, 4, asked.join('\n'));
  } finally {
    state.settings.indexers = [];
  }
});
