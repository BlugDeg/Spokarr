// Library folder template: parsing, the values, and the default giving exactly the old Author/Title folders
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderParts, parseFolderTemplate, PREVIEW_BOOKS } from '../src/naming.mjs';
import { cleanTitle, fitBytes, realAuthors, safeName } from '../src/util.mjs';

const book = (o = {}) => ({ authors: ['Martha Wells'], title: 'All Systems Red', narrators: ['Kevin R. Free'], series: [{ title: 'The Murderbot Diaries', seq: '1' }], release: '2017-05-02', asin: 'B06XRMLPXJ', ...o });
const code = (t) => { try { parseFolderTemplate(t); return 'ok'; } catch (e) { return e.code; } };

test('mistakes in a template are named', () => {
  assert.equal(code(''), 'folder_template_empty');
  assert.equal(code(' / / '), 'folder_template_empty');
  assert.equal(code('x'.repeat(201) + '{title}'), 'folder_template_long');
  assert.equal(code('{author}/{title'), 'folder_template_brace');
  assert.equal(code('{author}}/{title}'), 'folder_template_brace');
  assert.equal(code('{author}/{{title}}'), 'folder_template_brace');
  assert.equal(code('{series/}{title}'), 'folder_template_slash');
  assert.equal(code('{Author}/{title}'), 'folder_template_unknown');
  assert.equal(code('{author}/{name - }{title}'), 'folder_template_unknown');
  assert.equal(code('../{title}'), 'folder_template_dots');
  assert.equal(code('{author}/./{title}'), 'folder_template_dots');
  assert.equal(code('{author}/{series}'), 'folder_template_title');
  assert.equal(code('{author}/{title}/{year}'), 'folder_template_title');
  assert.equal(code('漢'.repeat(34) + '{title}'), 'folder_template_text');
  assert.equal(code('{author}/{x - }{title}'.replace('x', 'year') + '-'.repeat(97)), 'ok'); // " - " + 97 = 100 bytes of text
  assert.equal(code('{author}/\u0000x/{title}'), 'folder_template_control');
  assert.equal(code('{author}\t/{title}'), 'folder_template_control');
  assert.equal(code('{author}/{title:00}'), 'folder_template_pad');
  assert.equal(code('{author}/{year:00 - }{title}'), 'folder_template_pad');
  assert.equal(code('{author}/{seriesPart:1}{title}'), 'folder_template_pad');
  assert.equal(code('{author}/{seriesPart:0x - }{title}'), 'folder_template_pad');
  assert.equal(code('{étitle}/{title}'), 'folder_template_unknown');
  assert.equal(code('{title}'), 'ok');
  assert.equal(code('/{author}//{title}/'), 'ok');
  assert.equal(code('{author}/{series}/{seriesPart:00 - }{year - }{title}{ narrator}'), 'ok');
});

test('the default gives the old Author/Title folders, for any title and author', () => {
  // seeded pseudo-random strings with what makes names hard: separators, $, dots, brackets, long text, CJK
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const pool = ['a', 'Z', ' ', '.', '-', '_', ',', '$', '&', "'", '(', ')', '[', ']', '/', '\\', ':', '?', '*', '"', '<', '|', '{', '}', 'é', 'と', '\t', '1', 'title', 'Unabridged', '(Unabridged)'];
  const str = () => { let s = ''; const n = rnd(30); for (let k = 0; k < n; k++) s += pool[rnd(pool.length)]; return rnd(40) ? s : s.repeat(30); };
  let compared = 0;
  for (let i = 0; i < 30000; i++) {
    const b = { authors: rnd(10) ? [str(), str()] : [], title: str(), narrators: [], series: [] };
    // Two deliberate changes: a name cut at 120 characters no longer ends in a space (a folder SMB and
    // Windows cannot open), and "." or ".." (the library folder or the one above) becomes "_"
    const old = [fitBytes(safeName(realAuthors(b.authors)[0] || 'Unknown'), 240), fitBytes(safeName(cleanTitle(b.title)), 240)].map((n) => n.trimEnd());
    if (old.some((n) => n === '.' || n === '..')) continue;
    assert.deepEqual(folderParts('{author}/{title}', b), old, JSON.stringify(b));
    compared++;
  }
  assert.ok(compared > 29000);
  assert.deepEqual(folderParts('{author}/{title}', { authors: ['..'], title: '.' }), ['_', '_']);
});

