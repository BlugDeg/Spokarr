// Newznab titles with numeric character references are decoded (#157)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-ent-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { findReleases } = await import('../src/indexers.mjs');
const { decodeXml } = await import('../src/util.mjs');

let title = '';
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.hostname !== 'ix.test') throw new Error('network blocked: ' + u);
  return new Response(`<?xml version="1.0"?><rss xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><item><title>${title}</title><guid>g1</guid><link>http://ix.test/get/g1</link><enclosure url="http://ix.test/get/g1" length="400000000" type="application/x-nzb"/><newznab:attr name="size" value="400000000"/><newznab:attr name="category" value="3030"/></item></channel></rss>`);
};
state.settings.indexers = [{ id: 'i', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k', category: 'spokarr' });
const book = (t, author, language = 'english') => ({ asin: 'B000000001', title: t, subtitle: '', authors: [author], narrators: [], minutes: 600, abridged: false, series: [], language, genres: [] });

test('an apostrophe written as &#039; is shown as an apostrophe', async () => {
  title = 'Orson Scott Card - Ender&#039;s Game (Unabridged) MP3';
  const [r] = await findReleases(book("Ender's Game", 'Orson Scott Card'));
  assert.equal(r.title, "Orson Scott Card - Ender's Game (Unabridged) MP3");
});

test('a letter written as &#233; matches the title', async () => {
  title = 'Victor Hugo - Les Mis&#233;rables FRENCH';
  const [r] = await findReleases(book('Les Misérables', 'Victor Hugo', 'french'));
  assert.equal(r.title, 'Victor Hugo - Les Misérables FRENCH');
  assert.ok(!r.minus.includes('title_mismatch'), r.minus.join(','));
  assert.equal(r.ok, true);
});

test('references are decoded once, hex references too, and invalid ones are left alone', () => {
  assert.equal(decodeXml('a &amp;lt; b'), 'a &lt; b');
  assert.equal(decodeXml('&#x27;x&#X27; &amp; &quot;y&quot;'), `'x' & "y"`);
  assert.equal(decodeXml('&#99999999; &#0;'), '&#99999999; &#0;');
});
