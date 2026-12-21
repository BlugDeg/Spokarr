// A download that fails in the client is replaced by the next usable release (as in Sonarr/Radarr)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
process.env.LIBRARY_DIR = path.join(dir, 'lib');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const xml = (items) => `<?xml version="1.0"?><rss xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel>${items.map((i) => `<item><title>${i.title}</title><guid>${i.guid}</guid><link>http://ix.test/get/${i.guid}</link><enclosure url="http://ix.test/get/${i.guid}" length="${i.size}" type="application/x-nzb"/><newznab:attr name="size" value="${i.size}"/><newznab:attr name="category" value="3030"/></item>`).join('')}</channel></rss>`;
const releases = [
  { title: 'Terry Pratchett - Guards Guards - read by Nigel Planer - unabridged', guid: 'BROKEN1', size: 320e6 },
  { title: 'Terry Pratchett - Guards Guards - Nigel Planer - unabridged M4B', guid: 'GOOD2', size: 300e6 },
];
const added = [];
const removed = [];
const failedJobs = new Set();
let nzo = 0;
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.startsWith('http://ix.test')) return new Response(xml(releases));
  const p = new URL(u).searchParams;
  if (!u.startsWith('http://sab.test')) throw new Error('unexpected ' + u);
  if (p.get('mode') === 'addurl') { added.push(p.get('name')); return Response.json({ status: true, nzo_ids: [`SABnzo_${++nzo}`] }); }
  if (p.get('name') === 'delete') { removed.push(p.get('value')); return Response.json({ status: true }); }
  if (p.get('mode') === 'queue') return Response.json({ queue: { slots: [] } });
  if (p.get('mode') === 'history') {
    const id = p.get('nzo_ids');
    return Response.json({ history: { slots: failedJobs.has(id) ? [{ nzo_id: id, status: 'Failed', fail_message: 'Aborted, cannot be completed' }] : [] } });
  }
  throw new Error('unexpected ' + u);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
state.settings.indexers = [{ id: 'ix1', name: 'IX', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
const R = await import('../src/requests.mjs');
const admin = { id: 'adm01', username: 'admin', role: 'admin', permissions: {} };
state.users.push(admin);
const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 10)); };

test('a failed download is replaced by the next release, and that one is not taken again', async () => {
  const req = await R.createManualRequest(admin, { title: 'Guards! Guards!', author: 'Terry Pratchett', narrator: 'Nigel Planer', language: 'english' });
  assert.equal(req.status, 'downloading');
  assert.equal(req.release.guid, 'BROKEN1');
  failedJobs.add(req.download.ref);
  await R.poll();
  await settle();
  assert.equal(req.status, 'downloading', JSON.stringify(req.message));
  assert.equal(req.release.guid, 'GOOD2');
  assert.deepEqual(req.failedGuids, ['BROKEN1']);
  assert.deepEqual(removed.slice(0, 1), ['SABnzo_1'], 'the failed job is removed from SABnzbd');
  assert.equal(added.length, 2);
});

test('when every usable release has failed, the request is not found and searched again later', async () => {
  const req = state.requests[0];
  failedJobs.add(req.download.ref);
  await R.poll();
  await settle();
  assert.equal(req.status, 'not_found');
  assert.deepEqual(req.failedGuids, ['BROKEN1', 'GOOD2']);
  assert.equal(added.length, 2, 'nothing failed is sent again');
  assert.ok(R.nextSearchAt(req), 'searched again on the schedule');
});

test('after MAX_FAILED_RELEASES replaced releases the next failure leaves the request failed', async () => {
  // the releases are fine again: asked for once more, the first one is taken
  state.requests[0].failedGuids = [];
  const req = await R.createManualRequest(admin, { title: 'Guards! Guards!', author: 'Terry Pratchett', narrator: 'Nigel Planer', language: 'english' });
  assert.equal(req.status, 'downloading');
  // five releases of it have failed before; they are not the ones here, so a sixth would be there
  req.failedGuids = Array.from({ length: R.MAX_FAILED_RELEASES }, (_, i) => `OLD${i}`);
  const sent = added.length;
  failedJobs.add(req.download.ref);
  await R.poll();
  await settle();
  assert.equal(req.status, 'failed');
  assert.equal(req.failedGuids.length, R.MAX_FAILED_RELEASES, 'the sixth is not remembered');
  assert.equal(added.length, sent, 'no other release is sent');
  assert.equal(R.nextSearchAt(req), null, 'not searched again on its own');
});
