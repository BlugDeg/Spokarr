// SABnzbd 4.x answers a wrong API key and a failed hostname check with HTTP 403 and plain text (#255)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-sab-403-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { testSab } = await import('../src/sab.mjs');
const conf = { enabled: true, url: 'http://sab.test:8080', apiKey: 'wrong', category: 'audiobooks' };
let answer;
globalThis.fetch = async (u) => {
  const mode = new URL(String(u)).searchParams.get('mode');
  if (mode === 'version') return Response.json({ version: '4.5.1' }); // needs no key in SABnzbd
  return answer();
};
const text = (s) => new Response(s, { status: 403, headers: { 'content-type': 'text/html;charset=utf-8' } });

test('a wrong API key is reported as a wrong key', async () => {
  answer = () => text('API Key Incorrect');
  await assert.rejects(testSab(conf), (e) => e.code === 'sab_bad_key');
  answer = () => text('API Key Required');
  await assert.rejects(testSab(conf), (e) => e.code === 'sab_bad_key');
});

test("a failed hostname check says what SABnzbd said, not \"not reachable\"", async () => {
  answer = () => text('Access denied - Hostname verification failed: https://sabnzbd.org/hostname-check');
  await assert.rejects(testSab(conf), (e) => e.code === 'sab_denied' && /Hostname verification/.test(e.params.error));
});

test('a refused connection is still "not reachable"', async () => {
  answer = () => { throw new TypeError('fetch failed'); };
  await assert.rejects(testSab(conf), (e) => e.code === 'sab_unreachable');
  answer = () => Response.json({ categories: ['*', 'audiobooks'] });
  assert.equal((await testSab(conf)).categoryExists, true);
});
