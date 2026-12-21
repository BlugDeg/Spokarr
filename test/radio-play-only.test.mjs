// Matching by series part is for radio plays only: a novel named after its series is a reading
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-rp-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { scoreRelease, seriesPart } = await import('../src/indexers.mjs');
const { displayTitle, isRadioPlay, radioPlayPart } = await import('../src/util.mjs');

const novel = (title, author, series, extra = {}) => ({
  asin: 'B000000009', title, subtitle: '', authors: [author], narrators: ['A Reader'], series: [{ title: series, seq: '1' }],
  genres: [], minutes: 1200, language: 'english', contentType: 'Product', ...extra,
});
const rel = (title) => ({ title, size: 700 * 1048576, protocol: 'usenet' });

const cases = [
  [novel('Dune', 'Frank Herbert', 'Dune'), 'Frank Herbert - Dune (Unabridged)'],
  [novel('Dune', 'Frank Herbert', 'Dune'), 'Frank.Herbert.Dune.2021.MP3.128'],
  [novel('Red Rising', 'Pierce Brown', 'Red Rising'), 'Pierce Brown - Red Rising (Unabridged)'],
  [novel('Eragon', 'Christopher Paolini', 'Eragon', { language: 'german' }), 'Christopher Paolini - Eragon - Das Vermächtnis der Drachenreiter (Ungekürzt)'],
];

test('a novel whose title is its series name is scored as a plain book', () => {
  for (const [b, name] of cases) {
    const r = scoreRelease(b, rel(name));
    assert.equal(r.ok, true, `${b.title}: ${name} (${r.minus.join(', ')})`);
    assert.ok(!r.minus.includes('no_volume') && !r.minus.includes('wrong_volume'), name);
  }
});

test('a novel is no radio-play part: no part from the series, title and folder unchanged', () => {
  for (const [b] of cases) {
    assert.equal(isRadioPlay(b), false);
    assert.equal(seriesPart(b), null);
    assert.equal(displayTitle(b), b.title);
    assert.equal(radioPlayPart(b), null);
  }
  // a book stored before the content type was kept counts as a reading as well
  const { contentType, ...old } = cases[0][0];
  assert.equal(seriesPart(old), null);
});

test('a radio play is told by Audible\'s content type or by its title', () => {
  assert.equal(isRadioPlay({ title: 'Dune', contentType: 'Performance' }), true);
  assert.equal(isRadioPlay({ title: 'House of Cards', contentType: 'Radio/TV Program' }), true);
  assert.equal(isRadioPlay({ title: 'Kiesel und seine Wal-Freunde 4', subtitle: 'Das Original-Hörspiel zur Marvel TV-Serie', contentType: 'Product' }), true);
  assert.equal(isRadioPlay({ title: 'Thrush Green', subtitle: 'A Full-Cast BBC Radio Drama', contentType: 'Product' }), true);
  assert.equal(isRadioPlay({ title: 'Red Rising', contentType: 'Product', drama: true }), true, 'requested by hand as a radio play');
  // the same title as a radio play is matched by its part
  const play = novel('Dune', 'Frank Herbert', 'Dune', { contentType: 'Performance', minutes: 70 });
  assert.equal(seriesPart(play), 1);
  assert.ok(scoreRelease(play, rel('Frank Herbert - Dune 02')).minus.includes('wrong_volume'));
});
