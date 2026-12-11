// A numbered radio play is also searched by its series name: release groups write the number their own way
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const item = (title, guid) => `<item><title>${title}</title><guid>${guid}</guid><link>http://ix.test/get/${guid}</link><newznab:attr name="size" value="70000000"/><newznab:attr name="category" value="3030"/></item>`;
const queries = [];
globalThis.fetch = async (u) => {
  const q = new URL(String(u)).searchParams.get('q') || '';
  queries.push(q);
  // the title with its number finds one upload, the series name finds the others
  const items = /\b1$/.test(q)
    ? [item('Kiesel-Marvels_Kiesel_und_seine_Wal_Freunde_01_Hoerspiel_zur_Marvel_TV_Serie-WEB-MP3-2023', 'A')]
    : [item('Kiesel Hörspiel 01 - Marvels Kiesel und seine Wal-Freunde (Das Original-Hörspiel zur Marvel TV-Serie)', 'B'),
      item('Kiesel Hörspiel 03 - Marvels Kiesel und seine Wal-Freunde (Das Original-Hörspiel zur Marvel TV-Serie)', 'C')];
  return new Response(`<?xml version="1.0"?><rss xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel>${items.join('')}</channel></rss>`);
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.general, { region: 'de', contentLanguage: 'german' });
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k' });
state.settings.indexers = [{ id: 'ix1', name: 'IX', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
const { findReleases } = await import('../src/indexers.mjs');

const book = (extra = {}) => ({ asin: 'B000000005', title: 'Kiesel und seine Wal-Freunde 1', subtitle: 'Das Original-Hörspiel zur Marvel TV-Serie',
  authors: ['N.N.'], narrators: ['Jan Jansen'], series: [{ title: 'Kiesel und seine Wal-Freunde', seq: '1' }], genres: [], minutes: 57, language: 'german', ...extra });

test('a part with one usable release is searched by its series name as well', async () => {
  queries.length = 0;
  const found = await findReleases(book());
  assert.ok(queries.includes('Kiesel und seine Wal-Freunde'), JSON.stringify(queries));
  assert.deepEqual(found.filter((r) => r.ok).map((r) => r.guid).sort(), ['A', 'B'], 'episode 3 stays out');
});

test('a book that is no numbered part is searched as before', async () => {
  queries.length = 0;
  await findReleases(book({ title: 'Ein ganz anderes Buch über Walen', series: [] }));
  assert.ok(!queries.includes('Kiesel und seine Wal-Freunde'));
});
