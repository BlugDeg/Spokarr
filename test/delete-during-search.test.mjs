// A request deleted while its search runs leaves no untracked download behind (#207)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-del-'));
process.env.DATA_DIR = dir;
process.env.LIBRARY_DIR = path.join(dir, 'lib');
process.env.SAB_URL = 'http://sab.test';
process.env.SAB_API_KEY = 'k';
process.env.NEWZNAB_URL = 'http://ix.test';
process.env.NEWZNAB_API_KEY = 'k';
const xml = `<rss><channel><item><title>Some Author - Gone Book (Unabridged) M4B</title><guid>g1</guid>
<enclosure url="http://ix.test/get/g1" length="300000000" type="application/x-nzb"/></item></channel></rss>`;
let indexerAsked, answer;
const sab = [];
globalThis.fetch = async (u) => {
  u = new URL(String(u));
  if (u.host === 'ix.test') { indexerAsked(); await new Promise((r) => { answer = r; }); return new Response(xml); }
  if (u.host === 'sab.test') {
    const mode = u.searchParams.get('mode'), name = u.searchParams.get('name');
    sab.push(name ? `${mode} ${name} ${u.searchParams.get('value')}` : mode);
    if (mode === 'addurl') return Response.json({ status: true, nzo_ids: ['SABnzbd_nzo_1'] });
    return Response.json({ status: true });
  }
  throw new Error('blocked ' + u);
};
const { loadState, state, save } = await import('../src/store.mjs');
await loadState();
const { approveRequest } = await import('../src/requests.mjs');
const admin = { id: 'adm', username: 'admin', role: 'admin', permissions: {} };
state.users.push(admin);
const book = { asin: 'MABCDE1234', manual: true, title: 'Gone Book', subtitle: '', authors: ['Some Author'], narrators: [], series: [], minutes: 0, language: 'english', release: '', abridged: false };

test('deleting a request during its search takes the download back', async () => {
  state.requests.push({ id: 'r1', asin: book.asin, book, status: 'not_found', requestedBy: 'u1', decidedBy: 'adm', message: { code: 'nothing_found' } });
  const asked = new Promise((r) => { indexerAsked = r; });
  const search = approveRequest(admin, 'r1'); // "Search again"
  await asked;
  state.requests = state.requests.filter((x) => x.id !== 'r1'); // the requester deletes it meanwhile
  await save.requests();
  answer();
  await assert.rejects(search, { code: 'not_found' });
  assert.ok(sab.some((c) => c.startsWith('addurl')), 'sent to SABnzbd: ' + sab.join(', '));
  assert.ok(sab.some((c) => c.startsWith('queue delete SABnzbd_nzo_1')), 'the job was removed from SABnzbd again: ' + sab.join(', '));
  assert.equal(state.requests.length, 0);
});
