// Shared helpers
import fsp from 'node:fs/promises';
import pathMod from 'node:path';

// ---------- Log ----------
// Every line goes to the console (docker logs) and into a buffer the admin sees under Settings → Log.
// The buffer is kept in DATA_DIR/logs/spokarr.log, so it survives a restart. Keys and passwords in URLs
// and headers are masked before anything is written.
const LOG_MAX = 3000;
const LOG_FILE_MAX = 2 * 1024 * 1024;
export const logBuffer = [];
let logFile = null;
let logChain = Promise.resolve();
const SECRET = /((?:api_?key|apikey|token|access_token|password|passwd|pass|secret|client_secret|nzbkey|webhook)=)[^&\s"']+/gi;
const BEARER = /\b(bearer|basic)\s+[a-z0-9._~+/=-]{6,}/gi;
const HOOK = /(discord(?:app)?\.com\/api\/webhooks\/\d+\/)[\w-]+/gi;
const PROBLEM = /\b(fail(?:ed|s|ure)?|errors?|could not|cannot|not reachable|unreachable|refused|timed? ?out|denied|invalid|EXDEV|ENOENT|EACCES|ECONN\w*)\b/i;
export const redact = (s) => String(s).replace(SECRET, '$1***').replace(BEARER, '$1 ***').replace(HOOK, '$1***');
const fmt = (args) => args.map((x) => (x instanceof Error ? (x.stack || x.message) : x && typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');

function record(level, args) {
  const at = new Date().toISOString();
  const text = redact(fmt(args));
  // Only the message itself decides, not the titles, paths and names after it: importing
  // "Failure Is Not an Option" is no problem. Errors passed along still count.
  const lvl = level || (PROBLEM.test(fmt(args.filter((x, i) => i === 0 || x instanceof Error))) ? 'error' : 'info');
  logBuffer.push({ at, level: lvl, text });
  if (logBuffer.length > LOG_MAX) logBuffer.splice(0, logBuffer.length - LOG_MAX);
  (lvl === 'info' ? console.log : console.error)(at, text);
  if (logFile) {
    // backslashes are escaped too, so "D:\Downloads\new" reads back as written
    const line = `${at} ${lvl} ${text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n')}\n`;
    logChain = logChain.then(async () => {
      const st = await fsp.stat(logFile).catch(() => null);
      if (st && st.size > LOG_FILE_MAX) await fsp.rename(logFile, logFile + '.1').catch(() => {});
      await fsp.appendFile(logFile, line, { mode: 0o600 });
    }).catch(() => {});
  }
}
/**
 * Waits until every queued log line is in the log file. process.exit() does not wait for them: the reason
 * a start was refused and the lines of a shutdown (saves that failed) reached only the console (#270).
 */
export async function flushLog() {
  for (let c; c !== logChain;) { c = logChain; await c; }
}
export const log = (...a) => record(null, a);
export const logWarn = (...a) => record('warn', a);
export const logError = (...a) => record('error', a);

// "\\" is a backslash, "\n" a line break. Files written before backslashes were escaped have only "\n".
const unescapeLine = (s) => s.replace(/\\(\\|n)/g, (_, c) => (c === 'n' ? '\n' : '\\'));

/** Reads the last entries back from disk and keeps writing there */
export async function initLog(dataDir) {
  const dir = pathMod.join(dataDir, 'logs');
  await fsp.mkdir(dir, { recursive: true });
  const file = pathMod.join(dir, 'spokarr.log');
  const old = [];
  for (const f of [file + '.1', file]) {
    const txt = await fsp.readFile(f, 'utf8').catch(() => '');
    for (const l of txt.split('\n')) {
      const m = l.match(/^(\S+) (info|warn|error) (.*)$/);
      if (m) old.push({ at: m[1], level: m[2], text: unescapeLine(m[3]) });
    }
  }
  logBuffer.unshift(...old.slice(-LOG_MAX));
  if (logBuffer.length > LOG_MAX) logBuffer.splice(0, logBuffer.length - LOG_MAX);
  logFile = file;
}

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
// Latin letters that NFKD does not take apart ("Jo Nesbø" is "Nesbo" in most release names)
export const LATIN_FOLD = (s) => s.replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[œŒ]/g, 'oe')
  .replace(/[łŁ]/g, 'l').replace(/[đĐðÐ]/g, 'd').replace(/[þÞ]/g, 'th').replace(/ı/g, 'i');
// Letters, digits and marks of every script are kept: titles in Japanese, Chinese, Cyrillic or Greek
// were reduced to nothing and never matched a release, a Chaptarr book or a list entry (#78).
// Marks stay because NFKD splits kana such as が into か + a combining mark.
export const WORD_SEP = /[^\p{L}\p{N}\p{M}]+/gu;
export const norm = (s) => LATIN_FOLD(GERMAN_TRANSLIT(String(s || '')).normalize('NFKD').replace(/[̀-ͯ]/g, ''))
  .toLowerCase().replace(WORD_SEP, ' ').trim();
// Series names can differ in symbols alone ("Die drei ???" and "Die drei !!!", two different series):
// norm() drops them, so these few are kept in the key. Case, dashes, dots and apostrophes still do not
// count, so every name without them compares as before (#38).
const SERIES_MARKS = /[?!&+#]/g;
export const seriesKey = (s) => {
  const marks = (String(s || '').match(SERIES_MARKS) || []).join('');
  return marks ? `${norm(s)} ${marks}` : norm(s);
};
// Edition notes that never appear in release names ("Narrated by …", "Gesprochen von …", "(Unabridged)")
const EDITION_SUFFIX = /\s*[-–:|]\s*(narrated|read by|unabridged|abridged|dramati[sz]ed|gesprochen|gelesen|ungekürzt|gekürzt|die ungekürzte|das hörspiel|hörspiel|hörbuch|lu par|letto da|narrado).*$/i;
// Audible lists translators and preface writers among the authors ("Nadine Gassie — Translator")
const ROLE_SUFFIX = /\s+[—–-]\s+(translator|traducteur|traductrice|traduction|übersetzer|übersetzerin|übersetzung|traduttore|traduttrice|traductor|traductora|foreword|afterword|introduction|préface|vorwort|nachwort)\s*$/i;
/** Only the real authors; when the list holds nothing else, it is kept as it is */
export const realAuthors = (list) => {
  const a = (list || []).filter((x) => !ROLE_SUFFIX.test(String(x)));
  return a.length ? a : (list || []);
};
// The volume a title names: "Book 2", "Book Two", "Band 3", "Folge 200", "Part 1 of 2", "(1 of 2)", "Vol. 4", "(Series, #3)".
// null when it names none. Two volumes of a series otherwise look like the same book once the number is
// dropped (cleanTitle removes "(… #3)", matching ignores one-digit words).
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const VOLUME = /\b(?:book|band|teil|folge|volume|vol\.?|episode|tome|part|buch)\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b|#\s*(\d+)\b|\b(\d{1,2})\s+(?:of|von)\s+\d{1,2}\b/i;
export const volumeOf = (t) => {
  const m = VOLUME.exec(String(t || ''));
  if (!m) return null;
  const v = (m[1] || m[2] || m[3]).toLowerCase();
  return NUMBER_WORDS[v] ?? Number(v);
};
// "… und drei andere Geschichten. Das Original-Hörspiel zur TV-Serie": release names keep neither part
const TV_PLAY_SUFFIX = /\s*[.:–-]\s*(?:das\s+)?original[- ]h(?:ö|oe)rspiel\b.*$/i;
const MORE_STORIES = /\s+(?:und|\+)\s+(?:\d+|zwei|drei|vier|fünf|sechs)\s+(?:andere|weitere)\s+geschichten\b/i;
export const cleanTitle = (t) => String(t || '').replace(TV_PLAY_SUFFIX, '').replace(EDITION_SUFFIX, '').replace(MORE_STORIES, '')
  .replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
/** A series name without its kind ("Peppa Pig Hörspiele", "… Das Original-Hörspiel zur TV-Serie"): what release names write */
export const seriesCore = (s) => cleanTitle(s).replace(/\s*[.:–-]?\s*(?:die\s+)?h(?:ö|oe)rspiele?\b.*$/i, '').trim();
// The title as a reader sees it, for the library: only the edition note goes ("… (Unabridged)",
// "… [Dramatized Adaptation]", "… - Gelesen von …"). cleanTitle is for matching and drops every bracket,
// which turned "The (Honest) Truth About Dishonesty" into "The Truth About Dishonesty".
const EDITION_BRACKET = /\s*[([][^)\]]*\b(unabridged|abridged|dramati[sz]ed|dramati[sz]ation|adaptation|full cast|ungekürzt|gekürzt|hörspiel|hörbuch|narrated|gelesen)\b[^)\]]*[)\]]/gi;
export const libraryTitle = (t) => String(t || '').replace(EDITION_SUFFIX, '').replace(EDITION_BRACKET, '').replace(/\s+/g, ' ').trim() || cleanTitle(t);
// ABS stores several authors as one string ("A, B"), Audible returns one entry per author – so only
// the first name is compared, otherwise a book written by two people never matches.
export const firstAuthor = (s) => String(s || '').split(/\s*(?:,|&|\bund\b)\s*/i).map((x) => x.trim()).filter(Boolean)[0] || '';
export const safeName = (s) => String(s || 'Unknown').replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Unknown';
export const stripHtml = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/\n{3,}/g, '\n\n').trim();
// Named and numeric references in one pass: PHP indexers write "Ender&#039;s Game" and "Mis&#233;rables",
// and decoding &amp; first would turn "&amp;lt;" into "<" instead of "&lt;"
const XML_NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const fromCode = (m, n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m);
export const decodeXml = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) =>
    (hex ? fromCode(m, parseInt(hex, 16)) : dec ? fromCode(m, Number(dec)) : XML_NAMED[name.toLowerCase()]))
  .trim();
