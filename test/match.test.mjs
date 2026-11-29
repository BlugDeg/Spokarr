import './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchScore } from '../src/chaptarr.mjs';

const cand = (title, author) => ({ title, author: { authorName: author } });
const book = { title: 'Start With Why', authors: ['Simon Sinek'] };

test('the book itself matches', () => {
  assert.ok(matchScore(book, cand('Start With Why', 'Simon Sinek')) > 0.9);
});
test('the title with a subtitle still matches', () => {
  assert.ok(matchScore(book, cand('Start with Why: How Great Leaders Inspire Everyone to Take Action', 'Simon Sinek')) > 0);
});
test('another author never matches', () => {
  assert.equal(matchScore(book, cand('Start With Why', 'Someone Else')), 0);
});
test('workbooks, summaries and collections are not the book', () => {
  assert.equal(matchScore(book, cand('Summary of Start With Why', 'Simon Sinek')), 0);
  assert.equal(matchScore(book, cand('Start With Why Student Workbook', 'Simon Sinek')), 0);
  const hp = { title: 'Harry Potter and the Philosopher\'s Stone', authors: ['J.K. Rowling'] };
  assert.equal(matchScore(hp, cand('Harry Potter Box Set Books 1-7', 'J.K. Rowling')), 0);
  assert.equal(matchScore(hp, { ...cand('Harry Potter and the Philosopher\'s Stone', 'J.K. Rowling'), isOmnibus: true }), 0);
});
test('the book scores higher than a longer edition', () => {
  const hobbit = { title: 'The Hobbit', authors: ['J. R. R. Tolkien'] };
  const a = matchScore(hobbit, cand('The Hobbit', 'J.R.R. Tolkien'));
  const b = matchScore(hobbit, cand('The Hobbit, or There and Back Again', 'J.R.R. Tolkien'));
  assert.ok(a > b && b > 0);
});
test('series numbers are left out ("Band 1")', () => {
  assert.ok(matchScore({ title: 'Die Tribute von Panem - Band 1', authors: ['Suzanne Collins'] }, cand('Die Tribute von Panem', 'Suzanne Collins')) > 0);
});
test('half of the title is not enough ("Radiance" for "Words of Radiance")', () => {
  assert.equal(matchScore({ title: 'Words of Radiance', authors: ['Brandon Sanderson'] }, cand('Radiance', 'Brandon Sanderson')), 0);
});
