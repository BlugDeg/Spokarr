// Newznab indexers and release scoring
import { contentLanguage } from './audible.mjs';
import { chaptarrEnabled, chaptarrReleases } from './chaptarr.mjs';
import { clientFor } from './downloads.mjs';
import { volumeOf } from './util.mjs';
import { state } from './store.mjs';
import { cleanTitle, decodeXml, fetchJson, GERMAN_TRANSLIT, isDrama, isRadioPlay, LATIN_FOLD, log, norm, radioPlayPart, seriesCore, trimUrl, UserError, WORD_SEP } from './util.mjs';

function parseNewznab(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const tag = (t) => decodeXml((it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1]);
    const attrs = {};
    for (const a of it.matchAll(/<(?:newznab:)?attr\s+name="([^"]+)"\s+value="([^"]*)"/g)) {
      attrs[a[1]] = attrs[a[1]] ? attrs[a[1]] + ',' + a[2] : a[2];
    }
    const enc = it.match(/<enclosure[^>]*url="([^"]+)"[^>]*length="(\d+)"/);
    items.push({
      title: tag('title'),
      guid: tag('guid') || tag('link'),
      link: decodeXml(enc?.[1] || tag('link')),
      size: Number(attrs.size || enc?.[2] || 0),
      cats: String(attrs.category || '').split(',').map(Number).filter(Boolean),
      pubDate: tag('pubDate'),
    });
  }
  return items;
}
function apiUrl(ix, params) {
  const u = new URL(trimUrl(ix.url));
  if (!u.pathname.endsWith('/api')) u.pathname = u.pathname.replace(/\/?$/, '/api');
  for (const [k, v] of Object.entries({ ...params, apikey: ix.apiKey })) u.searchParams.set(k, v);
  return u;
}
async function query(ix, params) {
  let r;
  try { r = await fetch(apiUrl(ix, params), { signal: AbortSignal.timeout(30000) }); } catch (e) { throw new UserError('indexer_unreachable', { name: ix.name }); }
  if (!r.ok) throw new UserError('indexer_error', { name: ix.name, status: r.status });
  const xml = await r.text();
  const err = xml.match(/<error[^>]*code="(\d+)"[^>]*description="([^"]+)"/);
  if (err) throw new UserError(err[1] === '100' ? 'indexer_bad_key' : 'indexer_error', { name: ix.name, status: err[2] });
  return xml;
}

/** Connection test: capabilities request, returns the indexer's audio categories. */
export async function testIndexer(ix) {
  if (!ix.url || !ix.apiKey) throw new UserError('indexer_incomplete');
  const xml = await query(ix, { t: 'caps' });
  const cats = [...xml.matchAll(/<(?:sub)?cat(?:egory)?\s+id="(\d+)"\s+name="([^"]+)"/g)]
    .map((m) => ({ id: Number(m[1]), name: decodeXml(m[2]) }))
    .filter((c) => c.id >= 3000 && c.id < 4000);
  // the test needs a search too – caps alone does not check the API key on every indexer
  await query(ix, { t: 'search', q: 'test', cat: ix.categories || '3030', limit: '1' });
  return { categories: cats };
}

async function search(ix, q) {
  const xml = await query(ix, { t: 'search', q, cat: ix.categories || '3030', limit: '100' });
  return parseNewznab(xml).map((r) => ({ ...r, indexer: ix.name, indexerId: ix.id, protocol: 'usenet' }));
}

// ---------- Prowlarr ----------
export const prowlarrEnabled = (conf = state.settings.prowlarr) => !!conf && conf.enabled === true && !!(conf.url && conf.apiKey);
const prowlarrHeaders = (conf) => ({ 'X-Api-Key': conf.apiKey, Accept: 'application/json' });

/** Connection test: version and the indexers configured in Prowlarr. */
export async function testProwlarr(conf) {
  if (!conf.url || !conf.apiKey) throw new UserError('prowlarr_incomplete');
  const base = trimUrl(conf.url);
  const status = await fetchJson(`${base}/api/v1/system/status`, { headers: prowlarrHeaders(conf) }, 10000)
    .catch((e) => { throw new UserError(e.status === 401 ? 'prowlarr_bad_key' : 'prowlarr_unreachable', { url: base }); });
  const ix = await fetchJson(`${base}/api/v1/indexer`, { headers: prowlarrHeaders(conf) }, 10000).catch(() => []);
  return {
    version: status.version,
    indexers: (ix || []).filter((i) => i.enable).map((i) => ({ name: i.name, protocol: i.protocol })),
  };
}

