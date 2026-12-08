// SABnzbd 4.x answers as seen in a lab with SABnzbd 4.5.1: an encrypted RAR paused by SABnzbd (#251),
// a job only in the archived history (#252), and the whole queue paused (#253)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-sab-real-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'audiobooks' });
let queue = { status: 'Idle', paused: false, slots: [] };
let history = [];
let archive = [];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  const mode = url.searchParams.get('mode');
  if (mode === 'queue') return Response.json({ queue });
  if (mode === 'history') return Response.json({ history: { slots: url.searchParams.get('archive') === '1' ? archive : history, noofslots: 0, version: '4.5.1' } });
  throw new Error('unexpected ' + url);
};
const { sabStatus } = await import('../src/sab.mjs');

test('a job SABnzbd paused for an encrypted RAR has failed', async () => {
  queue = { status: 'Idle', paused: false, slots: [{ nzo_id: 'SABnzbd_nzo_oh06_a9i', filename: 'Lab Author - Locked Book', cat: 'audiobooks', status: 'Paused', labels: ['ENCRYPTED'], percentage: '62', timeleft: '0:00:00' }] };
  const st = await sabStatus('SABnzbd_nzo_oh06_a9i');
  assert.equal(st.state, 'failed');
  assert.match(st.message, /encrypted/i);
});

test('a job paused by hand (no ENCRYPTED label) is still just paused', async () => {
  queue = { status: 'Idle', paused: false, slots: [{ nzo_id: 'n1', status: 'Paused', labels: [], percentage: '40', timeleft: '0:10:00' }] };
  const st = await sabStatus('n1');
  assert.equal(st.state, 'downloading');
  assert.equal(st.paused, true);
});

test('a finished job that is only in the archived history is done', async () => {
  queue = { status: 'Idle', paused: false, slots: [] };
  history = [];
  archive = [{ nzo_id: 'SABnzbd_nzo_hqqq_sq4', name: 'Lab Author - Archive Book', category: 'audiobooks', status: 'Completed', storage: '/downloads/complete/audiobooks/Lab Author - Archive Book/Archive Book.mp3', fail_message: '' }];
  assert.deepEqual(await sabStatus('SABnzbd_nzo_hqqq_sq4'), { state: 'done', path: '/downloads/complete/audiobooks/Lab Author - Archive Book/Archive Book.mp3' });
  archive = [];
  assert.equal((await sabStatus('SABnzbd_nzo_gone')).state, 'missing');
});

test('the whole queue paused: the job is paused, without "0:00:00 left"', async () => {
  queue = { status: 'Paused', paused: true, paused_all: false, timeleft: '0:00:00', slots: [{ nzo_id: 'SABnzbd_nzo_1gzhxzg5', status: 'Queued', percentage: '0', timeleft: '0:00:00', priority: 'Normal' }] };
  const st = await sabStatus('SABnzbd_nzo_1gzhxzg5');
  assert.equal(st.paused, true);
  assert.equal(st.eta, '');
});

test("the ENCRYPTED label in SABnzbd's own language (German, French) also fails the download", async () => {
  for (const label of ['VERSCHLÜSSELT', 'CRYPTÉ']) {
    queue = { status: 'Idle', paused: false, slots: [{ nzo_id: 'SABnzbd_nzo_oh06_a9i', filename: 'Lab Author - Locked Book', cat: 'audiobooks', status: 'Paused', labels: [label], percentage: '62', timeleft: '0:00:00' }] };
    const st = await sabStatus('SABnzbd_nzo_oh06_a9i');
    assert.equal(st.state, 'failed', label);
  }
});
