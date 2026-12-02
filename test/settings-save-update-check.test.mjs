// Saving the settings does not wait for GitHub
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
const data = path.join(tmp, 'data');
fs.mkdirSync(data);
const token = 'a'.repeat(64);
fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify([{ id: 'o1', username: 'owner', role: 'admin', owner: true, permissions: {} }]));
fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [crypto.createHash('sha256').update(token).digest('hex')]: { userId: 'o1', expires: Date.now() + 864e5 * 29.5 } }));
// In the server process: GitHub does not answer (packets dropped) until the file gh-ok exists
const ghOk = path.join(tmp, 'gh-ok');
const pre = path.join(tmp, 'pre.mjs');
fs.writeFileSync(pre, `import fs from 'node:fs'; const real = globalThis.fetch;
globalThis.fetch = (u, o = {}) => /127\\.0\\.0\\.1/.test(String(u)) ? real(u, o)
  : fs.existsSync(${JSON.stringify(ghOk)}) ? Promise.resolve(Response.json({ tag_name: 'v9.9.9', html_url: 'https://example.invalid/r' }))
  : new Promise((_, rej) => o.signal?.addEventListener('abort', () => rej(o.signal.reason)));`);
const PORT = 5600 + Math.floor(Math.random() * 300);
let child;
before(async () => {
  child = spawn(process.execPath, ['--import', pre, path.join(root, 'server.mjs')], { env: { ...process.env, DATA_DIR: data, LIBRARY_DIR: tmp, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/`).then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
});
// the server saves its state on SIGTERM (#171), so wait for it to exit before removing its folder
after(async () => { if (child) { const gone = new Promise((r) => child.once('exit', r)); child.kill(); await gone; } fs.rmSync(tmp, { recursive: true, force: true }); });
const save = async (general) => {
  const t0 = Date.now();
  const r = await fetch(`http://127.0.0.1:${PORT}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: `spokarr_session=${token}` }, body: JSON.stringify({ general }) });
  return { status: r.status, ms: Date.now() - t0, body: await r.json() };
};

test('GitHub unreachable: a save answers at once', async () => {
  for (const rowItems of [21, 22]) {
    const r = await save({ rowItems });
    assert.equal(r.status, 200);
    assert.ok(r.ms < 3000, `save took ${r.ms} ms`);
  }
});

test('switching the check on still shows the latest release in the answer', async () => {
  fs.writeFileSync(ghOk, '');
  await save({ updateCheck: false });
  const r = await save({ updateCheck: true });
  assert.equal(r.body.latest?.version, '9.9.9');
});
