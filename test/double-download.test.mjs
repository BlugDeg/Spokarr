// One search at a time per request: an overlapping retry and re-request send only one download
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
state.settings.indexers = [{ id: 'i1', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });

const rss = '<rss><channel><item><title>Some Author - The Long Example Title (Unabridged)</title><guid>g1</guid>'
  + '<enclosure url="http://ix.test/get/1" length="300000000" type="application/x-nzb"/></item></channel></rss>';
let sent = 0;
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.hostname === 'ix.test') { await new Promise((r) => setTimeout(r, 100)); return new Response(rss); } // a slow indexer
  const mode = u.searchParams.get('mode');
  if (mode === 'addurl') { sent++; return Response.json({ status: true, nzo_ids: [`nzo_${sent}`] }); }
  return Response.json({ queue: { slots: [] }, history: { slots: [] } });
};
const { poll, createRequest } = await import('../src/requests.mjs');
const user = { id: 'u1', username: 'u1', role: 'user', permissions: { request: true, autoApprove: true } };
state.users.push(user);
const book = { asin: 'MABCDEF123', manual: true, title: 'The Long Example Title', subtitle: '', authors: ['Some Author'], narrators: [], series: [], minutes: 0, language: 'english', genres: [] };

test('a retry and a new request at the same time send one download', async () => {
  // found nothing 13 hours ago: the background retry is due
  state.requests.push({ id: 'r1', asin: book.asin, book, status: 'not_found', decidedBy: 'u1', requestedBy: 'u1', searchedAt: new Date(Date.now() - 13 * 3600e3).toISOString() });
  const [, again] = await Promise.allSettled([poll(), createRequest(user, book.asin)]);
  // whichever starts first wins (the retry may also run in the background); the other one stands back
  for (let i = 0; i < 50 && state.requests[0].status !== 'downloading'; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent, 1);
  assert.ok(again.status === 'fulfilled' || again.reason?.code === 'already_requested', String(again.reason));
  assert.equal(state.requests[0].status, 'downloading');
  assert.equal(state.requests[0].download?.ref, 'nzo_1');
  await new Promise((r) => setTimeout(r, 200)); // a retry still running in the background would send a second one now
  assert.equal(sent, 1);
});
