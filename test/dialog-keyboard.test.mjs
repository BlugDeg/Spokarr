// Dialogs work from the keyboard: the focus moves in, Escape closes them, and the focus comes back on close
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// public/lib.js runs in the browser: load it next to a small stand-in for i18n.js
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spokarr-fe-'));
after(() => fs.rmSync(sb, { recursive: true, force: true }));
fs.copyFileSync(path.join(root, 'public/lib.js'), path.join(sb, 'lib.js'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const LANGUAGES = { en: "English" }, lang = "en", locale = "en", t = (k) => k;');

// A minimal DOM: only what confirmDialog() and modal() touch
const listeners = (o) => {
  o.on = {};
  o.addEventListener = (type, fn) => { (o.on[type] ||= []).push(fn); };
  o.removeEventListener = (type, fn) => { o.on[type] = (o.on[type] || []).filter((f) => f !== fn); };
  o.fire = (type, e) => (o.on[type] || []).slice().forEach((fn) => fn(e));
};
const el = (name, parent) => ({
  name, isConnected: true, dataset: {},
  focus() { document.activeElement = this; },
  closest: (sel) => (parent && /data-v/.test(sel) && name.startsWith('data-v') ? { dataset: { v: name.slice(-1) } } : null),
});
const body = { children: [], append(d) { this.children.push(d); d.isConnected = true; } };
globalThis.document = {
  body, activeElement: null,
  createElement() {
    const d = { isConnected: false, innerHTML: '', kids: {}, closest: () => null };
    listeners(d);
    d.remove = () => { body.children = body.children.filter((c) => c !== d); d.isConnected = false; };
    d.querySelector = (sel) => {
      if (sel === '[data-v="0"]') return (d.kids.cancel ||= el('data-v0', d));
      if (/^input/.test(sel)) return /<input/.test(d.innerHTML) ? (d.kids.input ||= el('input', d)) : null;
      if (sel === 'button') return (d.kids.button ||= el('button', d));
      return null;
    };
    return d;
  },
};
listeners(document);
const { confirmDialog, modal } = await import(path.join(sb, 'lib.js'));
// A dialog that never answers fails the test instead of hanging it
const settle = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('still open'), 20))]);
const key = (k) => { const e = { key: k, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; document.fire('keydown', e); return e; };

let trash;
beforeEach(() => {
  body.children = [];
  document.on.keydown = [];
  trash = el('trash');
  trash.focus();
});

test('a confirm dialog takes the focus on its Cancel button, so Enter cannot open a second one', () => {
  confirmDialog('Delete?');
  assert.equal(document.activeElement?.name, 'data-v0', 'the focus stayed on the button behind the dialog');
});

test('Escape closes a confirm dialog as "no" and gives the focus back', async () => {
  const answer = confirmDialog('Delete?');
  const e = key('Escape');
  assert.equal(await settle(answer), false);
  assert.equal(e.defaultPrevented, true);
  assert.equal(body.children.length, 0);
  assert.equal(document.activeElement, trash);
  assert.equal(document.on.keydown.length, 0, 'the keydown listener is left behind');
});

test('clicking Cancel or outside still closes it, and also cleans up', async () => {
  const answer = confirmDialog('Delete?');
  const d = body.children[0];
  d.fire('click', { target: d.querySelector('[data-v="0"]') });
  assert.equal(await settle(answer), false);
  assert.equal(document.on.keydown.length, 0);
  assert.equal(document.activeElement, trash);
  const again = confirmDialog('Delete?');
  const d2 = body.children[0];
  d2.fire('click', { target: d2 });
  assert.equal(await settle(again), false);
  assert.equal(document.on.keydown.length, 0);
});

test('a modal focuses its first field; Escape closes it; the caller closing it cleans up too', () => {
  const m = modal('Edit user', '<form><input name="x"></form>');
  assert.equal(document.activeElement?.name, 'input');
  key('Escape');
  assert.equal(m.isConnected, false);
  assert.equal(document.activeElement, trash);
  assert.equal(document.on.keydown.length, 0);

  const m2 = modal('Info', '<p>no fields</p>');
  assert.equal(document.activeElement?.name, 'button');
  m2.remove(); // as the callers do after saving
  assert.equal(document.on.keydown.length, 0);
  assert.equal(document.activeElement, trash);
});

test('Escape closes only the top dialog: a confirm opened from a modal', async () => {
  const m = modal('Edit user', '<form><input name="x"></form>');
  const field = document.activeElement;
  const answer = confirmDialog('Delete user?');
  key('Escape');
  assert.equal(await settle(answer), false);
  assert.equal(m.isConnected, true, 'Escape closed the modal under the confirm too');
  assert.equal(document.activeElement, field);
  key('Escape');
  assert.equal(m.isConnected, false);
  assert.equal(document.activeElement, trash);
});

test('the focus does not go back to an element that has left the page', () => {
  const m = modal('Edit user', '<form><input name="x"></form>');
  trash.isConnected = false;
  m.remove();
  assert.equal(document.activeElement?.name, 'input');
});