const PROWLARR_SEARCH_MS = 150e3;
/** One search across all indexers in Prowlarr (usenet and torrent). */
async function searchProwlarr(q) {
  const conf = state.settings.prowlarr;
  const u = new URL(`${trimUrl(conf.url)}/api/v1/search`);
  u.searchParams.set('query', q);
  u.searchParams.set('type', 'search');
  u.searchParams.set('limit', '100');
  for (const c of String(conf.categories || '3030').split(',').map((x) => x.trim()).filter(Boolean)) u.searchParams.append('categories', c);
  // Prowlarr answers only once every indexer has answered, timed out or used up its retries: one slow
  // indexer took the whole answer past the 45 s Spokarr waited, and the results of all the others were
  // lost with it as "not reachable" (#247). Wait longer than Prowlarr's own per-indexer limits, and say
  // what it was.
  const list = await fetchJson(u, { headers: prowlarrHeaders(conf) }, PROWLARR_SEARCH_MS)
    .catch((e) => {
      if (e?.name === 'TimeoutError') throw new UserError('prowlarr_timeout', { url: conf.url, s: PROWLARR_SEARCH_MS / 1000 });
      throw new UserError(e.status === 401 ? 'prowlarr_bad_key' : 'prowlarr_unreachable', { url: conf.url });
    });
  return (Array.isArray(list) ? list : []).map((r) => ({
    title: r.title || '',
    guid: prowlarrGuid(r),
    link: r.downloadUrl || r.magnetUrl || '',
    size: Number(r.size) || 0,
    cats: (r.categories || []).map((c) => c.id),
    pubDate: r.publishDate || '',
    indexer: r.indexer ? `${r.indexer} (Prowlarr)` : 'Prowlarr',
    indexerId: `prowlarr:${r.indexerId}`,
    protocol: r.protocol === 'torrent' ? 'torrent' : 'usenet',
    // an indexer that does not report seeds sends null: unknown is not "no seeders" (#118)
    seeders: r.protocol === 'torrent' && r.seeders != null && r.seeders !== '' ? Number(r.seeders) || 0 : null,
  })).filter((r) => r.link);
}

/**
 * The key a release is found again by (a hand-picked release is looked up in a new search). An item
 * without <guid> gets a new random UUID from Prowlarr on every search, and its download links change too
 * (the encrypted link= part), so such a pick could never be found again (#249). Then the indexer, the
 * infohash (when the indexer sends one), the title and the size stand in.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function prowlarrGuid(r) {
  if (r.guid && !UUID.test(r.guid)) return r.guid;
  return `prowlarr:${r.indexerId}:${r.infoHash || ''}:${r.title || ''}:${Number(r.size) || 0}`;
}

// Words that mark the language of a release name, including the ISO 639-2 codes trackers put in tags
// ("[FRE / MP3]" on MyAnonamouse, #21). They are matched in lower case, so none may be an ordinary word.
const LANG_TOKENS = {
  german: ['german', 'deutsch', 'ger', 'deu'],
  english: ['english', 'eng'],
  french: ['french', 'francais', 'truefrench', 'vf', 'vff', 'vfq', 'vf2', 'fre', 'fra'],
  italian: ['italian', 'italiano', 'ita'],
  spanish: ['spanish', 'espanol', 'spa', 'esp', 'castellano'],
  japanese: ['japanese', 'jap', 'jpn'],
  turkish: ['turkish', 'turkce', 'tur'],
  dutch: ['dutch', 'nederlands', 'dut', 'nld'],
  // Languages Audible sells books in: without them a Polish or Russian release counted as a safe match
  // for an English book. No "por" (Spanish "by") and no "pt" in lower case.
  polish: ['polish', 'polski', 'pol'],
  russian: ['russian', 'russkiy', 'rus'],
  portuguese: ['portuguese', 'portugues', 'brazilian'],
  swedish: ['swedish', 'svenska', 'swe'],
};
// Short codes count only in capitals ("22.11.63.Stephen.King.FR"): in lower case they are common words
// ("de", "es", "it")
const LANG_CODES = { german: ['DE'], english: ['EN'], french: ['FR'], italian: ['IT'], spanish: ['ES'], japanese: ['JP'], turkish: ['TR'], dutch: ['NL'], polish: ['PL'], russian: ['RU'], portuguese: ['PT'], swedish: ['SV'] };
// Typical words of an English release name ("11/22/63: A Novel (Unabridged) By Stephen King")
const ENGLISH_WORDS = /\b(the|and|of|by|novel|unabridged|abridged|narrated)\b/;
// Parts of a name that are not the surname ("Felix von Manteuffel", "Dick van Dyke")
const NAME_PARTICLES = new Set(['von', 'vom', 'van', 'der', 'den', 'del', 'della', 'des', 'zum', 'zur', 'ter', 'ten']);
// Words that do not make a title distinctive (articles, "and", "of" …)
const STOPWORDS = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'in', 'on', 'der', 'die', 'das', 'und', 'ein', 'eine', 'von', 'im', 'le', 'la', 'les', 'el', 'il']);

const plain = (s) => LATIN_FOLD(String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')).toLowerCase().replace(WORD_SEP, ' ').trim();

// "Handmaid's" and "Handmaids" are the same word: release names mostly drop the apostrophe
const noApos = (t) => String(t || '').replace(/(\w)['’`ʼ](\w)/g, '$1$2');

/**
 * The title without what follows its colon ("Handbuch für den genügsamen Zauberer: Überleben im
 * mittelalterlichen England"). Release names often leave that part out. Only when what is left is
 * distinctive on its own: "Folge 240: und die schwarze Rose" must not shrink to "Folge 240".
 */
