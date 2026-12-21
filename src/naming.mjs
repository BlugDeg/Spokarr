// Library folder template: where an imported book goes below LIBRARY_DIR, e.g. "{author}/{series}/{year - }{title}"
import path from 'node:path';
import { cleanTitle, fitBytes, realAuthors, safeName, UserError } from './util.mjs';

export const DEFAULT_FOLDER_TEMPLATE = '{author}/{title}';
export const FOLDER_TOKENS = ['author', 'title', 'narrator', 'series', 'seriesPart', 'year', 'asin'];
const TOKEN = new Set(FOLDER_TOKENS);
const MAX_TEMPLATE = 200;
// fixed text in one folder, in bytes (a folder name holds up to MAX_BYTES)
const MAX_TEXT = 100;
// what the title keeps at least while other values can still be cut
const TITLE_KEEP = 60;
// characters a folder name cannot hold on the file systems Spokarr writes to (as safeName)
const FORBIDDEN = /[\/\\:*?"<>|]+/g;
// a token inside an optional block: "{seriesPart:00 - }" holds seriesPart, padded to two digits
const BLOCK_TOKEN = /(?<![\p{L}\p{N}_])([A-Za-z]+)(:[^\s{}]*)?(?![\p{L}\p{N}_])/gu;
// a folder name within the 255-byte limit, with room for a " (12)" suffix
const MAX_BYTES = 240;

const clean = (s) => String(s ?? '').replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
// series part "3" with :00 → "03"; "1.5" → "01.5"; anything without leading digits stays as it is
const pad = (v, width) => (width ? String(v).replace(/^\d+/, (d) => d.padStart(width, '0')) : String(v));

/**
 * Parses a template into folders, each a list of parts: { text } (literal), { token, pad } or
 * { block: [parts] } (left out when any token in it has no value). Throws UserError on a mistake, with a
 * code the settings page shows next to the field.
 */
export function parseFolderTemplate(template) {
  const src = String(template ?? '').trim();
  if (!src) throw new UserError('folder_template_empty');
  if (src.length > MAX_TEMPLATE) throw new UserError('folder_template_long', { max: MAX_TEMPLATE });
  // a control character (a pasted tab, NUL) cannot be in a folder name: every import would fail
  if (/[\u0000-\u001f\u007f]/.test(src)) throw new UserError('folder_template_control');
  const folders = [];
  let parts = [];
  let i = 0;
  const literal = (s) => { if (s) parts.push({ text: s }); };
  while (i < src.length) {
    const c = src[i];
    if (c === '/') { folders.push(parts); parts = []; i++; continue; }
    if (c === '}') throw new UserError('folder_template_brace');
    if (c !== '{') {
      let j = i;
      while (j < src.length && !'{}/'.includes(src[j])) j++;
      literal(src.slice(i, j));
      i = j;
      continue;
    }
    const end = src.indexOf('}', i + 1);
    if (end < 0) throw new UserError('folder_template_brace');
    const inner = src.slice(i + 1, end);
    if (inner.includes('{')) throw new UserError('folder_template_brace');
    if (inner.includes('/')) throw new UserError('folder_template_slash', { text: `{${inner}}` });
    const plain = /^([A-Za-z]+)(?::(0+))?$/.exec(inner);
    if (plain) {
      if (!TOKEN.has(plain[1])) throw new UserError('folder_template_unknown', { name: `{${plain[1]}}`, tokens: FOLDER_TOKENS.join(', ') });
      if (plain[2] && plain[1] !== 'seriesPart') throw new UserError('folder_template_pad');
      parts.push({ token: plain[1], pad: plain[2] ? plain[2].length : 0 });
    } else {
      // optional block: literal text around one or more tokens, e.g. "{year - }" or "{Vol. seriesPart, }"
      const block = [];
      let last = 0;
      for (const m of inner.matchAll(BLOCK_TOKEN)) {
        if (!TOKEN.has(m[1])) continue;
        // ":00" pads the series part; any other ":" right after a token is a typo, not text
        if (m[2] && (m[1] !== 'seriesPart' || !/^:0+$/.test(m[2]))) throw new UserError('folder_template_pad');
        if (m.index > last) block.push({ text: inner.slice(last, m.index) });
        block.push({ token: m[1], pad: m[2] ? m[2].length - 1 : 0 });
        last = m.index + m[0].length;
      }
      if (!block.some((p) => p.token)) throw new UserError('folder_template_unknown', { name: `{${inner}}`, tokens: FOLDER_TOKENS.join(', ') });
      if (last < inner.length) block.push({ text: inner.slice(last) });
      parts.push({ block });
    }
    i = end + 1;
  }
  folders.push(parts);
  // "a//b", a leading or trailing slash: empty folders are left out
  const out = folders.filter((f) => f.length && f.some((p) => p.token || p.block || p.text.trim()));
  if (!out.length) throw new UserError('folder_template_empty');
  for (const f of out) {
    if (f.every((p) => p.text) && /^\.+$/.test(f.map((p) => p.text).join('').trim())) throw new UserError('folder_template_dots');
  }
  // every book needs a folder of its own: otherwise the books of an author or a series share one
  if (!out[out.length - 1].some((p) => p.token === 'title')) throw new UserError('folder_template_title', { title: '{title}' }); // t() would read {title} as a parameter
  // fixed text leaves room for the values: a long one could cut the title away, and books would share a name
  for (const f of out) {
    const fixed = f.flatMap((p) => (p.block ? p.block : [p])).filter((p) => p.text).map((p) => p.text).join('');
    if (Buffer.byteLength(fixed) > MAX_TEXT) throw new UserError('folder_template_text', { max: MAX_TEXT });
  }
  return out;
}

/** The values a template can use, cleaned for a folder name. author and title are never empty. */
export function folderValues(book) {
  const first = (v) => (Array.isArray(v) ? v[0] : undefined);
  const series = first(book.series) || {};
  const year = String(book.release || '').slice(0, 4);
  return {
    author: safeName(realAuthors(book.authors)[0] || 'Unknown'),
    title: safeName(cleanTitle(book.title)),
    narrator: clean(first(book.narrators)),
    series: clean(series.title),
    seriesPart: clean(series.seq),
    year: /^\d{4}$/.test(year) ? year : '',
    asin: book.manual ? '' : clean(book.asin),
  };
}

function renderFolder(parts, values) {
  // a folder whose tokens all have no value is left out, with its text ("Series {series}" without a series)
  const tokens = parts.flatMap((p) => (p.block ? p.block : [p])).filter((p) => p.token);
  if (tokens.length && tokens.every((p) => !values[p.token])) return '';
  const pieces = []; // [text, token|null]
  for (const p of parts) {
    if (p.text) pieces.push([p.text, null]);
    else if (p.token) pieces.push([pad(values[p.token], p.pad), p.token]);
    else if (p.block.every((b) => !b.token || values[b.token])) {
      for (const b of p.block) pieces.push(b.token ? [pad(values[b.token], b.pad), b.token] : [b.text, null]);
    }
  }
  // control characters (NUL, ESC …) are no part of a folder name either; tabs and line breaks become spaces as before
  const join = () => pieces.map(([t]) => t).join('').replace(FORBIDDEN, ' ').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const original = pieces.map(([t]) => t);
  // too long: values are cut, in this order, each as little as needed: other values longer than
  // TITLE_KEEP bytes down to that, then the title down to TITLE_KEEP, then the other values further, then
  // the title. So a long title is cut before the year or series part, the title never disappears, and a
  // long series name gives way before the title does.
  const fits = () => Buffer.byteLength(join()) <= MAX_BYTES;
  const cap = (isTitle, max) => {
    pieces.forEach((p, k) => { if (p[1] && (p[1] === 'title') === isTitle) p[0] = fitBytes(original[k], Math.min(max, Buffer.byteLength(original[k]))); });
  };
  // the largest cap between lo and hi that makes the name fit (lo when even that is too long)
  const level = (isTitle, lo, hi) => {
    if (fits()) return;
    let best = lo;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      cap(isTitle, mid);
      if (fits()) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    cap(isTitle, best);
  };
  if (!fits()) {
    level(false, TITLE_KEEP, MAX_BYTES);
    level(true, TITLE_KEEP, MAX_BYTES);
    level(false, 1, TITLE_KEEP);
    level(true, 1, TITLE_KEEP);
  }
  let name = join();
  name = fitBytes(name, MAX_BYTES);
  // "." and ".." are not names: they would point at the folder itself or the one above
  return name === '.' || name === '..' ? '_' : name;
}

/**
 * Folder names below the library for a book, from a parsed or textual template. A folder whose values
 * are all empty ("{series}" for a book without one) is left out.
 */
export function folderParts(template, book) {
  const parsed = Array.isArray(template) ? template : parseFolderTemplate(template);
  const values = folderValues(book);
  const names = parsed.map((f) => renderFolder(f, values)).filter(Boolean);
  // the last folder holds {title}, which is never empty; still, a book never lands in the library itself
  return names.length ? names : [values.title];
}

/** The template from the settings; an invalid one (edited by hand in settings.json) falls back to the default. */
export function currentTemplate(settings) {
  const t = settings?.library?.folderTemplate;
  try { return parseFolderTemplate(t || DEFAULT_FOLDER_TEMPLATE); } catch { return parseFolderTemplate(DEFAULT_FOLDER_TEMPLATE); }
}

/** Joins folder names below root and checks that the result stays inside it. */
export function libraryPath(root, names) {
  const dest = path.join(root, ...names);
  const base = path.resolve(root);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  if (!path.resolve(dest).startsWith(prefix)) throw new UserError('folder_template_outside');
  return dest;
}

// Examples for the settings preview: a book in a series, one with a long title and odd characters,
// and a manual request without series, narrator or ASIN
export const PREVIEW_BOOKS = [
  { authors: ['Martha Wells'], title: 'All Systems Red', narrators: ['Kevin R. Free'], series: [{ title: 'The Murderbot Diaries', seq: '1' }], release: '2017-05-02', asin: 'B0EXAMPLE1' },
  { authors: ['José Écrivain'], title: 'Le Voyage: Parts One and Two (Unabridged)', narrators: ['Anne Lectrice'], series: [{ title: 'Les Voyages', seq: '2' }], release: '2011-03-15', asin: 'B0EXAMPLE2' },
  { authors: ['Jane Author'], title: 'A Book Without Series', narrators: [], series: [], release: '', asin: 'M00000000', manual: true },
];
