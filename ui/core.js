// Shared state and helpers: Tauri calls, preferences, fullscreen, the Trakt library mirror.
const { invoke } = window.__TAURI__.core;
const main = document.getElementById('app');
const playerHost = document.getElementById('player-host');
let app = main; // where pages render; a soft refresh points this at a hidden copy
const IMG = 'https://image.tmdb.org/t/p/';

// Rust caches responses in SQLite, so this only shares requests that are already in flight.
const inFlight = new Map();
function once(key, start) {
  if (!inFlight.has(key)) inFlight.set(key, start().finally(() => inFlight.delete(key)));
  return inFlight.get(key);
}
const tmdb = (path, query) => once(`tmdb ${path}${JSON.stringify(query ?? {})}`, () => invoke('tmdb', { path, query }));
const traktGet = path => once(`trakt ${path}`, () => invoke('trakt', { method: 'GET', path, body: null }));
const trakt = (method, path, body) => invoke('trakt', { method, path, body });

let authUser = null;  // the local RasenPlay account, the identity that gates the app
let authOffline = false; // true while showing a cached account because the server is unreachable
let user = null;      // Trakt /users/settings, null when Trakt isn't connected
let lib = null;       // Trakt library mirror from `sync`
let avatarUrl = null; // blob: URL of the cached Trakt avatar
let routeToken = 0;   // ignores async results that arrive after the page changed
let nowPlaying = null; // { entry, runtime } while the player is open
let activePlayer = null; // { key, hash, backHref, stop } while #player-host holds a player
const pages = {};       // route name -> page function, filled in by the pages-*.js scripts

// Preferences belong to the signed-in account. Layout-only keys stay global.
const prefKey = key => scopedKey(key, authUser?.id);
function prefGet(key) { try { return localStorage.getItem(prefKey(key)); } catch { return null; } }
function prefSet(key, value) { try { localStorage.setItem(prefKey(key), value); } catch {} }
function prefRemove(key) { try { localStorage.removeItem(prefKey(key)); } catch {} }

// ---------- helpers
const traktType = type => type === 'tv' ? 'show' : 'movie';
const ids = id => ({ ids: { tmdb: +id } });
const yearOf = d => (d.release_date ?? d.first_air_date ?? '').slice(0, 4);
const num = n => (n ?? 0).toLocaleString();
const icon = name => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Runs a button's action with the button disabled; errors go to the toast.
const busy = (el, fn) => el && (el.onclick = async () => { el.disabled = true; try { await fn(); } catch (e) { toast(e); } el.disabled = false; });

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg && typeof msg === 'object' ? String(msg.message ?? 'Something went wrong.') : String(msg);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 5000);
}

// The account server's admin sets these once for every account. `auth_state` and `auth_validate` fill them.
let serverPresets = [];
function getSources() {
  return serverPresets;
}
function applyServerPresets(list) {
  serverPresets = Array.isArray(list) ? list : [];
}
async function saveServerPresets(list) {
  const saved = await invoke('auth_save_servers', { servers: list });
  applyServerPresets(saved?.servers ?? list);
  return serverPresets;
}
function getServer(count) {
  try { return Math.max(0, Math.min(+prefGet('server') || 0, count - 1)); } catch { return 0; }
}
function getMode() {
  try { return modeOf(prefGet('mode')); } catch { return 'media'; }
}
const saveMode = m => prefSet('mode', modeOf(m));
const setMode = m => { saveMode(m); route({ soft: true }); };
const forMode = (media, show, movie) => ({ media, show, movie })[getMode()];
// Search adds People and Lists to the switch. They mean nothing elsewhere, so picking one leaves the saved mode alone.
let searchOnly = null;
const getSearchMode = () => searchOnly ?? getMode();
function setSearchMode(m) {
  searchOnly = MODES.includes(m) ? null : m;
  if (!searchOnly) saveMode(m);
  route({ soft: true });
}