export function mainTitle(title) {
  const t = cleanTitle(title);
  const i = t.indexOf(':');
  if (i < 0) return null;
  const main = t.slice(0, i).trim();
  const distinct = norm(main).split(' ').filter((w) => w.length > 1 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  return distinct.length >= 3 ? main : null;
}

/**
 * The title without a series prefix in front of it: German Audible titles often read "Gregor 3. Gregor
 * und der Spiegel der Wahrheit" or "Eragon 2: Der Auftrag des Ältesten", while release names write the
 * number their own way ("Band 03", "F03") or leave it out. Only when the words before the number are the
 * series' (or come back in the rest), and the rest is distinctive on its own.
 */
export function withoutSeriesPrefix(book) {
  const m = /^(.{1,60}?)[\s,]+(\d{1,3})\s*[.:]\s+(.+)$/.exec(cleanTitle(book?.title));
  if (!m) return null;
  const wordsOf = (t) => norm(noApos(t)).split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w));
  const prefix = wordsOf(m[1]);
  const rest = wordsOf(m[3]);
  const known = new Set([...rest, ...(book.series || []).flatMap((x) => wordsOf(x.title))]);
  if (!prefix.length || !prefix.every((w) => known.has(w))) return null;
  return rest.filter((w) => !STOPWORDS.has(w)).length >= 2 ? m[3].trim() : null;
}

// Share of the title's words that the release name contains
function titleHit(title, words) {
  const titleWords = norm(noApos(title)).split(' ').filter((w) => w.length > 1);
  // "Kürk" is "kuerk" after the German transliteration, but most release names write "Kurk"
  const plainWords = plain(noApos(title)).split(' ').filter((w) => w.length > 1);
  const alt = plainWords.length === titleWords.length ? plainWords : titleWords;
  return titleWords.filter((w, i) => words.has(w) || words.has(alt[i])).length / Math.max(1, titleWords.length);
}

/**
 * The part number of a book that is known only from its series: numbered radio plays are listed as
 * "Kiesel und seine Wal-Freunde 1" or with no number in the title at all, so the title words are the
 * same for every episode. Used only when the title is little more than the series name: a novel
 * ("Harry Potter und der Stein der Weisen") is told apart by its title words, and its releases often
 * carry other numbers ("Teil 1 von 2").
 */
export function seriesPart(book) {
  if (!isRadioPlay(book)) return null;
  const titleWords = new Set(norm(cleanTitle(book.title)).split(' '));
  for (const s of book.series || []) {
    const n = parseFloat(String(s.seq || '').replace(',', '.'));
    if (!Number.isInteger(n)) continue;
    const seriesWords = norm(s.title).split(' ').filter((w) => w.length > 1);
    if (!seriesWords.length || !seriesWords.every((w) => titleWords.has(w))) continue;
    const extra = [...titleWords].filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w) && !seriesWords.includes(w));
    if (extra.length <= 1) return n;
  }
  return null;
}

