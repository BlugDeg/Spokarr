import './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, firstAuthor, norm, realAuthors, redact, safeName } from '../src/util.mjs';

test('redact masks keys, tokens and webhooks', () => {
  const s = redact('GET http://ix/api?t=search&apikey=abc123def&q=x pass=hunter2 Authorization: Bearer eyJhbGciOi.xyz https://discord.com/api/webhooks/123/SeCrEt-tok');
  for (const secret of ['abc123def', 'hunter2', 'eyJhbGciOi', 'SeCrEt-tok']) assert.ok(!s.includes(secret), secret);
  assert.ok(s.includes('t=search') && s.includes('q=x') && s.includes('webhooks/123/'));
});
test('redact leaves normal text alone', () => {
  assert.equal(redact('Imported Project Hail Mary (4 files)'), 'Imported Project Hail Mary (4 files)');
});

test('realAuthors drops translators and foreword writers', () => {
  assert.deepEqual(realAuthors(['Sabahattin Ali', 'Nadine Gassie — Translator']), ['Sabahattin Ali']);
  assert.deepEqual(realAuthors(['Homer', 'Someone - Foreword']), ['Homer']);
  // nothing else left: keep the list
  assert.deepEqual(realAuthors(['A — Translator']), ['A — Translator']);
  assert.deepEqual(realAuthors(undefined), []);
});

test('cleanTitle drops edition notes and brackets', () => {
  assert.equal(cleanTitle('Der Schwarm - Die ungekürzte Lesung'), 'Der Schwarm');
  assert.equal(cleanTitle('Project Hail Mary (Unabridged)'), 'Project Hail Mary');
  assert.equal(cleanTitle('Momo: Gelesen von Michael Ende'), 'Momo');
});

test('norm transliterates German and strips accents', () => {
  assert.equal(norm('Schätzing: Der Schwarm!'), 'schaetzing der schwarm');
  assert.equal(norm('Café Noël'), 'cafe noel');
});

test('firstAuthor and safeName', () => {
  assert.equal(firstAuthor('Terry Pratchett, Neil Gaiman'), 'Terry Pratchett');
  assert.equal(firstAuthor('Ann und Bob'), 'Ann');
  assert.equal(safeName('AC/DC: Live?'), 'AC DC Live');
  assert.equal(safeName(''), 'Unknown');
});
