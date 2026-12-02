// A new Goodreads export replaces the list: books no longer on "to-read" leave it (#167)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-gr-'));
const { state, loadState } = await import('../src/store.mjs');
await loadState();
globalThis.fetch = async (u) => { throw new Error('network blocked: ' + u); };
const { importGoodreads, listOf } = await import('../src/watch.mjs');

const alice = { id: 'ali', username: 'alice', role: 'user', permissions: { request: true } };
const bob = { id: 'bob', username: 'bob', role: 'user', permissions: { request: true } };
state.users.push(alice, bob);
const row = (title, author, id) => ({ id, title, author, isbn: '' });
const titles = (u) => listOf(u).filter((x) => x.source === 'goodreads').map((x) => x.title).sort();

test('a book that left "to-read" leaves the list on the next import', async () => {
  await importGoodreads(alice, [row('Project Hail Mary', 'Andy Weir', '1'), row('The Martian', 'Andy Weir', '2'), row('Artemis', 'Andy Weir', '3')]);
  await importGoodreads(bob, [row('Dune', 'Frank Herbert', '9')]);
  const r = await importGoodreads(alice, [row('Project Hail Mary', 'Andy Weir', '1'), row('Klara and the Sun', 'Kazuo Ishiguro', '4')]);
  assert.deepEqual(titles(alice), ['Klara and the Sun', 'Project Hail Mary']);
  assert.equal(r.total, 2);
  assert.deepEqual(titles(bob), ['Dune'], "another person's list is untouched");
});

test('an export without usable rows does not empty the list', async () => {
  const carol = { id: 'car', username: 'carol', role: 'user', permissions: { request: true } };
  state.users.push(carol);
  await importGoodreads(carol, [row('Dune', 'Frank Herbert', '9')]);
  await importGoodreads(carol, [row('', '', 'x')]);
  assert.deepEqual(titles(carol), ['Dune']);
});
