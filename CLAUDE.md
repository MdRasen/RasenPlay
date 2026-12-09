# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

RasenPlay is a Windows desktop app (Tauri 2, WebView2) for browsing movies and TV via TMDB, tracking with Trakt, and playing video from configurable servers in an iframe.

## Commands

Rust and app commands run from `src-tauri/`. The app has no frontend build step and no JS linter.

```bash
cargo run                 # build and launch the app
cargo test                # all Rust tests
cargo test only_app_pages # one Rust test, by name filter
```

From the repo root:

```bash
node --test tests/ui.test.js                                # all UI tests
node --test --test-name-pattern=episodeAfter tests/ui.test.js # one UI test
```

The account server in `server/` is its own npm project:

```bash
cd server && npm ci
npm test          # Vitest inside workerd with a migrated local D1
npm run typecheck
```

- A debug build with `RASENPLAY_DATA_DIR` set keeps its data in that folder, logs each real request to `requests.log` there, and refuses Trakt writes, so a real account can be tested safely. Add `WEBVIEW2_USER_DATA_FOLDER` for an empty profile, and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` to drive the window.
- `.env.local` in the repo root is required to compile. `build.rs` bakes `TMDB`, `TRAKT` and non-empty `TRAKT_REDIRECT_URI` values into the binary, so never print their values. `TMDB` (either a v3 API key or v4 Bearer JWT) and `TRAKT` are XOR-masked with a per-build pad and read through `keys.rs`, so they don't appear as plain strings in the exe.
- `scripts/fetch-ubol.ps1` downloads the pinned uBlock Origin Lite into the git-ignored `src-tauri/extensions/`. Without it the app still runs, with no extension adblocking.
- The installer needs the Tauri CLI: `cargo install tauri-cli --version "^2" --locked`, then `cargo tauri build --bundles nsis`. Crates.io's newest tauri-cli is a 3.x alpha, so keep the `^2`.
- `cargo fmt` uses `src-tauri/rustfmt.toml` (140 columns). CI runs `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings`.
- The website is in `site/`, a static-assets Cloudflare Worker configured in `site/wrangler.jsonc` and served on the custom domain `rasenplay.app`: `npm ci`, `npx wrangler dev`, then `npx wrangler deploy` (run locally; CI only dry-runs it). Its screenshots in `site/public/shots/` are generated from `ui/` with `scripts/site-shots/shoot.js` or captured from a running build with `scripts/site-shots/capture.mjs`, so retake them after a visible UI change. It uses the app's own colour tokens and Roboto, self-hosted in `site/public/fonts/`.

## Running changes

- `ui/` is embedded in the binary at compile time and there is no dev server, so UI edits only appear after a rebuild.
- `cargo build` fails with `Access is denied` on `rasenplay.exe` while the app is open. Close it first, or the old build keeps running.
- `ui/app.js` needs `window.__TAURI__`, so opening `ui/index.html` in a plain browser fails unless that object is mocked.
- `ui/` is tested against `ui/lib.js` in `tests/ui.test.js` (`safeDecode`, `normTmdb`, rating helpers, filter builders, and server template checks).
- A process started from inside the Claude desktop app can see its own sandboxed copy of app data under `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Local\app.rasenplay.desktop`. It can differ from the real `%LOCALAPPDATA%\app.rasenplay.desktop`, so check which one you are reading.

## Architecture

**The webview does no networking of its own.** The CSP limits `connect-src` to Tauri IPC, so TMDB and Trakt calls go through Rust commands (`tmdb` and `trakt`, both generic path proxies). `img-src` allows only `image.tmdb.org`, `data:` and `blob:`, which is why the Trakt avatar is fetched by the `avatar` command and shown as a `blob:` URL. `script-src 'self'` rules out inline scripts and `on*` attributes.

**Frontend (`ui/`)** is classic scripts sharing globals, with no modules or framework. They load in this order from `index.html`:
- `lib.js`: pure helpers, `FILTERS` and `DEFAULT_SOURCES`. It is the only file the tests import, so testable logic goes there.
- `core.js`: Tauri calls, preferences, mode and filter state, the Trakt library lookups, `refreshUser`, `syncInBackground`, `runHistorySync`.
- `ratings.js`: rating slots on cards and the request queue behind them, `rankDom` and `rankGrid` for the local rating sort and filters, the top bar's sort menu, the title page's ratings strip, and Settings → Ratings with the MDBList key and quota.
- `controls.js`: `drawer`, `modal`, `menu`, `segmented`, the filter drawer and the Ctrl+K palette. Drawers and dialogs are native `<dialog>`.
- `cards.js`: every card, `renderRows`, `renderGrid`, skeletons and the card actions.
- `pages-browse.js` (Home, Discover, Categories, Vibes, Search), `pages-title.js` (title and person), `pages-me.js` (the signed-in pages and Settings).
- `avatars.js`: the built-in profile pictures, `avatarMarkup` and the gallery. Its ids must match `AVATARS` in `server/src/validate.ts`; a UI test checks this.
- `auth.js`: the login gate (`startAuth`), server setup, forced password change, profile and password editors, and the admin Users page.
- `app.js`: the player, the top bar, the hash router and start-up. `route()` dispatches to the `pages` object, so `#/play/tv/1396/5/14` calls `pages.play('tv', '1396', '5', '14')`.

