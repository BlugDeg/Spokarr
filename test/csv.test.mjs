import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goodreadsRows, parseCsv } from '../public/csv.js';

test('parseCsv: quotes, commas and line breaks inside quotes', () => {
  assert.deepEqual(parseCsv('a,"b, c","say ""hi"""\r\n1,"two\nlines",3\n\n'), [['a', 'b, c', 'say "hi"'], ['1', 'two\nlines', '3']]);
});

const HEAD = '﻿Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Exclusive Shelf\n';
test('goodreadsRows: only the to-read shelf, ISBN without the Excel quotes', () => {
  const csv = HEAD
    + '1,"The Way of Kings (The Stormlight Archive, #1)",Brandon Sanderson,"Sanderson, Brandon",,"=""0765326353""","=""9780765326355""",0,to-read\n'
    + '2,Dune,Frank Herbert,"Herbert, Frank",,"=""""","=""""",5,read\n'
    + '3,No Author,,,,,,0,to-read\n';
  assert.deepEqual(goodreadsRows(csv), [{ id: 'gr:1', title: 'The Way of Kings (The Stormlight Archive, #1)', author: 'Brandon Sanderson', isbn: '9780765326355' }]);
});
test('goodreadsRows: not a Goodreads file', () => {
  assert.deepEqual(goodreadsRows('name,price\napple,1\n'), []);
  assert.deepEqual(goodreadsRows(''), []);
});
