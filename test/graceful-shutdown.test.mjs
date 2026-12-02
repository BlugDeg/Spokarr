// SIGTERM (docker stop) ends Spokarr cleanly instead of being ignored by node as PID 1 (#171)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-term-'));
const data = path.join(tmp, 'data');
fs.mkdirSync(data);
const pre = path.join(tmp, 'pre.mjs');
fs.writeFileSync(pre, `const real = globalThis.fetch; globalThis.fetch = (u, o) => /127\\.0\\.0\\.1/.test(String(u)) ? real(u, o) : Promise.reject(new Error('offline'));`);
const freePort = () => new Promise((resolve) => { const srv = net.createServer().listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); }); });

async function start() {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', pre, path.join(root, 'server.mjs')], { env: { ...process.env, DATA_DIR: data, LIBRARY_DIR: tmp, PORT: String(port), UPDATE_CHECK: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  for (let i = 0; i < 150; i++) {
    if (await fetch(`http://127.0.0.1:${port}/api/health`).then(() => true, () => false)) return { child, exited, output: () => out };
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill('SIGKILL');
  throw new Error('server did not start');
}

test('SIGTERM shuts the server down with exit code 0, after writing its data', async () => {
  const s = await start();
  fs.rmSync(path.join(data, 'requests.json'), { force: true });
  s.child.kill('SIGTERM');
  const end = await Promise.race([s.exited, new Promise((r) => setTimeout(() => r('timeout'), 9000))]);
  assert.deepEqual(end, { code: 0, signal: null }, s.output());
  assert.match(s.output(), /SIGTERM received, shutting down/);
  assert.ok(fs.existsSync(path.join(data, 'requests.json')), 'pending data written before exit');
});

test('SIGINT does the same', async () => {
  const s = await start();
  s.child.kill('SIGINT');
  const end = await Promise.race([s.exited, new Promise((r) => setTimeout(() => r('timeout'), 9000))]);
  assert.deepEqual(end, { code: 0, signal: null }, s.output());
});
