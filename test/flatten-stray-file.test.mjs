// A stray file beside the wrapper folder does not stop the flatten (#195)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-flat-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-flat-lib-'));
const { flattenSingleFolder } = await import('../src/requests.mjs');

function release(stray) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-flat-book-'));
  fs.mkdirSync(path.join(dest, '[M4B] Author - Title'));
  fs.writeFileSync(path.join(dest, '[M4B] Author - Title', 'Title.m4b'), 'audio');
  fs.writeFileSync(path.join(dest, '[M4B] Author - Title', 'cover.jpg'), 'img');
  if (stray) fs.writeFileSync(path.join(dest, stray), 'x');
  return dest;
}

for (const stray of ['Thumbs.db', 'desktop.ini', 'Torrent downloaded from Example.txt']) {
  test(`flattens a wrapper folder with "${stray}" beside it`, async () => {
    const dest = release(stray);
    await flattenSingleFolder(dest);
    assert.ok(fs.existsSync(path.join(dest, 'Title.m4b')), 'audio moved up into the book folder');
    assert.ok(fs.existsSync(path.join(dest, 'cover.jpg')));
    assert.ok(!fs.existsSync(path.join(dest, '[M4B] Author - Title')));
  });
}

test('does not flatten when the book has its own files beside a folder', async () => {
  const dest = release('Intro.mp3'); // audio at the top level: the folder is part of the book
  await flattenSingleFolder(dest);
  assert.ok(fs.existsSync(path.join(dest, '[M4B] Author - Title', 'Title.m4b')));
  assert.ok(fs.existsSync(path.join(dest, 'Intro.mp3')));
});

test('a plain wrapper is still flattened', async () => {
  const dest = release(null);
  await flattenSingleFolder(dest);
  assert.deepEqual(fs.readdirSync(dest).sort(), ['Title.m4b', 'cover.jpg']);
});
