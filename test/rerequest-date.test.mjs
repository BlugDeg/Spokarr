// Requesting a declined book again is a new request with today's date
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
process.env.LIBRARY_DIR = path.join(dir, 'lib');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const product = { asin: 'B000000001', title: 'Dune', authors: [{ name: 'Frank Herbert' }], narrators: [{ name: 'Scott Brick' }], language: 'english', content_delivery_type: 'SinglePartBook', runtime_length_min: 1260 };
globalThis.fetch = async (u) => {
  if (/\/catalog\/products\/B000000001/.test(String(u))) return Response.json({ product });
  if (/\/catalog\/products/.test(String(u))) return Response.json({ products: [product] });
  throw new Error('unexpected ' + u);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const R = await import('../src/requests.mjs');
const carol = { id: 'carol1', username: 'carol', role: 'user', permissions: { request: true, autoApprove: false, manageRequests: false } };
state.users.push(carol);

test('a declined book requested again is dated now and has nothing left over', async () => {
  const june = '2026-06-01T10:00:00.000Z';
  state.requests.push({ id: 'old01', asin: 'B000000001', createdAt: june, updatedAt: june, status: 'declined', requestedBy: 'alice1', decidedBy: 'adm01', progress: 37, stalled: true, eta: '3h',
    book: { asin: 'B000000001', title: 'Dune', authors: ['Frank Herbert'] } });
  const before = Date.now();
  const req = await R.createRequest(carol, 'B000000001');
  assert.equal(req.id, 'old01');
  assert.equal(req.status, 'pending');
  assert.equal(req.requestedBy, 'carol1');
  assert.ok(Date.parse(req.createdAt) >= before, `createdAt ${req.createdAt} is the time of the new request`);
  assert.equal(req.progress, 0);
  assert.equal(req.stalled, false);
});
