// Numbered radio plays: the part is in the Audible series, the release names carry a bare number
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-ep-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { scoreRelease, seriesPart, bareVolume } = await import('../src/indexers.mjs');

const SERIES = 'Kiesel und seine Wal-Freunde';
const kiesel = (title, seq, extra = {}) => ({
  asin: 'B000000003', title, subtitle: 'Das Original-Hörspiel zur Marvel TV-Serie', authors: ['N.N.'],
  narrators: ['Jan Jansen', 'Paul Pappel'], series: [{ title: SERIES, seq: String(seq) }],
  genres: [], minutes: 57, language: 'german', ...extra,
});
const rel = (title, mb = 75) => ({ title, size: mb * 1048576, protocol: 'usenet' });

// release names as they appear on German usenet indexers
const releases = [
  'Kiesel.-.19 .Marvels.Kiesel.und.seine.Wal-Freunde.(Hörspiel.zur.Marvel.TV-Serie)',
  'Kiesel.Hörspiel.17.-.Marvels.Kiesel.und.seine.Wal-Freunde.(Hörspiel.zur.Marvel.TV-Serie)',
  'Kiesel.Hörspiel.11.-.Marvels.Kiesel.und.seine.Wal-Freunde.(Das.Original-Hörspiel.zur.Marvel.TV-Serie)',
  'Kiesel-Marvels_Kiesel_und_seine_Wal_Freunde_13_Hoerspiel_zur_Marvel_TV_Serie-Qobuz-AUDiOBOOK-WEB-MP3-2024-MusikSyndikat',
  'Kiesel-Marvels_Kiesel_und_seine_Wal_Freunde_01_Hoerspiel_zur_Marvel_TV_Serie-Qobuz-AUDiOBOOK-WEB-MP3-2023-MusikSyndikat',
  'Kiesel Hörspiel 02-  Marvels Kiesel und seine Wal-Freunde (Das Original-Hörspiel zur Marvel TV-Serie)',
  'Marvels Kiesel und seine Wal-Freunde 01-19 (Hörspiel zur Marvel-TV-Serie) (2023)',
];

test('series part: only for titles that are little more than the series name', () => {
  assert.equal(seriesPart(kiesel('Kiesel und seine Wal-Freunde 1', 1)), 1);
  assert.equal(seriesPart(kiesel('Marvels Kiesel und seine Wal-Freunde (Hörspiel zur Marvel TV-Serie)', 19)), 19);
  // a novel is told apart by its title words
  assert.equal(seriesPart({ title: 'Harry Potter und der Stein der Weisen', series: [{ title: 'Harry Potter', seq: '1' }] }), null);
  // a series the title does not name (a universe the book belongs to)
  assert.equal(seriesPart({ title: 'Kiesel und seine Wal-Freunde 1', series: [{ title: 'Marvel Kids', seq: '7' }] }), null);
});

test('bare number: format details and years are not a part', () => {
  assert.equal(bareVolume('Kiesel.Hörspiel.17.-.Marvels'), 17);
  assert.equal(bareVolume('Lotta Lamm Hoerspiele-Ferien-16BIT-44.1KHZ-WEB-FLAC-2026'), null);
  assert.equal(bareVolume('Some Title (2 CDs) 2019'), null);
  assert.equal(bareVolume('Kiesel und seine Wal-Freunde 1 - Folge', new Set([1])), null);
});

test('radio play episode: only the requested episode is usable and ranks first', () => {
  for (const [want, title] of [[1, 'Kiesel und seine Wal-Freunde 1'], [13, 'Kiesel und seine Wal-Freunde 13'], [17, 'Marvels Kiesel und seine Wal-Freunde (Hörspiel zur Marvel TV-Serie)'], [2, 'Kiesel und seine Wal-Freunde 2']]) {
    const book = kiesel(title, want);
    const scored = releases.map((t) => ({ t, ...scoreRelease(book, rel(t)) }));
    const usable = scored.filter((r) => r.ok).map((r) => r.t);
    assert.equal(usable.length, 1, `episode ${want}: ${JSON.stringify(usable)}`);
    const best = [...scored].sort((a, b) => b.ok - a.ok || b.score - a.score)[0];
    assert.equal(bareVolume(best.t), want, `episode ${want} ranks first`);
  }
});

test('a collection that holds the requested episode is not that episode', () => {
  const r = scoreRelease(kiesel('Kiesel und seine Wal-Freunde 5', 5), rel(releases[6], 1347));
  assert.equal(r.ok, false);
  assert.ok(r.minus.includes('wrong_volume'));
});

test('books without a part number are judged as before', () => {
  const novel = { asin: 'B000000004', title: 'Der Schwarm', subtitle: '', authors: ['Frank Schätzing'], narrators: ['Andreas Fröhlich'], series: [], genres: [], minutes: 900, language: 'german' };
  const r = scoreRelease(novel, rel('Frank Schaetzing - Der Schwarm (Ungekuerzt) 2 CDs 128 kbps', 600));
  assert.equal(r.minus.includes('wrong_volume'), false);
  assert.equal(r.ok, true);
});

test('a release naming no part is not used for a radio-play part', () => {
  const book = { asin: 'B000000007', title: 'Marvels Funkel Fuchs und seine fantastischen Freunde - Hörspiel zur Marvel TV-Serie', subtitle: 'Funkel Fuchs, Band 1',
    authors: ['Ole Ohm'], narrators: [], series: [{ title: 'Funkel Fuchs [German Edition]', seq: '1' }], genres: [], minutes: 58, language: 'german' };
  const single = scoreRelease(book, rel('Die.Sternchen.-.Disney.Jr.Marvels.Funkel.Fuchs.und.seine.fantastischen.Freunde-AUDiOBOOK-WEB-M4B-DE-2025-ECHO', 16));
  assert.equal(single.ok, false);
  assert.ok(single.minus.includes('no_volume'));
  assert.equal(scoreRelease(book, rel('Marvels.Funkel.Fuchs.und.seine.fantastischen.Freunde.Folge.01.Hoerspiel-DE-2025', 60)).ok, true);
});
