import { state } from './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreRelease } from '../src/indexers.mjs';

const book = (over = {}) => ({ title: 'Project Hail Mary', subtitle: '', authors: ['Andy Weir'], narrators: ['Ray Porter'], language: 'english', minutes: 970, ...over });
const rel = (title, over = {}) => ({ title, size: 900 * 1048576, protocol: 'usenet', ...over });
const MB = 1048576;

test('a matching release is picked, with narrator and author bonus', () => {
  const r = scoreRelease(book(), rel('Andy Weir - Project Hail Mary (Unabridged) read by Ray Porter M4B'));
  assert.equal(r.ok, true);
  assert.ok(r.plus.includes('narrator') && r.plus.includes('author') && r.plus.includes('unabridged'));
});

test('another title does not match', () => {
  const r = scoreRelease(book(), rel('Andy Weir - The Martian'));
  assert.equal(r.ok, false);
  assert.ok(r.minus.includes('title_mismatch'));
});

test('a short title needs the author ("The Knot" in "Untying the Knot")', () => {
  const b = book({ title: 'Momo', authors: ['Michael Ende'], narrators: ['Michael Ende'], language: 'german' });
  assert.equal(scoreRelease(b, rel('Momo German Hoerbuch')).ok, false);
  assert.equal(scoreRelease(b, rel('Michael Ende - Momo German')).ok, true);
});

test('the author reading their own book is no narrator hit without "read by"', () => {
  const b = book({ title: 'Momo', authors: ['Michael Ende'], narrators: ['Michael Ende'], language: 'german' });
  assert.ok(!scoreRelease(b, rel('Michael Ende - Momo German')).plus.includes('narrator'));
  assert.ok(scoreRelease(b, rel('Michael Ende - Momo gelesen von Michael Ende German')).plus.includes('narrator'));
});

test('a release in another language is never picked', () => {
  const b = book({ title: 'Der Schwarm', authors: ['Frank Schätzing'], narrators: ['Gert Heidenreich'], language: 'german' });
  assert.equal(scoreRelease(b, rel('Frank Schaetzing - Der Schwarm German')).ok, true);
  const fr = scoreRelease(b, rel('Frank Schaetzing - Der Schwarm FRENCH'));
  assert.equal(fr.ok, false);
  assert.ok(fr.minus.includes('wrong_language'));
});

test('English words in the name mark an English release for a German book', () => {
  const b = book({ title: 'Der Schwarm', authors: ['Frank Schätzing'], narrators: [], language: 'german' });
  assert.ok(scoreRelease(b, rel('Der Schwarm: A Novel (Unabridged) by Frank Schatzing')).minus.includes('wrong_language'));
});

test('capital language codes count, lower-case words do not', () => {
  const b = book({ title: '22/11/63', authors: ['Stephen King'], narrators: [], language: 'french', minutes: 1800 });
  assert.ok(scoreRelease(b, rel('22.11.63.Stephen.King.FR')).plus.includes('language'));
  const de = book({ title: 'Es', authors: ['Stephen King'], narrators: [], language: 'german', minutes: 3000 });
  assert.ok(!scoreRelease(de, rel('Stephen King - Es - de luxe German', { size: 3000 * MB })).minus.includes('wrong_language'));
});

test('words of the book title are no language marker ("It" by Stephen King)', () => {
  const b = book({ title: 'It', authors: ['Stephen King'], narrators: ['Steven Weber'], minutes: 2700 });
  const r = scoreRelease(b, rel('Stephen King - IT (Unabridged)', { size: 2000 * MB }));
  assert.ok(!r.minus.includes('wrong_language'));
  assert.equal(r.ok, true);
});

test('Turkish: accents and the language word', () => {
  const b = book({ title: 'Kürk Mantolu Madonna', authors: ['Sabahattin Ali'], narrators: [], language: 'turkish', minutes: 300 });
  const r = scoreRelease(b, rel('Sabahattin Ali - Kurk Mantolu Madonna Turkce', { size: 250 * MB }));
  assert.equal(r.ok, true);
  assert.ok(r.plus.includes('language'));
});

test('a radio play is not taken for a reading, and the other way round', () => {
  assert.ok(scoreRelease(book(), rel('Andy Weir - Project Hail Mary BBC Radio full cast')).minus.includes('drama'));
  const want = book({ drama: true });
  assert.ok(scoreRelease(want, rel('Andy Weir - Project Hail Mary full cast')).plus.includes('drama'));
  assert.ok(scoreRelease(want, rel('Andy Weir - Project Hail Mary')).minus.includes('not_drama'));
});

test('abridged editions lose points', () => {
  assert.ok(scoreRelease(book(), rel('Andy Weir - Project Hail Mary abridged')).minus.includes('abridged'));
  assert.ok(!scoreRelease(book(), rel('Andy Weir - Project Hail Mary unabridged')).minus.includes('abridged'));
});

test('size against length: too small and too large', () => {
  assert.ok(scoreRelease(book(), rel('Andy Weir - Project Hail Mary', { size: 50 * MB })).minus.includes('too_small'));
  assert.ok(scoreRelease(book(), rel('Andy Weir - Project Hail Mary', { size: 5000 * MB })).minus.includes('too_large'));
});

test('a torrent without seeders is never picked', () => {
  const r = scoreRelease(book(), rel('Andy Weir - Project Hail Mary', { protocol: 'torrent', seeders: 0 }));
  assert.equal(r.ok, false);
  assert.ok(r.minus.includes('no_seeders'));
});

test('a wanted narrator has to be in the name', () => {
  const b = book({ title: 'Guards! Guards!', authors: ['Terry Pratchett'], narrators: ['Nigel Planer'], requireNarrator: true, minutes: 600 });
  assert.equal(scoreRelease(b, rel('Terry Pratchett - Guards Guards', { size: 500 * MB })).ok, false);
  assert.equal(scoreRelease(b, rel('Terry Pratchett - Guards Guards - Nigel Planer', { size: 500 * MB })).ok, true);
});

test('"author required" setting', () => {
  state.settings.general.requireAuthor = true;
  try {
    assert.ok(scoreRelease(book(), rel('Project Hail Mary Unabridged')).minus.includes('author_missing'));
  } finally { state.settings.general.requireAuthor = false; }
  assert.ok(!scoreRelease(book(), rel('Project Hail Mary Unabridged')).minus.includes('author_missing'));
});
