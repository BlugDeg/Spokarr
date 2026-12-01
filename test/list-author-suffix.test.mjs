// Reading-list authors with a name suffix ("Jr.") still find their audiobook
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const searched = [];
// Audible spells these authors without the suffix
globalThis.fetch = async (u) => {
  searched.push(new URL(String(u)).searchParams.get('author'));
  return Response.json({ products: [
    { asin: 'B002V5BV6U', title: 'Slaughterhouse-Five', authors: [{ name: 'Kurt Vonnegut' }], language: 'english', content_delivery_type: 'SinglePartBook' },
    { asin: 'B0036NDOPM', title: 'A Canticle for Leibowitz', authors: [{ name: 'Walter M. Miller' }], language: 'english', content_delivery_type: 'SinglePartBook' },
  ] });
};
const { loadState } = await import('../src/store.mjs');
await loadState();
const { findAudiobook } = await import('../src/watch.mjs');
const { matchScore } = await import('../src/chaptarr.mjs');

test('a list author with "Jr." finds the audiobook', async () => {
  assert.equal((await findAudiobook('Slaughterhouse-Five', 'Kurt Vonnegut Jr.'))?.asin, 'B002V5BV6U');
  assert.equal((await findAudiobook('A Canticle for Leibowitz', 'Walter M. Miller, Jr.'))?.asin, 'B0036NDOPM');
  assert.ok(!searched.some((a) => /jr/i.test(a || '')), 'Audible is searched without the suffix');
});

test('the surname still has to match', () => {
  const cand = { title: 'Slaughterhouse-Five', author: { authorName: 'Kurt Vonnegut' } };
  assert.ok(matchScore({ title: 'Slaughterhouse-Five', authors: ['Kurt Vonnegut Jr.'] }, cand) > 0);
  assert.equal(matchScore({ title: 'Slaughterhouse-Five', authors: ['Someone Else Jr.'] }, cand), 0);
  assert.equal(matchScore({ title: 'Slaughterhouse-Five', authors: ['Jr.'] }, cand), 0);
});
