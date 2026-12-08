// Chaptarr as the indexer: without an indexer of Spokarr's own, "View releases" lists what Chaptarr's
// indexers have, and the picked release is downloaded by Chaptarr (#28)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-chaptarr-rel-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { findReleases } = await import('../src/indexers.mjs');
const { requestWithRelease } = await import('../src/requests.mjs');

const cand = { title: 'Dune', foreignBookId: 'fb1', author: { authorName: 'Frank Herbert', foreignAuthorId: 'fa1' } };
const rel = (o) => ({ guid: 'g1', indexerId: 3, indexer: 'MyAnonamouse', title: 'Frank Herbert - Dune [m4b]', size: 600 * 1048576, protocol: 'torrent', seeders: 12, publishDate: '2026-11-01T00:00:00Z', bookId: 7, ...o });
let books = [];
let answer = [];
let grabStatus = 200;
const calls = [];
globalThis.fetch = async (u, opt = {}) => {
  const p = String(u).replace('http://chaptarr.test/api/v1', '');
  const method = opt.method || 'GET';
  const body = opt.body ? JSON.parse(opt.body) : null;
  calls.push({ method, p, body });
  if (p.startsWith('/book/lookup')) return Response.json([{ ...cand, localBookId: books[0]?.id || 0 }]);
  if (method === 'GET' && p === '/book') return Response.json(books);
  if (method === 'GET' && p === '/book/7') return books[0] ? Response.json(books[0]) : new Response('', { status: 404 });
  if (method === 'POST' && p === '/book') { books = [{ id: 7, foreignBookId: 'fb1', monitored: body.monitored, audiobookMonitored: body.audiobookMonitored }]; return Response.json(books[0]); }
  if (method === 'PUT' && p === '/book/monitor') { books[0].monitored = body.monitored; return Response.json({}); }
  if (method === 'GET' && p === '/release?bookId=7') return Response.json(answer);
  if (method === 'POST' && p === '/release') return grabStatus === 200 ? Response.json(body) : Response.json({ message: 'Couldn\'t find requested release in cache, try searching again' }, { status: grabStatus });
  throw new Error('network blocked: ' + method + ' ' + u);
};
Object.assign(state.settings.chaptarr, { enabled: true, url: 'http://chaptarr.test', apiKey: 'k', rootFolder: '/books/audio', qualityProfileId: 1, metadataProfileId: 1 });
state.settings.indexers = [];
state.settings.prowlarr.enabled = false;
const dune = { asin: 'B00B5HZGUG', title: 'Dune', subtitle: '', authors: ['Frank Herbert'], narrators: [], language: 'english', minutes: 1260, abridged: false, series: [] };
const admin = { id: 'u1', role: 'admin' };

test('without an indexer of its own, Chaptarr\'s releases are listed', async () => {
  answer = { releases: [rel()], hiddenReleases: [rel({ guid: 'g2', title: 'Frank Herbert - Dune [mp3 32kbps]' })] };
  const found = await findReleases(dune);
  assert.equal(found.length, 2);
  const [a, b] = found;
  assert.equal(a.guid, 'chaptarr:3:g1');
  assert.equal(a.indexer, 'MyAnonamouse (Chaptarr)');
  assert.equal(a.protocol, 'torrent');
  assert.equal(a.seeders, 12);
  // no download client in Spokarr is needed: Chaptarr downloads
  assert.ok(!a.minus.includes('no_client'));
  assert.ok(!a.minus.includes('chaptarr_rejected'));
  assert.ok(b.minus.includes('chaptarr_rejected'));
});

test('looking at releases adds the book unmonitored and starts no search in Chaptarr', async () => {
  assert.equal(books[0].monitored, false);
  assert.ok(!calls.some((c) => c.p === '/command'));
});

test('a Chaptarr that answers with a plain list (like Readarr) works too', async () => {
  answer = [rel(), rel({ guid: 'g3', protocol: 'usenet', seeders: null, rejected: true })];
  const found = await findReleases(dune);
  assert.deepEqual(found.map((r) => r.guid).sort(), ['chaptarr:3:g1', 'chaptarr:3:g3']);
  const nzb = found.find((r) => r.guid === 'chaptarr:3:g3');
  assert.equal(nzb.seeders, null);
  assert.ok(nzb.minus.includes('chaptarr_rejected'));
});

test('the picked release is grabbed by Chaptarr and followed there', async () => {
  answer = { releases: [rel()], hiddenReleases: [] };
  state.requests.length = 0;
  state.requests.push({ id: 'r1', asin: dune.asin, book: dune, requestedBy: 'u1', status: 'pending', createdAt: new Date().toISOString() });
  calls.length = 0;
  const req = await requestWithRelease(admin, dune.asin, 'chaptarr:3:g1');
  const grab = calls.find((c) => c.method === 'POST' && c.p === '/release');
  assert.deepEqual(grab.body, { guid: 'g1', indexerId: 3, bookId: 7 });
  assert.equal(req.status, 'downloading');
  assert.deepEqual(req.download, { client: 'chaptarr', ref: 7 });
  assert.equal(req.release.title, 'Frank Herbert - Dune [m4b]');
  assert.equal(books[0].monitored, true);
});

test('a release Chaptarr no longer knows fails with a message that says so', async () => {
  state.requests.length = 0;
  state.requests.push({ id: 'r2', asin: dune.asin, book: dune, requestedBy: 'u1', status: 'pending', createdAt: new Date().toISOString() });
  grabStatus = 404;
  await assert.rejects(requestWithRelease(admin, dune.asin, 'chaptarr:3:g1'), (e) => e.code === 'chaptarr_release_gone');
  grabStatus = 200;
});

test('a Chaptarr without an indexer says so instead of "no results"', async () => {
  answer = { indexersQueried: 0, releases: [], hiddenReleases: [] };
  await assert.rejects(findReleases(dune), (e) => e.code === 'chaptarr_no_indexers');
});

test('all of Chaptarr\'s indexers failing is not "no results" either', async () => {
  answer = { indexersQueried: 1, indexersFailed: 1, releases: [], hiddenReleases: [] };
  await assert.rejects(findReleases(dune), (e) => e.code === 'chaptarr_indexers_failed' && e.params.count === 1);
  // an indexer that answered with nothing is
  answer = { indexersQueried: 1, indexersFailed: 0, releases: [], hiddenReleases: [] };
  assert.deepEqual(await findReleases(dune), []);
});

test('a manual search by someone who needs approval does not touch Chaptarr', async () => {
  const { searchManual } = await import('../src/requests.mjs');
  answer = { releases: [rel()], hiddenReleases: [] };
  calls.length = 0;
  const input = { title: 'Dune', author: 'Frank Herbert' };
  await assert.rejects(searchManual({ id: 'u2', role: 'user', permissions: { request: true } }, input), (e) => e.code === 'indexer_not_configured');
  assert.equal(calls.length, 0);
  const found = await searchManual({ id: 'u3', role: 'user', permissions: { request: true, autoApprove: true } }, input);
  assert.equal(found[0].guid, 'chaptarr:3:g1');
  assert.equal(found[0].link, undefined);
});

test('with an indexer of Spokarr\'s own, Chaptarr\'s are not searched', async () => {
  state.settings.indexers = [{ name: 'ix', enabled: true, url: 'http://ix.test', apiKey: 'k', categories: '3030' }];
  calls.length = 0;
  await findReleases(dune).catch(() => {});
  assert.ok(!calls.some((c) => c.p.startsWith('/release') || c.p.startsWith('/book')), JSON.stringify(calls));
  state.settings.indexers = [];
});
