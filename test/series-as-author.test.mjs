// Kids' series and radio plays name the series in their releases, not the writers Audible lists
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-sa-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { scoreRelease } = await import('../src/indexers.mjs');
const { cleanTitle, seriesCore } = await import('../src/util.mjs');

const part = (title, series, extra = {}) => ({
  asin: 'B000000010', title, subtitle: '', authors: ['Erna Schreiber', 'Udo Feder'], narrators: ['Ein Sprecher'],
  series: [{ title: series, seq: '' }], minutes: 40, language: 'german', abridged: false, contentType: 'Product', ...extra,
});
const rel = (title) => ({ title, size: 60 * 1048576, protocol: 'usenet' });

test('the series name stands in for the author of a short title', () => {
  const b = part('Das fliegende Sandwich', 'Lotta Lamm');
  const r = scoreRelease(b, rel('Lotta Lamm - Folge 152 Das fliegende Sandwich'));
  assert.equal(r.ok, true, r.minus.join(', '));
  assert.ok(r.plus.includes('series'));
  // without the series it is still the bare title
  assert.ok(scoreRelease(b, rel('Das fliegende Sandwich')).minus.includes('author_missing'));
});

test('the kind of series is left out of its name ("… Hörspiele")', () => {
  const b = part('Die Übernachtungsparty (und 5 weitere Geschichten)', 'Turbo Trupp Hörspiele');
  const r = scoreRelease(b, rel('Turbo Trupp 26 - Die Übernachtungsparty (und 5 weitere Geschichten)'));
  assert.equal(r.ok, true, r.minus.join(', '));
});

test('a series named like the title does not vouch for itself', () => {
  const b = { title: 'Momo', subtitle: '', authors: ['Michael Ende'], narrators: [], series: [{ title: 'Momo', seq: '1' }], minutes: 400, language: 'german', abridged: false };
  const r = scoreRelease(b, rel('Momo und die Zeitdiebe Hoerbuch'));
  assert.ok(r.minus.includes('author_missing'));
  assert.ok(!r.plus.includes('series'));
});

test('"Das Original-Hörspiel zur TV-Serie" and "und drei andere Geschichten" are no part of the title', () => {
  assert.equal(cleanTitle('Eine Torte für den Wal und drei andere Geschichten. Das Original-Hörspiel zur TV-Serie'), 'Eine Torte für den Wal');
  assert.equal(seriesCore('Kiesel und Krabbe. Das Original-Hörspiel zur TV-Serie'), 'Kiesel und Krabbe');
  assert.equal(seriesCore('Turbo Trupp Hörspiele'), 'Turbo Trupp');
  assert.equal(cleanTitle('Der Hörspiel-Wal'), 'Der Hörspiel-Wal');
  const b = part('Eine Torte für den Wal und drei andere Geschichten. Das Original-Hörspiel zur TV-Serie', 'Kiesel und Krabbe. Das Original-Hörspiel zur TV-Serie', { minutes: 55 });
  const r = scoreRelease(b, rel('Kiesel und Krabbe - Folge 01 - Eine Torte für den Wal + drei Geschichten'));
  assert.equal(r.ok, true, r.minus.join(', '));
});
