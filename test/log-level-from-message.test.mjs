// A book title like "Failure Is Not an Option" does not turn a log line into an error (#199)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { log, logBuffer } from '../src/util.mjs';

const last = () => logBuffer.at(-1).level;

test('titles, paths and names after the message do not make it an error', () => {
  log('Downloading', 'Failure Is Not an Option', '→', 'Gene Kranz - Failure Is Not an Option [M4B]');
  assert.equal(last(), 'info');
  log('Imported', '/audiobooks/Gene Kranz/Failure Is Not an Option');
  assert.equal(last(), 'info');
  log('Found on a later search:', 'The Error of Our Ways');
  assert.equal(last(), 'info');
  log('Requested automatically (follow):', 'Access Denied', 'for', 'anna');
  assert.equal(last(), 'info');
});

test('real problems are still errors', () => {
  log('Notification via ntfy failed:', 'fetch failed');
  assert.equal(last(), 'error');
  log('Search', new Error('connect ECONNREFUSED 127.0.0.1:9696'));
  assert.equal(last(), 'error');
  log('Download could not be removed:', 'x');
  assert.equal(last(), 'error');
});