/** The name of the series a book is a numbered part of, or null. */
export function seriesOfPart(book) {
  const part = volumeOf(book.title) ?? volumeOf(book.subtitle) ?? seriesPart(book);
  if (part == null) return null;
  const s = (book.series || []).find((x) => parseFloat(String(x.seq || '').replace(',', '.')) === part);
  return s?.title || null;
}

// A number followed by one of these is a format detail, not a part ("44.1 kHz", "2 CDs")
const NUMBER_UNIT = /^(?:\d*k?hz|kbps|kbit|kbs|bit|cds?|mb|gb|min|std|ch)$/;

/**
 * The first plain number in a release name ("Kiesel.Hoerspiel.17.-.Marvels...",
 * "..._Wal_Freunde_13_Hoerspiel..."): release groups mostly write the part without "Folge". Years
 * have four digits and are left out, so are numbers of the book's own title (`skip`).
 */
export function bareVolume(title, skip = new Set()) {
  const w = norm(title).split(' ');
  for (let i = 0; i < w.length; i++) {
    if (!/^\d{1,3}$/.test(w[i]) || NUMBER_UNIT.test(w[i + 1] || '')) continue;
    const n = Number(w[i]);
    if (!skip.has(n)) return n;
  }
  return null;
}

// "01-19", "Folgen 1 bis 51": a collection of several parts
const PART_RANGE = /(?<![\d.])(\d{1,3})\s*(?:-|–|bis|to)\s*(\d{1,3})(?![\d.])/i;

