// A box of radio-play episodes ("Folgen 225-227") is owned when every episode is in the library on its own
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-box-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { seriesParts } = await import('../src/abs.mjs');
const { ownedParts, partlyOwned } = await import('../src/requests.mjs');

const library = (names) => {
  const parts = new Map();
  names.forEach((n, i) => {
    for (const s of seriesParts(n)) {
      if (!parts.has(s.key)) parts.set(s.key, new Map());
      parts.get(s.key).set(s.part, { id: `item${i}` });
    }
  });
  return parts;
};
const box = (seq, title = 'Turbo Trupp') => ({ asin: 'B000000006', title: 'Der erste Einsatz der Moto Trupp', series: [{ title, seq }], contentType: 'Performance', minutes: 55 });

test('series names of a library item', () => {
  assert.deepEqual(seriesParts('Turbo Trupp #227'), [{ key: 'turbo trupp', part: 227 }]);
  assert.deepEqual(seriesParts('Die drei ??? #12, Die drei ??? Kids #3').map((s) => s.part), [12, 3]);
  assert.deepEqual(seriesParts('Turbo Trupp'), []);
});

test('a box is owned only when every episode of it is in the library', () => {
  const lib = library(['Turbo Trupp #225', 'Turbo Trupp #226', 'Turbo Trupp #227', 'Turbo Trupp #229']);
  assert.equal(ownedParts(box('225-227'), lib)?.id, 'item0', 'case and the series name of Audible do not matter');
  assert.equal(ownedParts(box('228-230'), lib), null, 'one episode missing');
  assert.equal(ownedParts(box('227'), lib)?.id, 'item2', 'a single part');
  assert.equal(ownedParts(box('225-227', 'Förster Fritz'), lib), null, 'another series');
  assert.equal(ownedParts(box('1-40'), library(Array.from({ length: 40 }, (_, i) => `Turbo Trupp #${i + 1}`))), null, 'a big collection is not a box');
  assert.equal(ownedParts(box(''), lib), null);
});

test('an item holding several parts counts for each of them', () => {
  assert.deepEqual(seriesParts('Turbo Trupp #127', 'Folgen 127–130: Der Super-Schlaumeier').map((s) => s.part), [127, 128, 129, 130]);
  // the title names other parts than the series: only the series counts
  assert.deepEqual(seriesParts('Turbo Trupp #127', 'Folgen 5-8: Irgendwas').map((s) => s.part), [127]);
  assert.deepEqual(seriesParts('Turbo Trupp #12', 'Folge 12: Eine Folge').map((s) => s.part), [12]);
});

test('partly owned box: how many of its parts are there', () => {
  const lib = library(['Turbo Trupp #225', 'Turbo Trupp #227']);
  assert.deepEqual(partlyOwned(box('225-227'), lib), { have: 2, total: 3 });
  assert.equal(partlyOwned(box('228-230'), lib), null, 'none there');
  assert.equal(partlyOwned(box('225'), lib), null, 'a single part is there or not');
});

test('a single part is owned through the library only for a radio-play episode', () => {
  // "Dune #1" without ASIN in the library is one edition of the novel: the dramatized adaptation and the
  // abridged reading on Audible stay requestable
  const lib = library(['Dune #1']);
  const dune = (extra) => ({ asin: 'B000000007', title: 'Dune', series: [{ title: 'Dune', seq: '1' }], ...extra });
  assert.equal(ownedParts(dune({ contentType: 'Product', minutes: 1265 }), lib), null, 'another reading');
  assert.equal(ownedParts(dune({ contentType: 'Product', minutes: 480, abridged: true }), lib), null, 'abridged');
  assert.equal(ownedParts(dune({ contentType: 'Performance', minutes: 1500, title: 'Dune (Dramatized Adaptation)' }), lib), null, 'a full-cast novel');
  assert.equal(ownedParts(dune({}), lib), null, 'stored before the content type was kept');
  assert.equal(ownedParts(dune({ contentType: 'Performance', minutes: 60 }), lib)?.id, 'item0', 'an episode');
  // a box counts by its parts, whatever kind of book Audible says it is
  assert.equal(ownedParts({ ...box('225-227'), contentType: 'Product', minutes: 200 }, library(['Turbo Trupp #225', 'Turbo Trupp #226', 'Turbo Trupp #227']))?.id, 'item0');
});
