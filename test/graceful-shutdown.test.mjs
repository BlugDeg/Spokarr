// SIGTERM (docker stop) ends Spokarr cleanly instead of being ignored by node as PID 1 (#171)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './spawn-server.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-term-'));
const data = path.join(tmp, 'data');
fs.mkdirSync(data);
const pre = path.join(tmp, 'pre.mjs');
fs.writeFileSync(pre, `const real = globalThis.fetch; globalThis.fetch = (u, o) => /127\\.0\\.0\\.1/.test(String(u)) ? real(u, o) : Promise.reject(new Error('offline'));`);
const start = () => startServer({ DATA_DIR: data, LIBRARY_DIR: tmp, UPDATE_CHECK: 'false' }, { preload: pre });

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
