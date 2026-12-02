// UPDATE_CHECK=false turns the update check off on an existing installation too (#149)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-update-'));
delete process.env.UPDATE_CHECK;
const { state, loadState } = await import('../src/store.mjs');
await loadState();
const { updateCheckEnabled, checkUpdateNow } = await import('../src/update.mjs');

const calls = [];
globalThis.fetch = async (u) => { calls.push(String(u)); return Response.json({ tag_name: 'v99.0.0', html_url: 'https://example.invalid/r' }); };

test('the stored setting is on after a first start without UPDATE_CHECK', () => {
  assert.equal(state.settings.general.updateCheck, true);
  assert.equal(updateCheckEnabled(), true);
});

test('UPDATE_CHECK=false set later turns the check off and nothing is sent', async () => {
  process.env.UPDATE_CHECK = 'false';
  try {
    assert.equal(updateCheckEnabled(), false);
    calls.length = 0;
    await checkUpdateNow();
    assert.deepEqual(calls, []);
  } finally { delete process.env.UPDATE_CHECK; }
});

test('the setting still turns the check off without the variable', () => {
  state.settings.general.updateCheck = false;
  try { assert.equal(updateCheckEnabled(), false); } finally { state.settings.general.updateCheck = true; }
});
