// "Gekürzte Lesung" counts as abridged, "Ungekürzte Lesung" as unabridged (#219)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-abr-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { scoreRelease } = await import('../src/indexers.mjs');
const book = { title: 'Der Schwarm', subtitle: '', authors: ['Frank Schätzing'], narrators: [], language: 'german', abridged: false };
const score = (title) => scoreRelease(book, { title });

test('the -e forms are recognised', () => {
  const abridged = score('Frank Schätzing - Der Schwarm - Gekürzte Lesung German');
  const unabridged = score('Frank Schätzing - Der Schwarm - Ungekürzte Lesung German');
  assert.ok(abridged.minus.includes('abridged'));
  assert.ok(unabridged.plus.includes('unabridged'));
  assert.ok(unabridged.score > abridged.score, 'the unabridged release ranks first');
});

test('the short forms work as before', () => {
  assert.ok(score('Frank Schätzing - Der Schwarm (Gekürzt) German').minus.includes('abridged'));
  assert.ok(score('Frank Schätzing - Der Schwarm (Ungekürzt) German').plus.includes('unabridged'));
  assert.ok(!score('Frank Schätzing - Der Schwarm - Ungekürzte Lesung German').minus.includes('abridged'));
});
