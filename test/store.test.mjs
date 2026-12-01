// A data file that exists but cannot be parsed must never be replaced by the empty default
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const store = path.join(root, 'src/store.mjs');
const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-')); dirs.push(d); return d; };
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

/** Starts the store in a fresh process (DATA_DIR is read on import) on a data folder with these files. */
function load(files) {
  const dir = tmp();
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const code = `import { loadState, state } from ${JSON.stringify(store)};
    try { await loadState(); console.log(JSON.stringify({ ok: true, sessions: state.sessions, requests: state.requests.length })); }
    catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); }`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  const result = JSON.parse(out.trim().split('\n').pop());
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const copies = fs.readdirSync(dir).filter((f) => f.includes('.corrupt-'));
  return { dir, result, read, copies };
}

const brokenSettings = '{ "abs": { "url": "http://abs:13378", "apiKey": "KEEP" }, }';

test('settings.json with a typo stops the start and is kept, with a copy', () => {
  const { result, read, copies, dir } = load({ 'settings.json': brokenSettings });
  assert.equal(result.ok, false);
  assert.match(result.error, /settings\.json is not valid JSON/);
  assert.equal(read('settings.json'), brokenSettings);
  assert.equal(copies.length, 1);
  assert.equal(read(copies[0]), brokenSettings);
  // a restart loop does not pile up copies
  const again = spawnSync(process.execPath, ['--input-type=module', '-e', `import { loadState } from ${JSON.stringify(store)}; await loadState().catch(() => {});`],
    { env: { ...process.env, DATA_DIR: dir } });
  assert.equal(again.status, 0);
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.corrupt-')).length, 1);
});

test('a settings.json saved with a byte order mark is read as it is', () => {
  const { result, read, copies } = load({ 'settings.json': '\uFEFF{ "abs": { "url": "http://abs:13378", "apiKey": "KEEP" } }', 'requests.json': '\uFEFF[]' });
  assert.equal(result.ok, true, result.error);
  assert.match(read('settings.json'), /KEEP/);
  assert.equal(copies.length, 0);
});

test('an empty requests.json (power cut) stops the start instead of losing every request', () => {
  const { result, read } = load({ 'requests.json': '' });
  assert.equal(result.ok, false);
  assert.match(result.error, /requests\.json is not valid JSON \(the file is empty\)/);
  assert.equal(read('requests.json'), '');
});

test('a broken users.json stops the start (it would make the next admin the owner)', () => {
  const { result } = load({ 'users.json': '[{"id": "u1", "owner": true' });
  assert.equal(result.ok, false);
  assert.match(result.error, /users\.json is not valid JSON/);
});

test('a broken sessions.json is set aside and the start goes on', () => {
  const { result, copies } = load({ 'sessions.json': '{"abc": ' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.sessions, {});
  assert.equal(copies.length, 1);
});

test('missing files still mean a first start with defaults (settings.json written through the new save)', () => {
  const { result, read } = load({});
  assert.equal(result.ok, true);
  assert.equal(result.requests, 0);
  assert.ok(JSON.parse(read('settings.json')).general);
});

test('the server stops with one clear line instead of starting empty', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'settings.json'), brokenSettings);
  const run = spawnSync(process.execPath, [path.join(root, 'server.mjs')],
    { env: { ...process.env, DATA_DIR: dir, PORT: '0', UPDATE_CHECK: 'false' }, encoding: 'utf8', timeout: 20000 });
  assert.equal(run.status, 1);
  assert.match(run.stdout + run.stderr, /settings\.json is not valid JSON.*Spokarr stops instead of overwriting it/);
  assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), brokenSettings);
});