How pages work:
- Pages render with `innerHTML` into `app`, so interpolated data must pass through `esc()`. `routeToken` lets async work drop results after the page has changed, so check it after a page's first `await`.
- `pages.x.bar` tells the top bar what to show: `{ title, meta, back, mode, filters, trakt, rank, sorts }`, or a function of the route arguments returning that. `mode` is `'bar'` for the switch, `'search'` for Search's five-way one, or left out. Any page listing both movies and shows gets the switch. `filters` names the page's set of filters: `'global'` (saved), `'local'` (this URL, until the app closes), any other name (shared by the pages using it, until the app closes), or left out for none. `trakt: false` leaves out Trakt's filters, for endpoints that don't take them, and `rank: false` the rating sort and filters. Every page that lists titles has `filters`, so it can be ranked. `sorts` is Trakt's sort orders for the page, which the sort menu and the drawer offer.
- Mode is `getMode()`, `setMode()` and `forMode(media, show, movie)`. Filters are `{ param: value }` exactly as the API takes them, through `activeFilters()` and `withFilters(path)`. `FILTERS` entries marked `local` (`rank`, `rate_<source>`, `rate_unrated`) are RasenPlay's own: `filterQuery` never sends them, and `currentRank()` reads them as a `rankSpec`. The top bar's button opens one Sort and filter drawer for both kinds and the page's Trakt sort (`chosenSort`, `sortChoice`). People and Lists only exist on Search, in `getSearchMode()`, and never touch the saved mode.
- Ranking works on rendered cards, so any page needs nothing of its own: every title card carries `rateAttrs(it)` on its `.media-card`. With a rating sort or filter set, `renderRows` ranks each row's cards before showing them (`rowLimit` fetches 30 so a row of 10 is the best 10), and `renderGrid` gathers up to 300 titles or 8 pages, ranks their cards and shows them all, with day headings dropped. `rankBanner` says what is applied, and the sort menu beside the filter button (`sortMenuItems`) changes it in one click. A new kind of title card needs `rateAttrs` and, to show a rating, `ratingSlot()`.
- `route()` shows a `skeleton(kind)` placeholder, then runs the page. `SKELETONS` in `cards.js` picks the shape.
- `route({ soft: true })` refreshes the current page in place, for example after a write or a background sync. It renders into a hidden copy of `#app`, then swaps it in and moves keyboard focus to the same control. A page must await what it loads for the swap to be complete, so use `app`, not `document`, to find what you just rendered.
- `renderRows(defs, into)` builds rows that load near the viewport, and `id` keys their saved collapse state. `renderGrid(into, { load, card, pageSize })` loads more on scroll, and `card` may return `''` to leave an item out.
- Back and Forward restore scroll through the Navigation API's entry key, in `savedScroll`. Other navigation starts at the top. `renderGrid` loads far enough for the saved position to exist.
- The side rail is `nav.rail` in `index.html`, and `navFor` in `lib.js` picks its highlighted items. Its width is the `--rail` token, and `localStorage` key `rail` remembers it. Search's `#q` sits outside `#app` so it keeps focus while results swap.
- `.row` is a container, and `@container` steps in `style.css` set how many whole cards fit.
- Icons are SVG symbols in `index.html`, used through `icon(name)`. A test fails if a symbol is missing.
- The design follows Trakt's desktop app, measured in `specs/002-trakt-design-parity/trakt-design-reference.md`. trakt-web is GPLv3 and RasenPlay is MIT, so build from that description and never copy its code, styles or assets. There is no Trakt logo, and the accent is RasenPlay's electric sapphire. The design decisions overrule the reference: every list page has the media switch except Vibes, which lists only movies and has a "Hide watched" checkbox instead (checked against the Trakt library mirror), and title pages have no Where to Watch and none of the person's own stars. Title pages include the hero with its ratings strip, Nanocrowd's vibe cloud (`vibeCloud`, laid out by `cloudLayout` in `lib.js`), Seasons (falling back to show backdrop when episode `still_path` is missing, and filtering out unreleased/pre-air episodes via `isEpisodeReleased` + `withEpisodeAirTimes`), Movie Collections, Cast, and one "More like this" row (`mergeSimilar` alternates Nanocrowd's similar titles and Trakt's Related, each title once). Continue Watching and Watchlist highlight shows airing today (`loadAiringToday` / `airingTodayMap`) and offer an "Airing today" filter toggle. Home rows can be toggled/reordered (`home-rows-auth` / `home-rows-guest`), with Recently played leading the default order, and `tmdb_forget` lets users refresh cached TMDB metadata per title/person. Trakt comments, sentiment, public lists, liked lists, and the videos row were omitted on purpose; `Lists` holds `My Lists` and `Shared`, `Watchlist` sits in the bottom rail menu (while `Library` remains reachable via `Ctrl+K`, `#/library`, and `More`), shared/public lists expose `listShareUrl` (`Copy link` + `Open on Trakt`), and About lives in the Details drawer.
- The rail's Home, Discover and Lists are `.rail-group`s. On a wide rail `openRailGroup` shows one group's sub-pages at a time, starting with the current page's. On a narrow rail they and the bottom menu open as flyouts, through the `flyout` class.

