// "{n} new" on My lists counts only books the "new from follows" row still shows (#213)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-nc-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { followsOf, personalRows } = await import('../src/watch.mjs');
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();

test('the count matches the Discover row, old finds no longer count', () => {
  const user = { id: 'u1', username: 'alice', role: 'user', permissions: { request: true } };
  state.users.push(user);
  state.follows.push({ id: 'f1', userId: 'u1', kind: 'author', name: 'Jane Writer', seen: ['B1', 'B2', 'B3', 'B4'],
    found: [{ asin: 'B4', title: 'New', at: ago(5) }, { asin: 'B3', title: 'Old', at: ago(90) }, { asin: 'B2', title: 'Older', at: ago(150) }, { asin: 'B1', title: 'Oldest', at: ago(200) }] });
  const [f] = followsOf(user);
  assert.equal(f.newCount, 1);
  assert.equal(f.newCount, personalRows(user).find((r) => r.id === 'follows').items.length);
  assert.equal(f.seen, undefined); // still not sent to the browser
});

test('the lists page shows that count', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const page = fs.readFileSync(path.join(root, 'public/pages/lists.js'), 'utf8');
  assert.match(page, /lists\.newCount', \{ n: f\.newCount \}/);
  assert.doesNotMatch(page, /n: f\.found\.length/);
});
