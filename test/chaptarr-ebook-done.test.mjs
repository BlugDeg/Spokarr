// Chaptarr backend: an ebook of the same book in Chaptarr is not the finished audiobook (#141)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-chaptarr-ebook-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { chaptarrStatus } = await import('../src/chaptarr.mjs');

let files = [];
globalThis.fetch = async (u) => {
  const p = String(u).replace('http://chaptarr.test/api/v1', '');
  if (p === '/book/7') return Response.json({ id: 7, title: 'Wind and Truth', monitored: true, ebookMonitored: true, audiobookMonitored: true });
  if (p.startsWith('/bookfile?bookId=7')) return Response.json(files);
  if (p.startsWith('/queue')) return Response.json({ records: [] });
  throw new Error('network blocked: ' + u);
};
Object.assign(state.settings.chaptarr, { enabled: true, url: 'http://chaptarr.test', apiKey: 'k', rootFolder: '/books/audio', qualityProfileId: 1, metadataProfileId: 1 });
const ebook = { id: 70, bookId: 7, path: '/books/ebooks/Brandon Sanderson/Wind and Truth/Wind and Truth.epub', size: 4e6 };
const audio = { id: 71, bookId: 7, path: '/books/audio/Brandon Sanderson/Wind and Truth/Wind and Truth.m4b', size: 2e9 };

test('only the ebook on disk: not done yet', async () => {
  files = [ebook];
  const s = await chaptarrStatus(7);
  assert.notEqual(s.state, 'done', JSON.stringify(s));
});

test('ebook and audiobook on disk: done, with the audiobook folder', async () => {
  files = [ebook, audio];
  assert.deepEqual(await chaptarrStatus(7), { state: 'done', path: '/books/audio/Brandon Sanderson/Wind and Truth', imported: true });
});

test('a multi-file mp3 audiobook is done', async () => {
  files = [{ id: 72, bookId: 7, path: '/books/audio/A/B/Part 01.MP3' }, { id: 73, bookId: 7, path: '/books/audio/A/B/Part 02.MP3' }];
  assert.equal((await chaptarrStatus(7)).state, 'done');
});
