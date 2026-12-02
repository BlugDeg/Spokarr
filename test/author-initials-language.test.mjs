// Author initials like "JP" or "TR" are not language codes (#221)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-ai-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { scoreRelease } = await import('../src/indexers.mjs');
const book = (title, authors, narrators = []) => ({ title, subtitle: '', authors, narrators, language: 'english' });

test('"JP Delaney" and "TR Ragan" releases are not wrong-language', () => {
  for (const [b, title] of [
    [book('The Girl Before', ['JP Delaney']), 'JP Delaney - The Girl Before (Unabridged) M4B'],
    [book('The Girl Before', ['J.P. Delaney']), 'JP Delaney - The Girl Before (Unabridged) M4B'],
    [book('Her Last Goodbye', ['T.R. Ragan'], ['Kate Rudd']), 'TR Ragan - Her Last Goodbye - Kate Rudd'],
  ]) {
    const r = scoreRelease(b, { title });
    assert.ok(!r.minus.includes('wrong_language'), title);
    assert.ok(r.ok, title);
  }
});

test('a language code that is not part of a name still counts', () => {
  const r = scoreRelease(book('The Girl Before', ['JP Delaney']), { title: 'JP Delaney - The Girl Before [FR]' });
  assert.ok(r.minus.includes('wrong_language'));
});
