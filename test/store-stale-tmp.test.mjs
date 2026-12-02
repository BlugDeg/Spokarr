// A .tmp file left by an interrupted save that Spokarr cannot open (another owner after a PUID/PGID
// change) must not make every later save of that file fail (#266)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-stale-tmp-'));
process.env.DATA_DIR = dir;
const { loadState, state, save } = await import('../src/store.mjs');
await loadState();

test('a leftover users.json.tmp that cannot be opened does not block saving', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root can open any file');
  // what the old uid left behind, as the new uid sees it: a file it may not open
  const tmp = path.join(dir, 'users.json.tmp');
  fs.writeFileSync(tmp, '');
  fs.chmodSync(tmp, 0o000);
  state.users.push({ id: 'u1', username: 'admin', role: 'admin', permissions: {} });
  await save.users();
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8')).some((u) => u.username === 'admin'), true);
  assert.equal(fs.existsSync(tmp), false);
});
