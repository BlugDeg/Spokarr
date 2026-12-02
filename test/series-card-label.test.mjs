// The series page labels each book with that series and its part number (#187)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-card-'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(root, 'public/lib.js'), path.join(sb, 'lib.js'));
fs.writeFileSync(path.join(sb, 'i18n.js'), "export const LANGUAGES = { en: 'English' }; export const lang = 'en'; export const locale = () => 'en-US'; export const t = (k) => k;");
const { card } = await import(pathToFileURL(path.join(sb, 'lib.js')).href);
const catalog = fs.readFileSync(path.join(root, 'public/pages/catalog.js'), 'utf8');

// as /api/list returns them: Audible lists the main series first
const books = [
  { asin: 'B0000000A1', title: 'Guards! Guards!', authors: ['Terry Pratchett'], narrators: [], series: [{ title: 'Discworld', seq: '8' }, { title: 'Discworld - City Watch', seq: '1' }] },
  { asin: 'B0000000A2', title: 'Men at Arms', authors: ['Terry Pratchett'], narrators: [], series: [{ title: 'Discworld', seq: '15' }, { title: 'Discworld - City Watch', seq: '2' }] },
];
const label = (html) => html.match(/<small>([^<]*#[^<]*)<\/small>/)?.[1];

test('on a series page the card shows that series and its part', () => {
  assert.deepEqual(books.map((b) => label(card(b, 'Discworld - City Watch'))), ['Discworld - City Watch #1', 'Discworld - City Watch #2']);
  assert.equal(label(card(books[0], 'discworld - city watch ')), 'Discworld - City Watch #1', 'case and spaces do not matter');
});

test('elsewhere the first series is shown as before', () => {
  assert.equal(label(card(books[0])), 'Discworld #8');
  assert.equal(label(card(books[0], 'Some Other Series')), 'Discworld #8');
});

test('the series page passes its series to the cards', () => {
  assert.match(catalog, /items\.map\(\(b\) => card\(b, isSeries \? name : ''\)\)/);
});
