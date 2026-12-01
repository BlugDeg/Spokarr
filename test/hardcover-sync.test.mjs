// Hardcover: a long "Want to Read" list is read completely, and nothing is dropped from a partial read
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

// Fake Hardcover GraphQL: `n` books on "Want to Read", newest (highest id) first, pages of 100
let n = 0;
globalThis.fetch = async (url, opts) => {
  if (String(url) !== 'https://api.hardcover.app/v1/graphql') throw new Error('no network: ' + url); // Audible matching runs later
  const { offset } = JSON.parse(opts.body).variables;
  const ids = Array.from({ length: Math.max(0, Math.min(100, n - offset)) }, (_, i) => n - offset - i);
  return new Response(JSON.stringify({ data: { me: [{ user_books: ids.map((id) => ({ book: { id, title: `Book ${id}`, contributions: [{ author: { name: 'Some Author' } }] } })) }] } }));
};
const watch = await import('../src/watch.mjs');
const user = { id: 'u1', username: 'alice', role: 'user', permissions: { request: true }, lists: { hardcover: { token: 't' } } };
state.users.push(user);
const listed = () => state.lists.filter((x) => x.source === 'hardcover').map((x) => Number(x.extId.slice(3)));

test('2300 books on "Want to Read": all of them are on the list, the oldest included', async () => {
  // the oldest 300 were on the list from an earlier sync, when it was shorter
  for (let id = 1; id <= 300; id++) state.lists.push({ id: `e${id}`, userId: 'u1', source: 'hardcover', extId: `hc:${id}`, title: `Book ${id}`, author: 'Some Author', asin: null, book: null, checkedAt: new Date().toISOString(), addedAt: new Date().toISOString() });
  n = 2300;
  await watch.syncHardcover(user);
  const ids = listed();
  assert.equal(ids.length, 2300);
  assert.equal(Math.min(...ids), 1);
});

test('a book taken off "Want to Read" still leaves the list', async () => {
  n = 2299; // book 2300 removed on Hardcover
  await watch.syncHardcover(user);
  assert.ok(!listed().includes(2300));
  assert.equal(listed().length, 2299);
});

test('a list longer than what is read keeps the entries it did not see', async () => {
  n = 10500; // over the limit: the newest 10000 (10500…501) are read, 500…1 are not
  await watch.syncHardcover(user);
  assert.equal(listed().length, 10500, 'the 10000 read, plus the 500 oldest from before');
  assert.ok(listed().includes(1), 'old entries are not dropped');
});
