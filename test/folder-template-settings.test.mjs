// Settings: the folder template is checked before anything is saved, and the preview shows examples
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { startServer } from './spawn-server.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
const data = path.join(tmp, 'data');
fs.mkdirSync(data);
const token = 'b'.repeat(64);
fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify([{ id: 'o1', username: 'owner', role: 'admin', owner: true, permissions: {} }]));
fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [crypto.createHash('sha256').update(token).digest('hex')]: { userId: 'o1', expires: Date.now() + 864e5 * 29.5 } }));
// an older settings.json, from before the folder settings existed, except one key edited by hand
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ general: { region: 'us', updateCheck: false }, abs: { url: '', libraryMount: '/audiobooks' }, library: { keepNfo: true } }));
let srv;
before(async () => { srv = await startServer({ DATA_DIR: data, LIBRARY_DIR: '/audiobooks', UPDATE_CHECK: 'false' }); });
after(async () => { await srv?.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
const call = async (method, p, body) => {
  const r = await fetch(srv.base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: `spokarr_session=${token}` }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('an older settings.json gets the default layout', async () => {
  const r = await call('GET', '/api/settings');
  assert.deepEqual(r.body.library, { folderTemplate: '{author}/{title}', keepNfo: true });
});

test('an invalid FOLDER_TEMPLATE starts with a warning', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
  const s2 = await startServer({ DATA_DIR: d, LIBRARY_DIR: '/audiobooks', UPDATE_CHECK: 'false', FOLDER_TEMPLATE: '{author}/{series}' });
  try { assert.match(s2.output(), /folder template .*not valid \(folder_template_title\); imports use \{author\}\/\{title\}/); }
  finally { await s2.stop(); fs.rmSync(d, { recursive: true, force: true }); }
});

test('a wrong template is refused, and nothing else in the request is saved', async () => {
  const r = await call('PUT', '/api/settings', { abs: { libraryMount: '/changed' }, library: { folderTemplate: '{author}/{series}' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'folder_template_title');
  const now = await call('GET', '/api/settings');
  assert.equal(now.body.abs.libraryMount, '/audiobooks');
  assert.equal(now.body.library.folderTemplate, '{author}/{title}');
});

test('a valid template and the .nfo switch are saved and kept on disk', async () => {
  const r = await call('PUT', '/api/settings', { library: { folderTemplate: '  {author}/{year - }{title} ', keepNfo: true } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.library, { folderTemplate: '{author}/{year - }{title}', keepNfo: true });
  // a save of another section leaves them alone
  await call('PUT', '/api/settings', { general: { rowItems: 21 } });
  const stored = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'));
  assert.deepEqual(stored.library, { folderTemplate: '{author}/{year - }{title}', keepNfo: true });
});

test('the preview shows the example books, or why the template is wrong', async () => {
  const ok = await call('POST', '/api/settings/folder-preview', { folderTemplate: '{author}/{series}/{seriesPart - }{title}' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.examples, [
    '/audiobooks/Martha Wells/The Murderbot Diaries/1 - All Systems Red',
    '/audiobooks/José Écrivain/Les Voyages/2 - Le Voyage Parts One and Two',
    '/audiobooks/Jane Author/A Book Without Series',
  ]);
  // a mistake is an answer (the page asks on every pause in typing), not an error for the log
  const bad = await call('POST', '/api/settings/folder-preview', { folderTemplate: '{Author}/{title}' });
  assert.equal(bad.status, 200);
  assert.deepEqual([bad.body.error, bad.body.params?.name, bad.body.examples], ['folder_template_unknown', '{Author}', []]);
  const none = await call('POST', '/api/settings/folder-preview', {});
  assert.equal(none.body.error, 'folder_template_empty');
  assert.doesNotMatch(srv.output(), /folder-preview/);
});
