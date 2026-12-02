// The reason Spokarr refuses to start must reach logs/spokarr.log, not only the console: process.exit()
// did not wait for the queued log lines (#270)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('a refused start writes its reason to the log file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-log-flush-'));
  fs.writeFileSync(path.join(dir, 'users.json'), '{broken');
  const child = spawn(process.execPath, [path.join(root, 'server.mjs')], {
    env: { ...process.env, DATA_DIR: dir, LIBRARY_DIR: path.join(dir, 'lib'), PORT: '0', UPDATE_CHECK: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const code = await new Promise((resolve) => child.on('exit', resolve));
  assert.equal(code, 1, out);
  assert.match(out, /not valid JSON/);
  const logged = fs.readFileSync(path.join(dir, 'logs', 'spokarr.log'), 'utf8');
  assert.match(logged, /users\.json is not valid JSON/);
});
