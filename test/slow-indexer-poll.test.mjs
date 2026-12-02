// A slow indexer during "search again" does not hold up the status of running downloads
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
state.settings.indexers = [{ id: 'i1', name: 'Slow', url: 'http://slow.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });

let indexerCalls = 0;
let answerIndexer;
const indexerAnswered = new Promise((r) => { answerIndexer = r; });
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.hostname === 'slow.test') { indexerCalls++; await indexerAnswered; return new Response('<rss><channel></channel></rss>'); }
  if (u.searchParams.get('mode') === 'queue') return Response.json({ queue: { slots: [{ nzo_id: 'n1', percentage: '42', timeleft: '0:10:00', status: 'Downloading' }] } });
  return Response.json({ history: { slots: [] } });
};
const { poll } = await import('../src/requests.mjs');
const book = (t) => ({ asin: `M00000000${t}`, manual: true, title: `Book ${t}`, subtitle: '', authors: ['Ann Author'], narrators: [], series: [], minutes: 0, language: 'english', genres: [] });
state.requests.push(
  { id: 'r1', asin: book(1).asin, book: book(1), status: 'downloading', download: { client: 'sab', ref: 'n1' }, requestedBy: 'u', decidedBy: 'u' },
  { id: 'r2', asin: book(2).asin, book: book(2), status: 'not_found', requestedBy: 'u', decidedBy: 'u', searchedAt: new Date(Date.now() - 13 * 3600e3).toISOString() },
);

test('download status is updated while the indexer has not answered', async () => {
  const timer = setTimeout(() => answerIndexer(), 3000); // the "slow indexer": main would wait for this
  const started = Date.now();
  await poll();
  const took = Date.now() - started;
  assert.ok(took < 1000, `poll took ${took} ms`);
  assert.equal(state.requests[0].progress, 42);
  assert.equal(indexerCalls, 1);
  await poll(); // a second round does not start a second search while the first one runs
  assert.equal(indexerCalls, 1);
  clearTimeout(timer);
  answerIndexer();
});
