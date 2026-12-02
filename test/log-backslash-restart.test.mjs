// Log entries with backslashes read back unchanged after a restart (#201)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-logbs-'));
const util = await import('../src/util.mjs');

test('Windows paths and multi-line entries survive a restart', async () => {
  await util.initLog(dir);
  const entries = [
    "Import failed: ENOENT: no such file or directory, stat 'D:\\Downloads\\complete\\new releases\\Book'",
    'Share \\\\nas\\audiobooks\\new',
    'first line\nsecond line',
  ];
  for (const e of entries) util.logWarn(e);
  // the file is written in the background: wait until the last entry is there (a fixed pause was too short
  // on a busy machine)
  const file = path.join(dir, 'logs', 'spokarr.log');
  const written = () => { try { return fs.readFileSync(file, 'utf8').includes('second line'); } catch { return false; } };
  for (let i = 0; i < 200 && !written(); i++) await new Promise((r) => setTimeout(r, 25));
  const again = await import('../src/util.mjs?restart'); // a fresh module: the restart
  await again.initLog(dir);
  assert.deepEqual(again.logBuffer.map((x) => x.text).slice(-3), entries);
});
