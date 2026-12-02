# Changelog

All notable changes to Spokarr. The format follows [Keep a Changelog](https://keepachangelog.com/),
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed
- Chaptarr: a 10-character ASIN that is a valid ISBN-10 is looked up as `isbn:<asin>` first; the title
  search stays as the fallback (#19).

## [0.14.1] – 2026-12-01

### Fixed
- A data file that is not valid JSON (hand-edited with a typo, empty after a power cut) was treated as
  missing, and the next save wrote the empty default over it: settings, requests or accounts were gone.
  Spokarr now keeps a copy (`*.corrupt-…`) and stops with a clear message instead. A byte order mark is
  accepted, `sessions.json` is simply started anew, and files are flushed to disk before they replace the
  old ones (#34, #35 by @mattmattox).
- Requests can no longer get stuck: a request whose search or hand-off to the download client failed is
  marked failed and can be requested again, and a restart during an import picks the import up again
  instead of leaving it in "processing" forever (#25, #26, #27, #29 by @mattmattox).
- A request is searched only once at a time, so a background retry overlapping with an approve or a
  second request no longer downloads the book twice (#82, #83 by @mattmattox).
- Torrent imports no longer write `metadata.json` through the hardlink into the seeding torrent's own
  file (#96, #97 by @mattmattox).
- Active users were signed out 30 days after signing in: the session was extended, the browser cookie
  was not. It is renewed now (#75, #76 by @mattmattox).
- A stored password, API key, token or webhook can be removed again (*Remove* next to the field) (#88,
  #89 by @mattmattox).
- A usenet download that unpacks to a single file is moved into the book folder instead of being renamed
  to it (`ENOTDIR`) (#24, #77 by @jcam2803).
- `npm test` runs the new test suite.

## [0.14.0] – 2026-11-29

### Added
- **Set and forget** (#15):
  - **Searching again**: approved requests without a good release are searched again every 12 hours
    (*Settings → General*, 0 = off), a few at a time. Pre-orders are not searched before their release
    date. The requests list shows when the next search is due.
  - **Follow authors and series** from their page. Spokarr checks twice a day; new books show up in a row
    at the top of Discover, or are requested automatically (through the person's normal approval). New
    notification event *New book*.
  - **Reading lists** on the new page *My lists*: Hardcover “Want to Read” (API token, synced every
    6 hours) and a Goodreads library export (CSV, “to-read” shelf – Goodreads ended its shelf RSS feeds).
    Entries are matched to Audible by title and author, shown on Discover and, if wanted, requested five
    at a time.
- **Log** (*Settings → Log*): everything Spokarr does, with warnings and errors marked – including the
  error messages people see in the interface and searches that found nothing. Filter for problems,
  search, live view and download as a text file. Kept in `data/logs/spokarr.log` (2 MB, one older file),
  so it survives a restart. API keys, passwords, tokens and Discord webhooks are masked, also in the
  console output.


### Added
- **SSO auto-launch** (Settings → Audiobookshelf → Single sign-on): signed-out visitors go straight to
  the provider. `?autoLaunch=0` shows the login page with the password form, as in Audiobookshelf. No
  redirect after signing out or after a failed attempt (#10).
- The ASIN on the book page links to the book on the configured Audible store (#14).
- **Turkish** as content language and in release scoring (`Turkish`, `Türkçe`, `TR`).

### Fixed
- Releases with a single folder inside ("_", "[M4B] Author - Title") were imported one level too deep,
  so Audiobookshelf missed `metadata.json` and the cover. That folder's content now moves up (#16).
- Books Audiobookshelf had not scanned within two minutes are looked for again every 10 minutes for a
  day, so the ABS match, chapters and the "Requested by" tag still happen (#16).
- Language detection: capital short codes (`FR`, `DE`, `ES`, `IT`, `EN`, `JP`, `TR`) and `VFF`/`VFQ`
  count as language tags; English names like "A Novel (Unabridged) By …" are recognised as English for
  books in other languages. Words of the book's own title no longer count ("It") (#16).
- Translators and preface writers from Audible ("… — Translator") are no longer listed as authors (#16).
- Title words with accents match release names without them ("Kürk" ↔ "Kurk").
- Chaptarr: a title that only adds a subtitle or an alternate title is accepted ("Start with Why: How
  Great Leaders …", "The Hobbit, or There and Back Again") (#17, #18 by @johnkattenhorn).
- An SSO error on the login page no longer shows empty brackets.

## [0.13.0] – 2026-11-27

### Added
- **Chaptarr as backend** (Settings → Download clients → Chaptarr): approved requests are handed to
  Chaptarr instead of being searched and downloaded by Spokarr – like Seerr with Sonarr/Radarr. The book
  is looked up by title and author (series suffixes ignored, box sets, workbooks and summaries skipped),
  added as a monitored audiobook (only that book) and searched. Spokarr shows Chaptarr's queue progress
  and, once the file is there, scans Audiobookshelf, matches the ASIN and tags the requester. "Search
  again" asks Chaptarr to search once more. Root folder and profiles are picked from lists after the
  connection test. Requested on Reddit – thanks!

### Changed
- The requests list no longer shows a size of 0 for releases without one.

## [0.12.0] – 2026-11-27

### Added
- **Deluge** as torrent client (Deluge 2.x and 1.3, through the web interface): address and web
  password, optional label (Label plugin) and download folder, path mapping, connection test with
  version and a note when the Label plugin is off. If the web interface is not connected to a daemon,
  Spokarr connects it to the first one. Used for torrents when qBittorrent and Transmission are off.
  Suggested on Reddit – thanks!

## [0.11.0] – 2026-11-27

### Added
- **Single sign-on (OIDC)** with Authentik, Authelia, Keycloak, Pocket ID and other OpenID Connect
  providers (Settings → Audiobookshelf → Single sign-on). The person is matched to their Audiobookshelf
  account by username (`preferred_username`, configurable), otherwise by verified email. Authorization
  code flow with PKCE, ID tokens checked against the provider's keys. The password form can be hidden
  behind a link. Requested by heschdy and peanutbother (#10) – thanks!
- **Hide genres on Discover** (Settings → General → Hide genres): books of these genres no longer show
  up in Popular, New releases and your own rows; search and genre rows are not affected. Suggested by
  hymner (#13) – thanks!
- The **book page shows the genre** (Audible's category path); every step opens the genre search.

## [0.10.1] – 2026-11-26

### Fixed
- **Wrong book for short titles:** a request for "The Knot" downloaded "Untying the Knot" by another
  author, because every word of a short title was in the release name. Titles of one or two words
  (articles not counted) now need the author in the release name as well; otherwise the release is
  still listed, but not picked automatically. Reported by hymner (#11) – thanks!
- Author and narrator lists only show books the person is really credited on (Audible's filter also
  returned "Dale Carnegie" for "Jim Dale"). By TheLord83 (#12).

### Added
- Setting *Release selection → Author must be in the release name* to apply the author check to every
  title. Off by default, because many releases (especially German usenet ones) leave the author out.
- Releases show "Author in name" / "Author not named" among the reasons.

## [0.10.0] – 2026-11-25

### Added
- **Author, narrator and series are links** on the book page (header and details table). Each opens a
  list of its own: all books of the author, all books read by the narrator, or all parts of a series
  in order. A book in two series links both. By TheLord83 (#9) – thanks!
- **Sort orders** for these lists (popular, newest, oldest, best rated, longest, title A–Z, and part
  number for a series), for the keyword search (relevance plus the same orders), for the requests list
  (newest, oldest, title, status) and for the releases of a book (match, largest, newest, most seeders,
  source).

## [0.9.0] – 2026-11-25

### Added
- **Manual requests** for books that are not, or no longer, in the Audible catalog (older readings such
  as Nigel Planer's Discworld, radio plays, CD editions): title, author, narrator, language, year,
  abridged. Spokarr searches the indexers with title (and title + narrator), scores the releases as usual
  and – if wanted – only picks releases that name the narrator. The book is imported with its own
  metadata and not matched against Audible, so the current edition does not overwrite the narrator.
  "Request manually" on the search results and the requests page. Suggested on Reddit – thanks!
- Manual requests are made in two steps: search first, then **pick a release** from the list (best
  matches on top, with score and reasons). Nothing is downloaded before that. Without auto-approve the
  pick waits for approval, and the admin sees which release was chosen.
- Type "radio play" for manual requests: radio plays are preferred instead of penalised.

### Fixed
- An author reading their own book counted as narrator match for every release (the author's name is in
  all of them); now only with an explicit "read by" / "gelesen von".
- Open dialogs stayed on screen after navigating with the back button.

## [0.8.0] – 2026-11-25

### Added
- **Invite links** (Users → Invite): the person opens the link, picks a username and password, and
  Spokarr creates the account in Audiobookshelf and in Spokarr with the default permissions, then signs
  them in. Valid for 1, 7 or 30 days, once, 5×, 10× or unlimited; list with use count, copy and delete.
- **Update notice**: admins see "Update available" at the bottom left, linking to the release notes; the
  version number links to its release. Checks the GitHub API twice a day, can be switched off
  (Settings → General, or `UPDATE_CHECK=false`).
- **Reverse proxy support**: `TRUST_PROXY` (default `auto`: trust `X-Forwarded-*` from private addresses).
  Behind HTTPS the session cookie is marked `Secure`; sign-in limits count per visitor. README section with
  Nginx Proxy Manager and Caddy examples.
- About page: author, AI disclosure, releases, icon credits.

### Changed
- Language switch EN | DE instead of a dropdown, also on the sign-in page.
- Settings are more compact: service logos, switched-off services collapse to one line, fields side by
  side where it fits.

### Fixed
- Hidden checkboxes of disabled switches showed up at the right edge of the window (user dialog).
- `X-Forwarded-For` was trusted from anyone, so the sign-in limit could be bypassed by sending the header.

## [0.7.0] – 2026-11-25

### Added
- **Transmission** as a torrent client (RPC; tested with Transmission 4.1.4). Progress, ETA, paused and
  queued states, local errors, label and download folder, path mapping, removal on retry; torrents keep
  seeding and are hardlinked into the library. Spokarr resolves indexer links itself, so redirects to
  magnet links (common with Prowlarr) work. If qBittorrent and Transmission are both enabled,
  qBittorrent is used.

## [0.6.0] – 2026-11-25

### Added
- **Genres**: genre rows on Discover (setting *Genres* or `DISCOVER_GENRES`, picked from all Audible
  categories of the store), genre search with sorting (popular, current bestsellers, newest, best
  rated, oldest, longest) and a setting for the number of books per row. The category tree is only
  loaded when genres are used and cached for 24 h. Thanks @TheLord83 (#6, #3)
- **Row pages**: a Discover row heading opens the row as a page of its own with up to 150 titles.
  Thanks @TheLord83 (#8)

### Fixed
- Cache entries that are still being computed are shared, so two simultaneous requests no longer do
  the same work twice.

## [0.5.2] – 2026-11-25

### Fixed
- A different book with the same title was shown as already in the library (e.g. *Erlösung* by
  Dalzelle vs. Hamilton). The title fallback now also requires the author and only applies to library
  items without ASIN; the author is taken from the folder name if ABS has none. Thanks @TheLord83 (#5, #2)
- Audible answered `503` for minutes after a burst of catalog requests. At most three requests run at
  once now, with retries and backoff on `429`/`502`/`503`. Thanks @TheLord83 (#7)

## [0.5.1] – 2026-11-24

### Fixed
- Import failed with `EXDEV` when downloads and library are on different mounts (e.g. two NFS exports).
  Spokarr now copies and removes the source; a source that cannot be removed (e.g. `.fuse_hidden` files
  on Unraid/NFS) only logs a warning. Thanks @TheLord83 (#4)

## [0.5.0] – 2026-11-24

### Added
- **NZBGet** as a usenet download client (JSON-RPC; tested with NZBGet 26.3). Progress, ETA, paused and
  post-processing states, failed downloads (incl. damaged/password-protected), removal on retry, path
  mapping. If SABnzbd and NZBGet are both enabled, SABnzbd is used.

## [0.4.2] – 2026-11-24

### Added
- `PUID`/`PGID` like linuxserver.io images (default 1000/1000). The container starts as root only to
  hand the data folder to that user, then drops root.
- Unraid template (`unraid/spokarr.xml`).

### Fixed
- A data folder created by Docker (owned by root) could not be written, so settings were not saved.

## [0.4.1] – 2026-11-24

### Added
- Better chapters for releases split into many files (e.g. one file per CD track): consecutive files
  with the same title tag become one chapter. Without usable tags, Audible chapters are used – but only
  if the runtime matches within 1 %, so chapter marks never drift.

## [0.4.0] – 2026-11-24

### Added
- Notifications via Discord webhook and ntfy: new request, approved, available, declined, problem,
  stalled – selectable per channel, English or German, with cover, narrator, requester and link.
- Stalled download detection (no progress for a configurable number of hours). “Search again”
  replaces a stalled download only when another release was found and removes the old one from the
  download client.
- Settings: notifications tab, Spokarr address for links, stall time.

### Fixed
- SABnzbd behind a URL base (e.g. `http://server/sabnzbd`) was not reachable.

## [0.3.0] – 2026-11-24

### Added
- Prowlarr as indexer source (one search across all Prowlarr indexers, usenet and torrent).
- qBittorrent as download client (4.1+, tested with 5.3). Torrents keep seeding; files are hardlinked
  (or copied) into the library.
- Path mapping per download client.
- Release list shows type and seeders.

### Changed
- Releases without a matching download client and torrents without seeders are never picked
  automatically.
- Dramatizations, radio dramas and radio adaptations are recognised.

## [0.2.1] – 2026-11-24

### Added
- Multi-arch Docker images (amd64, arm64) on `ghcr.io/blugdeg/spokarr`.
- Automatic checks for pull requests.

## [0.2.0] – 2026-11-24

### Added
- Sign-in with Audiobookshelf accounts; first administrator becomes owner, Spokarr creates its own
  Audiobookshelf API key.
- Users with roles and permissions, import from Audiobookshelf.
- Request approval workflow; imported books are tagged “Requested by <name>”.
- Settings pages with connection tests.

## [0.1.0] – 2026-11-24

### Added
- First public version: Audible catalog, Newznab search with release scoring, SABnzbd, import into
  Audiobookshelf, English and German interface.

[0.5.1]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.5.1
[0.5.0]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.5.0
[0.4.2]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.4.2
[0.4.1]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.4.1
[0.4.0]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.4.0
[0.3.0]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.3.0
[0.2.1]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.2.1
[0.2.0]: https://github.com/BlugDeg/Spokarr/releases/tag/v0.2.0
[0.1.0]: https://github.com/BlugDeg/Spokarr/commits/main
