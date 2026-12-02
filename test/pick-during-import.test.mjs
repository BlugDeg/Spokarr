// A release picked while the book is being imported is refused, not started and then lost (#155)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-pick-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { approveRequest } = await import('../src/requests.mjs');

const added = [];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.hostname === 'ix.test') return new Response(`<?xml version="1.0"?><rss xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><item><title>Andy Weir - Project Hail Mary - Ray Porter Unabridged M4B</title><guid>g2</guid><link>http://ix.test/get/g2</link><enclosure url="http://ix.test/get/g2" length="900000000" type="application/x-nzb"/><newznab:attr name="size" value="900000000"/><newznab:attr name="category" value="3030"/></item></channel></rss>`);
  if (url.hostname === 'sab.test') {
    if (url.searchParams.get('mode') === 'addurl') { added.push(url.searchParams.get('name')); return Response.json({ status: true, nzo_ids: ['SABnzbd_nzo_2'] }); }
    return Response.json({ status: true, queue: { slots: [] }, history: { slots: [] } });
  }
  throw new Error('network blocked: ' + u);
};
state.settings.indexers = [{ id: 'i', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
state.settings.abs.url = '';
const admin = { id: 'adm', username: 'admin', role: 'admin', permissions: {} };
state.users.push(admin);
const book = (asin) => ({ asin, title: 'Project Hail Mary', subtitle: '', authors: ['Andy Weir'], narrators: ['Ray Porter'], series: [], minutes: 970, language: 'english', abridged: false, genres: [], release: '2021-05-04' });
const add = (id, status) => {
  const r = { id, asin: `B00000000${id.slice(1)}`, book: book(`B00000000${id.slice(1)}`), status, progress: status === 'processing' ? 100 : 40, requestedBy: 'adm', createdAt: new Date().toISOString(),
    download: { client: 'sab', ref: 'SABnzbd_nzo_1' }, release: { title: 'Andy Weir - Project Hail Mary', guid: 'g1', size: 9e8, indexer: 'Ix', protocol: 'usenet' } };
  state.requests.push(r);
  return r;
};

test('a release picked while the book is being imported is refused', async () => {
  added.length = 0;
  const r = add('r1', 'processing');
  await assert.rejects(approveRequest(admin, 'r1', 'g2'), (e) => e.status === 409);
  assert.equal(r.status, 'processing');
  assert.deepEqual(r.download, { client: 'sab', ref: 'SABnzbd_nzo_1' });
  assert.deepEqual(added, []);
});

test('a release can still be picked for a running download', async () => {
  added.length = 0;
  const r = add('r2', 'downloading');
  await approveRequest(admin, 'r2', 'g2');
  assert.equal(r.status, 'downloading');
  assert.equal(r.release.guid, 'g2');
  assert.deepEqual(added, ['http://ix.test/get/g2']);
});
