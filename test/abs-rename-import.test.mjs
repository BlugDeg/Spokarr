// Import from Audiobookshelf takes over a name changed there (#197)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-rename-'));
const absUsers = [{ id: 'abs-root', username: 'root', type: 'root', isActive: true }, { id: 'abs-bob', username: 'bob', type: 'user', isActive: true }];
let abs, srv, base;

before(async () => {
  // a small Audiobookshelf: sign-in, user list, one library
  abs = http.createServer(async (q, s) => {
    let b = ''; for await (const c of q) b += c;
    s.setHeader('Content-Type', 'application/json');
    if (q.url === '/login') { const u = absUsers.find((x) => x.username === JSON.parse(b).username); return s.end(JSON.stringify({ user: { ...u, token: 'tok' } })); }
    if (q.url === '/api/users') return s.end(JSON.stringify({ users: absUsers }));
    if (q.url.startsWith('/api/libraries')) return s.end(JSON.stringify({ libraries: [{ id: 'l1', mediaType: 'book' }], results: [] }));
    s.end('{}');
  }).listen(0, '127.0.0.1');
  await new Promise((r) => abs.once('listening', r));
  const port = await new Promise((r) => { const x = net.createServer().listen(0, '127.0.0.1', () => { const p = x.address().port; x.close(() => r(p)); }); });
  // nothing but these two local servers is reached
  const block = path.join(tmp, 'block.mjs');
  fs.writeFileSync(block, `const f = globalThis.fetch; globalThis.fetch = (u, o) => /^http:\\/\\/127\\.0\\.0\\.1[:/]/.test(String(u)) ? f(u, o) : Promise.reject(new Error('blocked'));`);
  srv = spawn(process.execPath, ['--import', block, path.join(root, 'server.mjs')], {
    stdio: 'ignore',
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), LIBRARY_DIR: path.join(tmp, 'lib'), UPDATE_CHECK: 'false', ABS_URL: `http://127.0.0.1:${abs.address().port}`, ABS_API_KEY: 'k' },
  });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) {
    try { await fetch(base + '/api/status'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error(`server did not start on port ${port}`);
});
after(() => { srv?.kill(); abs?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function call(p, cookie, body) {
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) } });
  return { body: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

test('a user renamed in Audiobookshelf gets the new name on import, a new account with the old name is added', async () => {
  const admin = (await call('/api/auth/login', null, { username: 'root', password: 'x' })).cookie;
  const bob = (await call('/api/auth/login', null, { username: 'bob', password: 'x' })).cookie;
  absUsers[1].username = 'robert'; // renamed in Audiobookshelf …
  absUsers.push({ id: 'abs-new', username: 'bob', type: 'user', isActive: true }); // … and a new "bob"
  assert.equal((await call('/api/users/import', admin, {})).body.added, 1);
  const names = (await call('/api/users', admin)).body.map((u) => u.username).sort();
  assert.deepEqual(names, ['bob', 'robert', 'root']);
  assert.equal((await call('/api/status', bob)).body.user.username, 'robert', 'the signed-in user is shown with the new name');
});
