// Language detection in release names (#21): MyAnonamouse tags releases with ISO 639-2 codes
// ("[FRE / MP3]"). Without the code in LANG_TOKENS no language is found, the English-word
// heuristic matches "by", and the release counts as English: a French book rejects it, an
// English book picks it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRelease } from '../src/indexers.mjs';

const book = (language) => ({ title: 'Threshing Day', subtitle: '', authors: ['Rebecca Yarros'], narrators: [], language, minutes: 0 });
const score = (language, tag) => scoreRelease(book(language), { title: `Threshing Day by Rebecca Yarros [${tag} / MP3]`, protocol: 'torrent', seeders: 5 });

const TAGS = {
  french: ['FRE', 'FRA', 'FRENCH'],
  german: ['GER', 'DEU', 'GERMAN'],
  dutch: ['DUT', 'NLD', 'DUTCH'],
  english: ['ENG', 'ENGLISH'],
};

for (const [language, tags] of Object.entries(TAGS)) {
  for (const tag of tags) {
    test(`${language} book: "[${tag} / MP3]" is its own language`, () => {
      const r = score(language, tag);
      assert.ok(r.plus.includes('language'), JSON.stringify(r));
      assert.equal(r.ok, true, JSON.stringify(r));
    });
  }
}

for (const tag of ['FRE', 'FRA', 'DEU', 'DUT', 'NLD']) {
  test(`english book: "[${tag} / MP3]" is the wrong language`, () => {
    const r = score('english', tag);
    assert.ok(r.minus.includes('wrong_language'), JSON.stringify(r));
    assert.equal(r.ok, false);
  });
}

test('french book: "[ENG / MP3]" is the wrong language', () => {
  const r = score('french', 'ENG');
  assert.ok(r.minus.includes('wrong_language'));
  assert.equal(r.ok, false);
});

test('untagged English name for an English book is still fine', () => {
  const r = scoreRelease(book('english'), { title: 'Threshing Day by Rebecca Yarros (Unabridged)', protocol: 'torrent', seeders: 5 });
  assert.ok(!r.minus.includes('wrong_language'), JSON.stringify(r));
  assert.equal(r.ok, true);
});
