// Discord notifications stay within Discord's limits, so a full cast or a long title still gets through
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
state.settings.notifications.discord = { enabled: true, webhook: 'https://discord.test/api/webhooks/1/x', events: ['available'] };
state.users.push({ id: 'u1', username: 'alice', role: 'user', permissions: {} });

// Fake Discord: answers 400 like the real one when an embed part is over its limit
const posted = [];
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  const e = body.embeds[0];
  const len = (s) => [...String(s ?? '')].length;
  const bad = len(e.title) > 256 || len(e.description) > 4096 || e.fields.some((f) => len(f.name) > 256 || len(f.value) > 1024);
  posted.push({ e, status: bad ? 400 : 204 });
  return new Response(null, { status: bad ? 400 : 204 });
};
const { notify } = await import('../src/notify.mjs');
const narrators = Array.from({ length: 80 }, (_, i) => `Narrator Number ${i + 1}`);

test('a full cast of 80 narrators is sent, cut to fit', async () => {
  await notify('available', { asin: 'B0CAST0001', requestedBy: 'u1', book: { title: 'The Big Radio Play', narrators } });
  const last = posted.at(-1);
  assert.equal(last.status, 204);
  const v = last.e.fields.find((f) => f.value.startsWith('Narrator Number 1,')).value;
  assert.ok(v.length <= 1024);
  assert.match(v, / \+\d+$/, 'the rest counted');
  const shown = v.replace(/ \+\d+$/, '').split(', ');
  assert.equal(shown.length + Number(v.match(/\+(\d+)$/)[1]), 80, 'shown plus counted is the whole cast');
  assert.ok(shown.every((n) => narrators.includes(n)), 'whole names only');
});

test('a short cast is sent as it is', async () => {
  await notify('available', { asin: 'B0SHORT001', requestedBy: 'u1', book: { title: 'Short', narrators: ['Ann', 'Bob'] } });
  assert.ok(posted.at(-1).e.fields.some((f) => f.value === 'Ann, Bob'));
});
