// Expired cache entries must be released, not kept for the life of the process (#129).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-cache-'));
const { cached, cacheSize } = await import('../src/util.mjs');

test('expired entries are dropped as new ones are written', async () => {
  const start = cacheSize();
  for (let i = 0; i < 500; i++) await cached(`search:old ${i}`, 10 * 60e3, async () => ['x'.repeat(100)]);
  assert.equal(cacheSize() - start, 500);

  const realNow = Date.now;
  Date.now = () => realNow() + 11 * 60e3; // all 500 have expired
  try {
    for (let i = 0; i < 100; i++) await cached(`search:new ${i}`, 10 * 60e3, async () => ['y']);
    assert.ok(cacheSize() - start <= 100, `expired entries released (size grew by ${cacheSize() - start})`);
    assert.deepEqual(await cached('search:new 5', 10 * 60e3, async () => ['rebuilt']), ['y'], 'live entries are kept');
  } finally {
    Date.now = realNow;
  }
});

test('an expired entry is rebuilt on its next use', async () => {
  let n = 0;
  await cached('book:B1', 1000, async () => ++n);
  const realNow = Date.now;
  Date.now = () => realNow() + 2000;
  try {
    assert.equal(await cached('book:B1', 1000, async () => ++n), 2);
  } finally {
    Date.now = realNow;
  }
});
