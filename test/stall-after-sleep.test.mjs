// No false "stalled" alert after Spokarr was stopped or the host slept; a real stall is still found (#169)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-sleep-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { poll } = await import('../src/requests.mjs');

let pct = 40;
const sent = [];
globalThis.fetch = async (u, o) => {
  const url = new URL(String(u));
  if (url.hostname === 'sab.test') return Response.json({ queue: { slots: [{ nzo_id: 'N1', percentage: String(pct), timeleft: '0:20:00', status: 'Downloading' }] } });
  if (url.hostname === 'ntfy.test') { sent.push(JSON.parse(o.body).title); return Response.json({}); }
  throw new Error('network blocked: ' + u);
};
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
state.settings.notifications.ntfy = { enabled: true, server: 'http://ntfy.test', topic: 't', token: '', events: ['stalled'] };
state.settings.general.stallHours = 6;
state.settings.abs.url = '';
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const settle = () => new Promise((r) => setTimeout(r, 20));
const request = (id, extra = {}) => {
  state.requests = [{ id, asin: 'B000000001', status: 'downloading', requestedBy: 'u0', createdAt: new Date().toISOString(),
    book: { asin: 'B000000001', title: 'Dune', authors: ['Frank Herbert'], narrators: [], series: [], genres: [] }, download: { client: 'sab', ref: 'N1' }, ...extra }];
  sent.length = 0;
  return state.requests[0];
};

test('a 7 h gap between two polls (host asleep) is not a stall', async () => {
  const r = request('r1');
  pct = 40; await poll();
  shift += 15e3; pct = 41; await poll();
  shift += 7 * 3600e3; // the NAS sleeps, SABnzbd with it
  await poll(); await settle();
  assert.ok(!r.stalled);
  assert.deepEqual(sent, []);
});

test('the first poll after a restart does not judge a stall from before it', async () => {
  // saved before the restart: last progress 7 h ago, this process never looked at it
  const r = request('r2', { progress: 41, lastProgress: 41, progressAt: Date.now() - 7 * 3600e3 });
  pct = 41; await poll(); await settle();
  assert.ok(!r.stalled);
  assert.deepEqual(sent, []);
});

test('no progress over 6 h of regular polls is still a stall', async () => {
  const r = request('r3');
  pct = 50; await poll();
  for (let i = 0; i < 45; i++) { shift += 9 * 60e3; await poll(); } // a look every 9 minutes, no progress
  await settle();
  assert.equal(r.stalled, true);
  assert.equal(sent.length, 1);
});
