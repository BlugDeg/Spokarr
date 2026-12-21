// Imports follow the library folder template; "Keep .nfo files" keeps the release notes
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.LIBRARY_DIR = path.join(dir, 'library');
const LIB = process.env.LIBRARY_DIR;
fs.mkdirSync(LIB, { recursive: true });
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const jobs = {};
globalThis.fetch = async (u) => {
  const p = new URL(String(u)).searchParams;
  if (p.get('mode') === 'queue') return Response.json({ queue: { slots: [] } });
  if (p.get('mode') === 'history') return Response.json({ history: { slots: [{ status: 'Completed', storage: jobs[p.get('nzo_ids')] }] } });
  return Response.json({});
};
Object.assign(state.settings.sab, { enabled: true, url: 'http://sab.test', apiKey: 'k' });
state.settings.abs.url = ''; // Audiobookshelf off: only the import matters
const { poll } = await import('../src/requests.mjs');

let n = 0;
async function importBook(o, files = ['Part 01.mp3', 'Part 02.mp3']) {
  const id = `r${++n}`;
  const job = path.join(dir, 'downloads', id);
  fs.mkdirSync(job, { recursive: true });
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(job, f)), { recursive: true }); fs.writeFileSync(path.join(job, f), 'x'); }
  jobs[id] = job;
  const book = { asin: `B00000000${n}`, title: 'Book', authors: ['Jane Author'], narrators: ['Nora Narrator'], series: [], genres: [], release: '2020-05-01', ...o };
  state.requests.push({ id, asin: book.asin, book, status: 'downloading', requestedBy: 'u', download: { client: 'sab', ref: id } });
  await poll();
  const req = state.requests.find((r) => r.id === id);
  assert.equal(req.status, 'available', JSON.stringify(req.message));
  return path.relative(LIB, req.path);
}

test('without a template setting: Author/Title as before', async () => {
  assert.equal(state.settings.library.folderTemplate, '{author}/{title}');
  assert.equal(await importBook({ title: 'Plain' }), path.join('Jane Author', 'Plain'));
  // also when the author folder holds a stray audio file: the default layout never adds " (2)" to it
  fs.mkdirSync(path.join(LIB, 'Loose Author'), { recursive: true });
  fs.writeFileSync(path.join(LIB, 'Loose Author', 'Short Story.mp3'), 'x');
  assert.equal(await importBook({ title: 'Novel', authors: ['Loose Author'] }), path.join('Loose Author', 'Novel'));
  // a file where the author folder belongs: the import used to fail, now the folder gets " (2)"
  fs.writeFileSync(path.join(LIB, 'File Author'), 'x');
  assert.equal(await importBook({ title: 'Novel', authors: ['File Author'] }), path.join('File Author (2)', 'Novel'));
});

test('the template decides the folders; file names stay as downloaded', async () => {
  state.settings.library.folderTemplate = '{author}/{series}/{seriesPart:00 - }{year - }{title}';
  const rel = await importBook({ title: 'First', series: [{ title: 'The Saga', seq: '1' }] });
  assert.equal(rel, path.join('Jane Author', 'The Saga', '01 - 2020 - First'));
  assert.deepEqual(fs.readdirSync(path.join(LIB, rel)).sort(), ['Part 01.mp3', 'Part 02.mp3', 'metadata.json']);
  // no series and no release date: the series folder and the optional parts are left out
  assert.equal(await importBook({ title: 'Loner', release: '' }), path.join('Jane Author', 'Loner'));
});

test('a series folder never goes inside a book folder of the same name', async () => {
  // the standalone "Foundation" first, then a book of the series "Foundation"
  assert.equal(await importBook({ title: 'Foundation', release: '' }), path.join('Jane Author', 'Foundation'));
  const rel = await importBook({ title: 'Foundation and Empire', release: '', series: [{ title: 'Foundation', seq: '2' }] });
  assert.equal(rel, path.join('Jane Author', 'Foundation (2)', '02 - Foundation and Empire'));
  // the same book again goes beside it, inside the same series folder
  const again = await importBook({ title: 'Foundation and Empire', release: '', series: [{ title: 'Foundation', seq: '2' }] });
  assert.equal(again, path.join('Jane Author', 'Foundation (2)', '02 - Foundation and Empire (2)'));
  // the next book of that series goes to the same series folder
  const third = await importBook({ title: 'Second Foundation', release: '', series: [{ title: 'Foundation', seq: '3' }] });
  assert.equal(third, path.join('Jane Author', 'Foundation (2)', '03 - Second Foundation'));
  // a standalone book with its audio only in disc folders is a book folder too (its metadata.json)
  assert.equal(await importBook({ title: 'Dune', release: '' }, ['CD1/a.mp3', 'CD2/b.mp3']), path.join('Jane Author', 'Dune'));
  assert.equal(await importBook({ title: 'Dune Messiah', release: '', series: [{ title: 'Dune', seq: '2' }] }), path.join('Jane Author', 'Dune (2)', '02 - Dune Messiah'));
  // the standalone book still holds only its own files
  assert.deepEqual(fs.readdirSync(path.join(LIB, 'Jane Author', 'Foundation')).sort(), ['Part 01.mp3', 'Part 02.mp3', 'metadata.json']);
});

test('an invalid template in settings.json falls back to Author/Title', async () => {
  state.settings.library.folderTemplate = '{author}/{oops}';
  assert.equal(await importBook({ title: 'Fallback' }), path.join('Jane Author', 'Fallback'));
});

test('.nfo files are removed by default and kept with keepNfo', async () => {
  state.settings.library.folderTemplate = '{author}/{title}';
  const files = ['book.m4b', 'release.nfo', 'book.par2', 'book.sfv'];
  state.settings.library.keepNfo = false;
  assert.deepEqual(fs.readdirSync(path.join(LIB, await importBook({ title: 'NoNfo' }, files))).sort(), ['book.m4b', 'metadata.json']);
  state.settings.library.keepNfo = true;
  assert.deepEqual(fs.readdirSync(path.join(LIB, await importBook({ title: 'WithNfo' }, files))).sort(), ['book.m4b', 'metadata.json', 'release.nfo']);
});
