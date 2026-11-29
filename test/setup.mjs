// Imported first by every test: a throwaway DATA_DIR and LIBRARY_DIR, settings from the defaults
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-test-'));
process.env.DATA_DIR = path.join(TMP, 'data');
process.env.LIBRARY_DIR = path.join(TMP, 'lib');
process.env.UPDATE_CHECK = 'false';
for (const k of ['AUDIBLE_REGION', 'CONTENT_LANGUAGE', 'RETRY_HOURS']) delete process.env[k];
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

const { loadState, state } = await import('../src/store.mjs');
await loadState();
// keep the test output readable
const quiet = () => {};
console.log = quiet;
console.error = quiet;
export { state };
