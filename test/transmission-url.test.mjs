// Transmission connection setup as seen against Transmission 4.1.4: the host whitelist answers 421 (#261),
// and the web UI address or a "/transmission" base must lead to the RPC address (#262)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-tr-url-'));
const { loadState } = await import('../src/store.mjs');
await loadState();
const { rpcUrl, testTransmission } = await import('../src/transmission.mjs');
let answer;
const seen = [];
globalThis.fetch = async (u) => { seen.push(String(u)); return answer(String(u)); };

test('the web UI address and a /transmission base lead to the RPC address', () => {
  for (const u of ['http://tr:9091', 'http://tr:9091/', 'http://tr:9091/transmission', 'http://tr:9091/transmission/',
    'http://tr:9091/transmission/web', 'http://tr:9091/transmission/web/', 'http://tr:9091/transmission/web/#']) {
    assert.equal(rpcUrl(u), 'http://tr:9091/transmission/rpc', u);
  }
  assert.equal(rpcUrl('http://tr:9091/custom/rpc'), 'http://tr:9091/custom/rpc');
  assert.equal(rpcUrl('https://host/proxy'), 'https://host/proxy/transmission/rpc');
});

test('the host whitelist (421) says what to do, not "error (421)"', async () => {
  answer = () => new Response('<h1>421: Misdirected Request</h1><p>Transmission received your request, but the hostname was unrecognized.</p>', { status: 421, headers: { 'content-type': 'text/html' } });
  await assert.rejects(testTransmission({ enabled: true, url: 'http://transmission:9091' }),
    (e) => e.code === 'transmission_host_whitelist' && e.params.host === 'transmission');
});
