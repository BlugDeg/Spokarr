// Decline only works on a pending request, not on one another manager already approved (#143)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-decline-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { approveRequest, declineRequest } = await import('../src/requests.mjs');

let indexerDelay = 0;
const sabAdds = [];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.hostname === 'ix.test') {
    await new Promise((r) => setTimeout(r, indexerDelay));
    return new Response(`<?xml version="1.0"?><rss xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><item><title>Brandon Sanderson - The Way of Kings (Unabridged) Michael Kramer M4B</title><guid>g1</guid><link>http://ix.test/get/g1</link><enclosure url="http://ix.test/get/g1" length="1500000000" type="application/x-nzb"/><newznab:attr name="size" value="1500000000"/><newznab:attr name="category" value="3030"/></item></channel></rss>`);
  }
  if (url.hostname === 'sab.test') {
    if (url.searchParams.get('mode') === 'addurl') { sabAdds.push(url.searchParams.get('name')); return Response.json({ status: true, nzo_ids: ['SABnzbd_nzo_1'] }); }
    return Response.json({ queue: { slots: [] }, history: { slots: [] } });
  }
  throw new Error('network blocked: ' + u);
};
state.settings.indexers = [{ id: 'i', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
state.settings.abs.url = '';
const a = { id: 'adminA', username: 'alice', role: 'admin', permissions: {} };
const b = { id: 'mgrB', username: 'bob', role: 'user', permissions: { manageRequests: true } };
state.users.push(a, b, { id: 'u1', username: 'carol', role: 'user', permissions: { request: true } });
const book = (asin) => ({ asin, title: 'The Way of Kings', subtitle: '', authors: ['Brandon Sanderson'], narrators: ['Michael Kramer'], series: [], genres: [], minutes: 2700, language: 'english', release: '2010-08-31' });
const add = (id, asin) => { const r = { id, asin, book: book(asin), status: 'pending', requestedBy: 'u1', createdAt: new Date().toISOString() }; state.requests.push(r); return r; };

test('a pending request can be declined', async () => {
  const r = add('r0', 'B000000000');
  await declineRequest(b, 'r0');
  assert.equal(r.status, 'declined');
});

test('a request that is already downloading cannot be declined', async () => {
  const r = add('r1', 'B000000001');
  await approveRequest(a, 'r1');
  assert.equal(r.status, 'downloading');
  await assert.rejects(declineRequest(b, 'r1'), (e) => e.status === 409);
  assert.equal(r.status, 'downloading');
});

test('declining while the approval is still searching is refused, and the download goes on', async () => {
  const r = add('r2', 'B000000002');
  indexerDelay = 200;
  const approving = approveRequest(a, 'r2');
  await new Promise((x) => setTimeout(x, 30));
  await assert.rejects(declineRequest(b, 'r2'), (e) => e.status === 409);
  await approving;
  assert.equal(r.status, 'downloading');
});
