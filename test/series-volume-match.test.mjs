// Another volume of the same series is not the requested book (#175)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-vol-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { matchScore } = await import('../src/chaptarr.mjs');
const { scoreRelease } = await import('../src/indexers.mjs');

const book = (title, extra = {}) => ({ asin: 'B000000002', title, subtitle: '', authors: ['Rhaegar'], narrators: ['Annie Ellicott'], series: [], genres: [], minutes: 900, language: 'english', ...extra });
const cand = (title, author = 'Rhaegar') => ({ title, author: { authorName: author } });
const rel = (title) => ({ title, size: 600 * 1048576, protocol: 'usenet' });

test('Chaptarr / reading lists: another volume scores 0, the right one still matches', () => {
  assert.equal(matchScore(book('Azarinth Healer: Book 2'), cand('Azarinth Healer: Book 1')), 0);
  assert.ok(matchScore(book('Azarinth Healer: Book 2'), cand('Azarinth Healer: Book 2')) > 0);
  assert.ok(matchScore(book('Azarinth Healer: Book 2'), cand('Azarinth Healer (Azarinth Healer, #2)')) > 0, '"#2" and "Book 2" are the same volume');
  assert.equal(matchScore(book('Die drei ??? Folge 200: Feuriges Auge', { authors: ['André Marx'] }), cand('Die drei ??? Folge 199: Der dunkle Wächter', 'André Marx')), 0);
  // the list title carries the volume, the compared title is cut short (findAudiobook)
  assert.equal(matchScore({ title: 'Azarinth Healer', rawTitle: 'Azarinth Healer (Azarinth Healer, #2)', authors: ['Rhaegar'] }, cand('Azarinth Healer: Book 1')), 0);
  // a title without a volume is compared as before
  assert.ok(matchScore(book('The Way of Kings', { authors: ['Brandon Sanderson'] }), cand('The Way of Kings (The Stormlight Archive, #1)', 'Brandon Sanderson')) > 0);
});

test('release scoring: a release of another volume is not usable', () => {
  const b2 = book('Azarinth Healer: Book 2');
  const one = scoreRelease(b2, rel('Rhaegar - Azarinth Healer Book 1 (Unabridged) [M4B]'));
  const two = scoreRelease(b2, rel('Rhaegar - Azarinth Healer Book 2 (Unabridged) [M4B]'));
  assert.equal(one.ok, false);
  assert.ok(one.minus.includes('wrong_volume'));
  assert.equal(two.ok, true);
  assert.ok(two.score > one.score);
  const shogun = book('Shogun (Part 1 of 2)', { authors: ['James Clavell'] });
  assert.equal(scoreRelease(shogun, rel('James Clavell - Shogun Part 2 of 2 (Unabridged)')).ok, false);
  assert.equal(scoreRelease(shogun, rel('James Clavell - Shogun Part 1 of 2 (Unabridged)')).ok, true);
  // a release that names no volume is judged as before
  assert.equal(scoreRelease(b2, rel('Rhaegar - Azarinth Healer 2 (Unabridged) [M4B]')).minus.includes('wrong_volume'), false);
});

test('a dramatization sold in parts: the right part, not the other one and not the plain reading (#294)', () => {
  const rr = book('Red Rising (1 of 2) [Dramatized Adaptation]', { subtitle: 'Red Rising 1', authors: ['Pierce Brown'], narrators: [], minutes: 380 });
  const ok = (name) => scoreRelease(rr, rel(name)).ok;
  assert.equal(ok('Pierce Brown - Red Rising (1 of 2) Dramatized Adaptation'), true);
  assert.equal(ok('Pierce Brown - Red Rising [GraphicAudio] Part 1 of 2'), true, '"GraphicAudio" names a dramatization');
  assert.equal(ok('Pierce Brown - Red Rising (2 of 2) Dramatized Adaptation'), false, '"2 of 2" is another part');
  assert.ok(scoreRelease(rr, rel('Pierce Brown - Red Rising GraphicAudio 2 of 2')).minus.includes('wrong_volume'));
  assert.equal(ok('Pierce Brown - Red Rising (Unabridged)'), false, 'the plain reading of the whole book');
  assert.equal(ok('Pierce Brown - Golden Son (1 of 2) [Dramatized Adaptation]'), false);
  // a regular book is not touched by any of this
  const plain = book('Red Rising', { authors: ['Pierce Brown'], narrators: [] });
  assert.equal(scoreRelease(plain, rel('Pierce Brown - Red Rising (Unabridged)')).ok, true);
  assert.ok(scoreRelease(plain, rel('Pierce Brown - Red Rising [GraphicAudio] Part 1 of 2')).minus.includes('drama'));
});
