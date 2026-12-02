// A save that fails is reported to the caller instead of answering success (#173)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-save-'));
const { state, loadState, save } = await import('../src/store.mjs');
await loadState();

// the disk is full: every write into the data folder fails
const open = fsp.open;
let full = false;
fsp.open = async (f, ...rest) => {
  if (full && String(f).startsWith(process.env.DATA_DIR)) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  return open(f, ...rest);
};
const onDisk = () => JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'settings.json'), 'utf8'));

test('a failed save rejects with save_failed (507) and the file keeps its old content', async () => {
  state.settings.general.stallHours = 6;
  await save.settings();
  full = true;
  try {
    state.settings.general.stallHours = 12;
    await assert.rejects(save.settings(), (e) => e.code === 'save_failed' && e.status === 507 && e.params.file === 'settings.json' && e.params.error === 'ENOSPC');
    assert.equal(onDisk().general.stallHours, 6);
  } finally { full = false; }
});

test('the next save after a failure works again', async () => {
  state.settings.general.stallHours = 24;
  await save.settings();
  assert.equal(onDisk().general.stallHours, 24);
});

test('a failed save nobody waits for does not crash the process', async () => {
  const unhandled = [];
  const on = (e) => unhandled.push(e);
  process.on('unhandledRejection', on);
  full = true;
  save.sessions(); // as in auth.mjs, where the session renewal is not awaited
  await new Promise((r) => setTimeout(r, 50));
  full = false;
  process.off('unhandledRejection', on);
  assert.deepEqual(unhandled, []);
});
