// "Spokarr address" pasted from the address bar ("https://host/#/…") is stored without the "#" part,
// which otherwise went into the SSO redirect_uri and every link (#268)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-appurl-'));
process.env.APP_URL = 'https://spokarr.example/#/';
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const util = await import('../src/util.mjs');

test('APP_URL from the address bar is stored without "#/"', () => {
  assert.equal(state.settings.general.appUrl, 'https://spokarr.example');
});

test('the address keeps scheme, host and path only', () => {
  const clean = util.appUrl;
  assert.equal(typeof clean, 'function');
  assert.equal(clean('https://spokarr.example/#/'), 'https://spokarr.example');
  assert.equal(clean('https://spokarr.example/#/settings'), 'https://spokarr.example');
  assert.equal(clean('https://host.example/spokarr/#/book/B0X?x=1'), 'https://host.example/spokarr');
  assert.equal(clean(' https://spokarr.example:8443/ '), 'https://spokarr.example:8443');
  assert.equal(clean('http://192.168.1.5:5056'), 'http://192.168.1.5:5056');
  assert.equal(clean(''), '');
});
