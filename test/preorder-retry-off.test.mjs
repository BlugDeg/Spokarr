// A pre-order is searched on its release date even with "search again" off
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
let searches = 0;
globalThis.fetch = async (u) => {
  if (new URL(String(u)).hostname === 'ix.test') { searches++; return new Response('<rss><channel></channel></rss>'); }
  return Response.json({ queue: { slots: [] }, history: { slots: [] } });
};
const { approveRequest, nextSearchAt, poll } = await import('../src/requests.mjs');
state.settings.general.retryHours = 0; // Settings → General: 0 = off
state.settings.indexers = [{ id: 'i1', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
state.users.push({ id: 'adm', username: 'admin', role: 'admin', permissions: {} });
const in3days = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const req = { id: 'r1', asin: 'B0PREORDER', status: 'pending', requestedBy: 'adm', createdAt: new Date().toISOString(),
  book: { asin: 'B0PREORDER', title: 'Future Book', authors: ['A Writer'], narrators: [], series: [], release: in3days, language: 'english' } };
state.requests.push(req);

test('search again off: the pre-order is searched once it is released, then not again', async (t) => {
  await approveRequest(state.users[0], 'r1');
  assert.equal(req.message?.code, 'not_released');
  assert.equal(nextSearchAt(req), Date.parse(in3days + 'T00:00:00Z'));
  assert.equal(searches, 0);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 4 * 864e5); // the release date has passed
  assert.ok(nextSearchAt(req) <= Date.now(), 'due');
  await poll();
  await new Promise((r) => setTimeout(r, 50)); // the search may run in the background
  assert.equal(searches, 1);
  assert.equal(req.message?.code, 'nothing_found');
  assert.equal(nextSearchAt(req), null); // and with the setting off, that was the only one
});

test('a failed search after the release date is not repeated every round', () => {
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const failed = { status: 'not_found', decidedBy: 'adm', searchedAt: new Date().toISOString(),
    message: { code: 'not_released' }, book: { ...req.book, release: yesterday } };
  const next = nextSearchAt(failed);
  assert.ok(next > Date.now() + 11 * 3600e3, 'waits about 12 hours with search again off');
  state.settings.general.retryHours = 2;
  assert.ok(nextSearchAt(failed) < Date.now() + 3 * 3600e3, 'or the configured retry interval');
  state.settings.general.retryHours = 0;
});
