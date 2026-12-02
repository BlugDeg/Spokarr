// qBittorrent with "Don't create subfolder": the torrent keeps its folder, the save folder is never imported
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
Object.assign(state.settings.qbit, { enabled: true, url: 'http://qbit.test', username: 'u', password: 'p', category: 'spokarr' });

let added = null;
let torrents = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  if (u.pathname.endsWith('/auth/login')) return new Response('Ok.', { headers: { 'set-cookie': 'SID=abc; path=/' } });
  if (u.pathname.endsWith('/torrents/add')) { added = opts.body; return new Response('Ok.'); }
  if (u.pathname.endsWith('/torrents/info')) return Response.json(torrents);
  return new Response('');
};
const { sendToQbit, qbitStatus } = await import('../src/qbit.mjs');

test('a torrent is added with its own folder, whatever the default layout', async () => {
  await sendToQbit('r1', { link: 'magnet:?xt=urn:btih:abc' });
  assert.equal(added.get('contentLayout'), 'Subfolder');
  assert.equal(added.get('root_folder'), 'true'); // qBittorrent before 4.3.2
});

test('a finished torrent without its own folder is not imported as the book', async () => {
  // what qBittorrent 5.3.1 reports for a multi-file torrent added with "Don't create subfolder"
  torrents = [{ tags: 'spokarr-r1', state: 'stalledUP', progress: 1, save_path: '/downloads/', content_path: '/downloads' }];
  const st = await qbitStatus('spokarr-r1');
  assert.equal(st.state, 'failed');
  assert.notEqual(st.path, '/downloads');
});

test('a torrent in its own folder, or a single file, is imported as before', async () => {
  torrents = [{ tags: 'spokarr-r1', state: 'stalledUP', progress: 1, save_path: '/downloads', content_path: '/downloads/Book' }];
  assert.deepEqual(await qbitStatus('spokarr-r1'), { state: 'done', path: '/downloads/Book', keep: true });
  torrents = [{ tags: 'spokarr-r1', state: 'uploading', progress: 1, save_path: '/downloads', content_path: '/downloads/Book.m4b' }];
  assert.equal((await qbitStatus('spokarr-r1')).path, '/downloads/Book.m4b');
});
