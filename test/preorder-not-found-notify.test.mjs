// A pre-order that finds nothing on its release date tells the requester, once (#233)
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
const sent = [];
let searches = 0;
globalThis.fetch = async (u, opts = {}) => {
  const url = new URL(String(u));
  if (url.hostname === 'ix.test') { searches++; return new Response('<rss><channel></channel></rss>'); }
  if (url.hostname === 'ntfy.test') { sent.push(JSON.parse(opts.body).title); return new Response('{}'); }
  return Response.json({ queue: { slots: [] }, history: { slots: [] } });
};
const { approveRequest, poll } = await import('../src/requests.mjs');
state.settings.general.retryHours = 12;
state.settings.indexers = [{ id: 'i1', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
state.settings.abs.url = '';
state.settings.notifications.ntfy = { enabled: true, server: 'http://ntfy.test', topic: 't', token: '', events: ['approved', 'failed'] };
state.users.push({ id: 'adm', username: 'admin', role: 'admin', permissions: {} }, { id: 'bob', username: 'bob', role: 'user', permissions: { request: true } });
const in3days = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const req = { id: 'r1', asin: 'B0PREORDE3', status: 'pending', requestedBy: 'bob', createdAt: new Date().toISOString(),
  book: { asin: 'B0PREORDE3', title: 'Future Book', authors: ['A Writer'], narrators: [], series: [], release: in3days, language: 'english' } };
state.requests.push(req);
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 10)); };

test('nothing found on the release date: one "failed" notification, not one per later round', async (t) => {
  await approveRequest(state.users[0], 'r1');
  await settle();
  assert.equal(req.message?.code, 'not_released');
  assert.equal(sent.length, 0, 'nothing sent while it is a pre-order');

  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 4 * 864e5);
  await poll();
  await settle();
  assert.equal(searches, 1, 'searched on the release date');
  assert.equal(req.message?.code, 'nothing_found');
  assert.equal(sent.length, 1, `the requester is told (${JSON.stringify(sent)})`);

  Date.now.mock.mockImplementation(() => now + 6 * 864e5);
  await poll();
  await settle();
  assert.equal(searches, 2, 'searched again later');
  assert.equal(sent.length, 1, 'later failed searches send nothing more');
});
