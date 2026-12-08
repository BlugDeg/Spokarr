// Release names leave a book's subtitle out: "Handbuch für den genügsamen Zauberer" for Audible's
// "Handbuch für den genügsamen Zauberer: Überleben im mittelalterlichen England"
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
  const words = q.toLowerCase().replace(/[:\-]/g, ' ').split(/\s+/).filter(Boolean);
  return Response.json(releases.filter((r) => words.every((w) => r.title.toLowerCase().includes(w))));
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k', categories: '3030,3050' });
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k' });
state.settings.indexers = [];
const { findReleases, mainTitle, scoreRelease } = await import('../src/indexers.mjs');

const rel = (title, n, size = 620 * 1048576) => ({ title, guid: `g${n}`, downloadUrl: `http://prowlarr.test/dl/${n}`, size, protocol: 'usenet', indexer: 'TM', indexerId: 1, categories: [{ id: 3050 }], publishDate: '2026-11-01T00:00:00Z' });
const sanderson = { asin: 'B0DSANDERS', title: 'Handbuch für den genügsamen Zauberer: Überleben im mittelalterlichen England', subtitle: '', authors: ['Brandon Sanderson'], narrators: ['Simon Jäger'], language: 'german', minutes: 900, abridged: false, series: [] };

test('a book with a subtitle is found under its title alone, with the author', async () => {
  releases = [rel('Brandon Sanderson - Handbuch für den genügsamen Zauberer', 1)];
  queries.length = 0;
  const found = await findReleases(sanderson);
  assert.equal(found.length, 1);
  assert.equal(found[0].ok, true);
  assert.ok(queries.includes('Handbuch für den genügsamen Zauberer'), queries.join(' | '));
});

test('without the author in the name, the title alone is not enough', () => {
  const r = scoreRelease(sanderson, { title: 'Handbuch für den genügsamen Zauberer', size: 620 * 1048576, protocol: 'usenet' });
  assert.equal(r.ok, false);
  assert.ok(r.minus.includes('author_missing'));
});

test('no second search when the full title already found a usable release', async () => {
  releases = [rel('Brandon Sanderson - Handbuch für den genügsamen Zauberer - Überleben im mittelalterlichen England', 2)];
  queries.length = 0;
  const found = await findReleases(sanderson);
  assert.equal(found[0].ok, true);
  assert.ok(!queries.includes('Handbuch für den genügsamen Zauberer'));
});

test('a title whose first part says nothing on its own keeps its subtitle', () => {
  assert.equal(mainTitle('Folge 240: und die schwarze Rose'), null);
  assert.equal(mainTitle('Dune'), null);
  const r = scoreRelease({ title: 'Folge 240: und die schwarze Rose', subtitle: '', authors: ['Die drei ???'], narrators: [], language: 'german', minutes: 71, abridged: false },
    { title: 'TKKG - Folge 240 - Das Phantom', size: 100 * 1048576, protocol: 'usenet' });
  assert.equal(r.ok, false);
});

test('a search term of one\'s own replaces Spokarr\'s search', async () => {
  releases = [rel('Sanderson - Zauberer Handbuch', 3)];
  queries.length = 0;
  const found = await findReleases(sanderson, 'Sanderson Zauberer');
  assert.deepEqual(queries, ['Sanderson Zauberer']);
  assert.equal(found.length, 1);
});
