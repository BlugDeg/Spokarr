// "Request again" must not take over an approved request that is still waiting for its search (#133)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-retake-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { createRequest } = await import('../src/requests.mjs');
const { cached } = await import('../src/util.mjs');
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };

const perms = { request: true, autoApprove: false, manageRequests: false };
state.users.push(
  { id: 'own', username: 'admin', role: 'admin', owner: true, permissions: {} },
  { id: 'ua', username: 'alice', role: 'user', permissions: perms },
  { id: 'ub', username: 'bob', role: 'user', permissions: perms },
);
const later = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
const book = { asin: 'B0PREORDER', title: 'Next Volume', subtitle: '', authors: ['Jane Doe'], narrators: [], minutes: 0, release: later, series: [], language: 'english', abridged: false };
await cached(`book:${state.settings.general.region}:${book.asin}`, 3600e3, async () => book);

beforeEach(() => {
  state.requests.length = 0;
  state.requests.push({ id: 'r1', asin: book.asin, book, status: 'not_found', requestedBy: 'ua', decidedBy: 'own', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', message: { code: 'not_released', params: { date: later } } });
});

test("another user's approved pre-order stays theirs and approved", async () => {
  await assert.rejects(createRequest(state.users.find((u) => u.id === 'ub'), book.asin), (e) => e.code === 'already_requested');
  const r = state.requests[0];
  assert.equal(r.requestedBy, 'ua');
  assert.equal(r.decidedBy, 'own');
  assert.equal(r.status, 'not_found');
});

test('the requester pressing it again does not send it back to pending', async () => {
  await assert.rejects(createRequest(state.users.find((u) => u.id === 'ua'), book.asin), (e) => e.code === 'already_requested');
  assert.equal(state.requests[0].decidedBy, 'own');
});

test('a declined request can still be requested again', async () => {
  Object.assign(state.requests[0], { status: 'declined', message: null });
  const r = await createRequest(state.users.find((u) => u.id === 'ub'), book.asin);
  assert.equal(r.status, 'pending');
  assert.equal(r.requestedBy, 'ub');
});

test('an approved "not found" book that is only searched again now and then can be requested again', async () => {
  state.settings.general.retryHours = 12;
  const past = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  Object.assign(state.requests[0], { book: { ...book, release: past }, message: { code: 'nothing_found' }, searchedAt: new Date().toISOString() });
  const r = await createRequest(state.users.find((u) => u.id === 'ub'), book.asin);
  assert.equal(r.status, 'pending');
  assert.equal(r.requestedBy, 'ub');
});
