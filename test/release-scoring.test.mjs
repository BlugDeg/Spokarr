// Release scoring for editions with a cast, narrator matches and release dates (#22)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { scoreRelease } = await import('../src/indexers.mjs');

const MB = 1048576;
// The full-cast edition from #22: 14 narrators, one of whom also recorded the classic single-voice edition
const castEdition = {
  title: 'Harry Potter und der Stein der Weisen (Hörbuch mit voller Besetzung)', subtitle: '', authors: ['J.K. Rowling'],
  narrators: ['Felix von Manteuffel', 'Anna Thalbach', 'Bjarne Mädel', 'Katharina Thalbach', 'Christoph Maria Herbst', 'Nora Tschirner',
    'Jürgen Vogel', 'Max Hopp', 'Sandra Borgmann', 'Matthias Brandt', 'Ulrich Noethen', 'Gustav Peter Wöhler', 'Sascha Rotermund', 'Jens Wawrczeck'],
  language: 'german', minutes: 560, release: '2026-11-10',
};
const releases = {
  classic: { title: 'J.K. Rowling - Harry Potter 1 - Harry Potter und der Stein der Weisen (Felix von Manteuffel) Audiobook-DE-R4bbit', size: 728 * MB, pubDate: 'Wed, 16 Sep 2026 10:00:00 +0000' },
  cast1: { title: 'J.K.Rowling-Harry.Potter.und.der.Stein.der.Weisen.(Ungekürzt).es.Hörbuch.mit.voller.Besetzung).DE.MP3-ABook', size: 835 * MB, pubDate: 'Tue, 10 Nov 2026 18:00:00 +0000' },
  cast2: { title: 'J.K. Rowling - Harry Potter und der Stein der Weisen (Hoerbuch mit voller Besetzung)-AUDiOBOOK-WEB-M4B-DE-2026-PXL', size: 567 * MB, pubDate: '2026-11-11T08:00:00Z' },
  beck2019: { title: 'J.K.Rowling-Harry Potter und der Stein der Weisen Gesprochen von Rufus Beck-AudioBook-2016-M4B', size: 647 * MB, pubDate: 'Wed, 18 Dec 2019 12:00:00 +0000' },
  beck2026: { title: 'J.K. Rowling - Harry Potter - gelesen von Rufus Beck 01 - und der Stein der Weisen', size: 788 * MB, pubDate: 'Thu, 15 Oct 2026 12:00:00 +0000' },
};
const scored = Object.fromEntries(Object.entries(releases).map(([k, r]) => [k, scoreRelease(castEdition, r)]));

test('the full-cast releases rank above the single-voice edition and other readers', () => {
  const ranked = Object.entries(scored).sort((a, b) => b[1].score - a[1].score).map(([k]) => k);
  assert.deepEqual(ranked.slice(0, 2).sort(), ['cast1', 'cast2']);
  for (const k of ['cast1', 'cast2']) {
    assert.ok(scored[k].plus.includes('drama'), k);
    assert.ok(scored[k].ok, k);
  }
});

test('"gelesen von" with a reader who is not in the cast is no narrator match', () => {
  for (const k of ['beck2019', 'beck2026']) assert.ok(!scored[k].plus.includes('narrator'), k);
});

test('a release posted before the edition came out is marked and ranked down', () => {
  assert.ok(scored.classic.minus.includes('older_than_edition'));
  assert.ok(scored.beck2019.minus.includes('older_than_edition'));
  assert.ok(!scored.cast1.minus.includes('older_than_edition'), 'released the same day');
  // a day early is within the grace period (time zones, early releases)
  const early = scoreRelease(castEdition, { ...releases.cast2, pubDate: '2026-11-09T08:00:00Z' });
  assert.ok(!early.minus.includes('older_than_edition'));
  // no date on either side: nothing to compare
  assert.ok(!scoreRelease(castEdition, { ...releases.classic, pubDate: '' }).minus.includes('older_than_edition'));
  assert.ok(!scoreRelease({ ...castEdition, release: '2026' }, releases.classic).minus.includes('older_than_edition'));
});

// Single-narrator books score as before
const fry = { title: "Harry Potter and the Philosopher's Stone", subtitle: '', authors: ['J.K. Rowling'], narrators: ['Stephen Fry'], language: 'english', minutes: 500, release: '1999-11-01' };
test('a single narrator still counts by surname', () => {
  const r = scoreRelease(fry, { title: "J.K. Rowling - Harry Potter and the Philosopher's Stone (Stephen Fry) [ENG] M4B", size: 400 * MB });
  assert.ok(r.plus.includes('narrator'));
  assert.ok(r.ok);
  assert.ok(!scoreRelease(fry, { title: "J.K. Rowling - Harry Potter and the Philosopher's Stone read by Jim Dale", size: 400 * MB }).plus.includes('narrator'));
});

test('a narrator with a name particle counts by surname, not by the particle', () => {
  const book = { ...fry, narrators: ['Dick van Dyke'] };
  assert.ok(scoreRelease(book, { title: "Harry Potter and the Philosopher's Stone read by Dick van Dyke", size: 400 * MB }).plus.includes('narrator'));
  assert.ok(!scoreRelease(book, { title: "Harry Potter and the Philosopher's Stone van Edition", size: 400 * MB }).plus.includes('narrator'));
});

test('an author reading their own book still needs "gelesen von" / "read by"', () => {
  const momo = { title: 'Momo', subtitle: '', authors: ['Michael Ende'], narrators: ['Michael Ende'], language: 'german', minutes: 400, release: '2010-01-01' };
  assert.ok(!scoreRelease(momo, { title: 'Michael Ende - Momo DE', size: 300 * MB }).plus.includes('narrator'));
  assert.ok(scoreRelease(momo, { title: 'Michael Ende - Momo - gelesen von Michael Ende DE', size: 300 * MB }).plus.includes('narrator'));
});

test('a plain reading is not marked down for lacking a cast marker', () => {
  const r = scoreRelease(fry, { title: "J.K. Rowling - Harry Potter and the Philosopher's Stone (Stephen Fry) [ENG] M4B", size: 400 * MB });
  assert.ok(!r.minus.includes('not_drama'));
});

test('an older post only ranks lower, it does not make a correct release unusable', () => {
  const fresh = scoreRelease(castEdition, { ...releases.classic, pubDate: '' });
  const old = scoreRelease(castEdition, releases.classic);
  assert.equal(fresh.score - old.score, 10);
  assert.equal(old.ok, fresh.ok);
});
