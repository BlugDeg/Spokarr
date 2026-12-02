// A pre-order whose release cannot be handed to the download client on its release date (client down)
// is searched again later, also with "search again" off (#229)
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
let sabDown = true;
let searches = 0;
const rss = `<rss><channel><item><title>A Writer - Future Book (Unabridged) M4B</title><guid>g1</guid>
<link>http://ix.test/get/g1</link><enclosure url="http://ix.test/get/g1" length="300000000" type="application/x-nzb"/></item></channel></rss>`;
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.hostname === 'ix.test') { searches++; return new Response(rss); }
  if (url.hostname === 'sab.test') {
    if (sabDown) throw new TypeError('fetch failed');
    if (url.searchParams.get('mode') === 'addurl') return Response.json({ status: true, nzo_ids: ['SABnzbd_nzo_1'] });
    return Response.json({ queue: { slots: [] }, history: { slots: [] } });
  }
  throw new Error('blocked ' + url);
};
const { approveRequest, nextSearchAt, poll } = await import('../src/requests.mjs');
state.settings.general.retryHours = 0; // search again off
state.settings.indexers = [{ id: 'i1', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
state.settings.abs.url = '';
state.users.push({ id: 'adm', username: 'admin', role: 'admin', permissions: {} });
const in3days = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const req = { id: 'r1', asin: 'B0PREORDE2', status: 'pending', requestedBy: 'adm', createdAt: new Date().toISOString(),
  book: { asin: 'B0PREORDE2', title: 'Future Book', authors: ['A Writer'], narrators: [], series: [], release: in3days, language: 'english', minutes: 600 } };
state.requests.push(req);
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 10)); };

test('download client down on the release date: the pre-order keeps a next search', async (t) => {
  await approveRequest(state.users[0], 'r1');
  assert.equal(req.message?.code, 'not_released');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 4 * 864e5); // released
  await poll();
  await settle();
  assert.equal(searches, 1, 'searched on the release date');
  assert.equal(req.status, 'not_found');
  assert.equal(req.message?.code, 'not_released', 'still waiting for its first good search');
  assert.ok(nextSearchAt(req), 'a later search is planned');

  sabDown = false;
  // searchedAt comes from new Date(), which the mock does not move: half a day later is due either way
  Date.now.mock.mockImplementation(() => now + 4 * 864e5 + 13 * 3600e3);
  await poll();
  await settle();
  assert.equal(searches, 2, 'searched again');
  assert.equal(req.status, 'downloading');
});