**Local database (`src-tauri/src/db.rs`, `users/<user-id>/rasenplay.sqlite3` in the app data folder)**
- Cards get pictures from the `art` command, a small entry per title lasting a month. `loadArt` in `cards.js` asks a few at a time, for cards still near the screen. Don't call `tmdb` per card.
- `Db::through` caches `tmdb` and `trakt` GET responses, and falls back to an expired copy when a fetch fails, except on 401. Callers asking for the same key at once share one fetch (single-flight), so Rust-side callers need no deduping of their own. `ui/app.js` keeps no response cache of its own and only shares in-flight requests.
- User-specific Trakt responses are cleared by any Trakt write, a change in `/sync/last_activities`, and sign-out. `cache_policy` in `trakt.rs` sets the lifetimes.
- The `history` table holds Recently played, one row per movie or show, and survives sign-out. The script in `INJECT_PLAYER` posts `{ __rasenplayProgress: { t, d } }` to the top frame, where `validProgress` in `lib.js` checks it. It stays at 0 for players that hide their `<video>`.
- `trakt_history`, `trakt_ratings` and `sync_state` are a copy of the Trakt account, because `/users/{id}/stats` is VIP only. The `stats` command works everything out from them with no network. Signing out or signing in deletes them, and every write to them goes through `while_signed_in` so a fetch in flight can't restore them after sign-out.
- `history_sync` in `trakt.rs` does one step per call, and `runHistorySync` in `core.js` repeats it once a second until `complete`. It backfills page by page with a saved page number, then picks up new plays with `start_at` when `activities.all` moves. Removals have no marker, so it compares Trakt's total with the local count, allowing for `history_gap`, and starts over if they differ.

