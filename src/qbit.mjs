// qBittorrent download client (torrents), Web API v2
import { state } from './store.mjs';
import { randomId, trimUrl, UserError } from './util.mjs';

export const qbitEnabled = (conf = state.settings.qbit) => !!conf && conf.enabled === true && !!conf.url;

// Session cookie ("name=value") per server; qBittorrent expires it after inactivity, then we sign in again
const sids = new Map();

async function signIn(conf) {
  const url = trimUrl(conf.url);
  let r;
  try {
    r = await fetch(`${url}/api/v2/auth/login`, {
      method: 'POST',
      // qBittorrent checks Referer/Origin against its own address (CSRF protection)
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: url, Origin: url },
      body: new URLSearchParams({ username: conf.username || '', password: conf.password || '' }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new UserError('qbit_unreachable', { url });
  }
  if (r.status === 403) throw new UserError('qbit_banned');
  const text = await r.text();
  if (!r.ok || /fails/i.test(text)) throw new UserError('qbit_bad_login');
  // Cookie name is "SID" up to qBittorrent 4.x and "QBT_SID_<port>" from 5.0 – keep it as sent
  const m = (r.headers.get('set-cookie') || '').match(/((?:QBT_)?SID[^=]*)=([^;]+)/);
  sids.set(url, m ? `${m[1]}=${m[2]}` : ''); // empty when "bypass authentication" is on
}

export async function qbit(path, { method = 'GET', form, query, conf = state.settings.qbit, retry = true } = {}) {
  if (!conf?.url) throw new UserError('qbit_not_configured');
  const url = trimUrl(conf.url);
  if (!sids.has(url)) await signIn(conf);
  const u = new URL(`${url}/api/v2/${path}`);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  let r;
  try {
    r = await fetch(u, {
      method, body: form,
      headers: { ...(sids.get(url) ? { Cookie: sids.get(url) } : {}), Referer: url, Origin: url },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new UserError('qbit_unreachable', { url });
  }
  if (r.status === 403 && retry) { sids.delete(url); return qbit(path, { method, form, query, conf, retry: false }); }
  if (!r.ok) throw new UserError('qbit_error', { status: r.status });
  const type = r.headers.get('content-type') || '';
  return type.includes('json') ? r.json() : r.text();
}

/** Connection test: version and whether the category exists. */
export async function testQbit(conf) {
  sids.delete(trimUrl(conf.url));
  const version = await qbit('app/version', { conf });
  const cats = await qbit('torrents/categories', { conf }).catch(() => ({}));
  return { version: String(version).trim(), categoryExists: !!cats?.[conf.category] };
}

/**
 * Adds a torrent (URL or magnet). The tag identifies it later, because the API returns no hash. It is
 * unique per download, not per request: an earlier torrent of the same request (still seeding after a
 * hand-picked new release, or left in "error" before a retry) must not be taken for the new one (#30).
 * Downloads started by older versions keep their "spokarr-<request id>" tag.
 */
export async function sendToQbit(reqId, rel) {
  const conf = state.settings.qbit;
  const tag = `spokarr-${reqId}-${randomId(3)}`;
  const form = new FormData();
  form.set('urls', rel.link);
  // started even when qBittorrent is set to add torrents stopped: a stopped download never finishes, and a
  // paused one is never reported as stalled (qBittorrent 4.x reads "paused", 5.x "stopped")
  form.set('paused', 'false');
  form.set('stopped', 'false');
  // and not stopped again once its files are checked or its metadata is in ("Torrent stop condition" in
  // qBittorrent's options): it would wait as "Paused" for good, and a paused download never counts as
  // stalled (#241). Versions without that option do not read the field.
  form.set('stopCondition', 'None');
  if (conf.category) form.set('category', conf.category);
  form.set('tags', tag);
  // Give the torrent its own folder even when qBittorrent's default is "Don't create subfolder": then the
  // content path of a multi-file torrent is the shared save folder, and every other download in it was
  // imported into the book (#86). "Subfolder" always creates one – "Original" keeps the torrent's own
  // layout, and a torrent without a root folder would still land in the save folder. root_folder is the
  // same switch for qBittorrent before 4.3.2.
  form.set('contentLayout', 'Subfolder');
  form.set('root_folder', 'true');
  const out = await qbit('torrents/add', { method: 'POST', form });
  if (/fail/i.test(String(out))) throw new UserError('qbit_rejected');
  return tag;
}

const SEEDING = new Set(['uploading', 'stalledUP', 'pausedUP', 'stoppedUP', 'queuedUP', 'checkingUP', 'forcedUP']);
const fmtEta = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

export async function qbitStatus(tag) {
  const list = await qbit('torrents/info', { query: { tag } });
  const t = (Array.isArray(list) ? list : []).find((x) => String(x.tags || '').split(',').map((s) => s.trim()).includes(tag));
  if (!t) return { state: 'missing' };
  if (t.state === 'error' || t.state === 'missingFiles') return { state: 'failed', message: t.state };
  const p = Number(t.progress) || 0;
  if (p >= 1 && SEEDING.has(t.state)) {
    // a torrent added without its own folder (before the fix above, or by hand): the content path is
    // the save folder itself, which holds other downloads too, so it is not imported as the book
    const strip = (x) => String(x || '').replace(/[\\/]+$/, '');
    if (t.content_path && strip(t.content_path) === strip(t.save_path)) return { state: 'failed', message: 'no own folder – set the content layout to "Create subfolder" in qBittorrent and retry' };
    return { state: 'done', path: t.content_path || t.save_path, keep: true };
  }
  return {
    state: 'downloading',
    progress: Math.round(p * 1000) / 10,
    eta: t.eta > 0 && t.eta < 8640000 ? fmtEta(t.eta) : '',
    paused: /paused|stopped/i.test(t.state),
    queued: /queued/i.test(t.state),
  };
}

/** Removes the torrent and its files – used when retrying a stalled download. */
export async function qbitRemove(tag) {
  const list = await qbit('torrents/info', { query: { tag } }).catch(() => []);
  const hashes = (Array.isArray(list) ? list : []).filter((x) => String(x.tags || '').split(',').map((s) => s.trim()).includes(tag)).map((x) => x.hash);
  if (!hashes.length) return;
  const form = new URLSearchParams({ hashes: hashes.join('|'), deleteFiles: 'true' });
  await qbit('torrents/delete', { method: 'POST', form }).catch(() => {});
}