export const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
/**
 * Spokarr's own address, as links and the SSO callback are built from it. The pages use "#/" routes, so
 * the address bar shows "https://host/#/…" – pasted like that, the "#" part went into every link and into
 * the SSO redirect_uri, which identity providers refuse (#268). Only scheme, host and path are kept.
 */
export const appUrl = (u) => {
  const s = String(u || '').trim();
  try {
    const x = new URL(s);
    if (x.protocol === 'http:' || x.protocol === 'https:') return trimUrl(x.origin + x.pathname);
  } catch { /* not a full address: kept as it was typed */ }
  return trimUrl(s);
};
/**
 * Cut a name to at most `max` bytes in UTF-8, at a character boundary. File systems limit a name to
 * 255 bytes, not characters: 100 Japanese characters are already 300 bytes (#49).
 */
export function fitBytes(s, max) {
  let out = '';
  let size = 0;
  for (const ch of String(s)) {
    size += Buffer.byteLength(ch);
    if (size > max) return out.trimEnd();
    out += ch;
  }
  return out;
}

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
// Expired entries are only replaced when the same key comes up again, and most keys never do (every
// search text is a key of its own). So every 100th write also drops whatever has expired (#129).
let cacheWrites = 0;
const sweepCache = () => {
  const now = Date.now();
  for (const [k, v] of cacheMap) if (v.until <= now) cacheMap.delete(k);
};
export const cacheSize = () => cacheMap.size;
export async function cached(key, ttlMs, fn) {
  const hit = cacheMap.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  if (hit) cacheMap.delete(key);
  const running = pending.get(key);
  if (running) return running;
  const p = (async () => {
    try {
      const value = await fn();
      if (++cacheWrites % 100 === 0) sweepCache();
      cacheMap.set(key, { value, until: Date.now() + ttlMs });
      return value;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, p);
  return p;
}
/** Whether `key` holds an entry that has not expired. */
export const isCached = (key) => (cacheMap.get(key)?.until || 0) > Date.now();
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

/** A release or book name (normalized) that names a radio play or a full-cast edition. */
export const isDrama = (t) => /\bh(?:oe|o)?rspiel\b|\bhoorspel\b|full cast|voller besetzung|mit verteilten rollen|dramati[sz](?:ed|ation)|graphic ?audio|audio drama|radio (?:drama|play|adapt\w*)|\bbbc radio\b/.test(t);

/**
 * A radio play or full-cast production, not a reading: Audible's content type says so ("Performance",
 * "Radio/TV Program"; readings are "Product"), or the title does. Only such a book is matched as a
 * numbered part by its series alone: a novel whose title is its series name ("Dune", "Red Rising") is
 * a reading and keeps the plain matching. Books stored before the content type was kept have none.
 */
export const isRadioPlay = (b) => b?.drama === true || /^(?:performance|radio\/tv program)$/i.test(String(b?.contentType || ''))
  || isDrama(norm(`${b?.title || ''} ${b?.subtitle || ''}`));

// An episode runs about an hour; the longest numbered part seen in some 8,000 Audible titles (DE, US)
// is a 180-minute special ("Die drei ??? und der Puppenmacher"). Full-cast productions of novels whose
// title is their series name run 5 to 11 hours ("The Sandman", "Impact Winter", GraphicAudio).
export const MAX_EPISODE_MINUTES = 180;

/**
 * A radio-play episode: a radio play (above) no longer than MAX_EPISODE_MINUTES. Only such a book is
 * matched by its series part alone, shown and filed as "<series> – Folge n" and owned through a library
 * item of the same part. A longer one (a full-cast novel, a collection) is matched as on any other book.
 * A book without a runtime (added by hand, stored before) counts by its kind alone.
 */
export const isEpisode = (b) => isRadioPlay(b) && !(Number(b?.minutes) > MAX_EPISODE_MINUTES);

/**
 * The title to show for a numbered radio-play part whose Audible title does not tell the parts apart
 * ("Kiesel und seine Wal-Freunde 1", "… - Folge 12", "Marvels Kiesel und seine Wal-Freunde (Hörspiel
 * zur Marvel TV-Serie)" for part 19): "Kiesel und seine Wal-Freunde – Folge 19". Every other book keeps
 * its title. Only for display; searching and matching use the Audible title.
 */
export function displayTitle(b) {
  const title = String(b?.title || '');
  if (!isEpisode(b)) return title;
  const s = (b?.series || []).find((x) => /^\s*\d+\s*$/.test(String(x.seq || '')));
  if (!s) return title;
  const core = title
    .replace(/\s*[-–.:(]*\s*\(?\s*(?:das\s+)?(?:original-)?h(?:ö|oe)rspiel\b.*$/i, '')
    .replace(/\s*[-–]?\s*(?:folge|band|teil)?\s*\d+\s*$/i, '')
    .replace(/^marvel'?s\s+/i, '')
    .replace(/[\s.,;–-]+$/, '').trim();
  if (!core || core.includes(':') || /^(?:folge|band|teil)\b/i.test(core)) return title;
  const coreWords = norm(core).split(' ').filter((w) => w.length > 1);
  const seriesWords = norm(s.title).split(' ').filter((w) => w.length > 1);
  // the title is the series name and nothing else, or Audible numbers the part in the subtitle
  // ("Funkel Fuchs, Band 1") while the title is the same for every part
  const onlySeries = seriesWords.length > 0 && seriesWords.every((w) => coreWords.includes(w)) && coreWords.every((w) => seriesWords.includes(w));
  const numbered = /\b(?:band|folge|teil)\s*\d+\s*$/i.test(String(b.subtitle || '')) && coreWords.filter((w) => seriesWords.includes(w)).length >= 2;
  return onlySeries || numbered ? `${core} – Folge ${Number(s.seq)}` : title;
}

/**
 * A numbered radio-play part whose Audible title does not tell the parts apart (see displayTitle):
 * its series name as shown and its part number, else null. Such parts go to the library as
 * "<series>/Folge NN - <episode>" with the series as author, so a series is one folder and one author
 * in Audiobookshelf, not split by whichever writer Audible lists for a part.
 */
export function radioPlayPart(b) {
  const shown = displayTitle(b);
  const m = /^(.*) – Folge (\d+)$/.exec(shown);
  return shown !== String(b?.title || '') && m ? { series: m[1], part: Number(m[2]) } : null;
}

/** The episode's own name from the release's file names ("02 - Kapitel 01_ Das Kiesel-Team.mp3"). */
export function episodeName(files) {
  for (const f of files || []) {
    const m = /kapitel\s*0*1\s*[_:\-–]\s*(.+?)\s*(?:\(folge \d+\))?\.(?:mp3|m4a|m4b|flac|ogg|opus|aac)$/i.exec(f);
    if (m && m[1].trim()) return m[1].trim();
  }
  return '';
}
