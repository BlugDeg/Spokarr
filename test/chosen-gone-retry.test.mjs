// When the release picked with a request is gone, Retry searches for another one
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
let releases = [{ title: 'Terry Pratchett - Guards Guards - read by Nigel Planer - unabridged', guid: 'OLD1', size: 300e6 }];
const added = [];
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.startsWith('http://ix.test')) return new Response(xml(releases));
  if (u.startsWith('http://sab.test') && u.includes('mode=addurl')) { added.push(new URL(u).searchParams.get('name')); return Response.json({ status: true, nzo_ids: ['SABnzo_1'] }); }
  throw new Error('unexpected ' + u);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
state.settings.indexers = [{ id: 'ix1', name: 'IX', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
const R = await import('../src/requests.mjs');
const admin = { id: 'adm01', username: 'admin', role: 'admin', permissions: {} };
const bob = { id: 'bob01', username: 'bob', role: 'user', permissions: { request: true, autoApprove: false, manageRequests: false } };
state.users.push(admin, bob);

test('the picked release is gone: the first approval says so, Retry downloads another', async () => {
  const req = await R.createManualRequest(bob, { title: 'Guards! Guards!', author: 'Terry Pratchett', narrator: 'Nigel Planer', language: 'english', guid: 'OLD1' });
  assert.equal(req.chosenGuid, 'OLD1');
  // the indexer drops OLD1 before approval; a new upload of the same reading appears
  releases = [{ title: 'Terry Pratchett - Guards Guards - read by Nigel Planer - unabridged', guid: 'NEW2', size: 320e6 }];
  await R.approveRequest(admin, req.id);
  assert.equal(req.status, 'not_found');
  assert.equal(req.message?.code, 'chosen_gone');
  // "Retry" on the Requests page approves again without a release
  await R.approveRequest(admin, req.id);
  assert.equal(req.status, 'downloading');
  assert.equal(req.release?.guid, 'NEW2');
  assert.equal(added.length, 1);
});
