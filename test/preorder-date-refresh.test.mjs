// A pre-order follows Audible's current release date, not the one stored with the request (#205)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-pre-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-pre-lib-'));
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const release = {};
let searched = 0;
globalThis.fetch = async (u) => {
  u = String(u);
  const m = u.match(/\/1\.0\/catalog\/products\/(B0[A-Z0-9]+)/);
  if (m && release[m[1]]) {
    return Response.json({ product: { asin: m[1], title: `Future Book ${m[1]}`, authors: [{ name: 'Some Author' }], narrators: [{ name: 'N' }], release_date: release[m[1]], language: 'english', runtime_length_min: 600 } });
  }
  if (u.startsWith('http://ix.local/')) { searched++; return new Response('<rss><channel></channel></rss>'); }
  throw new Error('blocked ' + u);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { createRequest, approveRequest, poll } = await import('../src/requests.mjs');
const { uncache } = await import('../src/util.mjs');
state.settings.indexers = [{ id: 'x', name: 'ix', url: 'http://ix.local', apiKey: 'k', categories: '3030', enabled: true }];
const admin = { id: 'u1', username: 'admin', role: 'admin', permissions: {} };
state.users.push(admin);

test('"Search again" searches a pre-order that Audible now lists as released', async () => {
  release.B0PREA = day(120);
  const req = await createRequest(admin, 'B0PREA');
  assert.equal(req.message.code, 'not_released');
  release.B0PREA = day(-1); // came out early
  uncache('book:');
  searched = 0;
  await approveRequest(admin, req.id);
  assert.ok(searched > 0, 'the indexers were asked');
  assert.equal(req.book.release.slice(0, 10), day(-1));
  assert.notEqual(req.message?.code, 'not_released');
});

test('a moved-out date is shown and waited for', async () => {
  release.B0PREB = day(30);
  const req = await createRequest(admin, 'B0PREB');
  release.B0PREB = day(90);
  uncache('book:');
  await approveRequest(admin, req.id);
  assert.deepEqual(req.message, { code: 'not_released', params: { date: day(90) } });
});

test('the daily check picks up a date that moved earlier', async () => {
  release.B0PREC = day(60);
  const req = await createRequest(admin, 'B0PREC');
  req.releaseCheckedAt = new Date(Date.now() - 25 * 3600e3).toISOString();
  release.B0PREC = day(-2);
  uncache('book:');
  await poll();
  // the search round may run in the background
  for (let i = 0; i < 100 && req.book.release.slice(0, 10) !== day(-2); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(req.book.release.slice(0, 10), day(-2), 'the stored date was updated');
});
