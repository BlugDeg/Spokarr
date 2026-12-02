// With SSO auto-launch, switching the language on the login page must not go to the provider (#135)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-auth-'));
fs.mkdirSync(path.join(sb, 'pages'));
fs.writeFileSync(path.join(sb, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(root, 'public/pages/auth.js'), path.join(sb, 'pages/auth.js'));
fs.writeFileSync(path.join(sb, 'i18n.js'), "export const t = (k) => (k === 'err.oidc_no_account' ? 'No account for this sign-in' : k);");
fs.writeFileSync(path.join(sb, 'session.js'), 'export const session = { user: null, status: null, config: {} };');
fs.writeFileSync(path.join(sb, 'lib.js'), "export const api=()=>{};export const busy=()=>{};export const date=()=>'';export const errText=()=>'';export const esc=(s)=>String(s??'');export const icon=new Proxy({}, {get:()=>''});export const langSwitch=()=>'';export const post=()=>{};");

// browser stand-ins
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
let href = '';
let search = '';
globalThis.location = { get href() { return href; }, set href(v) { href = v; }, get search() { return search; }, pathname: '/', hash: '#/' };
globalThis.history = { replaceState: (_s, _t, url) => { search = url.includes('?') ? url.slice(url.indexOf('?')) : ''; } };
const el = () => ({ addEventListener() {}, querySelector: () => el(), hidden: false });
const page = { innerHTML: '', querySelector: () => el() };

const { session } = await import(pathToFileURL(path.join(sb, 'session.js')).href);
session.status = { setupRequired: false, absConfigured: true, sso: { label: 'Authentik', hidePassword: false, autoLaunch: true } };
// a fresh module per test: the page is loaded anew
let n = 0;
const load = async () => (await import(pathToFileURL(path.join(sb, 'pages/auth.js')).href + '?v=' + (++n))).renderLogin;
const render = (renderLogin) => { href = 'https://spokarr.test/'; page.innerHTML = ''; renderLogin(page, () => {}); return href.includes('/api/auth/oidc/start') ? 'idp' : 'login'; };

beforeEach(() => { store.clear(); search = ''; });

test('without any signal the login page still goes straight to the provider', async () => {
  assert.equal(render(await load()), 'idp');
});

test('after signing out, switching the language keeps the login page', async () => {
  const renderLogin = await load();
  store.set('spokarr_signed_out', '1'); // app.js signOut()
  assert.equal(render(renderLogin), 'login');
  assert.equal(render(renderLogin), 'login', 'second render (language switch) must not redirect');
});

test('after an SSO error, switching the language keeps the page and the error', async () => {
  const renderLogin = await load();
  search = '?sso_error=oidc_no_account';
  assert.equal(render(renderLogin), 'login');
  assert.match(page.innerHTML, /No account for this sign-in/);
  assert.equal(render(renderLogin), 'login');
  assert.match(page.innerHTML, /No account for this sign-in/, 'error still shown in the new language');
});
