// Remote path mapping, including download clients that run on Windows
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
const { mapPath } = await import('../src/downloads.mjs');
const map = (from, to, p) => { Object.assign(state.settings.qbit, { pathFrom: from, pathTo: to }); return mapPath('qbit', p); };

test('Windows paths of the download client are mapped', () => {
  assert.equal(map('D:\\Torrents', '/downloads', 'D:\\Torrents\\Book'), '/downloads/Book');
  // Deluge and Transmission join the folder and the name with "/"; drive letters ignore case
  assert.equal(map('D:\\Torrents\\', '/downloads', 'd:\\torrents/Book Name'), '/downloads/Book Name');
  assert.equal(map('d:/torrents', '/downloads', 'D:\\Torrents\\Sub\\Book'), '/downloads/Sub/Book');
  assert.equal(map('\\\\nas\\media', '/mnt/media', '\\\\NAS\\Media\\x\\y'), '/mnt/media/x/y');
});

test('"/" as the client path maps everything', () => {
  assert.equal(map('/', '/data', '/Book'), '/data/Book');
});

test('Linux paths behave as before', () => {
  assert.equal(map('/data/torrents', '/downloads', '/data/torrents/Book'), '/downloads/Book');
  assert.equal(map('/data/torrents/', '/downloads/', '/data/torrents'), '/downloads');
  assert.equal(map('/data/torrents', '/downloads', '/data/torrentsX/Book'), '/data/torrentsX/Book');
  assert.equal(map('/Data', '/x', '/data/Book'), '/data/Book', 'Linux paths keep their case');
  assert.equal(map('', '/x', '/data/Book'), '/data/Book', 'no mapping set');
});
