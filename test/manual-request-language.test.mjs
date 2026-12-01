// A manual request keeps every language the form offers (Turkish was dropped to the content language)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
state.settings.general.contentLanguage = 'english';
state.settings.indexers = [{ id: 'i1', name: 'Ix', url: 'http://ix.test', apiKey: 'k', categories: '3030', enabled: true }];
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k' });

const rss = (titles) => `<rss><channel>${titles.map((t, i) => `<item><title>${t}</title><guid>g${i}</guid>`
  + `<enclosure url="http://ix.test/get/${i}" length="300000000" type="application/x-nzb"/></item>`).join('')}</channel></rss>`;
globalThis.fetch = async () => new Response(rss(['Kurk Mantolu Madonna - Sabahattin Ali - Turkce Sesli Kitap', 'Madonna in a Fur Coat by Sabahattin Ali Unabridged English']));
const { searchManual } = await import('../src/requests.mjs');

test('the languages of the form are the ones the server accepts', () => {
  const form = fs.readFileSync(new URL('../public/pages/manual.js', import.meta.url), 'utf8').match(/const LANGS = (\[[^\]]*\])/)[1];
  const server = fs.readFileSync(new URL('../src/requests.mjs', import.meta.url), 'utf8').match(/const LANGS = (\[[^\]]*\])/)[1];
  assert.deepEqual(JSON.parse(server.replace(/'/g, '"')), JSON.parse(form.replace(/'/g, '"')));
});

test('a Turkish manual book picks the Turkish release', async () => {
  const out = await searchManual({ id: 'a', role: 'admin', permissions: {} }, { title: 'Kürk Mantolu Madonna', author: 'Sabahattin Ali', language: 'turkish' });
  const tr = out.find((r) => /Turkce/.test(r.title));
  assert.ok(!tr.minus.includes('wrong_language'), JSON.stringify(tr));
  assert.ok(tr.ok, JSON.stringify(tr));
});
