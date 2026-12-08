// The 5-second refresh of the Requests page keeps the focus and a busy Approve button (#275)
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// public/pages/requests.js runs in the browser: load it next to small stand-ins for its imports
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.mkdirSync(path.join(sb, 'pages'));
fs.copyFileSync(path.join(root, 'public/pages/requests.js'), path.join(sb, 'pages/requests.js'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), "export const session = { user: { id: 'u1', role: 'admin' } }; export const can = () => true;");
fs.writeFileSync(path.join(sb, 'pages/manual.js'), 'export const openManualRequest = () => {};');
// a fake view: every innerHTML write makes new buttons (one per data-* attribute) and drops the focus,
// as a browser does
fs.writeFileSync(path.join(sb, 'lib.js'), `
export const state = { list: [], draws: 0, active: null, posts: [] };
let els = [];
const v = {
  set innerHTML(html) {
    state.draws++;
    state.active = null;
    els = [...html.matchAll(/data-(filter|approve|decline|del|order)(?:="([^"]*)")?/g)].map(([, k, val]) => {
      const b = { dataset: { [k]: val ?? '' }, disabled: false, innerHTML: '', on: {},
        addEventListener: (ev, fn) => { b.on[ev] = fn; }, focus: () => { state.active = b; } };
      return b;
    });
  },
  querySelector: (sel) => {
    if (sel === ':focus') return els.includes(state.active) ? state.active : null;
    return v.querySelectorAll(sel)[0] || null;
  },
  querySelectorAll: (sel) => {
    const m = sel.match(/^\\[data-(\\w+)(?:="([^"]*)")?\\]$/);
    return m ? els.filter((b) => m[1] in b.dataset && (m[2] === undefined || b.dataset[m[1]] === m[2])) : [];
  },
};
export const view = () => v;
export const api = async () => structuredClone(state.list);
export async function busy(btn, fn) {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}
export const post = (url) => new Promise((resolve) => state.posts.push({ url, resolve }));
export const avatar = () => '', badge = () => '', confirmDialog = async () => true, coverOf = () => '';
export const del = async () => {}, empty = () => '', errText = () => '', esc = (s) => String(s ?? ''), msgText = () => '';
export const since = () => '', size = () => '', toast = () => {}, when = () => '';
export const icon = new Proxy({}, { get: () => '' });
`);
globalThis.location = { hash: '#/requests' };
const lib = await import(path.join(sb, 'lib.js'));
const { pageRequests, stopRequests } = await import(path.join(sb, 'pages/requests.js'));
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const req = (id, status, progress = 0) => ({ id, asin: 'B0' + id, status, progress, createdAt: '2026-01-0' + id.length,
  book: { title: 'T' + id, authors: ['A'], narrators: [] }, requestedBy: { id: 'u1', username: 'u1' } });
const button = (k, id) => lib.view().querySelectorAll(`[data-${k}="${id}"]`)[0];

test('an Approve that is still running stays disabled through the background refresh', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    lib.state.list = [req('r1', 'downloading', 10), req('r2', 'pending')];
    await pageRequests();
    button('approve', 'r2').on.click();
    await settle();
    assert.equal(lib.state.posts.length, 1, 'the approve request is on its way');
    // the download moves on while the approve still waits for Spokarr
    lib.state.list[0].progress = 20;
    mock.timers.tick(5000);
    await settle();
    assert.equal(button('approve', 'r2').disabled, true, 'the busy Approve button must not come back enabled');
    const draws = lib.state.draws;
    lib.state.list[1].status = 'downloading';
    lib.state.posts.pop().resolve({ status: 'downloading' });
    await settle();
    assert.equal(lib.state.draws, draws + 1, 'once the approve is done the page is drawn again');
    assert.equal(button('approve', 'r2'), undefined, 'and shows the new state');
  } finally {
    stopRequests();
    mock.timers.reset();
  }
});

test('the background refresh does not redraw unchanged data, and keeps the focus when it does', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    lib.state.list = [req('r1', 'downloading', 10), req('r2', 'failed')];
    await pageRequests();
    button('approve', 'r2').focus();
    const draws = lib.state.draws;
    for (let i = 0; i < 3; i++) { mock.timers.tick(5000); await settle(); }
    assert.equal(lib.state.draws, draws, 'nothing changed: no redraw');
    assert.equal(lib.state.active?.dataset.approve, 'r2', 'the focus stays on the Retry button');
    lib.state.list[0].progress = 30;
    mock.timers.tick(5000);
    await settle();
    assert.equal(lib.state.draws, draws + 1, 'the progress changed: one redraw');
    assert.equal(lib.state.active, button('approve', 'r2'), 'the new Retry button has the focus');
    // filters still redraw at once, as before
    lib.view().querySelectorAll('[data-filter="pending"]')[0].on.click();
    await settle();
    assert.equal(lib.state.draws, draws + 2, 'a filter click draws the page');
  } finally {
    stopRequests();
    mock.timers.reset();
  }
});

test('a filter or sort click while an Approve runs applies at once and keeps that Approve disabled', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    lib.state.list = [req('r1', 'downloading', 10), req('r2', 'pending'), req('r3', 'pending')];
    await pageRequests();
    lib.view().querySelectorAll('[data-filter="all"]')[0].on.click();
    await settle();
    button('approve', 'r2').on.click();
    await settle();
    assert.equal(lib.state.posts.length, 1, 'the approve request is on its way');
    let draws = lib.state.draws;
    lib.view().querySelectorAll('[data-filter="pending"]')[0].on.click();
    await settle();
    assert.equal(lib.state.draws, draws + 1, 'the filter applies at once');
    assert.equal(button('approve', 'r2').disabled, true, 'the running Approve stays disabled after the redraw');
    assert.equal(button('approve', 'r3').disabled, false, 'the other Approve is not touched');
    lib.view().querySelector('[data-order]').on.change({ target: { value: 'title' } });
    await settle();
    assert.equal(lib.state.draws, draws + 2, 'the sort applies at once');
    assert.equal(button('approve', 'r2').disabled, true, 'and the running Approve is still disabled');
    // Spokarr found nothing: the request stays pending and its Approve may be clicked again
    draws = lib.state.draws;
    lib.state.posts.pop().resolve({ status: 'pending' });
    await settle();
    assert.equal(lib.state.draws, draws + 1, 'once the approve is done the page is drawn again');
    assert.equal(button('approve', 'r2').disabled, false, 'and the Approve is enabled again');
  } finally {
    stopRequests();
    mock.timers.reset();
  }
});
