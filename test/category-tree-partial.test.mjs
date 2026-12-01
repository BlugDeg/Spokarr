// An incomplete rebuild of the Audible category tree must not replace the complete snapshot (#125).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-cat-'));
process.env.LIBRARY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-lib-'));
const { state, loadState, DATA_DIR } = await import('../src/store.mjs');
await loadState();
const { categoryIndex, findGenre } = await import('../src/audible.mjs');
state.settings.general.region = 'us';

const snapFile = path.join(DATA_DIR, 'categories-us.json');
const snap = [
  { id: 'A', name: 'Science Fiction & Fantasy', depth: 0, path: 'Science Fiction & Fantasy' },
  { id: 'B', name: 'Mystery', depth: 0, path: 'Mystery' },
  { id: 'A1', name: 'Space Opera', depth: 1, path: 'Science Fiction & Fantasy > Space Opera' },
];
let calls = 0;
let throttle = true;
const json = (b) => new Response(JSON.stringify(b), { status: 200 });
globalThis.fetch = async (u) => {
  calls++;
  const p = new URL(String(u)).pathname;
  if (p === '/1.0/catalog/categories') return json({ categories: [{ id: 'A', name: 'Science Fiction & Fantasy' }, { id: 'B', name: 'Mystery' }] });
  if (p === '/1.0/catalog/categories/A') {
    if (throttle) throw new TypeError('fetch failed');
    return json({ category: { children: [{ id: 'A1', name: 'Space Opera' }] } });
  }
  return json({ category: { children: [] } });
};

test('a throttled rebuild serves the older complete snapshot, then retries after 30 minutes', async () => {
  const snapAt = Date.now() - 30 * 3600e3; // older than the 24 h TTL, so a rebuild is attempted
  fs.writeFileSync(snapFile, JSON.stringify({ at: snapAt, items: snap }));

  const first = await categoryIndex();
  assert.ok(first.some((n) => n.name === 'Space Opera'), 'complete snapshot served, not the incomplete tree');
  assert.ok(await findGenre('Space Opera'));

  throttle = false;
  calls = 0;
  const again = await categoryIndex();
  assert.equal(calls, 0, 'no new build right away');
  assert.ok(again.some((n) => n.name === 'Space Opera'));
  assert.equal(JSON.parse(fs.readFileSync(snapFile)).at, snapAt, 'the stand-in is not written to disk as a new snapshot');

  const realNow = Date.now;
  Date.now = () => realNow() + 31 * 60e3;
  try {
    calls = 0;
    const rebuilt = await categoryIndex();
    assert.ok(calls > 0, 'tree is built again after the retry window');
    assert.ok(rebuilt.some((n) => n.name === 'Space Opera'));
    assert.ok(JSON.parse(fs.readFileSync(snapFile)).at > snapAt, 'complete build becomes the new snapshot');
  } finally {
    Date.now = realNow;
  }
});
