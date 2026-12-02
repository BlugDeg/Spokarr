// Picks the download client for a release and wraps their status
import { nzbgetEnabled, nzbgetRemove, nzbgetStatus, sendToNzbget } from './nzbget.mjs';
import { qbitEnabled, qbitRemove, qbitStatus, sendToQbit } from './qbit.mjs';
import { sabEnabled, sabRemove, sabStatus, sendToSab } from './sab.mjs';
import { state } from './store.mjs';
import { sendToTransmission, transmissionEnabled, transmissionRemove, transmissionStatus } from './transmission.mjs';
import { UserError } from './util.mjs';
import { delugeEnabled, delugeRemove, delugeStatus, sendToDeluge } from './deluge.mjs';
import { chaptarrStatus } from './chaptarr.mjs';

export const CLIENT_NAMES = { sab: 'SABnzbd', nzbget: 'NZBGet', qbit: 'qBittorrent', transmission: 'Transmission', deluge: 'Deluge', chaptarr: 'Chaptarr' };

/** usenet → SABnzbd (or NZBGet), torrent → qBittorrent (or Transmission, or Deluge) */
export function clientFor(protocol) {
  if (protocol === 'torrent') return qbitEnabled() ? 'qbit' : transmissionEnabled() ? 'transmission' : delugeEnabled() ? 'deluge' : null;
  if (sabEnabled()) return 'sab';
  return nzbgetEnabled() ? 'nzbget' : null;
}

export async function startClientDownload(req, rel) {
  const client = clientFor(rel.protocol);
  if (!client) throw new UserError('no_client', { protocol: rel.protocol || 'usenet' });
  const ref = client === 'qbit' ? await sendToQbit(req.id, rel)
    : client === 'transmission' ? await sendToTransmission(req.id, rel)
    : client === 'deluge' ? await sendToDeluge(req.id, rel)
    : client === 'nzbget' ? await sendToNzbget(req.book, rel)
    : await sendToSab(req.book, rel);
  return { client, ref };
}

export async function clientStatus(download) {
  const st = download.client === 'qbit' ? await qbitStatus(download.ref)
    : download.client === 'transmission' ? await transmissionStatus(download.ref)
    : download.client === 'deluge' ? await delugeStatus(download.ref)
    : download.client === 'chaptarr' ? await chaptarrStatus(download.ref)
    : download.client === 'nzbget' ? await nzbgetStatus(download.ref)
    : await sabStatus(download.ref);
  if (st.path) st.path = mapPath(download.client, st.path);
  return st;
}

// A download client on Windows reports D:\Torrents\Book or \\nas\share\Book (Deluge and Transmission
// even mix in a "/" before the name). Such paths are compared with "/" and, like Windows, without case.
const WINDOWS = /^([a-z]:[\\/]|\\\\)/i;
const slashes = (p) => (WINDOWS.test(p) ? p.replace(/\\/g, '/') : p);

/** Remote path mapping: the client may see the disk under another path than Spokarr does (#57). */
export function mapPath(client, p) {
  const conf = state.settings[client] || {};
  const rawFrom = String(conf.pathFrom || '').trim();
  const from = slashes(rawFrom).replace(/\/+$/, ''); // "/" becomes "": everything maps
  const to = String(conf.pathTo || '').trim().replace(/\/+$/, '');
  if (!rawFrom || !to || !p) return p;
  const path = slashes(p);
  const fold = WINDOWS.test(rawFrom) ? (x) => x.toLowerCase() : (x) => x;
  const under = fold(path) === fold(from) || fold(path).startsWith(fold(from) + '/');
  return under ? to + path.slice(from.length) : p;
}

export async function removeClientDownload(download) {
  // Chaptarr keeps its book: "search again" asks it to search, nothing is removed
  if (!download || download.client === 'chaptarr') return;
  if (download.client === 'qbit') await qbitRemove(download.ref);
  else if (download.client === 'transmission') await transmissionRemove(download.ref);
  else if (download.client === 'deluge') await delugeRemove(download.ref);
  else if (download.client === 'nzbget') await nzbgetRemove(download.ref);
  else await sabRemove(download.ref);
}
