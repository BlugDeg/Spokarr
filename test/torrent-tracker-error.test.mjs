// A torrent the tracker refuses shows the tracker's reason instead of a silent 0 % (#259).
// Answers as seen from Transmission 4.1.4 and Deluge 2.2.0 in a lab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-tracker-err-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.transmission, { enabled: true, url: 'http://tr.test:9091', username: '', password: '' });
Object.assign(state.settings.deluge, { enabled: true, url: 'http://de.test:8112', password: 'p' });
let tr, de;
globalThis.fetch = async (u, o) => {
  const url = String(u);
  if (url.startsWith('http://tr.test')) return Response.json({ result: 'success', arguments: { torrents: [tr] } });
  if (url.startsWith('http://de.test')) {
    const { method, id } = JSON.parse(o.body);
    const result = method === 'auth.login' || method === 'web.connected' ? true : method === 'core.get_torrent_status' ? de : null;
    return new Response(JSON.stringify({ id, result, error: null }), { headers: { 'content-type': 'application/json', 'set-cookie': '_session_id=x; Path=/json' } });
  }
  throw new Error('blocked ' + url);
};
const { transmissionStatus } = await import('../src/transmission.mjs');
const { delugeStatus } = await import('../src/deluge.mjs');

test('Transmission: a tracker refusal (error 2) is shown', async () => {
  tr = { hashString: 'h', name: 'Lab Author - Book Five', error: 2, errorString: 'Unregistered torrent', eta: -2, percentDone: 0, leftUntilDone: 1, status: 4 };
  const st = await transmissionStatus('h');
  assert.equal(st.state, 'downloading');
  assert.equal(st.message, 'Unregistered torrent');
  tr = { ...tr, error: 0, errorString: '' };
  assert.equal((await transmissionStatus('h')).message, undefined);
});

test('Deluge: a tracker refusal ("Error: …" in tracker_status) is shown', async () => {
  de = { name: 'Lab Author - Book Five', progress: 0, state: 'Downloading', message: 'OK', tracker_status: 'Error: Unregistered torrent', eta: 0, total_wanted: 1, total_done: 0 };
  const st = await delugeStatus('h');
  assert.equal(st.state, 'downloading');
  assert.equal(st.message, 'Unregistered torrent');
  de = { ...de, tracker_status: 'Announce OK' };
  assert.equal((await delugeStatus('h')).message, undefined);
});
