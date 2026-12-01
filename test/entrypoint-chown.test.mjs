// docker-entrypoint.sh: a refused chown does not stop the container, and logs/ moves to PUID:PGID (#151)
// Runs the real script with stand-ins for id (root), chown (records, can refuse) and su-exec.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const script = new URL('../docker-entrypoint.sh', import.meta.url).pathname;
const sh = ['/bin/sh', '/usr/bin/sh'].find((p) => fs.existsSync(p));

function run({ refuse = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-entry-'));
  const bin = path.join(dir, 'bin');
  const data = path.join(dir, 'data');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(data, 'logs'), { recursive: true });
  const log = path.join(dir, 'chown.log');
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!${sh}\n${body}\n`, { mode: 0o755 });
  stub('id', 'echo 0');
  stub('chown', `echo "$*" >> '${log}'\n${refuse ? `[ "$*" = "99:100 ${data}" ] && { echo "chown: ${data}: Operation not permitted" >&2; exit 1; }\n` : ''}exit 0`);
  stub('su-exec', 'shift; exec "$@"');
  const r = spawnSync(sh, [script, 'echo', 'started'], {
    env: { PATH: `${bin}:${process.env.PATH}`, DATA_DIR: data, PUID: '99', PGID: '100' }, encoding: 'utf8',
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
  return { ...r, calls, data };
}

test('the app starts although chown of the data folder is refused (NFS root_squash)', { skip: !sh }, () => {
  const r = run({ refuse: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /started/);
  assert.match(r.stderr, /Warning: could not hand/);
});

test('logs/ is handed to PUID:PGID with everything in it', { skip: !sh }, () => {
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.calls.includes(`-R 99:100 ${r.data}/logs`), r.calls.join(' | '));
});
