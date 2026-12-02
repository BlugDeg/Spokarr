// qBittorrent starts what Spokarr adds, even when it is set to add torrents stopped (#215)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-qbs-'));
process.env.DATA_DIR = dir;
process.env.LIBRARY_DIR = path.join(dir, 'lib');
const { loadState, state } = await import('../src/store.mjs');
await loadState();
state.settings.qbit = { enabled: true, url: 'http://qbit.test', username: 'a', password: 'b', category: 'spokarr' };
state.settings.sab.enabled = false;
let fields = null;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  if (u.hostname !== 'qbit.test') throw new Error('blocked ' + u);
  if (u.pathname.endsWith('/auth/login')) return new Response('Ok.', { headers: { 'set-cookie': 'SID=abc; path=/' } });
  if (u.pathname.endsWith('/torrents/add')) { fields = Object.fromEntries(opts.body.entries()); return new Response('Ok.'); }
  return new Response('', { status: 404 });
};
const { startClientDownload } = await import('../src/downloads.mjs');

test('torrents are added started for qBittorrent 4.x and 5.x', async () => {
  const req = { id: 'r1', asin: 'B000000001', book: { title: 'Example', authors: ['A'] } };
  await startClientDownload(req, { link: 'magnet:?xt=urn:btih:' + 'a'.repeat(40), protocol: 'torrent' });
  assert.equal(fields.paused, 'false'); // 4.x
  assert.equal(fields.stopped, 'false'); // 5.x
  assert.equal(fields.category, 'spokarr');
});
