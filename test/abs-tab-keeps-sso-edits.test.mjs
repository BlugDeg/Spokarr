// Settings → Audiobookshelf: testing or saving one form keeps what was typed into the other (#189)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The real settings page in a sandbox, with lib/i18n/session stubbed and a small fake DOM: setting
// innerHTML makes new form elements for every <form id="…">, so a re-render really replaces them
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-sso-'));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(root, 'public/pages/settings.js'), path.join(sb, 'pages/settings.js'));
fs.writeFileSync(path.join(sb, 'i18n.js'), 'export const t = (k) => k;');
fs.writeFileSync(path.join(sb, 'session.js'), 'export const session = { config: {} };');
fs.writeFileSync(path.join(sb, 'lib.js'), `
  const H = globalThis.__H;
  export const esc = (s) => String(s ?? ''), icon = new Proxy({}, { get: () => '' }), languageName = (l) => l;
  export const errText = (e) => e.message, toast = () => {}, copyText = async () => true, busy = async (b, f) => f();
  export const view = () => H.view;
  export const api = async (p) => H.api('GET', p);
  export const put = async (p, b) => H.api('PUT', p, b);
  export const post = async (p, b) => H.api('POST', p, b);`);

const ids = new Map(); // id -> element in the document
const others = {};
function element(id = '') {
  const kids = new Map();
  const node = {
    id, parentNode: null, className: '', listeners: {}, value: '', checked: false, dataset: {}, classList: { toggle() {} },
    addEventListener(type, f) { (this.listeners[type] ||= []).push(f); },
    fire(type) { return Promise.all((this.listeners[type] || []).map((f) => f({ preventDefault() {}, currentTarget: this, target: this }))); },
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, element()); return kids.get(sel); },
    querySelectorAll: () => [],
    replaceChild(neu, old) { neu.parentNode = this; old.parentNode = null; if (ids.get(old.id) === old) ids.set(neu.id, neu); },
    local: new Map(),
  };
  let html = '';
  Object.defineProperty(node, 'innerHTML', {
    configurable: true,
    get: () => html,
    set(v) {
      html = v;
      node.local.clear();
      for (const [, fid] of String(v).matchAll(/<form id="([^"]+)"/g)) {
        const f = element(fid);
        f.parentNode = node;
        node.local.set(fid, f);
        if (node.attached) ids.set(fid, f);
      }
    },
  });
  // form fields by name: url, issuer, clientSecret …
  return new Proxy(node, { get: (o, k) => (k in o || typeof k !== 'string' ? o[k] : (o[k] = element())) });
}
const view = element('view');
view.attached = true;
const body = element('body');
body.attached = true;
// the tab lives in .settings-body; route the view's HTML there so its forms count as "in the document"
Object.defineProperty(view, 'innerHTML', { set(v) { body.innerHTML = v; }, get: () => body.innerHTML });

let stored;
globalThis.__H = {
  view,
  api: async (m, p, b) => {
    if (p === '/api/settings/test/abs') return { version: '2.38.0', libraries: [{ id: 'lib1', name: 'Books', mediaType: 'book' }] };
    if (p === '/api/settings/folder-preview') return { examples: ['/audiobooks/A/B'] };
    if (p === '/api/settings' && m === 'PUT') { Object.assign(stored, b); return structuredClone(stored); }
    if (p === '/api/settings') return structuredClone(stored);
    return [];
  },
};
globalThis.document = {
  // forms come from the rendered HTML; anything else (the test result line …) is a plain element
  getElementById: (id) => ids.get(id) || (id === 'f' || id === 'fsso' ? null : (others[id] ||= element(id))),
  querySelector: (sel) => (sel === '.settings-body' ? body : element()),
  createElement: () => element(),
};
globalThis.location = { origin: 'http://127.0.0.1', hash: '#/settings/abs' };
const { pageSettings } = await import(pathToFileURL(path.join(sb, 'pages/settings.js')).href);
const fresh = () => {
  stored = { general: { appUrl: '' }, abs: { url: 'http://abs:80', publicUrl: '', hasApiKey: true, libraryId: 'lib1', libraryMount: '' }, library: { folderTemplate: '{author}/{title}', keepNfo: false }, oidc: { enabled: false }, libraryDir: '/audiobooks' };
  ids.clear();
};
const typeSso = () => {
  const f = document.getElementById('fsso');
  f.enabled.checked = true;
  f.issuer.value = 'https://auth.example.com/application/o/spokarr/';
  f.clientId.value = 'spokarr-client';
  f.clientSecret.value = 'S3cret-from-IdP';
};
const ssoNow = () => { const f = document.getElementById('fsso'); return [f.enabled.checked, f.issuer.value, f.clientId.value, f.clientSecret.value]; };
const TYPED = [true, 'https://auth.example.com/application/o/spokarr/', 'spokarr-client', 'S3cret-from-IdP'];

test('testing Audiobookshelf keeps the unsaved SSO card', async () => {
  fresh();
  await pageSettings('abs');
  typeSso();
  await document.getElementById('f').querySelector('#test').fire('click');
  assert.deepEqual(ssoNow(), TYPED);
});

test('saving Audiobookshelf keeps the unsaved SSO card', async () => {
  fresh();
  await pageSettings('abs');
  delete stored.library;
  typeSso();
  await document.getElementById('f').fire('submit');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(ssoNow(), TYPED);
  assert.equal(stored.oidc.enabled, false, 'the SSO card itself was not saved');
  // the folder settings are saved with the Audiobookshelf form (the stub stores what the PUT sends)
  assert.deepEqual(Object.keys(stored.library || {}).sort(), ['folderTemplate', 'keepNfo']);
});

test('saving the SSO card keeps unsaved Audiobookshelf edits', async () => {
  fresh();
  await pageSettings('abs');
  document.getElementById('f').publicUrl.value = 'https://abs.example.com';
  typeSso();
  await document.getElementById('fsso').fire('submit');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(document.getElementById('f').publicUrl.value, 'https://abs.example.com');
});

test('testing Audiobookshelf keeps the typed folder template and the .nfo switch', async () => {
  fresh();
  await pageSettings('abs');
  const f = document.getElementById('f');
  f.folderTemplate.value = '{author}/{year - }{title}';
  f.keepNfo.checked = true;
  // the Test button draws the form again in a new element, from data.library: that HTML must carry what was typed
  const made = [];
  const create = document.createElement;
  document.createElement = () => { const el = create(); made.push(el); return el; };
  try { await f.querySelector('#test').fire('click'); } finally { document.createElement = create; }
  const html = made.map((el) => el.innerHTML).join('');
  assert.match(html, /value="\{author\}\/\{year - \}\{title\}"/);
  assert.match(html, /name="keepNfo" checked/);
});
