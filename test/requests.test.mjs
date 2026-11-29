import { TMP, state } from './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { flattenSingleFolder, nextSearchAt, releaseLater } from '../src/requests.mjs';

let n = 0;
async function tree(files) {
  const dir = path.join(TMP, 'flat' + n++);
  for (const f of files) {
    await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true });
    await fs.writeFile(path.join(dir, f), 'x');
  }
  return dir;
}
const list = async (dir) => (await fs.readdir(dir, { recursive: true })).map((f) => f.split(path.sep).join('/')).sort();

test('a wrapper folder moves up', async () => {
  const d = await tree(['[M4B] Andy Weir - Project Hail Mary/01.m4b', '[M4B] Andy Weir - Project Hail Mary/cover.jpg', 'release.nfo']);
  await flattenSingleFolder(d);
  assert.deepEqual(await list(d), ['01.m4b', 'cover.jpg', 'release.nfo']);
});
test('nested wrappers move up too', async () => {
  const d = await tree(['_/Book/CD1/01.mp3', '_/Book/CD2/01.mp3']);
  await flattenSingleFolder(d);
  assert.deepEqual(await list(d), ['CD1', 'CD1/01.mp3', 'CD2', 'CD2/01.mp3']);
});
test('an inner entry with the same name as the wrapper', async () => {
  const d = await tree(['Book/Book/01.mp3', 'Book/Book/02.mp3']);
  await flattenSingleFolder(d);
  // "Book/Book" moves up once, then "Book" is the only folder again and moves up as well
  assert.deepEqual(await list(d), ['01.mp3', '02.mp3']);
});
test('several entries stay as they are', async () => {
  const d = await tree(['CD1/01.mp3', 'CD2/01.mp3']);
  await flattenSingleFolder(d);
  assert.deepEqual(await list(d), ['CD1', 'CD1/01.mp3', 'CD2', 'CD2/01.mp3']);
});
test('a single file stays', async () => {
  const d = await tree(['book.m4b']);
  await flattenSingleFolder(d);
  assert.deepEqual(await list(d), ['book.m4b']);
});

const day = 86400e3;
const iso = (t) => new Date(t).toISOString();
const req = (over = {}) => ({ status: 'not_found', decidedBy: 'admin', book: { title: 'X', release: '2020-01-01' }, searchedAt: iso(Date.now() - 3600e3), ...over });

test('releaseLater: only books still to come', () => {
  assert.equal(releaseLater({ release: '2020-01-01' }), null);
  assert.equal(releaseLater({ release: iso(Date.now() + 10 * day).slice(0, 10) }) > Date.now(), true);
  assert.equal(releaseLater({ release: iso(Date.now() + 10 * day), manual: true }), null);
  assert.equal(releaseLater({}), null);
});

test('nextSearchAt: searched again after the set hours', () => {
  const r = req();
  assert.equal(nextSearchAt(r), Date.parse(r.searchedAt) + 12 * 3600e3);
  state.settings.general.retryHours = 2;
  try { assert.equal(nextSearchAt(r), Date.parse(r.searchedAt) + 2 * 3600e3); } finally { delete state.settings.general.retryHours; }
});
test('nextSearchAt: a pre-order waits for its release date', () => {
  const date = iso(Date.now() + 30 * day).slice(0, 10);
  assert.equal(nextSearchAt(req({ book: { title: 'X', release: date } })), Date.parse(date + 'T00:00:00Z'));
});
test('nextSearchAt: no automatic search', () => {
  assert.equal(nextSearchAt(req({ status: 'downloading' })), null);
  assert.equal(nextSearchAt(req({ decidedBy: null })), null, 'not approved yet');
  assert.equal(nextSearchAt(req({ message: { code: 'chosen_gone' } })), null);
  state.settings.general.retryHours = 0;
  try { assert.equal(nextSearchAt(req()), null, 'turned off'); } finally { delete state.settings.general.retryHours; }
});
