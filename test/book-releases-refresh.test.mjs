// "View releases" on a downloading book survives the 5-second progress redraw while the search runs
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// public/pages/book.js runs in the browser: load it next to small stand-ins for its imports
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.mkdirSync(path.join(sb, 'pages'));
fs.copyFileSync(path.join(root, 'public/pages/book.js'), path.join(sb, 'pages/book.js'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const session = { config: {}, status: {} }; export const can = () => true;');
fs.writeFileSync(path.join(sb, 'lib.js'), `
export const api = (url) => globalThis.fakeApi(url);
export const view = () => globalThis.fakeView;
export const releaseRows = (rels) => rels.map((r) => '<rel ' + r.title + '>').join('');
export const avatar = () => '', badge = () => '', busy = () => {}, coverOf = () => '', date = () => '', duration = () => '';
export const errText = (e) => e.message, esc = (s) => String(s ?? ''), languageName = (s) => s, msgText = () => '';
export const post = async () => ({}), since = () => '', size = () => '', spinner = '<spin>', toast = () => {}, when = () => '', year = () => '';
export const icon = new Proxy({}, { get: () => '' });
`);

// A minimal page: every redraw of the view replaces #relSection, #relBox and #relBtn with new elements,
// as the browser does when innerHTML is set
let els = {};
const element = () => ({ innerHTML: '', hidden: false, querySelector: () => null, scrollIntoView() {}, addEventListener(_, fn) { this.click = fn; } });
globalThis.fakeView = {
  set innerHTML(html) {
    els = {};
    if (html.includes('id="relSection"')) {
      els.relSection = Object.assign(element(), { hidden: /id="relSection" hidden/.test(html) });
      els.relBox = element();
    }
    if (html.includes('id="relBtn"')) els.relBtn = element();
  },
  querySelector: (sel) => (sel === '#relBtn' ? els.relBtn : null),
};
globalThis.document = { getElementById: (id) => els[id] || null, querySelectorAll: () => [] };
globalThis.window = { scrollY: 0, scrollTo() {} };
globalThis.location = { hash: '' };
const { pageBook, stopBook } = await import(path.join(sb, 'pages/book.js'));
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

const book = (asin) => ({ asin, title: asin, authors: ['A'], narrators: [], status: { state: 'downloading', progress: 10 } });
// The release searches stay open until the test answers them
let searches = [];
globalThis.fakeApi = (url) => {
  const m = url.match(/^\/api\/book\/(\w+)\/releases$/);
  if (m) return new Promise((resolve) => searches.push({ asin: m[1], resolve }));
  return Promise.resolve(book(url.split('/').pop()));
};
const open = async (asin) => { location.hash = '#/book/' + asin; await pageBook(asin); };

test('releases searched during a progress redraw still show up', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  searches = [];
  try {
    await open('B000000001');
    els.relBtn.click();
    assert.equal(els.relSection.hidden, false, 'the section opens on click');
    mock.timers.tick(5000); await settle(); // the progress refresh redraws the page
    assert.equal(els.relSection.hidden, false, 'the redraw keeps the section of a running search open');
    assert.match(els.relBox.innerHTML, /<spin>/, 'and still shows that it searches');
    searches[0].resolve([{ title: 'release-1' }]); await settle();
    assert.equal(els.relSection.hidden, false);
    assert.match(els.relBox.innerHTML, /<rel release-1>/, 'the results land in the box shown now');
    mock.timers.tick(5000); await settle(); // a later redraw keeps the results
    assert.match(els.relBox.innerHTML, /<rel release-1>/);
  } finally {
    stopBook();
    mock.timers.reset();
  }
});

test('a second click while the search runs does not start another', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  searches = [];
  try {
    await open('B000000002');
    els.relBtn.click();
    mock.timers.tick(5000); await settle();
    els.relBtn.click();
    await settle();
    assert.equal(searches.length, 1, 'one search');
    assert.match(els.relBox.innerHTML, /<spin>/);
    searches[0].resolve([{ title: 'release-2' }]); await settle();
    assert.match(els.relBox.innerHTML, /<rel release-2>/);
  } finally {
    stopBook();
    mock.timers.reset();
  }
});

test('results for another book are not shown on the book the user is on now', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  searches = [];
  try {
    await open('B000000003');
    els.relBtn.click();
    stopBook();
    await open('B000000004');
    els.relBtn.click();
    searches[1].resolve([{ title: 'release-4' }]); await settle();
    searches[0].resolve([{ title: 'release-3' }]); await settle();
    assert.match(els.relBox.innerHTML, /<rel release-4>/);
    assert.doesNotMatch(els.relBox.innerHTML, /release-3/, 'the late answer for the first book is ignored');
    mock.timers.tick(5000); await settle(); // nor take the list of this book away on the next redraw
    assert.equal(els.relSection.hidden, false, 'the next redraw keeps the list of this book open');
    assert.match(els.relBox.innerHTML, /<rel release-4>/);
    assert.doesNotMatch(els.relBox.innerHTML, /release-3/);
  } finally {
    stopBook();
    mock.timers.reset();
  }
});
