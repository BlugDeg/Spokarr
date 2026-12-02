// A title with an apostrophe matches a release name without it (#223)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-ap-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { scoreRelease } = await import('../src/indexers.mjs');
const book = (title, authors) => ({ title, subtitle: '', authors, narrators: [], language: 'english' });

test('"Handmaids" and "Enders" match the titles with an apostrophe', () => {
  for (const [b, title] of [
    [book("The Handmaid's Tale", ['Margaret Atwood']), 'Margaret.Atwood.The.Handmaids.Tale.Unabridged.M4B'],
    [book('Ender’s Game', ['Orson Scott Card']), 'Orson Scott Card - Enders Game (Unabridged)'],
  ]) {
    const r = scoreRelease(b, { title });
    assert.ok(!r.minus.includes('title_mismatch'), title);
    assert.ok(r.ok, title);
  }
});

test('names that keep the apostrophe still match', () => {
  assert.ok(scoreRelease(book("The Handmaid's Tale", ['Margaret Atwood']), { title: "Margaret Atwood - The Handmaid's Tale (Unabridged)" }).ok);
  assert.ok(scoreRelease(book('Ender’s Game', ['Orson Scott Card']), { title: "Orson Scott Card - Ender's Game" }).ok);
});
