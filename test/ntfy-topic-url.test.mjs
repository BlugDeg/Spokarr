// An ntfy server URL that already ends in the topic (as the ntfy app shows it) is used as the server (#257)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-ntfy-url-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { testNotify } = await import('../src/notify.mjs');
const posts = [];
globalThis.fetch = async (u, o) => { posts.push({ url: String(u), body: JSON.parse(o.body) }); return new Response('{}'); };

test('a server URL ending in the topic is posted to the server root', async () => {
  posts.length = 0;
  await testNotify('ntfy', { enabled: true, server: 'https://ntfy.example/spokarr-alerts', topic: 'spokarr-alerts', token: '' });
  assert.equal(posts[0].url.replace(/\/$/, ''), 'https://ntfy.example');
  assert.equal(posts[0].body.topic, 'spokarr-alerts');
});

test('a server under a path of its own is kept', async () => {
  posts.length = 0;
  await testNotify('ntfy', { enabled: true, server: 'https://host.example/ntfy/', topic: 'spokarr', token: '' });
  assert.equal(posts[0].url.replace(/\/$/, ''), 'https://host.example/ntfy');
});

test('a server whose host name is the topic is kept', async () => {
  const before = posts.length;
  await testNotify('ntfy', { enabled: true, server: 'http://ntfy', topic: 'ntfy', token: '' });
  assert.equal(posts.length, before + 1);
  assert.equal(posts.at(-1).url.replace(/\/$/, ''), 'http://ntfy');
});
