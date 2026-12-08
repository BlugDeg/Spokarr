// A report of "nothing found" has to be readable from the log: what was asked where, in which
// categories, how much came back and what spoke against the results
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let releases = [];
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('http://prowlarr.test/api/v1/search')) throw new Error('unexpected ' + u);
  return Response.json(releases);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.prowlarr, { enabled: true, url: 'http://prowlarr.test', apiKey: 'k', categories: '3030, 3050' });
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k' });
state.settings.indexers = [];
const { findReleases } = await import('../src/indexers.mjs');
const { logBuffer } = await import('../src/util.mjs');

const book = { asin: 'B0DFOLGE24', title: 'Folge 240: und die schwarze Rose', subtitle: '', authors: ['Die drei ???'], narrators: [], language: 'german', minutes: 71, abridged: false, series: [] };
const since = async (f) => { const n = logBuffer.length; await f(); return logBuffer.slice(n); };

test('nothing found: the log names the query, the categories and where to look', async () => {
  releases = [];
  const lines = await since(() => findReleases(book));
  const text = lines.map((l) => l.text).join('\n');
  assert.match(text, /Prowlarr "Folge 240: und die schwarze Rose" in categories 3030, 3050: 0/);
  assert.match(text, /0 results, 0 usable/);
  assert.match(text, /Settings → Indexers/);
  assert.ok(lines.every((l) => l.level === 'info'), JSON.stringify(lines));
});

test('results that are not usable are listed with what speaks against them', async () => {
  releases = [{ title: 'TKKG - Folge 240 - Das Phantom', guid: 'g1', downloadUrl: 'http://prowlarr.test/dl/1', size: 100 * 1048576, protocol: 'usenet', indexer: 'TM', indexerId: 1, categories: [{ id: 3050 }] }];
  const lines = await since(() => findReleases(book));
  const text = lines.map((l) => l.text).join('\n');
  assert.match(text, /1 results, 0 usable/);
  assert.match(text, /Not usable: \d+ "TKKG - Folge 240 - Das Phantom" \(TM \(Prowlarr\), cat 3050\) – \w+/);
});

test('a book title with "Failure" in it does not turn the search line into a problem', async () => {
  releases = [];
  const lines = await since(() => findReleases({ ...book, title: 'Failure Is Not an Option' }));
  assert.ok(lines.every((l) => l.level === 'info'), JSON.stringify(lines));
});
