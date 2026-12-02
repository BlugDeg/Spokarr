// NZBGet progress and ETA leave out paused files (par2 repair volumes), as NZBGet's web UI does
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
Object.assign(state.settings.nzbget, { enabled: true, url: 'http://nzbget.test', username: 'u', password: 'p' });

let group = {};
globalThis.fetch = async (u, opts = {}) => {
  const { method } = JSON.parse(opts.body || '{}');
  const result = method === 'listgroups' ? [group] : method === 'status' ? { DownloadRate: 1024 * 1024, DownloadPaused: false } : [];
  return Response.json({ result });
};
const { nzbgetStatus } = await import('../src/nzbget.mjs');

test('a job whose remaining data is only paused par2 files is at 100 %', async () => {
  group = { NZBID: 7, Status: 'DOWNLOADING', FileSizeMB: 1000, RemainingSizeMB: 200, PausedSizeMB: 200 };
  const st = await nzbgetStatus('7');
  assert.equal(st.progress, 100);
  assert.equal(st.eta, '');
});

test('progress and ETA count only the files that are downloaded', async () => {
  group = { NZBID: 7, Status: 'DOWNLOADING', FileSizeMB: 1000, RemainingSizeMB: 600, PausedSizeMB: 200 };
  const st = await nzbgetStatus('7');
  assert.equal(st.progress, 50); // 400 of 800 MB
  assert.equal(st.eta, '0:06:40'); // 400 MB at 1 MB/s
});

test('a group paused by hand keeps its real progress', async () => {
  group = { NZBID: 7, Status: 'PAUSED', FileSizeMB: 1000, RemainingSizeMB: 600, PausedSizeMB: 600 };
  const st = await nzbgetStatus('7');
  assert.equal(st.progress, 40); // 400 of 1000 MB, not 100 %
  assert.equal(st.paused, true);
});
