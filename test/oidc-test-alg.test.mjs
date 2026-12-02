// The SSO connection test fails when the provider only signs ID tokens with algorithms Spokarr refuses
// (authentik without a signing key: HS256), instead of passing and every sign-in failing later (#243)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spk-oidc-alg-'));
let algs = ['HS256'];
globalThis.fetch = async (u) => {
  const url = new URL(String(u));
  if (url.pathname.endsWith('/.well-known/openid-configuration')) {
    return Response.json({ issuer: 'http://idp.test/application/o/spokarr/', authorization_endpoint: 'http://idp.test/auth', token_endpoint: 'http://idp.test/token',
      jwks_uri: 'http://idp.test/jwks', code_challenge_methods_supported: ['S256'], ...(algs ? { id_token_signing_alg_values_supported: algs } : {}) });
  }
  throw new Error('blocked ' + u);
};
const { loadState } = await import('../src/store.mjs');
await loadState();
const { testOidc } = await import('../src/oidc.mjs');
const conf = { issuer: 'http://idp.test/application/o/spokarr/', clientId: 'c' };

test('HS256 only: the test says so', async () => {
  algs = ['HS256'];
  await assert.rejects(testOidc(conf), (e) => e.code === 'oidc_bad_alg' && e.params.algs === 'HS256');
});

test('RS256 or ES256 offered, or no list at all: the test passes', async () => {
  for (const a of [['RS256'], ['HS256', 'ES256'], null]) {
    algs = a;
    const r = await testOidc(conf);
    assert.equal(r.issuer, conf.issuer, JSON.stringify(a));
  }
});
