// A Transmission label with a comma is set without it; Transmission 4.1.4 refuses commas (#264)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-tr-label-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
Object.assign(state.settings.transmission, { enabled: true, url: 'http://tr.test:9091', username: '', password: '', label: 'Audiobooks, Spokarr' });
const sets = [];
globalThis.fetch = async (u, o) => {
  const { method, arguments: a } = JSON.parse(o.body);
  if (method === 'torrent-add') return Response.json({ result: 'success', arguments: { 'torrent-added': { hashString: 'dd541b8d025fb4e641d2f9858d8bd3b11ea1ad9d', id: 1, name: 'x' } } });
  if (method === 'torrent-set') {
    sets.push(a.labels);
    if (a.labels.some((l) => l.includes(','))) return Response.json({ arguments: {}, result: 'labels cannot contain comma (,) character' });
    if (a.labels.some((l) => !l.trim())) return Response.json({ arguments: {}, result: 'labels cannot be empty' });
    return Response.json({ arguments: {}, result: 'success' });
  }
  throw new Error('unexpected ' + method);
};
const { sendToTransmission } = await import('../src/transmission.mjs');

test('the label is set without the comma', async () => {
  await sendToTransmission('r1', { link: 'magnet:?xt=urn:btih:dd541b8d025fb4e641d2f9858d8bd3b11ea1ad9d' });
  assert.deepEqual(sets.at(-1), ['Audiobooks Spokarr']);
});

test('a label of only commas or spaces sets none', async () => {
  sets.length = 0;
  state.settings.transmission.label = ' , ';
  await sendToTransmission('r2', { link: 'magnet:?xt=urn:btih:dd541b8d025fb4e641d2f9858d8bd3b11ea1ad9d' });
  assert.equal(sets.length, 0);
});
