// A stored password, API key, token or webhook can be removed in Settings
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'public/pages/settings.js'), 'utf8');

// public/pages/settings.js runs in the browser: load it next to small stand-ins for its imports
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'pages/settings.js'), source);
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const session = { user: { role: "admin" } };');
fs.writeFileSync(path.join(sb, 'lib.js'), `
export const api = async () => ({}), busy = () => {}, copyText = () => {}, errText = () => '', languageName = (x) => x;
export const post = async () => ({}), put = async () => ({}), toast = () => {}, view = () => ({});
export const esc = (s) => String(s ?? '').replace(/"/g, '&quot;');
export const icon = new Proxy({}, { get: () => '' });
`);
const page = await import(path.join(sb, 'pages/settings.js'));

test('a stored secret gets a Remove button, an empty one does not', () => {
  assert.equal(typeof page.secretInput, 'function', 'settings.js has no way to remove a stored secret');
  const stored = page.secretInput('name="password"', true);
  assert.match(stored, /<input type="password" name="password" placeholder="settings.keyStored">/);
  assert.match(stored, /data-clear-secret/);
  assert.doesNotMatch(page.secretInput('name="password"', false), /data-clear-secret/);
});

test('a field marked for removal is sent as null, typed or untouched fields as before', () => {
  assert.equal(page.secretValue({ dataset: { clear: '1' }, value: '' }), null); // the server deletes it
  assert.equal(page.secretValue({ dataset: {}, value: '' }), ''); // empty keeps the stored one
  assert.equal(page.secretValue({ dataset: { clear: '1' }, value: 'new-key' }), 'new-key'); // removed, then retyped
  assert.equal(page.secretValue({ dataset: {}, value: 'abc' }), 'abc');
});

test('every secret field on the page uses it', () => {
  // password inputs written by hand would have no Remove button
  assert.equal((source.match(/type="password"/g) || []).length, 1);
  for (const v of ['c.hasPassword', 'dl.hasPassword', 'ix.hasApiKey', 'n.discord.hasWebhook', 'n.ntfy.hasToken', 'a.hasApiKey', 'o.hasClientSecret', 'c.hasApiKey', 's.hasApiKey', 'p.hasApiKey']) {
    assert.match(source, new RegExp(`(secretInput|keyInput)\\([^)]*${v.replace(/\./g, '\\.')}`), v);
  }
  // and the forms send what it returns: downloads, indexers, notifications, ABS, Prowlarr, SSO
  assert.equal((source.match(/secretValue\(i\)/g) || []).length, 3);
  for (const f of ['f.apiKey', "prow.querySelector('[name=apiKey]')", 'f.clientSecret']) assert.ok(source.includes(`secretValue(${f})`), f);
});

test('the server deletes a secret sent as null and keeps one sent empty', async () => {
  const s = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');
  const keepKey = eval(s.match(/const keepKey = (\([^;]*);/)[1]);
  assert.equal(keepKey(null, 'old'), '');
  assert.equal(keepKey('', 'old'), 'old');
  assert.equal(keepKey(undefined, 'old'), 'old');
});
