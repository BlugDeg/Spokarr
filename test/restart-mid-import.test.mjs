// A restart while an import is finishing (metadata, cover) does not import the book once more (#145)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./restart-mid-import.child.mjs', import.meta.url));
const run = (phase, root, client) => {
  const r = spawnSync(process.execPath, [child, phase, root, client], { encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.stderr);
};
const saved = (root) => JSON.parse(fs.readFileSync(path.join(root, 'data', 'requests.json'), 'utf8'))[0];
const library = (root) => fs.readdirSync(path.join(root, 'lib', 'Brandon Sanderson'));

for (const client of ['sab', 'qbit']) {
  test(`${client}: restarted during the cover download, the book ends up available once`, () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `spk-restart-${client}-`));
    run('setup', root, client);
    run('first', root, client);
    assert.deepEqual(library(root), ['The Way of Kings']);
    run('second', root, client);
    const r = saved(root);
    assert.equal(r.status, 'available', JSON.stringify(r.message));
    assert.equal(r.path, path.join(root, 'lib', 'Brandon Sanderson', 'The Way of Kings'));
    assert.deepEqual(library(root), ['The Way of Kings']);
  });
}
