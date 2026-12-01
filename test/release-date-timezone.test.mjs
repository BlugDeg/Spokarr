// A release date is shown as the same day in every time zone
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// public/lib.js runs in the browser: load it next to a stand-in for i18n.js
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.copyFileSync(path.join(root, 'public/lib.js'), path.join(sb, 'lib.js'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), "export const LANGUAGES = ['en']; export const lang = () => 'en'; export const locale = () => 'en-US'; export const t = (k) => k;");
const { date } = await import(path.join(sb, 'lib.js'));
const tz = process.env.TZ;
after(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });

for (const zone of ['America/New_York', 'America/Los_Angeles', 'UTC', 'Europe/Zurich', 'Pacific/Auckland']) {
  test(`Audible's 2024-05-01 is 05/01/2024 in ${zone}`, () => {
    process.env.TZ = zone;
    assert.equal(date('2024-05-01'), '05/01/2024');
  });
}

test('a moment in time is still shown in the local zone', () => {
  process.env.TZ = 'America/New_York';
  assert.equal(date('2024-05-01T02:00:00Z'), '04/30/2024'); // 10 pm the evening before in New York
  assert.equal(date(''), '');
});
