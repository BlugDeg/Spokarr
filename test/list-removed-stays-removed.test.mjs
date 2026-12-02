// A book removed from a reading list does not come back with the next sync or import (#193)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-rm-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
let shelf = [];
globalThis.fetch = async (u) => {
  if (String(u).startsWith('https://api.hardcover.app/')) {
    return Response.json({ data: { me: [{ user_books: shelf.map(([id, title]) => ({ book: { id, title, contributions: [{ author: { name: 'Some Author' } }] } })) }] } });
  }
  return new Response('{}', { status: 404 }); // Audible: nothing found
};
const { setLists, syncHardcover, removeFromList, importGoodreads, listOf } = await import('../src/watch.mjs');
const titles = (u, source) => listOf(u).filter((x) => x.source === source).map((x) => x.title).sort();
const entry = (u, title) => listOf(u).find((x) => x.title === title);

test('Hardcover: a removed book stays removed until it leaves the shelf and is added again', async () => {
  const user = { id: 'u1', username: 'anna', role: 'user', permissions: { request: true } };
  state.users.push(user);
  shelf = [[11, 'Obscure Book'], [12, 'Other Book']];
  await setLists(user, { hardcoverToken: 'tok' });
  await removeFromList(user, entry(user, 'Obscure Book').id);
  await syncHardcover(user);
  assert.deepEqual(titles(user, 'hardcover'), ['Other Book'], 'still removed after a sync');
  await setLists(user, { auto: true }); // saving the list settings keeps it removed
  await syncHardcover(user);
  assert.deepEqual(titles(user, 'hardcover'), ['Other Book']);
  shelf = [[12, 'Other Book']]; // taken off "Want to Read" …
  await syncHardcover(user);
  shelf = [[11, 'Obscure Book'], [12, 'Other Book']]; // … and put back later
  await syncHardcover(user);
  assert.deepEqual(titles(user, 'hardcover'), ['Obscure Book', 'Other Book']);
});

test('Goodreads: a removed book stays removed on the next import', async () => {
  const user = { id: 'u2', username: 'ben', role: 'user', permissions: { request: true } };
  state.users.push(user);
  const rows = [{ id: '1', title: 'Obscure Book', author: 'Some Author' }, { id: '2', title: 'Other Book', author: 'Some Author' }];
  await importGoodreads(user, rows);
  await removeFromList(user, entry(user, 'Obscure Book').id);
  await importGoodreads(user, rows);
  assert.deepEqual(titles(user, 'goodreads'), ['Other Book']);
});