export function scoreRelease(book, rel) {
  const n = norm(noApos(rel.title));
  const words = new Set(n.split(' '));
  let hit = titleHit(cleanTitle(book.title), words);
  // A release named without the part after the colon: it only counts together with the author (below)
  // (or without the series prefix in front: "Der Auftrag des Ältesten" for "Eragon 2. Der Auftrag …", #301)
  const main = hit < 0.75 ? [mainTitle(book.title), withoutSeriesPrefix(book)].find((t) => t && titleHit(t, words) >= 0.75) : null;
  const mainOnly = !!main;
  if (mainOnly) hit = titleHit(main, words);
  const minus = [];
  const plus = [];
  let s = Math.round(hit * 60);
  if (hit < 0.75) minus.push('title_mismatch');
  // The release names another volume of the series ("Book 1" for "Book 2", "Part 2 of 2" for "Part 1 of
  // 2"): the title words match all the same, because the number is the only difference
  const wantVol = volumeOf(book.title) ?? volumeOf(book.subtitle) ?? seriesPart(book);
  // Numbers of the book's own title other than its part ("Die 3 Matrosen") are not a part number
  const ownNumbers = new Set(norm(`${book.title} ${book.subtitle || ''}`).split(' ').filter((w) => /^\d{1,3}$/.test(w)).map(Number).filter((x) => x !== wantVol));
  const range = wantVol == null ? null : PART_RANGE.exec(String(rel.title || ''));
  const [from, to] = range ? [Number(range[1]), Number(range[2])] : [];
  let relVol = null;
  if (range && from < to && wantVol >= from && wantVol <= to) {
    // the requested part inside a collection of several: not this book on its own
    s -= 50; minus.push('wrong_volume');
  } else {
    // a bare number counts only for a radio play: in a novel's release it is a bitrate or a year ("Dune.2021.MP3.128")
    relVol = wantVol == null ? null : volumeOf(rel.title) ?? (isRadioPlay(book) ? bareVolume(rel.title, ownNumbers) : null);
    if (relVol != null && relVol !== wantVol) { s -= 50; minus.push('wrong_volume'); }
    // A radio-play part whose title is only the series name: a release naming no part at all cannot be
    // told apart from the other parts, or from a song single of the series ("Titel-Song")
    else if (relVol == null && radioPlayPart(book)) { s -= 30; minus.push('no_volume'); }
  }

  const authWords = book.authors.flatMap((x) => norm(x).split(' ')).filter((w) => w.length > 2);
  // A narrator counts by surname. Any word of the name was too little: "Felix von Manteuffel" matched
  // the "von" of "gelesen von Rufus Beck", and first names are shared by many readers (#22).
  const narrNames = book.narrators.map((x) => norm(x).split(' ').filter((w) => w.length > 2 && !NAME_PARTICLES.has(w)).pop()).filter(Boolean);
  // Surnames the narrator shares with the author ("Michael Ende" reading "Momo") are in almost every
  // release name, so they prove nothing. An author reading their own book only counts with an
  // explicit "read by" / "gelesen von" / "Autorenlesung".
  const ownNarr = narrNames.filter((w) => !authWords.includes(w));
  const readMarker = /\b(read by|narrated by|gelesen von|gesprochen von|autorenlesung|liest)\b/.test(n);
  const narratorHit = ownNarr.length ? ownNarr.some((w) => words.has(w)) : narrNames.length > 0 && readMarker && narrNames.some((w) => words.has(w));
  // In an edition read by a whole cast, one of its readers in a release name says little: the same
  // person often recorded a different, single-voice edition of the book
  const cast = book.narrators.length >= 4;
  if (narratorHit) { s += cast ? 10 : 25; plus.push('narrator'); }
  const authorHit = authWords.some((w) => words.has(w));
  if (authorHit) { s += 5; plus.push('author'); }
  // A short title ("The Knot", "Momo") is contained in many other names ("Untying the Knot"), so the
  // title alone proves nothing there: the author has to be named too. Optional for every title.
  const shortTitle = norm(noApos(cleanTitle(book.title))).split(' ').filter((w) => w.length > 1 && !STOPWORDS.has(w)).length <= 2;
  // Radio plays and kids' series name the series, not the writers Audible lists ("Kiesel und seine
  // Wal-Freunde - Folge 152 - …"): the series name stands in for the author. Only a name with words beyond
  // the title, else "Dune" of the series "Dune" would vouch for itself.
  const titleWords = new Set(norm(noApos(cleanTitle(book.title))).split(' '));
  const seriesHit = !authorHit && (book.series || []).some((x) => {
    const sw = norm(noApos(seriesCore(x.title))).split(' ').filter((w) => w.length > 1);
    return sw.length > 0 && sw.some((w) => !titleWords.has(w)) && sw.every((w) => words.has(w));
  });
  if (seriesHit) plus.push('series');
  const authorMissing = authWords.length > 0 && !authorHit && !seriesHit && (shortTitle || mainOnly || state.settings.general.requireAuthor === true);
  if (authorMissing) { s -= 20; minus.push('author_missing'); }

  // Language: bonus when the release names the book's language, penalty when it names another one
  const bookLang = book.language || contentLanguage();
  // words of the book's own title prove nothing ("It" by Stephen King, "The …" in an English title)
  const own = new Set(norm(book.title).split(' '));
  // nor do the names of the author and narrator: "JP Delaney" and "TR Ragan" are not Japanese or Turkish
  const names = new Set([...book.authors, ...book.narrators].flatMap((x) => {
    const parts = norm(x).split(' ');
    return [...parts, parts.filter((w) => w.length === 1).join('')]; // "J.P." is also written "JP"
  }).filter(Boolean));
  const rawWords = new Set(String(rel.title || '').split(/[^A-Za-z0-9]+/).filter((w) => !own.has(w.toLowerCase()) && !names.has(w.toLowerCase())));
  const named = Object.keys(LANG_TOKENS).filter((l) => LANG_TOKENS[l].some((t) => words.has(t) && !own.has(t)) || (LANG_CODES[l] || []).some((c) => rawWords.has(c)));
  const rest = n.split(' ').filter((w) => !own.has(w)).join(' ');
  const looksEnglish = named.includes('english') || (!named.length && ENGLISH_WORDS.test(rest));
  if (named.includes(bookLang)) { s += 10; plus.push('language'); }
  else if ((bookLang !== 'english' && looksEnglish) || named.some((l) => l !== bookLang)) { s -= 50; minus.push('wrong_language'); }

  const wantDrama = book.drama === true || isDrama(norm(book.title + ' ' + book.subtitle));
  if (isDrama(n) && !wantDrama) { s -= 30; minus.push('drama'); }
  // A radio play or full-cast edition (manual request, or named so in the title: "Hörbuch mit voller
  // Besetzung"): readings are shown, but releases of that kind are preferred (#22)
  // (a release named after the series and not the author is that series' own production, not a reading)
  if (wantDrama) { if (isDrama(n)) { s += 15; plus.push('drama'); } else if (!seriesHit) { s -= 20; minus.push('not_drama'); } }
  // One part of a dramatization sold in parts ("Red Rising (1 of 2) [Dramatized Adaptation]"): a release
  // that names neither a part nor a dramatization is the plain reading of the whole book (#294)
  const plainForPart = wantDrama && wantVol != null && relVol == null && !isDrama(n);
  const unabr = /\bungekuerzt\b|\bunabridged\b/.test(n);
  const abr = !unabr && /\bgekuerzt\b|\babridged\b/.test(n);
  // German names mostly write it with the -e ending: "Ungekürzte Lesung", "Gekürzte Lesung"
  const unabridged = unabr || /\bungekuerzte\b/.test(n);
  const abridged = !unabridged && (abr || /\bgekuerzte\b/.test(n));
  if (unabridged && !book.abridged) { s += 5; plus.push('unabridged'); }
  if (abridged && !book.abridged) { s -= 25; minus.push('abridged'); }

  if (book.minutes && rel.size) {
    const mbPerMin = rel.size / 1048576 / book.minutes;
    if (mbPerMin < 0.15) { s -= 30; minus.push('too_small'); }
    else if (mbPerMin > 4) { s -= 10; minus.push('too_large'); }
  }
  if (rel.protocol === 'torrent' && rel.seeders === 0) { s -= 40; minus.push('no_seeders'); }
  // Posted before this edition came out, so it is another one (a few days' grace for time zones and
  // early releases). Ranked down, not ruled out: Audible sometimes dates an old recording anew (#22).
  const posted = Date.parse(rel.pubDate || '');
  const out = /^\d{4}-\d{2}-\d{2}/.test(book.release || '') ? Date.parse(book.release.slice(0, 10)) : NaN;
  // a release posted before this edition came out is most likely another edition – but Audible's date is
  // the listing date of this product, and older recordings are re-listed often, so this only ranks it
  // lower and does not make a correct release unusable
  if (posted && out && posted < out - 3 * 864e5) { s -= 10; minus.push('older_than_edition'); }
  // Manual requests for one particular reading ("Nigel Planer"): without the narrator in the release
  // name it is most likely the current edition – shown, but never picked automatically
  const narratorMissing = book.requireNarrator && !plus.includes('narrator');
  if (narratorMissing) minus.push('narrator_missing');
  return { score: s, ok: hit >= 0.75 && s >= 50 && !minus.includes('wrong_language') && !minus.includes('wrong_volume') && !minus.includes('no_volume') && !minus.includes('no_seeders') && !plainForPart && !narratorMissing && !authorMissing, minus, plus };
}