// Filters: pages with `filters: 'global'` share one saved set. 'local' pages keep their own until the app closes, and
// any other name is a set shared by the pages using it, also until the app closes. A person's saved default is where
// all start. A set holds Trakt's filters and RasenPlay's local rating sort and filters, and each page says which it takes.
function readStoredFilters(key) {
  try { return cleanFilters(JSON.parse(prefGet(key))); } catch { return {}; }
}
function hasStored(key) {
  return prefGet(key) !== null;
}
const savedDefaultFilters = () => readStoredFilters('filters-default');
const localFilters = new Map();
let filterScope = false; // this page's `bar.filters`
let filterKinds = { trakt: false, rank: false }; // whether it takes Trakt's filters, and the local rating ones
const scopeKey = () => filterScope === 'local' ? location.hash : filterScope;
function storedFilters() {
  if (filterScope === 'global') return hasStored('filters') ? readStoredFilters('filters') : savedDefaultFilters();
  return localFilters.get(scopeKey()) ?? savedDefaultFilters();
}
const filterApplies = key => {
  const def = filterDef(key);
  return (def.local ? filterKinds.rank : filterKinds.trakt) && (user || !def.auth);
};
// Filters that need an account would fail, or mean nothing, when signed out.
function activeFilters() {
  if (!filterScope) return {};
  return Object.fromEntries(Object.entries(storedFilters()).filter(([k]) => filterApplies(k)));
}
// Keeps what this page can't show, such as Trakt's filters while on a page that only takes the rating ones.
const keepHidden = (stored, next) => ({ ...Object.fromEntries(Object.entries(stored).filter(([k]) => !filterApplies(k))), ...cleanFilters(next) });
function setActiveFilters(filters) {
  const all = keepHidden(storedFilters(), filters);
  if (filterScope === 'global') prefSet('filters', JSON.stringify(all));
  else localFilters.set(scopeKey(), all);
}
const saveDefaultFilters = f => prefSet('filters-default', JSON.stringify(keepHidden(savedDefaultFilters(), f)));
const defaultFiltersHere = () => Object.fromEntries(Object.entries(savedDefaultFilters()).filter(([k]) => filterApplies(k)));
const withFilters = path => addQuery(path, filterQuery(activeFilters()));
// The local rating sort and filters on this page.
const currentRank = () => rankSpec(activeFilters());
// Trakt's own sort orders, where a page has them (`bar.sorts`). Each page remembers its choice until the app closes,
// so Back returns to the same order. The filter drawer sets it.
const sortChoice = new Map();
const chosenSort = sorts => sorts.find(s => s.value === sortChoice.get(location.hash)) ?? sorts[0];
const setServer = i => prefSet('server', i);
// Auto races the servers each time the player opens. It is on until a server is picked by hand in the player.
function getAutoServer() {
  return prefGet('server-auto') !== 'off';
}
// With Auto on, a title keeps the server that won its race, by name, so its next episodes skip the race.
// shortcut: kept for the last 200 titles, oldest dropped first; raise it if people ask.
const serverMemory = () => { try { return JSON.parse(prefGet('server-for')) ?? {}; } catch { return {}; } };
function rememberedServer(type, id, sources) {
  const i = sources.findIndex(x => x.name === serverMemory()[`${type}:${id}`]);
  return i >= 0 ? i : null;
}
function rememberServer(type, id, source) {
  const memory = serverMemory();
  delete memory[`${type}:${id}`];
  memory[`${type}:${id}`] = source.name;
  const keys = Object.keys(memory);
  for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete memory[k];
  prefSet('server-for', JSON.stringify(memory));
}
const getVibesUnwatched = () => prefGet('vibes-show') === 'unwatched';
const setVibesUnwatched = on => prefSet('vibes-show', on ? 'unwatched' : 'all');
const setAutoServer = on => prefSet('server-auto', on ? 'on' : 'off');
const getQuality = () => qualityOf(prefGet('quality'));
const setQuality = q => prefSet('quality', qualityOf(q));
const homeRowsKey = scope => `home-rows-${scope}`;
function getHomeRowsPref(scope) {
  try { return JSON.parse(prefGet(homeRowsKey(scope))); } catch { return null; }
}
const setHomeRowsPref = (scope, list) => prefSet(homeRowsKey(scope), JSON.stringify(list));
let updateState = null;
async function checkAppUpdate(force = false) {
  updateState = await invoke('check_update', { force }).catch(e => force ? Promise.reject(e) : null);
  return updateState;
}
const closeMenus = except => document.querySelectorAll('.server-picker, .episode-picker').forEach(p => {
  if (p === except) return;
  p.querySelector('.server-menu, .episode-menu').hidden = true;
  p.querySelector('[aria-haspopup="true"]').setAttribute('aria-expanded', 'false');
});
document.addEventListener('click', ev => {
  closeMenus(ev.target.closest('.server-picker, .episode-picker'));
  const ext = ev.target.closest('a[target="_blank"][href]');
  if (ext && !ext.hasAttribute('data-video') && ext.getAttribute('href')?.startsWith('https://')) {
    ev.preventDefault();
    invoke('open_external', { url: ext.getAttribute('href') }).catch(toast);
  }
});
// Clicks inside the video iframe never reach this page; they only show up as focus moving to the iframe.
window.addEventListener('blur', () => { if (document.activeElement?.tagName === 'IFRAME') closeMenus(); });
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape') return;
  if (!document.querySelector('.server-menu:not([hidden]), .episode-menu:not([hidden])')) return;
  ev.stopImmediatePropagation(); // Escape closes the menu first; another press leaves fullscreen
  closeMenus();
});

// ---------- fullscreen and in-app mini-player dock
const appWindow = window.__TAURI__.window.getCurrentWindow();
let fullscreenByPlayer = false; // the window went fullscreen because the player iframe asked for it
let miniPlayer = false;

