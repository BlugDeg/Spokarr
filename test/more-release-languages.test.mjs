// "[ESP]" and Polish, Russian, Portuguese and Swedish releases are other languages (#227)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lang-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { scoreRelease } = await import('../src/indexers.mjs');
const dune = { title: 'Dune', subtitle: '', authors: ['Frank Herbert'], narrators: ['Simon Vance'], language: 'english' };

test('an English book: these releases are the wrong language', () => {
  for (const title of ['Frank Herbert - Dune [ESP]', 'Frank Herbert - Dune (Polish) MP3', 'Frank.Herbert.Diuna.Dune.PL.MP3',
    'Frank Herbert - Dune [RUS] MP3', 'Frank Herbert - Dune (Portuguese) M4B', 'Frank Herbert - Dune [SWE]']) {
    const r = scoreRelease(dune, { title });
    assert.ok(r.minus.includes('wrong_language'), title);
    assert.equal(r.ok, false, title);
  }
  assert.ok(scoreRelease(dune, { title: 'Frank Herbert - Dune (Unabridged) Simon Vance' }).ok);
});

test('a book in that language gets the language bonus', () => {
  const nombre = { title: 'El nombre del viento', subtitle: '', authors: ['Patrick Rothfuss'], narrators: [], language: 'spanish' };
  assert.ok(scoreRelease(nombre, { title: 'Patrick Rothfuss - El nombre del viento [ESP]' }).plus.includes('language'));
  const diuna = { title: 'Diuna', subtitle: '', authors: ['Frank Herbert'], narrators: [], language: 'polish' };
  const r = scoreRelease(diuna, { title: 'Frank Herbert - Diuna (Polski) MP3' });
  assert.ok(r.plus.includes('language'));
  assert.ok(r.ok);
});

test('"por" (Spanish "by") does not make a Spanish release Portuguese', () => {
  const nombre = { title: 'El nombre del viento', subtitle: '', authors: ['Patrick Rothfuss'], narrators: [], language: 'spanish' };
  assert.ok(!scoreRelease(nombre, { title: 'El nombre del viento por Patrick Rothfuss [ESP]' }).minus.includes('wrong_language'));
});
