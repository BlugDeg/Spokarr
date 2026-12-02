// Titles and names in non-Latin scripts (Japanese, Chinese, Cyrillic, Greek) can match releases,
// Chaptarr books and list entries; ø, æ, ł … match their plain spelling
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
state.settings.general.region = 'jp';
const { norm } = await import('../src/util.mjs');
const { matchScore } = await import('../src/chaptarr.mjs');
const { scoreRelease } = await import('../src/indexers.mjs');
const { findAudiobook } = await import('../src/watch.mjs');

test('norm keeps the letters of every script', () => {
  assert.equal(norm('Мастер и Маргарита'), 'мастер и маргарита');
  assert.equal(norm('Η Οδύσσεια'), 'η οδυσσεια');
  assert.equal(norm('三体'), '三体');
  assert.equal(norm('がっこうぐらし！'), norm('がっこうぐらし'));
  assert.equal(norm('Jo Nesbø'), 'jo nesbo');
  assert.equal(norm('Łódź'), 'lodz');
  // Latin text as before
  assert.equal(norm('Kürk Mantolu Madonna'), 'kuerk mantolu madonna');
  assert.equal(norm("The Hitchhiker's Guide – Part 1"), 'the hitchhiker s guide part 1');
});

test('a release named after a Japanese book matches it', () => {
  const book = { title: 'ノルウェイの森', authors: ['村上 春樹'], narrators: ['妻夫木 聡'], language: 'japanese', minutes: 900 };
  const r = scoreRelease(book, { title: 'ノルウェイの森 村上 春樹 妻夫木 聡 m4b', size: 900 * 1048576, protocol: 'usenet' });
  assert.ok(!r.minus.includes('title_mismatch'), JSON.stringify(r));
  assert.ok(r.plus.includes('narrator'), JSON.stringify(r));
});

test('a different Japanese book is still a title mismatch', () => {
  const book = { title: 'ノルウェイの森', authors: ['村上 春樹'], narrators: [], language: 'japanese', minutes: 900 };
  const r = scoreRelease(book, { title: '海辺のカフカ 村上 春樹', size: 900 * 1048576, protocol: 'usenet' });
  assert.ok(r.minus.includes('title_mismatch'));
});

test('Chaptarr: the identical book matches, in Cyrillic and Chinese', () => {
  for (const [title, author] of [['Мастер и Маргарита', 'Михаил Булгаков'], ['三体', '刘慈欣']]) {
    assert.ok(matchScore({ title, authors: [author] }, { title, author: { authorName: author } }) > 0, title);
  }
  assert.ok(!(matchScore({ title: '三体', authors: ['刘慈欣'] }, { title: '球状闪电', author: { authorName: '刘慈欣' } }) > 0), 'another book');
});

test('a reading-list entry finds its Japanese Audible edition', async () => {
  globalThis.fetch = async () => Response.json({ products: [{ asin: 'B0JP000001', title: 'ノルウェイの森', authors: [{ name: '村上 春樹' }],
    narrators: [{ name: '妻夫木 聡' }], language: 'japanese', content_delivery_type: 'SinglePartBook' }] });
  const found = await findAudiobook('ノルウェイの森', '村上 春樹');
  assert.equal(found?.asin ?? found, 'B0JP000001');
});