test('tokens, folders left out, optional text and padding', () => {
  const t = '{author}/{series}/{seriesPart:00 - }{year - }{title}';
  assert.deepEqual(folderParts(t, book()), ['Martha Wells', 'The Murderbot Diaries', '01 - 2017 - All Systems Red']);
  // no series, no year: the series folder and both optional parts go
  assert.deepEqual(folderParts(t, book({ series: [], release: '' })), ['Martha Wells', 'All Systems Red']);
  assert.deepEqual(folderParts('{author}/{title} [{asin}]{ narrator}', book()), ['Martha Wells', 'All Systems Red [B06XRMLPXJ] Kevin R. Free']);
  // a manual request has no ASIN: the optional block goes with it, while a plain token leaves its text
  assert.deepEqual(folderParts('{author}/{title}{ [asin]}', book({ manual: true, asin: 'M00000000' })), ['Martha Wells', 'All Systems Red']);
  assert.deepEqual(folderParts('{author}/{title} [{asin}]', book({ manual: true, asin: 'M00000000' })), ['Martha Wells', 'All Systems Red []']);
  // a folder whose tokens are all empty goes, with its text
  assert.deepEqual(folderParts('{author}/Series {series} #{seriesPart}/{title}', book({ series: [] })), ['Martha Wells', 'All Systems Red']);
  assert.deepEqual(folderParts('{author}/{seriesPart:000 - }{title}', book({ series: [{ title: 'S', seq: '1.5' }] })), ['Martha Wells', '001.5 - All Systems Red']);
  // only the first author and the first narrator; a role ("- translator") is not the author
  assert.deepEqual(folderParts('{author}/{title}', book({ authors: ['Ann A - translator', 'Bob B'] })), ['Bob B', 'All Systems Red']);
  // values cannot add folders or leave the library: separators become spaces
  assert.deepEqual(folderParts('{author}/{series}/{title}', book({ series: [{ title: '../../etc', seq: '' }] })), ['Martha Wells', '.. .. etc', 'All Systems Red']);
  assert.deepEqual(folderParts('{series}/{title}', book({ series: [{ title: '..', seq: '' }] })), ['_', 'All Systems Red']);
  // a release date that is not a date gives no year; fields that are not lists give no value
  assert.deepEqual(folderParts('{author}/{year - }{title}', book({ release: 'TBA' })), ['Martha Wells', 'All Systems Red']);
  assert.deepEqual(folderParts('{author}/{title}{ narrator}', book({ narrators: 'John' })), ['Martha Wells', 'All Systems Red']);
  // control characters in a value become spaces
  assert.deepEqual(folderParts('{author}/{series}/{title}', book({ series: [{ title: 'Dune\u0000Saga\u001b[31m', seq: '' }] })), ['Martha Wells', 'Dune Saga [31m', 'All Systems Red']);
  // $ in a value is text, not a replacement pattern
  assert.deepEqual(folderParts('{author}/{title}', book({ title: 'Cash $& Carry $1' })), ['Martha Wells', 'Cash $& Carry $1']);
});

test('a long title is cut, not the year; every folder fits 240 bytes', () => {
  const long = book({ title: 'と'.repeat(200), series: [{ title: 'シ'.repeat(200), seq: '12' }] });
  const [, series, last] = folderParts('{author}/{series} ({seriesPart})/{year - }{title} ({narrator})', long);
  assert.ok(Buffer.byteLength(series) <= 240 && series.endsWith(' (12)'), series);
  assert.ok(Buffer.byteLength(last) <= 240 && last.startsWith('2017 - と') && last.endsWith(' (Kevin R. Free)'), last);
  for (const t of ['{title} - {title} - {title}', `${'x'.repeat(100)}{title}`, '{narrator}{series}{title}{asin}{year}']) {
    for (const n of folderParts(t, long)) assert.ok(Buffer.byteLength(n) <= 240, `${t}: ${Buffer.byteLength(n)}`);
  }
});

test('a long series name gives way before the title, so volumes stay apart', () => {
  const series = '転生したら第七王子だったので気ままに魔術を極めますが周囲の期待が大きすぎて困っています';
  const b = (title) => book({ series: [{ title: series, seq: '' }], title });
  const [one, two] = [`${series} 1`, `${series} 2`].map((t) => folderParts('{author}/{series}/{series} - {title}', b(t))[2]);
  assert.notEqual(one, two);
  assert.ok(one.endsWith(' 1') && Buffer.byteLength(one) <= 240, one);
});

test('a library at / still works', async () => {
  const { libraryPath } = await import('../src/naming.mjs');
  assert.equal(libraryPath('/', ['A', 'T']), '/A/T');
  assert.throws(() => libraryPath('/lib', ['..', 'x']), { code: 'folder_template_outside' });
});

test('the title is never cut away, so two long names stay apart', () => {
  const t = '{author} - {series} - {narrator} - {title}';
  const b = (title) => book({ authors: ['作'.repeat(28)], series: [{ title: '系'.repeat(28), seq: '' }], narrators: ['声'.repeat(28)], title });
  const one = folderParts(t, b('題'.repeat(30)))[0];
  const two = folderParts(t, b('別'.repeat(30)))[0];
  assert.notEqual(one, two);
  assert.ok(one.includes('題'.repeat(20)) && Buffer.byteLength(one) <= 240, one);
});

test('the preview books render with the default', () => {
  assert.deepEqual(PREVIEW_BOOKS.map((b) => folderParts('{author}/{title}', b).join('/')),
    ['Martha Wells/All Systems Red', 'José Écrivain/Le Voyage Parts One and Two', 'Jane Author/A Book Without Series']);
});
