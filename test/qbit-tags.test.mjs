// qBittorrent: a new download of a request must not be confused with an earlier torrent of it (#30)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.qbit, { enabled: true, url: 'http://qbit.test', username: 'u', password: 'p', category: '' });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Fake qBittorrent Web API: torrents/info?tag=… returns the torrents with exactly that tag, like qBittorrent
let torrents = [];
const deleted = [];
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u);
  const json = (d) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } });
  if (url.pathname.endsWith('/auth/login')) return new Response('Ok.', { headers: { 'set-cookie': 'SID=abc; path=/' } });
  if (url.pathname.endsWith('/torrents/add')) {
    torrents.push({ hash: `h${torrents.length}`, tags: o.body.get('tags'), state: 'downloading', progress: 0.02, eta: 600 });
    return new Response('Ok.');
  }
  if (url.pathname.endsWith('/torrents/info')) {
    const tag = url.searchParams.get('tag');
    return json(torrents.filter((t) => t.tags.split(',').map((s) => s.trim()).includes(tag)));
  }
  if (url.pathname.endsWith('/torrents/delete')) { deleted.push(...new URLSearchParams(String(o.body)).get('hashes').split('|')); return new Response(''); }
  throw new Error('unexpected request ' + u);
};
const { clientStatus, removeClientDownload, startClientDownload } = await import('../src/downloads.mjs');
const rel = { protocol: 'torrent', link: 'magnet:?xt=urn:btih:new' };

test('a new release for an available book is not confused with its old, seeding torrent', async () => {
  // imported earlier by an older version, still seeding under the per-request tag
  torrents = [{ hash: 'old', tags: 'spokarr-r1', state: 'stalledUP', progress: 1, content_path: '/downloads/Old.Edition' }];
  const download = await startClientDownload({ id: 'r1', book: {} }, rel);
  const st = await clientStatus(download);
  assert.equal(st.state, 'downloading');
  assert.equal(st.progress, 2);
  // downloads from older versions are still found by their tag
  assert.equal((await clientStatus({ client: 'qbit', ref: 'spokarr-r1' })).state, 'done');
});

test('every download of a request gets its own tag, and removing one leaves the others', async () => {
  torrents = [];
  deleted.length = 0;
  const first = await startClientDownload({ id: 'r2', book: {} }, rel);
  torrents[0].state = 'error';
  const second = await startClientDownload({ id: 'r2', book: {} }, rel);
  assert.notEqual(first.ref, second.ref);
  assert.match(second.ref, /^spokarr-r2-/);
  // before: the retry saw the first torrent's "error" and failed at once
  assert.equal((await clientStatus(second)).state, 'downloading');
  await removeClientDownload(second);
  assert.deepEqual(deleted, [torrents[1].hash]);
});
