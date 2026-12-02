// The scan after an import is a plain one: a forced scan re-reads every book's metadata.json and undoes
// chapters, Audible matches and edits made in Audiobookshelf since (#237)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = dir;
const { loadState, state } = await import('../src/store.mjs');
await loadState();
after(() => fs.rmSync(dir, { recursive: true, force: true }));
Object.assign(state.settings.abs, { url: 'http://abs.test', apiKey: 'k', libraryId: 'lib1' });
const scans = [];
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(String(u));
  if (url.pathname.endsWith('/scan')) { scans.push({ method: o.method, path: url.pathname, query: url.search }); return Response.json({}); }
  return Response.json({ results: [] });
};
const { absScan } = await import('../src/abs.mjs');

test('absScan asks for a plain library scan, not a forced one', async () => {
  assert.equal(await absScan(), true);
  assert.deepEqual(scans, [{ method: 'POST', path: '/api/libraries/lib1/scan', query: '' }]);
});
