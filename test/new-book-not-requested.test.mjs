// A "New book" notification does not say "Requested by" (#211)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-nb-'));
const sent = [];
globalThis.fetch = async (u, o) => { sent.push({ url: String(u), body: JSON.parse(o.body) }); return new Response('{}'); };
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { notify } = await import('../src/notify.mjs');
state.users.push({ id: 'u1', username: 'alice', role: 'user', permissions: {} });
state.settings.notifications = {
  discord: { enabled: true, webhook: 'https://discord.test/api/webhooks/1/x', events: ['new_book', 'pending'] },
  ntfy: { enabled: true, server: 'https://ntfy.test', topic: 't', events: ['new_book'] },
};
const book = { title: 'Brand New', narrators: ['Some Narrator'] };

test('new book from a follow: the follower is in the text, no "Requested by" field', async () => {
  sent.length = 0;
  await notify('new_book', { book, asin: 'B000000001', requestedBy: 'u1' }, { name: 'Jane Writer' });
  const embed = sent.find((x) => x.url.includes('discord')).body.embeds[0];
  assert.equal(embed.description, 'New from Jane Writer: “Brand New” (followed by alice).');
  assert.deepEqual(embed.fields.map((f) => f.name), ['Narrator']);
  assert.match(sent.find((x) => x.url.includes('ntfy')).body.message, /\(followed by alice\)/);
  state.settings.general.notifyLanguage = 'de';
  sent.length = 0;
  await notify('new_book', { book, asin: 'B000000001', requestedBy: 'u1' }, { name: 'Jane Writer' });
  assert.match(sent.find((x) => x.url.includes('discord')).body.embeds[0].description, /\(gefolgt von alice\)/);
  state.settings.general.notifyLanguage = 'en';
});

test('a real request still names the requester', async () => {
  sent.length = 0;
  await notify('pending', { book, asin: 'B000000001', requestedBy: 'u1' });
  const embed = sent.find((x) => x.url.includes('discord')).body.embeds[0];
  assert.deepEqual(embed.fields.find((f) => f.name === 'Requested by'), { name: 'Requested by', value: 'alice', inline: true });
});
