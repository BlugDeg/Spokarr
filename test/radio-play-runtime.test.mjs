// A full-cast production that runs for hours is no radio-play episode, even when Audible calls it a
// "Performance" and its title is its series name (#299, The Sandman, Impact Winter)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-rt-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { scoreRelease, seriesPart } = await import('../src/indexers.mjs');
const { displayTitle, isEpisode, MAX_EPISODE_MINUTES, radioPlayPart } = await import('../src/util.mjs');

const play = (title, authors, minutes, extra = {}) => ({
  asin: 'B000000010', title, subtitle: '', authors, narrators: ['A Cast', 'Another Voice', 'A Third'], series: [{ title, seq: '1' }],
  genres: [], minutes, language: 'english', contentType: 'Performance', ...extra,
});
const rel = (title, mb) => ({ title, size: mb * 1048576, protocol: 'usenet' });

const sandman = play('The Sandman', ['Neil Gaiman', 'Dirk Maggs'], 662, { asin: 'B086WP794Z' });
const impact = play('Impact Winter', ['Travis Beacham'], 295, { asin: 'B09PSLLWFG' });
const cases = [
  [sandman, rel('Neil Gaiman - The Sandman (Audible Original)', 600)],
  [sandman, rel('Neil.Gaiman.The.Sandman.2020.MP3.64', 300)],
  [impact, rel('Travis Beacham - Impact Winter', 270)],
];

test('a full-cast production of several hours is scored as a plain book', () => {
  for (const [b, r] of cases) {
    const s = scoreRelease(b, r);
    assert.equal(s.ok, true, `${b.title}: ${r.title} (${s.minus.join(', ')})`);
    assert.ok(!s.minus.includes('no_volume') && !s.minus.includes('wrong_volume'), r.title);
  }
});

test('it keeps its title and folder and has no part from its series', () => {
  for (const b of [sandman, impact]) {
    assert.equal(isEpisode(b), false);
    assert.equal(seriesPart(b), null);
    assert.equal(displayTitle(b), b.title);
    assert.equal(radioPlayPart(b), null);
  }
});

test('an episode up to the limit is still one; without a runtime the kind alone counts', () => {
  const episode = (minutes) => play('Kiesel und seine Wal-Freunde', ['Disney'], minutes, { language: 'german', series: [{ title: 'Kiesel und seine Wal-Freunde', seq: '19' }] });
  assert.equal(displayTitle(episode(55)), 'Kiesel und seine Wal-Freunde – Folge 19');
  assert.equal(seriesPart(episode(MAX_EPISODE_MINUTES)), 19, 'a long special');
  assert.equal(seriesPart(episode(MAX_EPISODE_MINUTES + 1)), null);
  assert.equal(seriesPart(episode(0)), 19, 'runtime unknown');
  assert.equal(isEpisode({ title: 'Red Rising', contentType: 'Product', drama: true, minutes: 0 }), true, 'requested by hand as a radio play');
});