/**
 * Searches all indexers. `term` is a search term a person typed under "View releases"; it is kept with
 * the request, so that "Retry" and "Search again" find the release picked from it as well.
 */
const ownIndexers = () => (state.settings.indexers || []).filter((i) => i.enabled && i.url && i.apiKey);
/** No indexer of Spokarr's own, but Chaptarr as the backend: Chaptarr's indexers are searched (#28) */
export const searchesChaptarr = () => !ownIndexers().length && !prowlarrEnabled() && chaptarrEnabled();

export async function findReleases(book, term = '') {
  const indexers = ownIndexers();
  const useProwlarr = prowlarrEnabled();
  if (searchesChaptarr()) {
    const found = (await chaptarrReleases(book)).map((r) => {
      const sc = scoreRelease(book, r);
      // listed, but Chaptarr's own profiles would not take it
      if (r.rejected) sc.minus.push('chaptarr_rejected');
      return { ...r, ...sc };
    }).sort((a, b) => b.ok - a.ok || b.score - a.score || (b.seeders ?? 0) - (a.seeders ?? 0));
    logSearch(book, found, [], 'Chaptarr');
    return found.slice(0, 40);
  }
  if (!indexers.length && !useProwlarr) throw new UserError('indexer_not_configured');
  const sources = [
    ...indexers.map((ix) => ({ name: ix.name, cats: ix.categories || '3030', run: (q) => search(ix, q) })),
    ...(useProwlarr ? [{ name: 'Prowlarr', cats: state.settings.prowlarr.categories || '3030', run: searchProwlarr }] : []),
  ];
  const seen = new Map();
  const errors = [];
  // what was asked where, and how much came back: "nothing found" is most often the categories
  const asked = [];
  const run = async (list) => {
    const queries = [...new Set(list.flatMap((q) => [q, GERMAN_TRANSLIT(q)]).map((q) => String(q || '').trim()))].filter(Boolean);
    await Promise.all(sources.map(async (src) => {
      for (const q of queries) {
        try {
          const got = await src.run(q);
          asked.push(`${src.name} "${q}" in ${catList(src.cats)}: ${got.length}`);
          for (const r of got) if (!seen.has(r.guid)) seen.set(r.guid, r);
        } catch (e) {
          errors.push(e);
          log('Search failed:', src.name, q, e.message);
          // Prowlarr waits up to 150 s per query: two more after a timeout kept an approve or "View releases"
          // waiting 7.5 minutes, long past a reverse proxy's 60 s. The other sources still run (#247)
          if (e?.code === 'prowlarr_timeout') break;
        }
      }
    }));
  };
  const scored = () => [...seen.values()].map((r) => {
    const sc = scoreRelease(book, r);
    // a release is only usable if a download client for its protocol is set up
    if (!clientFor(r.protocol)) { sc.minus.push('no_client'); sc.ok = false; }
    return { ...r, ...sc };
  });
  const base = cleanTitle(book.title);
  // A wanted narrator also goes into the search – indexers often name the reader of older editions
  const withNarrator = book.requireNarrator && book.narrators[0] ? [`${base} ${book.narrators[0]}`] : [];
  if (term) await run([term]);
  else {
    await run([base, ...withNarrator]);
    // Nothing usable with the subtitle: release names often leave it out, so search the title without
    // it as well, also with the author's surname in front
    const main = mainTitle(book.title);
    const surname = norm(book.authors[0] || '').split(' ').pop();
    // (not after a Prowlarr timeout: another 150 s wait helps nobody, #247)
    const again = () => !errors.some((e) => e?.code === 'prowlarr_timeout') && !scored().some((r) => r.ok);
    if (main && again()) {
      log('Searching without the subtitle:', main);
      await run([main, surname ? `${surname} ${main}` : '']);
    }
    // Nothing usable under "Gregor 3. Gregor und der Spiegel der Wahrheit": release names write the
    // series and its number their own way, so the title after that prefix is searched as well (#301)
    const plainTitle = withoutSeriesPrefix(book);
    if (plainTitle && again()) {
      log('Searching without the series prefix:', plainTitle);
      await run([plainTitle, surname ? `${surname} ${plainTitle}` : '']);
    }
    // A part of a numbered series (radio plays) with fewer than two usable releases: release groups
    // write the number their own way ("Hoerspiel 01", "_01_", "Folge 1"), and the title with its
    // number in it finds only some of them. The series name alone finds the rest; scoring keeps the
    // right part. Two, so that a broken download has a replacement.
    const names = [...new Set([seriesOfPart(book), radioPlayPart(book)?.series].filter(Boolean))].filter((x) => norm(x) !== norm(base));
    if (names.length && !errors.some((e) => e?.code === 'prowlarr_timeout') && scored().filter((r) => r.ok).length < 2) {
      log('Searching the series name:', names.join(' / '));
      await run(names);
    }
  }
  if (!seen.size && errors.length) throw errors[0];
  const found = scored()
    // usable releases first: the list is cut to 40, and releases that can't be downloaded (no client for
    // their protocol, wrong language …) must not push a usable one out of it
    .sort((a, b) => b.ok - a.ok || b.score - a.score || (b.seeders ?? 0) - (a.seeders ?? 0));
  logSearch(book, found, asked);
  return found.slice(0, 40);
}

const catList = (cats) => `categories ${String(cats).split(',').map((c) => c.trim()).filter(Boolean).join(', ')}`;

/**
 * One search in the log, so that a report of "nothing found" can be read from it: every query with its
 * categories and its count, and – where nothing is usable – the best results with what speaks against them.
 */
function logSearch(book, found, asked, source = '') {
  const usable = found.filter((r) => r.ok).length;
  // (titles and release names after the first word: only that one decides whether a line counts as a problem)
  log(source ? `Searched ${source}:` : 'Searched:', `"${book.title}" – ${found.length} results, ${usable} usable.`, asked.join(' · '));
  if (!found.length && !source) {
    log('Nothing came back. If the indexer\'s own site has the book, look at the categories: Spokarr asks only for the ones set under',
      'Settings → Indexers, and some indexers keep audiobooks elsewhere (3050 "Audio/Other", or a category of their own for a language).');
  }
  if (found.length && !usable) {
    for (const r of found.slice(0, 5)) log('  Not usable:', `${r.score} "${r.title}" (${r.indexer || '?'}${r.cats?.length ? `, cat ${r.cats.join('/')}` : ''}) – ${r.minus.join(', ') || 'score too low'}`);
  }
}
