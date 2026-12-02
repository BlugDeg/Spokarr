// With SSO auto-launch, reloading the login page after signing out must not go back to the provider,
// which signs the same person in again without asking (#245)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-auth-reload-'));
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

// the sign-in button: its click listener is what the page registers on '.sso-btn'
let ssoClick = null;
page.querySelector = (sel) => (sel === '.sso-btn' ? { addEventListener: (_e, f) => { ssoClick = f; } } : el());

beforeEach(() => { store.clear(); search = ''; ssoClick = null; });

test('after signing out, a reload of the page stays on the login page', async () => {
  store.set('spokarr_signed_out', '1'); // app.js signOut()
  assert.equal(render(await load()), 'login');
  assert.equal(render(await load()), 'login', 'reload (a new page) must not redirect to the provider');
});

test('clicking "Sign in with …" ends that: the next visit goes straight to the provider again', async () => {
  store.set('spokarr_signed_out', '1');
  assert.equal(render(await load()), 'login');
  assert.ok(ssoClick, 'the button has a click listener');
  ssoClick();
  assert.equal(render(await load()), 'idp');
});
