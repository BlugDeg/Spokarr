import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../src/store.mjs';
import { isIsbn10, sendToChaptarr } from '../src/chaptarr.mjs';

const cand = { title: 'The Hobbit', foreignBookId: 'f1', localBookId: 0, author: { authorName: 'J.R.R. Tolkien' } };

// Fake Chaptarr: records lookup terms, answers `isbn:` with `isbnHits`, other terms with the title hit
function fakeChaptarr(isbnHits) {
  const terms = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const json = (d) => new Response(JSON.stringify(d), { status: 200 });
    if (u.pathname.endsWith('/book/lookup')) {
      const term = u.searchParams.get('term');
      terms.push(term);
      return json(term.startsWith('isbn:') ? isbnHits : [cand]);
    }
    if (u.pathname.endsWith('/book') && opts.method === 'POST') return json({ id: 7 });
    return json([]);
  };
  return terms;
}

state.settings = { chaptarr: { enabled: true, url: 'http://chaptarr.test', apiKey: 'k', rootFolder: '/a', qualityProfileId: 1, metadataProfileId: 1 } };
const book = { asin: '0261103342', title: 'The Hobbit', authors: ['J.R.R. Tolkien'] };

test('isIsbn10 checks the check digit', () => {
  assert.equal(isIsbn10('0261103342'), true);
  assert.equal(isIsbn10('080442957X'), true);
  assert.equal(isIsbn10('0261103343'), false);
  assert.equal(isIsbn10('B002V0QK4C'), false);
});

test('valid ISBN-10 ASIN: isbn lookup first, no title search when it hits', async () => {
  const terms = fakeChaptarr([cand]);
  await sendToChaptarr(book);
  assert.deepEqual(terms, ['isbn:0261103342']);
});

test('isbn lookup finds nothing: falls back to title search; non-ISBN ASIN skips isbn', async () => {
  let terms = fakeChaptarr([]);
  await sendToChaptarr(book);
  assert.deepEqual(terms, ['isbn:0261103342', 'The Hobbit J.R.R. Tolkien']);
  terms = fakeChaptarr([]);
  await sendToChaptarr({ ...book, asin: 'B002V0QK4C' });
  assert.deepEqual(terms, ['The Hobbit J.R.R. Tolkien']);
});
