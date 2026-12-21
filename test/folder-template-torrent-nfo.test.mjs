// A seeding torrent: with "Keep .nfo files" its .nfo is hardlinked like the audio; without, it is left out
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.LIBRARY_DIR = path.join(tmp, 'library');
process.env.FOLDER_TEMPLATE = '{author}/{year - }{title}';
process.env.KEEP_NFO = 'true';
fs.mkdirSync(process.env.LIBRARY_DIR, { recursive: true });
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const torrents = {};
for (const id of ['r1', 'r2']) {
  const t = path.join(tmp, 'downloads', `Author - Book ${id} [M4B]`, 'CD1');
  fs.mkdirSync(t, { recursive: true });
  for (const f of ['Book.m4b', 'release.nfo', 'Book.sfv']) fs.writeFileSync(path.join(t, f), f);
  torrents[id] = path.dirname(t);
}
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/login')) return new Response('Ok.', { headers: { 'set-cookie': 'SID=x; path=/' } });
  if (u.includes('/torrents/info')) return Response.json(Object.entries(torrents).map(([id, p]) => ({ hash: id, tags: `spokarr-${id}`, state: 'stalledUP', progress: 1, save_path: path.dirname(p), content_path: p })));
  throw new Error('unexpected fetch ' + u);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.qbit, { enabled: true, url: 'http://qbit.test' });
const { poll } = await import('../src/requests.mjs');
const add = (id, title) => state.requests.push({ id, asin: `B00000000${id.slice(1)}`, status: 'downloading', download: { client: 'qbit', ref: `spokarr-${id}` },
  book: { asin: `B00000000${id.slice(1)}`, title, authors: ['Author'], narrators: [], series: [], genres: [], cover: '', release: '2019-01-01' } });

test('FOLDER_TEMPLATE and KEEP_NFO pre-fill the settings', () => {
  assert.deepEqual(state.settings.library, { folderTemplate: '{author}/{year - }{title}', keepNfo: true });
});

test('keepNfo: the .nfo is linked into the book folder, the .sfv is not', async () => {
  add('r1', 'Book One');
  await poll();
  const req = state.requests.find((r) => r.id === 'r1');
  assert.equal(req.status, 'available', JSON.stringify(req.message));
  assert.equal(path.relative(process.env.LIBRARY_DIR, req.path), path.join('Author', '2019 - Book One'));
  assert.deepEqual(fs.readdirSync(req.path).sort(), ['Book.m4b', 'metadata.json', 'release.nfo']);
  assert.equal(fs.statSync(path.join(req.path, 'release.nfo')).ino, fs.statSync(path.join(torrents.r1, 'CD1', 'release.nfo')).ino);
});

test('without keepNfo the torrent\'s .nfo stays out of the library', async () => {
  state.settings.library.keepNfo = false;
  add('r2', 'Book Two');
  await poll();
  const req = state.requests.find((r) => r.id === 'r2');
  assert.equal(req.status, 'available', JSON.stringify(req.message));
  assert.deepEqual(fs.readdirSync(req.path).sort(), ['Book.m4b', 'metadata.json']);
  // the torrent keeps all its files
  assert.deepEqual(fs.readdirSync(path.join(torrents.r2, 'CD1')).sort(), ['Book.m4b', 'Book.sfv', 'release.nfo']);
});