**Accounts (`src-tauri/src/auth.rs`, `server/`)**
- An admin runs the Cloudflare Worker in `server/` and creates every account; the app has no registration. `docs/ACCOUNTS.md` records the design. Official builds start at the deployed Worker in `DEFAULT_SERVER_URL` (`auth.rs`). Only an admin can change the address, in Settings → RasenPlay account; it is stored in `account.json`.
- Video servers are shared, not per person. An admin edits them in Settings → Video servers; `auth_save_servers` sends them to `PUT /v1/servers` (a JSON document in the Worker's `meta` table), and `auth_state`/`auth_validate` hand every account the cached list. Everyone else sees the list read-only and picks a default. Presets live in `account.json` so playback still works offline, and changing the account server clears them.
- `auth.rs` is the only thing that talks to the account server, and it is the security boundary: `auth_state`, `auth_login` and the other `auth_*` commands are open, and every other data command checks `trakt::State::check_signed_in` / `require_user` first.
- On a valid session, `auth_state` attaches the account before rendering: `db::Db::switch_to` swaps in `users/<user-id>/rasenplay.sqlite3`, `trakt::State` loads `users/<user-id>/library.json`, and Trakt/MDBList credentials use `:<user-id>` names. Nothing reads the pre-accounts global files.
- The session token is an opaque server token in Windows Credential Manager as `auth-token`; `account.json` holds the server URL, a cached user snapshot and the shared server presets. A session survives 7 days after the last server check, and validation refreshes it once per launch. `auth_logout` (app sign-out) keeps Trakt data; `sign_out` is now "Disconnect Trakt".
- Preferences in `localStorage` are scoped by `scopedKey` from `lib.js` to `u:<user-id>:<key>`, except the layout keys `rail` and `filters-tab`.
- The Worker seeds its first admin from `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` while `users` is empty, forces a password change, and never returns a password hash. Sessions store only SHA-256 token hashes; passwords use PBKDF2-SHA256 at 100,000 iterations, the Workers Web Crypto maximum.

**Startup:** `startAuth` in `auth.js` asks `auth_state` for a server URL and cached session, shows the setup, login or forced-password screen, and otherwise calls `enterApp`; that runs `refreshUser` from the local copies with no network wait, routes, then `syncInBackground` asks Trakt whether anything changed and runs `runHistorySync`. `auth_validate` refreshes the account in the background.

**Trakt (`src-tauri/src/trakt.rs`)**
- Sign-in is the device-code flow, with no client secret.
- Tokens live in Windows Credential Manager. Refresh tokens are single-use.
- `State::request` serializes writes to Trakt's limit of 1 per second and retries once on 429.
- `sync` keeps a library mirror in `library.json`. It compares `/sync/last_activities` and refetches only the sections whose timestamps moved. The frontend's `write()` re-syncs after every write, and the lookups in `app.js` read that mirror.
- Items are identified by TMDB id.
- Up next comes from `/sync/progress/watched`, because `/sync/watched/shows` no longer includes episodes.

**Watch tracking is manual by decision.** Opening the player or pressing Next sends nothing to Trakt, and only Mark watched records a watch. Do not add check-ins or scrobbling: a Trakt check-in marks the item watched when its runtime ends, whether or not it was watched.

**Nanocrowd (`src-tauri/src/nanocrowd.rs`)**
- An undocumented API at `bananastreampie.com`, the one Nanocrowd's own web app uses. `docs/NANOCROWD.md` records what was checked live. It can change or disappear without notice.
- The guest token is fetched once, saved in the cache table under `nanocrowd token`, and kept until a request gets 401 or 403. Then `refused` drops it and one new token is fetched under the lock.
- There is no search by name or mood. Title lookup compares normalized titles (punctuation, case and a leading article ignored, and the part before a subtitle on either side) with years up to 3 apart, in a catalog indexed in memory once per run, and the IMDb id confirms it. The catalog ends at 2024, so newer films have no vibes. Only the 25 genres in `VIBES_GENRES` can list films (`/api/tiers/<genre>`).
- Movies and shows, though Vibes lists movies only. Its titles carry IMDb ids (matched with TMDB `/find`) or only a title and year (`tmdbMatch`). `crowdRating` is out of 5.
- `rating_index` keeps every genre list's ratings, IMDb id to rating, as `nanocrowd ratings` for a week, so cards don't need the catalog lookup. Titles it misses fall back to that lookup, two candidates and three at a time.

**Ratings (`src-tauri/src/ratings.rs`, `ui/ratings.js`)**
- The `ratings` command takes up to 200 `{ kind, id, imdb, title, year }` and returns Nanocrowd's and, with `mdblist: true` and a saved key, MDBList's for each. MDBList entries are cached 8 hours per title under `mdblist <kind> <id>`, fetched 100 per request (`POST /tmdb/{movie,show}/`), and an expired copy is used when MDBList fails or asked RasenPlay to wait.
- The MDBList key is the person's own, from Settings, kept in Windows Credential Manager as `mdblist-key` and sent only as the `apikey` query, which `log_request` never logs. reqwest names the URL in its errors, so errors from a request carrying a key (TMDB's `api_key` too) go through `without_url()`. A 401 or 403 pauses MDBList for an hour. `mdblist_status` reports the quota from response headers and `GET /user`.
- `RATING_SOURCES` in `lib.js` lists every source with its scale; `ratingsOf` puts each on 0-100 and adds the RasenPlay score, the average of the others. A rating sort weighs each score by its votes toward an average (`rankScore`, each source's `trust`), as IMDb's Top 250 does, unless `rank` ends in `.raw`. Trakt's terms allow a combined score only labeled as the app's own and naming its sources, so its tooltip names them. Ratings with fewer votes than the source's `minVotes` are left out.
- MDBList's quota is spent only where its numbers show or decide the order: rich summary cards, title pages, a card source or rating sort or filter that needs it. `rateOne` joins the requests made within 30 ms into calls of 100 and keeps answers for 10 minutes, the one place the page keeps responses itself, so ranking and then painting the same cards asks once. `observeRatings` rates cards added together (a grid page, a row) as one group when any of them nears the screen, so pass it the whole batch (`observeArt` takes a list). In `requests.log` each MDBList batch shows how many ids it carried.

**Cards:** every card opens its title page. Where the next step is watching (Continue Watching, Recently played, Start Watching, Progress), `playButton` in `cards.js` adds a separate play link over the picture.

**Player**
- The player renders in a persistent `#player-host` outside `#app` so the **in-app Mini-Player** (`dockMiniPlayer` / `expandMiniPlayer` / `body.mini-player`) keeps the video iframe alive in the bottom-right corner while browsing other pages inside RasenPlay. The iframe is cross-origin, so `app.js` can't read or change it. The toolbar sits above the iframe, and menus overlay it only while open.
- `INJECT_PLAYER` in `main.rs` runs in every frame through `initialization_script_for_all_frames` and does nothing in the top frame or on YouTube. It removes ad nodes, retries autoplay and applies the preferred quality. It also wraps a global `window.Hls` so hls.js buffers 3 minutes ahead; players that bundle hls.js privately keep their own buffer.
- Trailers and videos play in `playVideo` in `controls.js`, an embedded YouTube player in a dialog. YouTube's terms require the `Referer` it gets from `strict-origin-when-cross-origin`, and forbid covering or changing the player.
- `app.js` sends the quality as a `{ __rasenplayQuality }` `postMessage`, which the script relays to nested frames.
- With Auto on, `rememberServer` keeps the server that won a title's race, by name, in `server-for`, and that title's next plays start there with no race. Picking Auto in the menu races again.
- At 90% progress `nowPlaying.onNearlyDone` offers a "Finished? Add to history" prompt. It sends nothing until pressed, so watch tracking stays manual, and it needs a player that exposes its `<video>`.
- The bar has Back (the previous page, with its scroll), Home, Details, Episodes (released only), Server, Mark watched, Watchlist, Next (skipping unreleased episodes), Mini-player, and Close (when docked); fullscreen sits in the iframe, sidebar, Settings, and `F11`. Adding to a list happens on the title page, not in the player.
- Auto server (`server-auto` in `localStorage`, on until a server is picked by hand) loads up to `RACE_MAX_SERVERS` (6) servers in hidden `.player-probe` frames. They get `{ __rasenplayProbe }`, which keeps them muted and silent about progress, and every frame posts `{ __rasenplayVideo: { h } }` with its tallest video. Once all report or after `RACE_TIMEOUT_MS` (12 seconds) `betterServer` in `lib.js` decides whether to switch.
- Changing episode or server inside the player replaces history instead of adding to it, and Back uses `navigation.back()`, which skips the entries the iframe adds.

**Window lockdown (`main.rs`)**
- `on_navigation` keeps the top frame on app pages, and `on_new_window` denies every pop-up.
- External `target="_blank"` links are intercepted in `core.js` and opened in the system browser via the `open_external` command only if their host is in `EXTERNAL_HOSTS`. A new `target="_blank"` destination must be added there.
- `capabilities/default.json` grants IPC to local pages only. Any new Tauri JS API needs its permission added.

**Server list and preferences:** the video server presets come from the account server (see Accounts) and are cached in `account.json`; `server` (the person's default), `server-auto` and `quality` are the only server preferences in `localStorage`. Settings shows the list to everyone and the editor only to admins. `DEFAULT_SOURCES` in `lib.js` stays empty: RasenPlay ships with no bundled servers, and the README, `TERMS.md` and the website all state this. `renderServers` in `pages-me.js` is the Settings card: `buildServer` in `lib.js` joins the server link and structures into the `{ name, movie, tv, note, accent }` shape, and `MOVIE_STRUCTURES` and `TV_STRUCTURES` are host-free suggestions only.

## Docs

- `docs/PLAN.md` is the running record of API facts, decisions and sources. Before changing a Trakt, TMDB, Tauri or WebView2 integration, re-check the official docs, since Trakt changed a lot in 2026 and older sources are often wrong. Record what you find there with links. For Trakt, the source is the guides and contracts in github.com/trakt/trakt-api.
- `docs/ACCOUNTS.md` describes the account system, and `server/README.md` how to deploy its Worker.
- `docs/server-presets.md` and `docs/server-benchmarks.md` contain reference third-party server URL templates and startup benchmark timings.
- Parts of the plan describe the original design, not the code. `tmdb.rs`, `links.rs` and a `src/` frontend don't exist, and `ratings.rs` uses Nanocrowd and MDBList, not OMDb and Wikidata. Trust the code. The plan also records that TMDB and Trakt terms forbid use in apps that promote piracy, and that Trakt can revoke the client ID.
- Known limits are marked in code with `shortcut:` comments.

## CI and releases

- **Version updates:** Whenever code, UI, or build changes are made, always ask the user whether to bump the version before creating a release, and keep `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `"softwareVersion"` in `site/public/index.html` in sync.
- `.github/workflows/`: `ci.yml` (format, UI tests, Clippy, Rust tests), `android.yml` (`RasenPlay-Android.apk` via `scripts/build-android.sh` + `src-tauri/android-overlay/MainActivity.kt`), `audit.yml` (`cargo audit`), `release.yml` (`v*` tags) and `site.yml` (website dry-run deploy check). `.github/actions/setup` holds the shared Rust, cache, uBlock and key setup.
- Desktop uBOL extension resources live in `src-tauri/tauri.windows.conf.json` so Android APKs exclude desktop WebView2 files, and `src-tauri/src/secrets.rs` uses Windows Credential Manager on Windows and private `0o600` storage on mobile/Unix.
- CI compiles with placeholder keys. Only `release.yml` uses the real `TMDB`, `TRAKT` and `TRAKT_REDIRECT_URI` secrets.
- A release tag must match `version` in `src-tauri/tauri.conf.json` (keep `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `site/public/index.html` in sync). The release workflow publishes `RasenPlay-Setup-x64.exe`, `RasenPlay-Portable-x64.zip`, and `RasenPlay-Android.apk` (plus `.sha256` checksums). `check_update` queries GitHub Releases for newer versions, and `install_update` downloads `RasenPlay-Setup-x64.exe`, verifies it against `RasenPlay-Setup-x64.exe.sha256`, spawns the installer, and exits cleanly. See `docs/RELEASING.md` for the full release runbook.
