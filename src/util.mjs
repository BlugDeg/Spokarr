// Shared helpers
export const log = (...a) => console.log(new Date().toISOString(), ...a);

/** An error whose code is shown to the user (translated in the interface). */
export class UserError extends Error {
  constructor(code, params = {}, status = 400) {
    super(code);
    this.code = code;
    this.params = params;
    this.status = status;
  }
}

export const GERMAN_TRANSLIT = (s) => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
  .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
export const norm = (s) => GERMAN_TRANSLIT(String(s || '')).normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Edition notes that never appear in release names ("Narrated by …", "Gesprochen von …", "(Unabridged)")
const EDITION_SUFFIX = /\s*[-–:|]\s*(narrated|read by|unabridged|abridged|dramati[sz]ed|gesprochen|gelesen|ungekürzt|gekürzt|die ungekürzte|das hörspiel|hörspiel|hörbuch|lu par|letto da|narrado).*$/i;
// Audible lists translators and preface writers among the authors ("Nadine Gassie — Translator")
const ROLE_SUFFIX = /\s+[—–-]\s+(translator|traducteur|traductrice|traduction|übersetzer|übersetzerin|übersetzung|traduttore|traduttrice|traductor|traductora|foreword|afterword|introduction|préface|vorwort|nachwort)\s*$/i;
/** Only the real authors; when the list holds nothing else, it is kept as it is */
export const realAuthors = (list) => {
  const a = (list || []).filter((x) => !ROLE_SUFFIX.test(String(x)));
  return a.length ? a : (list || []);
};
export const cleanTitle = (t) => String(t || '').replace(EDITION_SUFFIX, '').replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
// ABS stores several authors as one string ("A, B"), Audible returns one entry per author – so only
// the first name is compared, otherwise a book written by two people never matches.
export const firstAuthor = (s) => String(s || '').split(/\s*(?:,|&|\bund\b)\s*/i).map((x) => x.trim()).filter(Boolean)[0] || '';
export const safeName = (s) => String(s || 'Unknown').replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Unknown';
export const stripHtml = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/\n{3,}/g, '\n\n').trim();
export const decodeXml = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
export const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');

export async function fetchJson(url, opts = {}, timeout = 20000) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) {
    const e = new Error(`${new URL(url).host} responded ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

const cacheMap = new Map();
// Calls that are still running, per key. Without this, two callers that hit a cold cache at the same
// time build the same thing twice - measured on a cold start: 1128 category requests instead of 564.
const pending = new Map();
export async function cached(key, ttlMs, fn) {
  const hit = cacheMap.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const running = pending.get(key);
  if (running) return running;
  const p = (async () => {
    try {
      const value = await fn();
      cacheMap.set(key, { value, until: Date.now() + ttlMs });
      return value;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, p);
  return p;
}
export const uncache = (prefix) => { for (const k of cacheMap.keys()) if (k.startsWith(prefix)) cacheMap.delete(k); };
export const randomId = (bytes = 6) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---------- Reverse proxy ----------
// X-Forwarded-* headers can be faked by anyone who reaches Spokarr directly. So they are only
// believed when the request comes from a proxy: TRUST_PROXY=true (always), false (never), or by
// default ("auto") when the direct peer is a private or loopback address – the usual setup with
// Nginx Proxy Manager, Traefik, Caddy or SWAG in the same network.
const PRIVATE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i;
const peer = (req) => String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
export function trustedProxy(req) {
  const mode = String(process.env.TRUST_PROXY || 'auto').toLowerCase();
  if (mode === 'true' || mode === '1') return true;
  if (mode === 'false' || mode === '0') return false;
  return PRIVATE.test(peer(req));
}
/** Address of the visitor – behind a trusted proxy the first entry of X-Forwarded-For. */
export function clientIp(req) {
  if (trustedProxy(req)) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd.replace(/^::ffff:/, '');
  }
  return peer(req);
}
/** Was the page opened over HTTPS (directly or at the proxy)? */
export const isHttps = (req) => !!req.socket?.encrypted
  || (trustedProxy(req) && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
