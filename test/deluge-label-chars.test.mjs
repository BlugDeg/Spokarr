// A Deluge label with characters the Label plugin refuses still labels the torrent (#217)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-dl-'));
const { loadState, state } = await import('../src/store.mjs');
await loadState();
const { logBuffer } = await import('../src/util.mjs');
state.settings.deluge = { enabled: true, url: 'http://deluge.test', password: 'x', label: 'audio books', downloadDir: '' };
let labels = [];
const set = {};
let plugins = ['Label'];
// the Label plugin's own rule (deluge label core.py RE_VALID)
const VALID = /^[a-z0-9_\-.]*$/;
globalThis.fetch = async (url, opts = {}) => {
  if (new URL(String(url)).hostname !== 'deluge.test') throw new Error('blocked');
  const { method, params, id } = JSON.parse(opts.body);
  const ok = (result) => Response.json({ id, result, error: null });
  const err = (message) => Response.json({ id, result: null, error: { message, code: 3 } });
  switch (method) {
    case 'auth.login': case 'web.connected': return ok(true);
    case 'core.add_torrent_magnet': return ok(params[0].slice(20, 60));
    case 'label.get_labels': return plugins.includes('Label') ? ok(labels) : err('Unknown method');
    case 'label.add': if (!VALID.test(params[0])) return err('Exception: Invalid label, valid characters:[a-z0-9_-]'); labels.push(params[0]); return ok(null);
    case 'label.set_torrent': if (!labels.includes(params[1])) return err('Exception: Unknown Label'); set[params[0]] = params[1]; return ok(null);
  }
  return err('Unknown method');
};
const { sendToDeluge } = await import('../src/deluge.mjs');
const magnet = (c) => ({ link: 'magnet:?xt=urn:btih:' + c.repeat(40) });

test('"Audio Books" becomes the label "audio-books"', async () => {
  const id = await sendToDeluge('r1', magnet('a'));
  assert.equal(set[id], 'audio-books');
  state.settings.deluge.label = '  Hörbücher / Spokarr ';
  const id2 = await sendToDeluge('r2', magnet('b'));
  assert.equal(set[id2], 'horbucher-spokarr');
});

test('a label that cannot be set is logged, the torrent is still added', async () => {
  plugins = [];
  state.settings.deluge.label = 'spokarr';
  const id = await sendToDeluge('r3', magnet('c'));
  assert.equal(id, 'c'.repeat(40));
  assert.match(logBuffer.at(-1).text, /Deluge label not set/);
});