function syncWindowButtons() {
  document.querySelectorAll('.mini-btn').forEach(b => {
    b.classList.toggle('on', miniPlayer);
    b.setAttribute('aria-pressed', String(miniPlayer));
    b.title = miniPlayer ? 'Expand player' : 'Mini-player';
  });
}

function closePlayerHost() {
  activePlayer?.stop?.();
  activePlayer = null;
  nowPlaying = null;
  miniPlayer = false;
  playerHost.innerHTML = '';
  playerHost.hidden = true;
  document.body.classList.remove('mini-player', 'playing');
  syncWindowButtons();
}

function dockMiniPlayer() {
  if (!activePlayer || miniPlayer) return;
  if (document.body.classList.contains('fullscreen')) setFullscreen(false).catch(console.warn);
  miniPlayer = true;
  document.body.classList.add('mini-player');
  document.body.classList.remove('playing');
  syncWindowButtons();
  const target = activePlayer.backHref || '#/';
  if (location.hash.startsWith('#/play/')) {
    if (window.navigation?.canGoBack) navigation.back();
    else location.hash = target;
  }
}

function expandMiniPlayer() {
  if (!activePlayer) return;
  const target = activePlayer.hash;
  miniPlayer = false;
  document.body.classList.remove('mini-player');
  syncWindowButtons();
  if (location.hash !== target) location.hash = target;
  else document.body.classList.add('playing');
}

async function setFullscreen(on) {
  if (on && miniPlayer) expandMiniPlayer();
  await appWindow.setFullscreen(on);
  document.body.classList.toggle('fullscreen', on);
}
const toggleFullscreen = () => appWindow.isFullscreen().then(on => setFullscreen(!on)).catch(toast);
document.addEventListener('click', ev => {
  if (ev.target.closest('.fs-btn')) toggleFullscreen();
  else if (ev.target.closest('.mini-btn')) miniPlayer ? expandMiniPlayer() : dockMiniPlayer();
  else if (ev.target.closest('.mini-close')) closePlayerHost();
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'F11') { ev.preventDefault(); toggleFullscreen(); }
  // A press that closes a drawer or menu shouldn't also leave fullscreen.
  else if (ev.key === 'Escape' && document.body.classList.contains('fullscreen') && !document.fullscreenElement && !document.querySelector('dialog[open], [popover]:popover-open')) setFullscreen(false).catch(toast);
});
document.addEventListener('fullscreenchange', async () => {
  const el = !!document.fullscreenElement;
  if (el && !(await appWindow.isFullscreen())) { fullscreenByPlayer = true; await setFullscreen(true); }
  else if (!el && fullscreenByPlayer) { fullscreenByPlayer = false; await setFullscreen(false); }
});

// ---------- recently played: local progress, reported by the script injected into the player's frames
const savePlayed = () => nowPlaying && invoke('history_save', { entry: nowPlaying.entry }).catch(console.warn);
window.addEventListener('message', ev => {
  const progress = nowPlaying && validProgress(ev.data?.__rasenplayProgress, nowPlaying.runtime);
  if (!progress) return;
  nowPlaying.entry.position = progress.t;
  nowPlaying.entry.duration = progress.d;
  savePlayed();
  if (!nowPlaying.offered && progress.d > 0 && progress.t / progress.d >= .9) {
    nowPlaying.offered = true;
    nowPlaying.onNearlyDone?.();
  }
});

// ---------- Trakt library lookups (TMDB ids)
const watchedMovie = id => lib?.watched_movies?.some(m => m.movie.ids.tmdb === id);
const watchedShow = id => lib?.watched_shows?.find(x => x.show.ids.tmdb === id);
const inWatchlist = (tt, id) => lib?.[`watchlist_${tt}s`]?.some(x => x[tt].ids.tmdb === id);
const myRating = (tt, id) => lib?.[`ratings_${tt}s`]?.find(x => x[tt].ids.tmdb === id)?.rating;
const droppedShow = id => lib?.dropped_shows?.some(x => x.show?.ids?.tmdb === id);

// Trakt's own "next episode" per show in progress. /sync/watched no longer includes episodes.
let nextEps = new Map(); // show TMDB id -> [season, episode]
async function refreshProgress() {
  const items = user ? await trakt('GET', '/sync/progress/watched?hide_completed=true&limit=100', null) : [];
  nextEps = nextEpisodeMap(items);
}

let airingToday = new Map(); // show TMDB id -> { season, number, title, label, count }
let airingTodayDay = '';
async function loadAiringToday() {
  if (!user) {
    airingToday = new Map();
    airingTodayDay = '';
    return airingToday;
  }
  const today = isoDate();
  if (airingTodayDay === today) return airingToday;
  const items = await traktGet(`/calendars/my/shows/${today}/1`).catch(() => []);
  if (!user) return airingToday;
  airingToday = airingTodayMap(items);
  airingTodayDay = today;
  return airingToday;
}

