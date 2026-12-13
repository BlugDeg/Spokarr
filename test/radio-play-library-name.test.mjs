// Radio-play parts go to the library as "<series>/Folge NN - <episode>" with the series as author
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { episodeName, radioPlayPart } from '../src/util.mjs';

const b = (title, subtitle, series, seq) => ({ title, subtitle, series: series ? [{ title: series, seq }] : [], contentType: 'Performance' });

test('which books are radio-play parts', () => {
  assert.deepEqual(radioPlayPart(b('Kiesel und seine Wal-Freunde 1', 'Das Original-Hörspiel zur Marvel TV-Serie', 'Kiesel und seine Wal-Freunde', '1')),
    { series: 'Kiesel und seine Wal-Freunde', part: 1 });
  assert.deepEqual(radioPlayPart(b('Marvels Funkel Fuchs und seine fantastischen Freunde', 'Funkel Fuchs, Band 3', 'Funkel Fuchs [German Edition]', '3')),
    { series: 'Funkel Fuchs und seine fantastischen Freunde', part: 3 });
  assert.equal(radioPlayPart(b('Folge 219: und die Nebelbucht', 'Die drei ??? 219', 'Die drei ???', '219')), null);
  assert.equal(radioPlayPart(b('Harry Potter und der Stein der Weisen', 'Harry Potter 1', 'Harry Potter', '1')), null);
});

test('episode name from the file names', () => {
  assert.equal(episodeName(['01 - Marvels Kiesel und seine Wal-Freunde - Titellied.mp3', '02 - Kapitel 01_ Das Kiesel-Team.mp3', '03 - Kapitel 02_ Das Kiesel-Team.mp3']), 'Das Kiesel-Team');
  assert.equal(episodeName(['Turbo Trupp - Folge 124_ Das Riesenkrabbe_01 - Kapitel 01_ Das Riesenkrabbe (Folge 124).mp3']), 'Das Riesenkrabbe');
  assert.equal(episodeName(['01 Track.mp3', 'cover.jpg']), '');
});

test('the series folder layout is off unless switched on', async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-series-folders-'));
  const { loadState, state } = await import('../src/store.mjs');
  await loadState();
  assert.equal(state.settings.general.seriesFolders, false);
});
