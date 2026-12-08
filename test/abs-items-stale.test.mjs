// An Audiobookshelf that fails to list the library (too slow, restarting) does not make owned books
// look missing: the last good list is used, and with none, automatic requests wait instead of requesting.
// A hung one does not hold up page views: they wait at most 20 s, and only once a minute.
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.LIBRARY_DIR = path.join(dir, 'library');
fs.mkdirSync(process.env.LIBRARY_DIR, { recursive: true });
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
Object.assign(state.settings.abs, { url: 'http://abs.test', apiKey: 'k', libraryId: 'lib1' });

const OWNED = 'B0OWNED001';
let abs = 'down'; // 'up' | 'down' | 'timeout' | 'hang'
let listTimeout = 0;
let listCalls = 0;
let hung = null; // { resolve, reject } of a library list that has not answered
const LIST = { results: [
  { id: 'li1', path: '/audiobooks/Jane Author/Owned Book', media: { numAudioFiles: 3, metadata: { title: 'Owned Book', authorName: 'Jane Author', asin: OWNED } } },
] };
const realTimeout = AbortSignal.timeout;
globalThis.fetch = async (u, opts = {}) => {
  u = String(u);
  // a second library, to switch to in the settings
  if (u.startsWith('http://abs.test/api/libraries/lib2/items')) return Response.json({ results: [{ id: 'li2', path: '/other/Book', media: { numAudioFiles: 1, metadata: { title: 'Other', authorName: 'X Y', asin: 'B0OTHER001' } } }] });
  if (u.startsWith('http://abs.test/api/libraries/lib1/items')) {
    listTimeout = opts.signal?.timeoutMs ?? 0;
    listCalls++;
    if (abs === 'down') throw new TypeError('fetch failed');
    if (abs === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    if (abs === 'hang') return new Promise((resolve, reject) => { hung = { resolve, reject }; });
    return Response.json(LIST);
  }
  if (u.includes(OWNED)) return Response.json({ product: { asin: OWNED, title: 'Owned Book', authors: [{ name: 'Jane Author' }], release_date: '2020-01-01' } });
  return Response.json({});
};
// remember the timeout each signal was made with, to check the one of the library list
AbortSignal.timeout = (ms) => Object.assign(realTimeout.call(AbortSignal, ms), { timeoutMs: ms });
after(() => { AbortSignal.timeout = realTimeout; });

const user = { id: 'u1', username: 'alice', role: 'admin', permissions: { request: true, autoApprove: true } };
state.users.push(user);
const { autoRequest, statusResolver } = await import('../src/requests.mjs');
const { uncache } = await import('../src/util.mjs');
const { absItems } = await import('../src/abs.mjs');
// a minute passes in no time (Audible's own pauses keep real timers; the 20 s wait gets fake ones below)
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
after(() => { Date.now = realNow; });
const minutePasses = () => { skew += 61e3; };
const flush = () => new Promise((r) => setImmediate(r));
/** Settles `p` while the fake clock runs on by `ms`; reports whether it settled and with what. */
async function within(p, ms) {
  let done = false;
  let value;
  p.then((v) => { done = true; value = v; }, (e) => { done = true; value = e; });
  for (let t = 0; t < ms && !done; t += 1000) { await flush(); mock.timers.tick(1000); }
  await flush();
  return { done, value };
}
// ends a list request that is still hanging, also when a test failed half way
const endHung = (how) => { if (!hung) return; const h = hung; hung = null; how(h); };
const hungTimesOut = () => endHung((h) => h.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')));
const book = { asin: OWNED, title: 'Owned Book', authors: ['Jane Author'] };

// runs first: this process has never seen a good list yet
test('no good list ever and Audiobookshelf down: no automatic request, the caller tries again later', async () => {
  abs = 'down';
  uncache('abs:items');
  await assert.rejects(autoRequest(user, OWNED, 'follow'), 'unknown library is reported, not taken as empty');
  assert.equal(state.requests.length, 0, 'no request for a book that may be in the library');
  // the book page keeps showing what it showed before: nothing known
  assert.equal((await statusResolver())(book), null);
});

test('a hung Audiobookshelf and no good list: a book page waits at most 20 s, and the next one asks nothing', async (t) => {
  t.after(hungTimesOut);
  minutePasses();
  abs = 'hang';
  uncache('abs:items');
  const calls = listCalls;
  mock.timers.enable({ apis: ['setTimeout'] });
  const first = await within(statusResolver(), 20e3).finally(() => mock.timers.reset());
  assert.ok(first.done, 'the book page is answered after 20 s, not after the 60 s timeout');
  assert.equal(first.value(book), null, 'nothing known');
  // the list request ends with its 60 s timeout
  hungTimesOut();
  await flush();
  const second = await within(statusResolver(), 0);
  assert.ok(second.done, 'within the minute after a failure, the page is answered at once');
  assert.equal(listCalls - calls, 1, 'and Audiobookshelf is not asked again');
  await assert.rejects(absItems({ strict: true }), 'an automatic request still learns that the library is unknown');
  assert.equal(listCalls - calls, 1);
});

test('after one good list, a failing or timing-out Audiobookshelf still reports owned books as owned', async () => {
  state.requests.length = 0; // independent of the test before
  minutePasses(); // the failure before is a minute old
  abs = 'up';
  uncache('abs:items');
  assert.equal((await statusResolver())(book)?.state, 'available');
  for (const mode of ['down', 'timeout']) {
    abs = mode;
    minutePasses();
    uncache('abs:items');
    assert.equal((await statusResolver())(book)?.state, 'available', `book page (${mode})`);
    uncache('abs:items');
    assert.equal(await autoRequest(user, OWNED, 'follow'), null, `follow (${mode})`);
    assert.equal(state.requests.length, 0, `no second download (${mode})`);
  }
  assert.ok(listTimeout >= 60000, `the whole library gets more than the usual 20 s (got ${listTimeout})`);
});

test('with a last good list and an expired cache, the old list comes at once while one refresh runs', async (t) => {
  t.after(() => endHung((h) => h.resolve(Response.json(LIST))));
  minutePasses();
  abs = 'up';
  uncache('abs:items');
  await absItems({ fresh: true }); // a good list, fetched now
  minutePasses(); // the cache entry is over
  abs = 'hang';
  const calls = listCalls;
  const views = await within(Promise.all([statusResolver(), statusResolver(), absItems({ strict: true })]), 0);
  assert.ok(views.done, 'nobody waits for the refresh');
  assert.equal(views.value[0](book)?.state, 'available');
  assert.equal(views.value[2].length, 1);
  assert.equal(listCalls - calls, 1, 'one refresh in the background');
});

test('after an import (cache cleared), a new list every try; only a failure under a minute old is skipped', async () => {
  // linkInAbs: a scan, then every 5 s uncache('abs:items') and absItems({ fresh: true })
  minutePasses();
  abs = 'up';
  uncache('abs:items');
  await absItems({ fresh: true }); // a good list, fetched now
  const calls = listCalls;
  for (let i = 0; i < 3; i++) {
    skew += 5e3;
    uncache('abs:items');
    assert.equal((await absItems({ fresh: true })).length, 1);
  }
  assert.equal(listCalls - calls, 3, 'with Audiobookshelf healthy, each try asks it');
  abs = 'down';
  skew += 5e3;
  uncache('abs:items');
  assert.equal((await absItems({ fresh: true })).length, 1, 'failed: the last good list');
  for (let i = 0; i < 3; i++) {
    skew += 5e3;
    uncache('abs:items');
    const r = await within(absItems({ fresh: true }), 0);
    assert.ok(r.done && r.value.length === 1, 'answered at once with the last good list');
  }
  assert.equal(listCalls - calls, 4, 'the failure is not retried within the minute');
});

test('a cleared cache with a hung Audiobookshelf: the import waits at most 20 s, the next try not at all', async (t) => {
  t.after(hungTimesOut);
  minutePasses();
  abs = 'up';
  uncache('abs:items');
  await absItems({ fresh: true });
  abs = 'hang';
  uncache('abs:items');
  mock.timers.enable({ apis: ['setTimeout'] });
  const linking = await within(absItems({ fresh: true }), 20e3).finally(() => mock.timers.reset());
  assert.ok(linking.done && linking.value.length === 1, 'after 20 s the last good list');
  hungTimesOut();
  await flush();
  skew += 5e3;
  uncache('abs:items');
  const next = await within(absItems({ fresh: true }), 0);
  assert.ok(next.done, 'the next try, within the minute after the failure, at once');
});

test('a page view while an import has just cleared the cache gets the last good list at once', async (t) => {
  t.after(() => endHung((h) => h.resolve(Response.json(LIST))));
  minutePasses();
  abs = 'up';
  uncache('abs:items');
  await absItems({ fresh: true }); // a good list, seconds old
  abs = 'hang'; // a slow list
  skew += 5e3;
  uncache('abs:items'); // linkInAbs, between two tries
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const view = statusResolver();
    let done = false;
    view.then(() => { done = true; }, () => { done = true; });
    await flush();
    mock.timers.tick(50);
    await flush();
    assert.ok(done, 'answered within 50 ms, without waiting for the list');
    assert.equal((await view)(book)?.state, 'available');
  } finally {
    mock.timers.reset();
  }
});

test('after the library is changed in the settings, nobody joins a fetch still running for the old one', async (t) => {
  t.after(() => { endHung((h) => h.resolve(Response.json(LIST))); state.settings.abs.libraryId = 'lib1'; });
  // the list the test before left hanging was answered in its cleanup: let that fetch finish first
  for (let i = 0; i < 5; i++) await flush();
  minutePasses();
  abs = 'hang';
  uncache('abs:items');
  absItems().catch(() => {}); // a page view: the list of lib1 is on its way
  await flush();
  assert.ok(hung, 'the fetch for the old library runs');
  state.settings.abs.libraryId = 'lib2'; // what saving the settings does
  uncache('abs:');
  const after = absItems({ strict: true });
  await flush();
  endHung((h) => h.resolve(Response.json(LIST))); // the old library answers now
  const items = await after;
  assert.deepEqual(items.map((i) => i.id), ['li2'], 'the new library, not the old one');
});