// Attaches Trakt's exact UTC `first_aired` timestamps when an episode airs today (TMDB only has calendar dates).
async function withEpisodeAirTimes(tmdbShowId, season, episodes, knownTraktId = null) {
  const today = isoDate();
  if (!(episodes ?? []).some(ep => ep?.air_date?.slice(0, 10) === today)) return episodes ?? [];
  let traktId = knownTraktId;
  if (!traktId) {
    const found = await traktGet(`/search/tmdb/${tmdbShowId}?type=show`).catch(() => null);
    traktId = found?.[0]?.show?.ids?.trakt ?? null;
  }
  if (!traktId) return episodes;
  const traktEps = await traktGet(`/shows/${traktId}/seasons/${season}?extended=full`).catch(() => null);
  return mergeEpisodeAirTimes(episodes, traktEps);
}

// Keeps the local history current, a step a second, for as long as this person stays signed in. It carries on
// across pages, because the first sync of a long history takes a while. Profile redraws if anything arrived.
let historyRun = null;
function runHistorySync() {
  return historyRun ??= (async () => {
    const me = user?.user?.username;
    let before = null;
    while (me && user?.user?.username === me) {
      const p = await invoke('history_sync');
      before ??= p.synced;
      const onProfile = location.hash === '#/profile';
      if (onProfile) document.getElementById('history-progress')?.replaceChildren(historyProgressText(p));
      if (p.complete) {
        if (onProfile && p.synced !== before) route({ soft: true });
        return;
      }
      await new Promise(r => setTimeout(r, 1000));
    }
  })().catch(console.warn).finally(() => { historyRun = null; });
}
const historyProgressText = p => p.complete ? '' : `Syncing Trakt history: ${num(p.synced)}${p.total ? ` of ${num(p.total)}` : ''} plays.`;

async function refreshUser() {
  user = await invoke('status');
  lib = user ? await invoke('library') : null;
  if (user && !lib?.activities) lib = await invoke('sync'); // first sign-in: no local copy to draw from yet
  if (!user) {
    airingToday = new Map();
    airingTodayDay = '';
  }
  await refreshProgress().catch(console.warn);
  if (avatarUrl) URL.revokeObjectURL(avatarUrl);
  avatarUrl = null;
  const url = user?.user?.images?.avatar?.full;
  if (url) avatarUrl = await invoke('avatar', { url }).then(b => URL.createObjectURL(new Blob([b])), () => null);
  const account = document.getElementById('account');
  const name = authUser?.displayName || authUser?.username || '';
  account.innerHTML = authUser
    ? `${avatarMarkup(authUser.avatar, name, 'small')}<span class="nav-label">${esc(name)}</span>`
    : `${icon('user')}<span class="nav-label">Sign in</span>`;
  account.href = '#/settings';
  account.setAttribute('aria-label', authUser ? `Account: ${name}` : 'Sign in');
  // A saved session keeps working offline for a while, and the chip says so rather than hiding it.
  account.classList.toggle('offline', authOffline);
  if (authOffline) account.title = 'Offline: using a saved session until the account server is reachable.';
  else account.removeAttribute('title');
  // The signed-in class still means "Trakt is connected", which decides what the rail offers.
  document.body.classList.toggle('signed-in', !!user);
}

// Checks Trakt in the background. A change refreshes the page unless that would interrupt the user.
async function syncInBackground() {
  if (!user) return;
  const before = lib?.activities?.all;
  lib = await invoke('sync');
  runHistorySync();
  if (lib?.activities?.all === before) return;
  airingTodayDay = '';
  await refreshProgress();
  if (!nowPlaying && !location.hash.startsWith('#/settings')) route({ soft: true }); // Settings may hold a half-typed server
}

function avatar(size) {
  return avatarUrl ? `<img class="avatar ${size}" src="${avatarUrl}" alt="" decoding="async">`
    : `<span class="avatar ${size}" aria-hidden="true">${esc((user?.user?.username ?? '?')[0].toUpperCase())}</span>`;
}

// Every Trakt write re-syncs so the mirror always matches Trakt.
async function write(path, body) {
  await trakt('POST', path, body);
  lib = await invoke('sync');
}

const episodeBody = (id, s, e) => ({ shows: [{ ...ids(id), seasons: [{ number: +s, episodes: [{ number: +e }] }] }] });

// Where "Play" goes: a movie, or the next unwatched episode of a show (S1E1 when new).
function playHref(type, id) {
  if (type === 'movie') return `#/play/movie/${id}`;
  const [s, e] = nextEps.get(id) ?? [1, 1];
  return `#/play/tv/${id}/${s}/${e}`;
}
