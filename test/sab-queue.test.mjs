// SABnzbd: a job far back in a long queue is still found (#41)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test:8080', apiKey: 'k' });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Fake SABnzbd API, answering like SABnzbd 4.5: "limit" pages the queue, "nzo_ids" filters it.
// `honorsFilter: false` plays an older version that ignores nzo_ids.
const queue = Array.from({ length: 250 }, (_, i) => ({ nzo_id: `SABnzbd_nzo_${i}`, percentage: '12', status: 'Queued', timeleft: '1:00:00' }));
let honorsFilter = true;
globalThis.fetch = async (u) => {
  const p = new URL(u).searchParams;
  const json = (d) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } });
  if (p.get('mode') === 'queue') {
    let slots = queue;
    if (honorsFilter && p.get('nzo_ids')) slots = slots.filter((s) => p.get('nzo_ids').split(',').includes(s.nzo_id));
    if (p.get('limit')) slots = slots.slice(0, Number(p.get('limit')));
    return json({ queue: { slots } });
  }
  if (p.get('mode') === 'history') return json({ history: { slots: [] } });
  throw new Error('unexpected ' + u);
};
const { sabStatus } = await import('../src/sab.mjs');

test('a job queued behind 200 others is downloading, not missing', async () => {
  const st = await sabStatus('SABnzbd_nzo_230');
  assert.equal(st.state, 'downloading');
  assert.equal(st.queued, true);
});

test('a SABnzbd that ignores nzo_ids still finds the job', async () => {
  honorsFilter = false;
  try {
    assert.equal((await sabStatus('SABnzbd_nzo_230')).state, 'downloading');
    assert.equal((await sabStatus('SABnzbd_nzo_3')).progress, 12);
  } finally {
    honorsFilter = true;
  }
});

test('a job in neither queue nor history is still missing', async () => {
  assert.equal((await sabStatus('SABnzbd_nzo_gone')).state, 'missing');
});
