// Without a chosen library, Spokarr uses the Audiobookshelf library it imports into (#203)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
process.env.LIBRARY_DIR = '/audiobooks';
process.env.ABS_URL = 'http://abs.test';
process.env.ABS_API_KEY = 'k';
let libraries = [];
const asked = [];
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.endsWith('/api/libraries')) return Response.json({ libraries });
  const m = u.match(/\/api\/libraries\/([^/]+)\//);
  if (m) asked.push(m[1]);
  return Response.json({ results: [] });
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { absItems } = await import('../src/abs.mjs');
const { uncache } = await import('../src/util.mjs');
const lib = (id, mediaType, ...folders) => ({ id, name: id, mediaType, folders: folders.map((fullPath) => ({ fullPath })) });

async function used() {
  asked.length = 0;
  uncache('abs');
  await absItems().catch(() => {});
  return asked[0];
}

test('the book library holding the library mount is used, not the first one', async () => {
  libraries = [lib('pod', 'podcast', '/podcasts'), lib('ebooks', 'book', '/ebooks'), lib('audio', 'book', '/audiobooks/')];
  assert.equal(await used(), 'audio');
  state.settings.abs.libraryMount = '/mnt/media/audiobooks/spokarr'; // Spokarr imports into a sub-folder
  libraries = [lib('ebooks', 'book', '/mnt/media/ebooks'), lib('audio', 'book', '/mnt/media/old', '/mnt/media/audiobooks')];
  assert.equal(await used(), 'audio');
});

test('no library holds the mount: the first book library as before; a chosen one always wins', async () => {
  state.settings.abs.libraryMount = '/elsewhere';
  libraries = [lib('pod', 'podcast', '/podcasts'), lib('ebooks', 'book', '/ebooks'), lib('audio', 'book', '/audiobooks')];
  assert.equal(await used(), 'ebooks');
  state.settings.abs.libraryMount = '/audiobooks';
  state.settings.abs.libraryId = 'ebooks';
  assert.equal(await used(), 'ebooks');
  state.settings.abs.libraryId = '';
});
