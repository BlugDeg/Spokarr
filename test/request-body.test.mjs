// Request bodies: a large Goodreads import fits, characters split across chunks survive, other routes stay small
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
const token = crypto.randomBytes(32).toString('hex');
const hash = crypto.createHash('sha256').update(token).digest('hex');
let port;
let server;
before(async () => {
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify([{ id: 'u0', absUserId: 'a0', username: 'owner', role: 'admin', owner: true, permissions: {} }]));
  fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify({ [hash]: { userId: 'u0', created: Date.now(), expires: Date.now() + 864e5 } }));
  port = 20000 + Math.floor(Math.random() * 20000);
  // no Audible in the test: matching the list runs in the background and only logs failures
  server = spawn(process.execPath, [path.join(root, 'server.mjs')], { env: { ...process.env, DATA_DIR: dir, PORT: String(port), UPDATE_CHECK: 'false' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
// the server saves its state on SIGTERM (#171), so wait for it to exit before removing its folder
after(async () => { if (server) { const gone = new Promise((r) => server.once('exit', r)); server.kill(); await gone; } fs.rmSync(dir, { recursive: true, force: true }); });

// POST, written in pieces of `piece` bytes like a slow network or a proxy would deliver it
function post(p, body, piece = 1 << 20) {
  const buf = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = http.request({ port, path: p, method: 'POST', agent: false, headers: { 'content-type': 'application/json', cookie: `spokarr_session=${token}`, 'content-length': buf.length } }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; }).on('end', () => resolve({ status: res.statusCode, body: JSON.parse(t) }));
    });
    req.on('error', reject);
    (async () => {
      for (let i = 0; i < buf.length; i += piece) {
        req.write(buf.subarray(i, i + piece));
        if (piece < 1 << 20) await new Promise((r) => setTimeout(r, 2)); // separate chunks at the server
      }
      req.end();
    })();
  });
}
const rows = (n, f) => Array.from({ length: n }, (_, i) => ({ id: `gr:${i}`, isbn: '9780000000000', ...f(i) }));

test('a Goodreads export with 3000 to-read books is imported', async () => {
  const r = await post('/api/me/lists/goodreads', { rows: rows(3000, (i) => ({ title: `The Long Title of Book Number ${i}: A Novel (Some Series, #${i})`, author: `Author Person ${i}` })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.added, 3000);
});

test('characters split between two chunks arrive intact', async () => {
  const r = await post('/api/me/lists/goodreads', { rows: rows(1500, (i) => ({ id: `gr:u${i}`, title: `Größe und Fülle ${i}`, author: 'Jürgen Müller' })) }, 1001);
  assert.equal(r.status, 200);
  const list = JSON.parse(fs.readFileSync(path.join(dir, 'lists.json'), 'utf8')).filter((x) => x.extId.startsWith('gr:u'));
  assert.equal(list.length, 1500);
  assert.deepEqual(list.filter((x) => /�/.test(x.title + x.author)).map((x) => x.title), []);
});

test('other routes keep the small limit', async () => {
  const r = await post('/api/me/follows', { kind: 'author', name: 'x'.repeat(300e3) });
  assert.equal(r.status, 413);
});

test('the errors of the body check have texts in English and German', () => {
  const src = fs.readFileSync(path.join(root, 'public/i18n.js'), 'utf8');
  for (const key of ['err.too_large', 'err.invalid_json', 'err.invalid_request']) {
    assert.equal(src.split(`'${key}':`).length - 1, 2, key);
  }
});
