// A restart between "Audiobookshelf lists the item" and its match/tag does not leave the book unlinked (#291)
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
const library = path.join(dir, 'library');
process.env.DATA_DIR = path.join(dir, 'data');
process.env.LIBRARY_DIR = library;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const book = (t) => ({ asin: `B00000000${t}`, title: `Book ${t}`, authors: ['Ann Author'], narrators: [], series: [], genres: [] });
// what a SIGTERM during absMatch() left in requests.json: absId set, the match and tag not done yet
const midLink = (id, t, status) => ({ id, asin: book(t).asin, book: book(t), status, requestedBy: 'u1', absId: `li${t}`,
  path: path.join(library, 'Ann Author', `Book ${t}`), message: { code: 'not_scanned_yet' }, updatedAt: new Date().toISOString() });
fs.writeFileSync(path.join(process.env.DATA_DIR, 'requests.json'), JSON.stringify([
  midLink('r1', 1, 'processing'), // stopped during the link right after the import
  midLink('r2', 2, 'available'), // stopped during a later retry (or already recovered by a restart before this fix)
]));

const absCalls = [];
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(String(u));
  if (url.pathname.endsWith('/items')) {
    return Response.json({ results: [1, 2].map((t) => ({ id: `li${t}`, path: `/audiobooks/Ann Author/Book ${t}`, media: { metadata: { title: `Book ${t}` } } })) });
  }
  absCalls.push(`${o.method || 'GET'} ${url.pathname}`);
  return Response.json({});
};
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.abs, { url: 'http://abs.test', apiKey: 'k', libraryId: 'lib1', libraryMount: '/audiobooks' });
state.settings.general.tagRequester = true;
state.users.push({ id: 'u1', username: 'bob', role: 'user', permissions: {} });
const mod = await import('../src/requests.mjs');
// linking runs in the background after the poll where that exists
const linking = mod.linking || (() => Promise.resolve());

test('a link cut off by a restart is done again: matched, tagged, no longer "not scanned yet"', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let done = false;
    const run = mod.poll().then(linking).finally(() => { done = true; });
    while (!done) { await new Promise((r) => setImmediate(r)); mock.timers.tick(5000); }
    await run;
  } finally {
    mock.timers.reset();
  }
  for (const t of [1, 2]) {
    const req = state.requests.find((r) => r.id === `r${t}`);
    assert.equal(req.status, 'available');
    assert.equal(req.absId, `li${t}`);
    assert.equal(req.message, null, `r${t} still says ${req.message?.code}`);
    assert.ok(absCalls.includes(`POST /api/items/li${t}/match`), `r${t} was not matched:\n${absCalls.join('\n')}`);
    assert.ok(absCalls.includes(`PATCH /api/items/li${t}/media`), `r${t} was not tagged:\n${absCalls.join('\n')}`);
  }
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'requests.json'), 'utf8'));
  assert.deepEqual(saved.map((r) => r.message), [null, null], 'the link is saved');
});
