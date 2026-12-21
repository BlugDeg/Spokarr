// German Audible titles put the series and its number in front: "Gregor 3. Gregor und der Spiegel der
// Wahrheit". Release names write that their own way or leave it out, so the full title finds nothing (#301)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Prowlarr answers like an indexer: only names that contain every word of the search term
let releases = [];
const queries = [];
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('http://prowlarr.test/api/v1/search')) throw new Error('unexpected ' + u);
  const q = new URL(u).searchParams.get('query');
  queries.push(q);
  const words = q.toLowerCase().replace(/[:\-.]/g, ' ').split(/\s+/).filter(Boolean);
  return Response.json(releases.filter((r) => { const have = r.title.toLowerCase().split(/[^\p{L}\p{N}]+/u); return words.every((w) => have.includes(w)); }));
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k', categories: '3030,3050' });
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k' });
state.settings.indexers = [];
const { findReleases, scoreRelease, withoutSeriesPrefix } = await import('../src/indexers.mjs');

const rel = (title, n, size = 400 * 1048576) => ({ title, guid: `g${n}`, downloadUrl: `http://prowlarr.test/dl/${n}`, size, protocol: 'usenet', indexer: 'TM', indexerId: 1, categories: [{ id: 3030 }], publishDate: '2026-11-01T00:00:00Z' });
const book = (title, authors, series, extra = {}) => ({ asin: 'B000000301', title, subtitle: '', authors, narrators: [], language: 'german', minutes: 420, abridged: false, series, ...extra });
const gregor = book('Gregor 3. Gregor und der Spiegel der Wahrheit', ['Suzanne Collins'], [{ title: 'Gregor', seq: '3' }]);

test('the title after the series prefix', () => {
  assert.equal(withoutSeriesPrefix(gregor), 'Gregor und der Spiegel der Wahrheit');
  assert.equal(withoutSeriesPrefix(book('Eragon 2: Der Auftrag des Ältesten', ['Christopher Paolini'], [{ title: 'Eragon', seq: '2' }])), 'Der Auftrag des Ältesten');
  // no series the words in front belong to: the number is part of the title
  assert.equal(withoutSeriesPrefix(book('Apollo 13. Die ganze Geschichte der Mission', ['Jim Lovell'], [])), null);
  assert.equal(withoutSeriesPrefix(book('Fahrenheit 451', ['Ray Bradbury'], [])), null);
  // what is left says nothing on its own
  assert.equal(withoutSeriesPrefix(book('Die drei ??? 12. Der Fluch', ['N.N.'], [{ title: 'Die drei ???', seq: '12' }])), null);
  assert.equal(withoutSeriesPrefix(book('Dune', ['Frank Herbert'], [{ title: 'Dune', seq: '1' }])), null);
});

test('nothing under the full title: the title without the prefix is searched', async () => {
  releases = [
    rel('Suzanne Collins - Gregor - Band 03 - Gregor und der Spiegel der Wahrheit', 1),
    rel('Suzanne Collins - F03 Gregor Und Der Spiegel Der Wahrheit-4CD-Audiobook-DE-2007', 2),
    rel('Suzanne Collins - Gregor - Band 02 - Gregor und der Schlüssel zur Macht', 3),
  ];
  queries.length = 0;
  const found = await findReleases(gregor);
  assert.ok(queries.includes('Gregor und der Spiegel der Wahrheit'), queries.join(' | '));
  assert.deepEqual(found.filter((r) => r.ok).map((r) => r.guid).sort(), ['g1', 'g2']);
});

test('no further search when the full title already found a usable release', async () => {
  releases = [rel('Suzanne Collins, Gregor im Unterland-Gregor 3. Gregor und der Spiegel der Wahrheit (Szenische Lesung)', 4)];
  queries.length = 0;
  const found = await findReleases(gregor);
  assert.equal(found[0].ok, true);
  assert.ok(!queries.includes('Gregor und der Spiegel der Wahrheit'), queries.join(' | '));
});

test('a release named without the series counts only together with the author', () => {
  const skul = book('Skulduggery Pleasant 3. Die Diablerie bittet zum Sterben', ['Derek Landy'], [{ title: 'Skulduggery Pleasant', seq: '3' }]);
  const size = 400 * 1048576;
  assert.equal(scoreRelease(skul, { title: 'Derek Landy - Die Diablerie bittet zum Sterben', size, protocol: 'usenet' }).ok, true);
  const r = scoreRelease(skul, { title: 'Die Diablerie bittet zum Sterben', size, protocol: 'usenet' });
  assert.equal(r.ok, false);
  assert.ok(r.minus.includes('author_missing'));
  // another book of the series stays a mismatch
  assert.equal(scoreRelease(skul, { title: 'Derek Landy - Skulduggery Pleasant 2 - Das Groteskerium kehrt zurück', size, protocol: 'usenet' }).ok, false);
});
