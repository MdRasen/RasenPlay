# RasenPlay

[![CI](https://github.com/MdRasen/RasenPlay/actions/workflows/ci.yml/badge.svg)](https://github.com/MdRasen/RasenPlay/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/MdRasen/RasenPlay)](https://github.com/MdRasen/RasenPlay/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

RasenPlay is a lightweight Windows app for browsing movies and TV shows and keeping your [Trakt](https://trakt.tv) history up to date. It can also play video in a built-in player from the video servers your admin sets up.

**[Download for Windows](https://github.com/MdRasen/RasenPlay/releases/latest/download/RasenPlay-Setup-x64.exe)** · [Website](https://rasenplay.app) · [All releases](https://github.com/MdRasen/RasenPlay/releases)

> **RasenPlay doesn't host, store or serve any content.** It includes no video servers. It only shows information from TMDB, Trakt and Nanocrowd, and opens the video servers your admin sets up. See the [Terms of Use](TERMS.md).

<p align="center">
  <img src="site/public/shots/home-1440.webp" width="900" alt="RasenPlay's Home page with Recently played leading, then Continue Watching and Start Watching rows">
</p>

## Screenshots

These are rendered from the real app with sample library data.

| Title page | Player |
|---|---|
| <img src="site/public/shots/title-960.webp" alt="A show's title page with its play button and a word cloud of its vibes"> | <img src="site/public/shots/player-960.webp" alt="The player with the episode menu open"> |
| **Stats** | **Discover** |
| <img src="site/public/shots/profile-960.webp" alt="The Profile page with totals, top genres, ratings and activity"> | <img src="site/public/shots/discover-960.webp" alt="Discover with Trending, Releases and Anticipated rows"> |
| **Ctrl+K palette** | **Filters** |
| <img src="site/public/shots/palette-960.webp" alt="The Ctrl+K palette searching for 'the'"> | <img src="site/public/shots/filters-960.webp" alt="The filter drawer beside Discover"> |

The player shot plays from a mock video server, so nothing external is loaded.

## Features

- **Browse:** trending, releases, anticipated, popular and more charts, plus **Discover → Categories** (Hollywood, Bollywood, South Indian, Bangla Cinema, Anime, Korean, World Cinema, Top Rated, and genres), switching between Media, Shows and Movies, with filters for genre, decade, runtime, rating and more.
- **Find anything:** press **Ctrl+K** to jump to a page or title, or search movies, shows, people and lists.
- **See the details:** seasons and episodes, movie collections/franchises, cast and person pages (with TMDB fallback when signed out or Trakt is unavailable), and one More like this row that mixes Nanocrowd's similar titles with Trakt's Related.
- **Refresh anytime:** refresh metadata on any title or person page without clearing your whole cache.
- **Customize Home:** show, hide, or reorder sections on your Home page from Home or Settings. Recently played starts at the top.
- **See the ratings:** Nanocrowd's audience rating on every card with no setup. Add your own free [MDBList](https://mdblist.com/preferences/#api) key in Settings for IMDb, Rotten Tomatoes (critics and audience), Metacritic, Letterboxd, Trakt and TMDB too, plus the RasenPlay score, the average of them all. Settings shows how many MDBList requests are left today.
- **Sort and filter by rating:** order any page or row of titles, Home included, by any of those ratings, or keep only the ones within a range, such as IMDb 7.5 and up. The sort menu sits in the top bar on every page, the ranked titles are numbered, and a rating from few votes counts for less, as on IMDb's Top 250. It all happens on your PC, over the first 300 titles of a page.
- **Browse by vibe:** Nanocrowd's genres with the mood words viewers use for them, plus each movie's and show's vibe tags and titles that feel like it.
- **Track with Trakt:** continue watching, calendar, watchlist, history, library, progress, your lists, ratings, favorites, notes and recommendations, plus **Airing today** highlights and filters for shows with new episodes today. Only released episodes (checked against broadcast time) appear in Seasons and the player.
- **Private accounts:** your admin creates an account for you on your own RasenPlay account server. Sign-in is required, each account keeps its own Trakt connection, history, cache and preferences, your admin sets the shared video servers once, and an account can be deactivated without deleting anything on your PC.
- **See your stats:** totals, top genres, ratings, activity and a watching streak, worked out on your PC with no VIP needed. They work offline too.
- **Stay in control:** nothing is marked as watched until you ask, with no check-ins or scrobbling.
- **Recently played:** your own list and progress, kept on your PC and separate from Trakt. Progress shows when the player exposes its video.
- **Fast and offline-friendly:** TMDB, Trakt and Nanocrowd responses are cached in a local SQLite database, and MDBList's ratings for 8 hours.
- **Move around a show:** switch seasons and jump straight to any episode from the player.
- **Shared video servers:** your admin adds them once for everyone, with custom colour badges and notes, and you pick which one to start with. Switch between them while watching; Auto races up to 6 servers, picks the sharpest, and remembers it for each title.
- **Finish and record:** near the end of a movie or episode, RasenPlay offers to add it to your Trakt history. Nothing is sent unless you press it.
- **Find more info:** links to IMDb, Letterboxd, TMDB, Rotten Tomatoes, Metacritic and Trakt.
- **Watch distraction-free:** dock the **in-app Mini-Player** to keep watching while browsing inside RasenPlay, or use fullscreen (`F11`) while pop-ups from embedded pages stay blocked.

## Install

1. Download [`RasenPlay-Setup-x64.exe`](https://github.com/MdRasen/RasenPlay/releases/latest/download/RasenPlay-Setup-x64.exe) (or the portable `RasenPlay-Portable-x64.zip`). Each release also lists SHA-256 checksums.
2. Run the installer (or extract the portable zip). You can also check for, verify (SHA-256), and install updates directly from **Settings → Updates**.

RasenPlay needs 64-bit Windows 10 or 11. The installer adds Microsoft's WebView2 runtime if it's missing.

The installer isn't code-signed yet, so Windows SmartScreen may warn you. To continue, choose **More info**, then **Run anyway**.

## How to use

### Sign in

RasenPlay needs an account on an account server. There is no self-registration: an admin creates the
account and gives you its username and password. Official builds already point at their server; if you
run your own, choose **Change server** on the sign-in screen and enter its address.

1. If the sign-in screen shows another server, choose **Change server** and enter your address, such as `https://accounts.example.com`.
2. Sign in with the username and password your admin gave you.
3. If the account is new or its password was reset, choose a new password when asked.

Sessions stay valid for 30 days and keep working offline for up to 7 days after the last check with the server.
Self-hosting the server is described in [`server/README.md`](server/README.md).

### Connect Trakt (optional)

1. Open **Settings** and choose **Connect Trakt**.
2. Enter the code shown in the app on the Trakt page that opens. The code is copied for you.

Trakt adds your watchlist, lists, recommendations and tracking. The catalog itself works without it.

### Set up video servers (admin)

Video servers are shared by every account, so only an admin can change them. Open **Settings → Video servers** and fill in the form. Only add servers you have the right to use.

You need three things:

- **Server link:** the address, starting with `https://`, such as `https://example.com`.
- **Movie structure:** the rest of a movie's link, containing `{tmdb_id}`, such as `/movie/{tmdb_id}`.
- **TV structure:** the rest of an episode's link, containing `{tmdb_id}`, `{season}` and `{episode}`, such as `/tv/{tmdb_id}/{season}/{episode}`.

The form suggests common structures and shows example links before you save. A name, note and accent colour are optional.

To add several servers at once, choose **Edit as text**, with one server per line:

```text
My server | https://example.com/movie/{tmdb_id} | https://example.com/tv/{tmdb_id}/{season}/{episode} | Home server | #e5484d
```

Everyone else sees the list read-only and chooses which server RasenPlay starts with. Changes reach other accounts at their next launch, or when they open Settings → Video servers.

### Watch and track

1. Open a title and press **Play**.
2. On a show, use **Episodes** in the player bar to change season or episode.
3. Press **Mark watched** when you finish. You can also add the title to your watchlist or a list from the same bar.

| Shortcut | Action |
|---|---|
| <kbd>F11</kbd> | Toggle fullscreen |
| <kbd>Esc</kbd> | Close a menu, or leave fullscreen |

## How it works

RasenPlay is a Tauri app: the window is a WebView2 page made of plain scripts in `ui/`, and everything that touches the network or the disk is a Rust command in `src-tauri/src/`. The page never makes a web request itself; it asks Rust, and Rust answers from a local SQLite cache when it can.

```mermaid
flowchart LR
  subgraph UI["Window: ui/ (classic scripts)"]
    Pages["Pages<br/>Home, Discover, Vibes, Search,<br/>title, person, signed-in pages"]
    Cards["Cards and rows<br/>cards.js"]
    Player["Player and router<br/>app.js"]
    Core["Shared state and calls<br/>core.js"]
    Lib["Pure helpers, tested<br/>lib.js"]
    Ratings["Ratings, local sort and filters<br/>ratings.js"]
  end

  subgraph Rust["Backend: src-tauri/src (Tauri commands)"]
    Main["main.rs<br/>tmdb, art,<br/>window lockdown"]
    Auth["auth.rs<br/>session and login gate"]
    Trakt["trakt.rs<br/>sign-in, writes, avatar,<br/>library and history sync"]
    Nano["nanocrowd.rs<br/>guest token, catalog,<br/>vibes, similar titles, rating index"]
    Rate["ratings.rs<br/>ratings for cards and titles,<br/>MDBList key and quota"]
    Db[("db.rs<br/>SQLite: cache, history,<br/>Trakt copy for stats")]
  end

  Pages --> Cards
  Pages --> Core
  Player --> Core
  Cards --> Core
  Pages --> Lib
  Cards --> Ratings
  Core -- "invoke()" --> Main
  Core -- "invoke()" --> Auth
  Core -- "invoke()" --> Trakt
  Core -- "invoke()" --> Nano
  Ratings -- "invoke()" --> Rate
  Rate --> Nano
  Auth --> Trakt
  Auth --> Accounts(["Your account server"])
  Main --> Db
  Trakt --> Db
  Nano --> Db
  Rate --> Db
  Rate --> MDB(["MDBList API,<br/>with your key"])
  Main --> TMDB(["TMDB API"])
  Trakt --> TraktAPI(["Trakt API"])
  Nano --> NC(["Nanocrowd API"])
  Player -. "iframe" .-> Servers(["Shared video servers"])
```

- **Accounts:** the app signs in to an admin-run Cloudflare Worker (in `server/`, with its own [README](server/README.md)). `auth.rs` keeps the session and attaches that account's data folder before the first page; every other data command refuses to run without it, so each account keeps its own Trakt connection, history, cache and preferences. The server stores account details and the admin's shared video server presets, never Trakt tokens or watch history.
- **Browsing:** a page asks `core.js` for data, which calls the `tmdb` or `trakt` command. `db.rs` returns a fresh cached answer, or fetches one and keeps it, and falls back to an old copy when you're offline. Home, Discover charts, and Search also fall back to TMDB automatically if Trakt isn't configured or is unavailable. `tmdb_fetch` supports both TMDB v3 API keys and v4 Read Access Tokens.
- **Trakt:** signing in uses a device code, tokens live in Windows Credential Manager, and writes are sent at most once a second. A copy of your history in SQLite powers Profile stats without VIP.
- **Nanocrowd:** a title's vibes, similar titles and audience rating come from Nanocrowd's catalog, matched to TMDB by title, year and IMDb id. Cards get their rating from an index of its 25 genre lists, rebuilt weekly. Its guest token is saved and renewed only when refused.
- **Ratings:** `ratings.rs` answers for up to 100 cards at a time: Nanocrowd from that index, and every other source from MDBList in one batch request per 100 titles, once you've added a key. The key lives in Windows Credential Manager, and only TMDB ids are sent. Sorting and filtering by rating runs in the page, on the numbers it got back.
- **Playing:** the player loads the shared server you picked in an iframe it can't read, so tracking stays manual. A script injected into the player's frames blocks ads and reports progress for Recently played. Auto mode races up to 6 servers (`12s` window, finishing early when all report) and remembers the sharpest per title.

## Build from source

You need Windows, [Rust](https://rustup.rs) stable and [Node.js](https://nodejs.org) (only for the UI tests).

```powershell
Copy-Item .env.example .env.local   # then fill in your TMDB key (v3 key or v4 token) and Trakt client ID
powershell -ExecutionPolicy Bypass -File ./scripts/fetch-ubol.ps1
cd src-tauri
cargo run
```

The UI in `ui/` is compiled into the app, so rebuild after changing it. Close any running copy first.

| Task | Command |
|---|---|
| Rust tests | `cargo test` (in `src-tauri`) |
| UI tests | `node --test tests/ui.test.js` |
| Lint and format | `cargo clippy --all-targets -- -D warnings` and `cargo fmt` (in `src-tauri`) |
| Build the installer | `cargo install tauri-cli --version "^2" --locked`, then `cargo tauri build --bundles nsis` (in `src-tauri`) |

Architecture notes are in [CLAUDE.md](CLAUDE.md), API research and decisions are in [docs/PLAN.md](docs/PLAN.md), and server presets/benchmarks are in [docs/server-presets.md](docs/server-presets.md) and [docs/server-benchmarks.md](docs/server-benchmarks.md).

## CI/CD pipeline

All workflows are in [`.github/workflows`](.github/workflows). The shared Rust toolchain, cache, uBlock Origin Lite download and placeholder keys are set up by [`.github/actions/setup`](.github/actions/setup).

```mermaid
flowchart LR
  push[Push or pull request] --> fmt[Rustfmt<br/>ubuntu]
  push --> ui[UI tests<br/>ubuntu]
  fmt --> rust[Clippy and Rust tests<br/>windows]
  ui --> rust
  deps[Cargo.lock change<br/>or weekly] --> audit[cargo audit]
  site[Change in site/] --> dry[wrangler deploy --dry-run]
  tag[v* tag] --> build[Build Windows + Android<br/>windows / ubuntu] --> release[GitHub release<br/>Installer, ZIP & Android APK]
```

| Workflow | Runs on | What it does |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | Pushes to `main` and pull requests, except docs and `site/` | `cargo fmt --check` and the UI tests on Linux first, then `cargo clippy --all-targets -- -D warnings` and `cargo test` on Windows |
| [`android.yml`](.github/workflows/android.yml) | Pushes to `main` and manual runs | Builds a signed `RasenPlay-Android.apk` (`scripts/build-android.sh` + `android-overlay/MainActivity.kt`) on Ubuntu |
| [`audit.yml`](.github/workflows/audit.yml) | Changes to `Cargo.toml` or `Cargo.lock`, and every Monday | `cargo audit` against the RustSec advisory database |
| [`release.yml`](.github/workflows/release.yml) | `v*` tags, or by hand | Checks the tag matches the app version, builds Windows (`RasenPlay-Setup-x64.exe`, `RasenPlay-Portable-x64.zip`) and Android (`RasenPlay-Android.apk`) with the real keys, and publishes them with SHA-256 checksums |
| [`site.yml`](.github/workflows/site.yml) | Changes in `site/` | `npm ci` and `wrangler deploy --dry-run`, to check the website's config and assets |

CI compiles with placeholder keys, so forks and pull requests need no secrets. Only `release.yml` uses the `TMDB`, `TRAKT` and `TRAKT_REDIRECT_URI` repository secrets.

### Publish a release

1. Set `version` in `src-tauri/tauri.conf.json` (and `src-tauri/Cargo.toml`), then push to `main`.
2. Push a matching tag, such as `v0.2.0`.

The assets are always named `RasenPlay-Setup-x64.exe`, `RasenPlay-Portable-x64.zip`, and `RasenPlay-Android.apk`, so the download links on the website and in this README always point to the latest release. See [docs/RELEASING.md](docs/RELEASING.md) for the full release checklist, required secrets, and troubleshooting.

### Deploy the website

The website in [`site/`](site) is a static-assets Cloudflare Worker served at [rasenplay.app](https://rasenplay.app). It's deployed by hand:

```bash
cd site
npm ci
npx wrangler dev     # preview at http://localhost:8787
npx wrangler deploy
```

Its screenshots are taken from the running app. See [`scripts/site-shots`](scripts/site-shots/README.md).

## Legal

- [MIT License](LICENSE)
- [Terms of Use](TERMS.md)
- [Privacy](PRIVACY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

RasenPlay uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB. RasenPlay uses Trakt but is not endorsed or certified by Trakt.
