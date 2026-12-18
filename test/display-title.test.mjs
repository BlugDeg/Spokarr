// Numbered radio-play parts whose Audible title does not tell them apart get "<series> – Folge n"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayTitle } from '../src/util.mjs';

const b = (title, subtitle, series, seq) => ({ title, subtitle, series: series ? [{ title: series, seq }] : [], contentType: 'Performance' });
const KIESEL = 'Kiesel und seine Wal-Freunde';

test('radio-play parts named after their series show the part', () => {
  assert.equal(displayTitle(b('Kiesel und seine Wal-Freunde 1', 'Das Original-Hörspiel zur Marvel TV-Serie', KIESEL, '1')), `${KIESEL} – Folge 1`);
  assert.equal(displayTitle(b('Marvels Kiesel und seine Wal-Freunde 11', '', KIESEL, '11')), `${KIESEL} – Folge 11`);
  assert.equal(displayTitle(b('Kiesel und seine Wal-Freunde - Folge 12', '', KIESEL, '12')), `${KIESEL} – Folge 12`);
  assert.equal(displayTitle(b('Marvels Kiesel und seine Wal-Freunde. Hörspiel zur Marvel TV-Serie', 'Kiesel und seine Wal-Freunde, Folge 18', KIESEL, '18')), `${KIESEL} – Folge 18`);
  assert.equal(displayTitle(b('Marvels Kiesel und seine Wal-Freunde (Hörspiel zur Marvel TV-Serie)', 'Kiesel, Band 19', KIESEL, '19')), `${KIESEL} – Folge 19`);
  assert.equal(displayTitle(b('Marvels Funkel Fuchs und seine fantastischen Freunde - Hörspiel zur Marvel TV-Serie', 'Funkel Fuchs, Band 1', 'Funkel Fuchs [German Edition]', '1')), 'Funkel Fuchs und seine fantastischen Freunde – Folge 1');
  assert.equal(displayTitle(b('Marvels Funkel Fuchs und seine fantastischen Freunde', 'Funkel Fuchs, Band 3', 'Funkel Fuchs [German Edition]', '3')), 'Funkel Fuchs und seine fantastischen Freunde – Folge 3');
});

test('books with a title of their own keep it', () => {
  assert.equal(displayTitle(b('Harry Potter und der Stein der Weisen - Gesprochen von Rufus Beck', 'Harry Potter 1', 'Harry Potter - Gesprochen von Rufus Beck', '1')), 'Harry Potter und der Stein der Weisen - Gesprochen von Rufus Beck');
  assert.equal(displayTitle(b('Folge 219: und die Nebelbucht', 'Die drei ??? 219', 'Die drei ???', '219')), 'Folge 219: und die Nebelbucht');
  assert.equal(displayTitle(b('Pfützenspaß!', 'Lotta Lamm Hörspiele 22', 'Lotta Lamm Hörspiele', '22')), 'Pfützenspaß!');
  assert.equal(displayTitle(b('Der silberne Hafen-Schlüssel', '', 'Turbo Trupp', '207-209')), 'Der silberne Hafen-Schlüssel');
  assert.equal(displayTitle(b('Der Schwarm', '', null)), 'Der Schwarm');
});
