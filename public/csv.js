// Goodreads library export (CSV) – read in the browser, only the "to-read" rows go to the server
/** CSV as Goodreads exports it (quoted fields, commas and line breaks inside quotes) */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** The "to-read" rows of a Goodreads library export: id, title, author, ISBN */
export function goodreadsRows(text) {
  const [head, ...rows] = parseCsv(text.replace(/^﻿/, ''));
  if (!head) return [];
  const col = (name) => head.findIndex((h) => h.trim().toLowerCase() === name);
  const id = col('book id'); const title = col('title'); const author = col('author');
  const isbn = col('isbn13') >= 0 ? col('isbn13') : col('isbn'); const shelf = col('exclusive shelf');
  if (title < 0 || author < 0) return [];
  return rows
    .filter((r) => shelf < 0 || (r[shelf] || '').trim() === 'to-read')
    .map((r) => ({ id: id >= 0 && r[id] ? 'gr:' + r[id].trim() : undefined, title: r[title], author: r[author], isbn: (r[isbn] || '').replace(/[="]/g, '') }))
    .filter((r) => r.title && r.author);
}
