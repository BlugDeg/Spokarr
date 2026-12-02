// Series whose names differ only in symbols are different series (#38)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
process.env.AUDIBLE_REGION = 'de';
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { norm, seriesKey } = await import('../src/util.mjs');

// Fake Audible catalog: a keyword search for "Die drei" finds both series, like audible.de
const book = (asin, series, seq) => ({ asin, title: `${series} ${seq}`, language: 'german', authors: [{ name: 'A' }], narrators: [],
  series: [{ title: series, sequence: String(seq) }], release_date: '2020-01-01' });
const catalog = [
  ...[1, 2, 3].map((i) => book(`B0FRAGE00${i}`, 'Die drei ???', i)),
  ...[1, 2].map((i) => book(`B0AUSRU00${i}`, 'Die drei !!!', i)),
  book('B0ROCKY001', 'Rocky Beach Crimes, Die drei ???', 1),
];
globalThis.fetch = async (u) => {
  const page = Number(new URL(u).searchParams.get('page') || 0);
  return new Response(JSON.stringify({ products: page ? [] : catalog }), { headers: { 'content-type': 'application/json' } });
};
const { listBy } = await import('../src/audible.mjs');
const { follow, followsOf } = await import('../src/watch.mjs');

test('seriesKey keeps the symbols that tell series apart, and ignores the rest as before', () => {
  assert.notEqual(seriesKey('Die drei ???'), seriesKey('Die drei !!!'));
  assert.equal(seriesKey('Die Drei ???'), seriesKey('die drei ???'));
  // no such symbol: exactly the key from before (norm)
  for (const s of ['TKKG', "Ender's Saga", 'Mr. Mercedes', 'Harry-Potter', 'Kürk Mantolu', 'Die Chroniken von Narnia, Teil 1']) {
    assert.equal(seriesKey(s), norm(s), s);
  }
});

test('a series lists only its own parts', async () => {
  const ausrufe = await listBy('series', 'Die drei !!!', { limit: 100, sort: 'part' });
  assert.deepEqual(ausrufe.map((b) => b.asin), ['B0AUSRU001', 'B0AUSRU002']);
  const frage = await listBy('series', 'Die drei ???', { limit: 100, sort: 'part' });
  assert.deepEqual(frage.map((b) => b.asin), ['B0FRAGE001', 'B0FRAGE002', 'B0FRAGE003']);
});

test('both series can be followed', async () => {
  const user = { id: 'u1', username: 'reader', role: 'user', permissions: { request: true } };
  state.users.push(user);
  await follow(user, { kind: 'series', name: 'Die drei ???' });
  await follow(user, { kind: 'series', name: 'Die drei !!!' });
  // following the same series again (other case) is still the same follow
  await follow(user, { kind: 'series', name: 'die drei ???' });
  assert.deepEqual(followsOf(user).map((f) => f.name).sort(), ['Die drei !!!', 'Die drei ???']);
});
