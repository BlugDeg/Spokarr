// Genre names with a comma ("Mystery, Thriller & Suspense") survive the Settings form
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// public/pages/settings.js runs in the browser: load it next to small stand-ins for its imports
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.mkdirSync(path.join(sb, 'pages'));
fs.copyFileSync(path.join(root, 'public/pages/settings.js'), path.join(sb, 'pages/settings.js'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const session = { user: { role: "admin" } };');
fs.writeFileSync(path.join(sb, 'lib.js'), `
export const api = async () => ({}), busy = () => {}, copyText = () => {}, errText = () => '', languageName = (x) => x;
export const post = async () => ({}), put = async () => ({}), toast = () => {}, view = () => ({}), esc = (s) => String(s ?? '');
export const icon = new Proxy({}, { get: () => '' });
`);
const page = await import(path.join(sb, 'pages/settings.js'));
const KNOWN = ['Mystery, Thriller & Suspense', 'Relationships, Parenting & Personal Development', 'Science Fiction & Fantasy', 'Krimi', 'Romance'];

test('a stored genre with a comma is saved unchanged when the field is not touched', () => {
  assert.equal(typeof page.readGenres, 'function', 'the genre fields are split on every comma');
  const stored = ['Mystery, Thriller & Suspense', 'Krimi'];
  const shown = page.joinGenres(stored);
  assert.deepEqual(page.readGenres(shown, stored, []), stored); // even before the genre list has loaded
});

test('semicolons separate, commas inside a name stay', () => {
  assert.deepEqual(page.splitGenres('Mystery, Thriller & Suspense; Krimi', []), ['Mystery, Thriller & Suspense', 'Krimi']);
});

test('comma separated text as before: split, but known names are kept whole', () => {
  assert.deepEqual(page.splitGenres('Science Fiction & Fantasy, Krimi', KNOWN), ['Science Fiction & Fantasy', 'Krimi']);
  assert.deepEqual(page.splitGenres('Mystery, Thriller & Suspense', KNOWN), ['Mystery, Thriller & Suspense']);
  assert.deepEqual(page.splitGenres('Romance, Mystery, Thriller & Suspense, Krimi', KNOWN), ['Romance', 'Mystery, Thriller & Suspense', 'Krimi']);
  assert.deepEqual(page.splitGenres('Romance, Unknown Thing', KNOWN), ['Romance', 'Unknown Thing']);
});

test('the suggestions carry on after ";" and leave out what is already entered (#297)', () => {
  assert.deepEqual(page.genreOptions('', KNOWN), KNOWN);
  assert.deepEqual(page.genreOptions('Kri', KNOWN), KNOWN); // the browser filters by the typed text
  const next = page.genreOptions('Krimi; ', KNOWN);
  assert.ok(next.includes('Krimi; Romance'));
  assert.ok(!next.some((o) => o === 'Krimi; Krimi'));
  // a name with a comma in it stays one entry
  assert.ok(page.genreOptions('Mystery, Thriller & Suspense; Krimi; Ro', KNOWN).includes('Mystery, Thriller & Suspense; Krimi; Romance'));
});
