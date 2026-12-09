// Pure helpers, shared by app.js and tests/ui.test.js.

// RasenPlay ships with no video servers: each user adds their own in Settings.
const DEFAULT_SOURCES = [];
const QUALITIES = ['auto', '1080p', '720p', '480p'];
const qualityOf = q => QUALITIES.includes(q) ? q : '1080p';
const RACE_MAX_SERVERS = 6;
const MOBILE_RACE_SERVERS = 2;
const RACE_TIMEOUT_MS = 12000;
const isMobileAgent = (ua = '') => /android|iphone|ipad|ipod|mobile/i.test(String(ua ?? ''));
const raceLimit = isMobile => isMobile ? MOBILE_RACE_SERVERS : RACE_MAX_SERVERS;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function safeDecode(s) {
  try { return decodeURIComponent(s ?? ''); } catch { return String(s ?? ''); }
}

// One source per line: "Name | movie URL | TV URL | optional note | optional #rrggbb accent".
// The note and accent belong to that server only, so every server keeps its own design.
function parseSources(text) {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const parts = line.split('|').map(x => x.trim());
    const [name, movie, tv] = parts;
    const valid = u => /^https:\/\/\S+$/.test(u ?? '') && u.includes('{tmdb_id}');
    if (!name || name.length > 50 || parts.length > 5 || !valid(movie) || !valid(tv)) {
      throw new Error(`Bad source line: ${line}. Use: Name (50 characters or fewer) | https://…{tmdb_id}… | https://…{tmdb_id}…{season}…{episode}… | note | #rrggbb`);
    }
    let note, accent;
    if (parts.length >= 5) [note, accent] = [parts[3], parts[4]];
    else if (parts.length === 4) parts[3].startsWith('#') ? accent = parts[3] : note = parts[3];
    if ((note ?? '').length > 80) throw new Error(`Bad source line: ${line}. The note can be at most 80 characters.`);
    if (accent !== undefined && !/^#[0-9a-f]{6}$/i.test(accent)) {
      throw new Error(`Bad accent on source line: ${line}. Use a hex colour like #2563eb.`);
    }
    return { name, movie, tv, ...(note ? { note } : {}), ...(accent ? { accent: accent.toLowerCase() } : {}) };
  });
}

// Writes the same format Settings uses, including each server's note and accent.
function formatSources(list) {
  return list.map(s => {
    let line = `${s.name} | ${s.movie} | ${s.tv}`;
    if (s.note || s.accent) line += ` | ${s.note ?? ''}`;
    if (s.accent) line += ` | ${s.accent}`;
    return line;
  }).join('\n');
}

function fillTemplate(template, values) {
  return template.replace(/\{(tmdb_id|season|episode)\}/g, (_, k) => encodeURIComponent(values[k] ?? ''));
}

// Common URL shapes suggested in Settings. Only paths: the server itself is always the user's own.
const MOVIE_STRUCTURES = ['/movie/{tmdb_id}', '/embed/movie/{tmdb_id}', '/embed/movie?tmdb={tmdb_id}'];
const TV_STRUCTURES = ['/tv/{tmdb_id}/{season}/{episode}', '/tv/{tmdb_id}-{season}-{episode}', '/embed/tv/{tmdb_id}/{season}/{episode}',
  '/embed/tv/{tmdb_id}?s={season}&e={episode}', '/embed/tv?tmdb={tmdb_id}&season={season}&episode={episode}'];

function joinStructure(base, structure, needed, label) {
  const s = (structure ?? '').trim();
  if (!s) throw new Error(`The ${label} structure is required.`);
  if (/[\s|]/.test(s)) throw new Error(`The ${label} structure can't contain spaces or |.`);
  for (const [p] of s.matchAll(/\{[^}]*\}/g)) if (!needed.includes(p)) throw new Error(`The ${label} structure can't use ${p}. Use ${needed.join(', ')}.`);
  const missing = needed.find(p => !s.includes(p));
  if (missing) throw new Error(`The ${label} structure needs ${missing}.`);
  if (/^https:\/\//i.test(s)) return s; // a full link, for a server that keeps movies and TV on different hosts
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) throw new Error(`The ${label} structure must be a path or an https:// link.`);
  return base + (/^[/?]/.test(s) ? s : `/${s}`);
}

// Turns the Settings form into a saved server. Whatever passes here also survives parseSources.
function buildServer({ link, movie, tv, name, note, accent }) {
  const text = (link ?? '').trim();
  let url;
  try { url = new URL(text); } catch { throw new Error('Enter the server link, like https://example.com.'); }
  if (url.protocol !== 'https:') throw new Error('The server link must start with https://.');
  if (/[{}|\s]/.test(text) || url.search || url.hash) throw new Error('The server link is only the address, like https://example.com. The rest goes in the structures.');
  const base = url.origin + url.pathname.replace(/\/+$/, '');
  const [cleanName, cleanNote] = [name, note].map(x => (x ?? '').trim());
  if (cleanName.includes('|') || cleanNote.includes('|')) throw new Error("The name and note can't contain |.");
  if (cleanName.length > 50) throw new Error('The name can be at most 50 characters.');
  if (cleanNote.length > 80) throw new Error('The note can be at most 80 characters.');
  if (accent && !/^#[0-9a-f]{6}$/i.test(accent)) throw new Error('The accent must be a hex colour like #2563eb.');
  return {
    name: cleanName || url.hostname.replace(/^www\./, ''),
    movie: joinStructure(base, movie, ['{tmdb_id}'], 'movie'),
    tv: joinStructure(base, tv, ['{tmdb_id}', '{season}', '{episode}'], 'TV'),
    ...(cleanNote ? { note: cleanNote } : {}),
    ...(accent ? { accent: accent.toLowerCase() } : {}),
  };
}

// The reverse, for editing. A link on another host stays whole in its structure.
function splitServer(s) {
  const origin = u => { try { return new URL(u).origin; } catch { return ''; } };
  const link = origin(s.movie);
  const rest = u => origin(u) === link && u.toLowerCase().startsWith(link) ? u.slice(link.length) : u;
  return { link, movie: rest(s.movie), tv: rest(s.tv) };
}

// The default server is saved as an index, so it has to follow the list when one is removed.
const serverAfterRemove = (current, removed) => current === removed ? 0 : current > removed ? current - 1 : current;
// The server race: heights[i] is the tallest video server i reported, 0 if none. Returns the server to switch to,
// or null to stay. A tie keeps the current server, then the earlier one in the list.
function betterServer(heights, current) {
  let best = current;
  heights.forEach((h, i) => { if ((h || 0) > (heights[best] || 0)) best = i; });
  return best === current ? null : best;
}
// Caps concurrent race probes so many configured servers don't open dozens of hidden frames at once.
function raceTargets(sources, current, max = RACE_MAX_SERVERS) {
  const limit = Math.min(sources.length, Math.max(1, max));
  const picked = [current];
  for (let i = 0; i < sources.length && picked.length < limit; i++) {
    if (i !== current) picked.push(i);
  }
  return picked;
}
const raceEarlyDone = (heights, targets) => targets.length > 0 && targets.every(i => (heights[i] || 0) > 0);

function isEpisodeReleased(ep, today = isoDate(), nowMs = Date.now()) {
  if (typeof ep?.first_aired === 'string' && ep.first_aired) {
    const ms = Date.parse(ep.first_aired);
    if (Number.isFinite(ms)) return ms <= nowMs;
  }
  return typeof ep?.air_date === 'string' && ep.air_date.length >= 10 && ep.air_date.slice(0, 10) <= today;
}

function mergeEpisodeAirTimes(tmdbEpisodes, traktEpisodes) {
  const byNumber = new Map((traktEpisodes ?? []).filter(x => x?.number !== undefined && x?.first_aired).map(x => [Number(x.number), x.first_aired]));
  return (tmdbEpisodes ?? []).map(ep => {
    const firstAired = byNumber.get(Number(ep?.episode_number));
    return firstAired ? { ...ep, first_aired: firstAired } : ep;
  });
}

// Episode after s/e using TMDB's season list (and optional season episodes array), skipping unreleased episodes.
function episodeAfter(show, s, e, seasonEpisodes = null, today = isoDate(), nowMs = Date.now()) {
  if (Array.isArray(seasonEpisodes)) {
    const nextInSeason = seasonEpisodes.find(ep => ep?.episode_number > e && isEpisodeReleased(ep, today, nowMs));
    if (nextInSeason) return [s, nextInSeason.episode_number];
  } else {
    const count = n => show.seasons?.find(x => x.season_number === n)?.episode_count ?? 0;
    if (e < count(s)) return [s, e + 1];
  }
  const nextSeason = show.seasons?.find(x => x.season_number === s + 1 && (x.episode_count ?? 0) > 0 && (!x.air_date || x.air_date.slice(0, 10) <= today));
  return nextSeason ? [s + 1, 1] : null;
}

// Trakt items come bare ({title, ids}) or wrapped ({movie}, {show}, {type, movie}). Returns null without a TMDB id.
function norm(x, bareType) {
  // /media/popular returns bare items with no type, and only shows have aired_episodes.
  const tt = x?.movie ? 'movie' : x?.show ? 'show' : x?.aired_episodes !== undefined ? 'show' : bareType;
  const m = x?.movie ?? x?.show ?? x;
  if (!m?.ids?.tmdb || !tt) return null;
  // Lists only carry the extra details when asked for with extended=full.
  const released = m.released ?? m.first_aired;
  return {
    type: tt === 'show' ? 'tv' : 'movie', id: m.ids.tmdb, title: m.title, year: m.year,
    ...(m.runtime ? { runtime: m.runtime } : {}),
    ...(m.aired_episodes ? { episodes: m.aired_episodes } : {}),
    ...(released ? { released } : {}),
    ...(m.ids.imdb ? { imdb: m.ids.imdb } : {}),
    ...(m.rating ? { rating: m.rating } : {}),
    ...(m.votes ? { votes: m.votes } : {}),
    ...(m.genres?.length ? { genres: m.genres } : {}),
    ...(m.after_credits || m.during_credits ? { postCredits: true } : {}),
  };
}

// Normalizes a TMDB movie/TV object (or multi-search item with media_type) into RasenPlay's card shape.
function normTmdb(x, fallbackType) {
  if (!x?.id) return null;
  const mt = x.media_type ?? (x.name !== undefined && x.title === undefined ? 'tv' : fallbackType);
  if (mt !== 'movie' && mt !== 'tv') return null;
  const title = mt === 'tv' ? x.name : x.title;
  if (!title) return null;
  const released = mt === 'tv' ? x.first_air_date : x.release_date;
  const year = released ? Number(released.slice(0, 4)) || undefined : undefined;
  return { type: mt, id: x.id, title, ...(year ? { year } : {}), ...(released ? { released } : {}) };
}

// YYYY-MM-DD in the person's own timezone, as calendars take it.
const isoDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// A date with no time (a movie's release) means that calendar day everywhere, so it mustn't shift with the timezone.
const shortDate = s => !s ? '' : new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(s.length === 10 ? { timeZone: 'UTC' } : {}) });

const fullDate = s => !s ? '' : new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...(s.length === 10 ? { timeZone: 'UTC' } : {}) });
// Date arithmetic on YYYY-MM-DD. It's done in UTC so a clock change can't move a day.
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const weekStart = iso => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

// What a summary card shows in place of the rating under a given sort. Undefined keeps the rating.
function sortValue(x, by, mine) {
  const m = x?.movie ?? x?.show ?? x;
  if (by === 'added') return fullDate(x?.listed_at) || undefined;
  if (by === 'runtime') return runtimeText(m?.runtime) || undefined;
  if (by === 'my_rating') return mine ? `${mine}/10` : undefined;
  if (by === 'released') return fullDate(m?.released ?? m?.first_aired) || undefined;
  if (by === 'rank') return x?.rank ? `#${x.rank}` : undefined;
  return undefined;
}

// Trakt's progress page splits finished shows on whether more episodes can come.
const hasEnded = status => status === 'ended' || status === 'canceled';

// Trakt returns lists in the person's own order, so 'rank' keeps it.
function sortLists(lists, by) {
  const newest = key => (a, b) => (b[key] ?? '').localeCompare(a[key] ?? '');
  const order = { name: (a, b) => a.name.localeCompare(b.name), updated: newest('updated_at'), created: newest('created_at') }[by];
  return order ? [...lists].sort(order) : lists;
}

// Consecutive watched days ending today or yesterday, so a streak survives until a day is really missed.
function streakFrom(days, today) {
  const seen = new Set(days);
  let day = seen.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (seen.has(day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}
// The last seven days, today last.
const weekHeatmap = (days, today) => [6, 5, 4, 3, 2, 1, 0].map(n => days.includes(addDays(today, -n)));

// A long total reads better in days than in hundreds of hours.
function durationText(minutes) {
  const m = minutes ?? 0;
  if (m < 60) return `${m}m`;
  if (m < 1440) return runtimeText(m);
  return [`${Math.floor(m / 1440)}d`, m % 1440 >= 60 && `${Math.floor(m % 1440 / 60)}h`].filter(Boolean).join(' ');
}

// The last n months, oldest first, including those with no plays so the chart's time axis is even.
function recentMonths(byMonth, today, n) {
  const plays = new Map(byMonth.map(x => [x.month, x.plays]));
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (n - 1 - i), 1));
    const key = d.toISOString().slice(0, 7);
    return { month: key, plays: plays.get(key) ?? 0 };
  });
}

// Trakt's exact search still returns near-matches, so true title matches go first. The rest keep their order.
function exactFirst(items, query) {
  const q = query.toLowerCase();
  const exact = x => (x.movie ?? x.show)?.title?.toLowerCase() === q;
  return [...items].sort((a, b) => exact(b) - exact(a));
}

// Continue Watching mixes shows in progress with paused movies, most recent first.
const continueTime = x => x.progress?.last_watched_at ?? x.paused_at ?? '';
const mergeContinue = (shows, movies) => [...shows, ...movies].sort((a, b) => continueTime(b).localeCompare(continueTime(a)));

// /sync/progress/watched also lists shows that are only watchlisted: they get a next episode of S1E1 but no
// play, so they must not count as started. A real play shows up as a last watch or completed episodes.
const progressStarted = p => !p.progress?.reset_at && !!(p.progress?.last_watched_at || p.progress?.completed > 0);
// Shows actually in progress, as show TMDB id -> [season, episode].
function nextEpisodeMap(items) {
  return new Map((items ?? []).filter(p => p.progress?.next_episode && p.show?.ids?.tmdb && progressStarted(p))
    .map(p => [p.show.ids.tmdb, [p.progress.next_episode.season, p.progress.next_episode.number]]));
}

// Start Watching is the watchlist without what isn't out yet or has already been started. showsInProgress holds TMDB ids.
function startWatching(items, today, showsInProgress) {
  return items.filter(x => {
    const m = x.movie ?? x.show;
    const released = m?.released ?? m?.first_aired;
    return released && released.slice(0, 10) <= today && !(x.show && showsInProgress.has(m.ids?.tmdb));
  });
}

// What goes to /sync/history. watchedAt is left out for "now", or is a UTC time or 'released'.
function historyBody({ type, id, season, episode }, watchedAt) {
  const at = watchedAt ? { watched_at: watchedAt } : {};
  if (type === 'movie') return { movies: [{ ids: { tmdb: id }, ...at }] };
  if (season === undefined) return { shows: [{ ids: { tmdb: id }, ...at }] };
  return { shows: [{ ids: { tmdb: id }, seasons: [{ number: season, episodes: [{ number: episode, ...at }] }] }] };
}
// A YouTube video's id, which goes into an embed address, so nothing else gets through.
function youtubeKey(url) {
  return /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/)|youtu\.be\/)([\w-]{1,32})(?:[&?#/]|$)/.exec(url ?? '')?.[1] ?? null;
}
// TMDB lists videos in no useful order: an official trailer first, then any trailer, then a teaser.
function pickTrailer(videos) {
  const rank = v => ({ Trailer: 0, Teaser: 2 })[v.type] + (v.official ? 0 : 1);
  return (videos ?? []).filter(v => v.site === 'YouTube' && /^[\w-]{1,32}$/.test(v.key ?? '') && rank(v) >= 0).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
// A person's credits, newest first, with each title once however many characters they played.
function newestCredits(credits) {
  const seen = new Set();
  return [...(credits ?? [])].sort((a, b) => ((b.movie ?? b.show)?.year ?? 0) - ((a.movie ?? a.show)?.year ?? 0)).filter(x => {
    const id = (x.movie ?? x.show)?.ids?.tmdb;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

// Same for TMDB person credits when Trakt isn't available.
function newestTmdbCredits(credits, type) {
  const seen = new Set();
  const dateOf = x => (type === 'tv' ? x.first_air_date : x.release_date) ?? '';
  return [...(credits ?? [])]
    .sort((a, b) => dateOf(b).localeCompare(dateOf(a)))
    .filter(x => {
      const it = normTmdb(x, type);
      if (!it || seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    })
    .map(x => ({ item: normTmdb(x, type), label: x.character || '' }));
}

const runtimeText = min => !min ? '' : [Math.floor(min / 60) && `${Math.floor(min / 60)}h`, min % 60 && `${min % 60}m`].filter(Boolean).join(' ');

// A card shows one status at most, in Trakt's order of importance.
const STATUS_ORDER = [['dropped', 'Dropped'], ['watched', 'Watched'], ['started', 'Started'], ['postCredits', 'Post-credits'], ['watchlisted', 'Watchlist']];
const statusTag = flags => STATUS_ORDER.find(([key]) => flags[key])?.[1] ?? '';

// A progress report comes from a third-party page, so only well-formed numbers count. Anything much shorter
// than the title's runtime is probably an ad.
function validProgress(p, runtimeMinutes) {
  const { t, d } = p ?? {};
  if (!Number.isFinite(t) || !Number.isFinite(d) || t < 0 || t > d) return null;
  return d >= Math.max(60, (runtimeMinutes ?? 0) * 30) ? { t, d } : null;
}

// The rail items a route highlights, the exact one first. Title and player pages belong to none.
const RAIL_ITEMS = {
  '': [''], search: ['search'], progress: ['progress', ''], calendar: ['calendar', ''], discover: ['discover'],
  lists: ['lists'], list: ['lists'], watchlist: ['watchlist'], history: ['history'], library: ['library'], settings: ['settings'], hidden: ['settings'], profile: ['profile'], users: ['settings'],
};
function navFor(page, sub) {
  if (page === 'discover' && sub) return sub === 'recommended' ? ['discover/recommended', ''] : [`discover/${sub}`, 'discover'];
  if (page === 'lists' && sub) return [`lists/${sub}`, 'lists'];
  return Object.hasOwn(RAIL_ITEMS, page) ? RAIL_ITEMS[page] : [];
}

const MODES = ['media', 'show', 'movie'];
const modeOf = m => MODES.includes(m) ? m : 'media';

// Most preferences belong to the signed-in account, so two people on one PC keep their own.
// Layout choices stay global: they describe the window, not the person.
const GLOBAL_PREFS = ['rail', 'filters-tab'];
const scopedKey = (key, userId) => !userId || GLOBAL_PREFS.includes(key) ? key : `u:${userId}:${key}`;

// Filters. The state is { param: value } exactly as the API takes it, so a preset is expanded when it's picked.
// Facts from the 2026-11-03 probe: `statuses` works and `status` is ignored; parental filters only take numeric ranges.
function decadeOptions(year = new Date().getFullYear()) {
  const decades = [];
  for (let d = Math.floor(year / 10) * 10; d >= 1960; d -= 10) decades.push({ label: `${d}s`, value: `${d}-${d + 9}` });
  return [{ label: 'This year', value: String(year) }, ...decades];
}
// ---------- ratings
// Every rating RasenPlay shows. `max` is the source's own scale, and each value also gets a 0-100 score so sources
// can be compared and averaged. Nanocrowd needs no setup. The rest come from MDBList with the person's own key, and
// `mdb` names the source there. Trakt also comes free on Trakt's own items, and TMDB on title pages.
// `minVotes`: below this many votes (or reviews, for critics) a rating says too little to show or rank by, as a
// brand-new title with one 10/10 vote would otherwise top every list. A source that gives no count passes.
// `trust`: for sorting, how many votes it takes before a rating counts mostly for itself (see rankScore).
const RATING_SOURCES = [
  { key: 'rasenplay', label: 'RasenPlay score', tag: 'RasenPlay', max: 100, free: true, about: 'the average of the others, each out of 100' },
  { key: 'nanocrowd', label: 'Nanocrowd', tag: 'NC', max: 5, free: true, about: 'audience rating from what viewers write' },
  { key: 'imdb', label: 'IMDb', tag: 'IMDb', max: 10, mdb: ['imdb'], minVotes: 25, trust: 5000 },
  { key: 'tomatoes', label: 'Rotten Tomatoes', tag: 'RT', max: 100, unit: '%', mdb: ['tomatoes'], about: 'critics', minVotes: 5, trust: 40 },
  { key: 'popcorn', label: 'RT Audience', tag: 'Aud', max: 100, unit: '%', mdb: ['tomatoesaudience', 'popcorn', 'audience'], minVotes: 25, trust: 1000 },
  { key: 'metacritic', label: 'Metacritic', tag: 'MC', max: 100, mdb: ['metacritic'], minVotes: 4, trust: 15 },
  { key: 'letterboxd', label: 'Letterboxd', tag: 'LB', max: 5, mdb: ['letterboxd'], minVotes: 25, trust: 5000 },
  { key: 'trakt', label: 'Trakt', tag: 'Trakt', max: 100, unit: '%', mdb: ['trakt'], free: true, minVotes: 10, trust: 500 },
  { key: 'tmdb', label: 'TMDB', tag: 'TMDB', max: 100, unit: '%', mdb: ['tmdb'], minVotes: 20, trust: 500 },
  { key: 'mdblist', label: 'MDBList score', tag: 'MDB', max: 100, about: "MDBList's own blend" },
  { key: 'rogerebert', label: 'Roger Ebert', tag: 'Ebert', max: 4, mdb: ['rogerebert'] },
  { key: 'mal', label: 'MyAnimeList', tag: 'MAL', max: 10, mdb: ['myanimelist', 'mal'], minVotes: 25, trust: 2000 },
];
const ratingSource = key => RATING_SOURCES.find(s => s.key === key);
// Whether a source works without an MDBList key. Trakt only does on cards from Trakt's own lists.
const freeRating = key => !!ratingSource(key)?.free;

// raw: the `ratings` command's answer for one title. extra: { trakt, traktVotes, tmdb, tmdbVotes }, each rating out
// of 10, from the title's own record. Returns { source: { value, score, votes? } } for the sources that have one.
function ratingsOf(raw, extra = {}) {
  const out = {};
  const put = (key, value, votes) => {
    const { max, minVotes = 0 } = ratingSource(key);
    if (!(value > 0) || (votes != null && votes < minVotes)) return;
    const v = Math.round(Math.min(value, max) * 100) / 100;
    out[key] = { value: v, score: Math.round(v / max * 1000) / 10, ...(votes ? { votes } : {}) };
  };
  put('nanocrowd', raw?.nanocrowd?.rating);
  const m = raw?.mdblist;
  for (const src of RATING_SOURCES.filter(s => s.mdb)) {
    const r = src.mdb.map(name => m?.ratings?.[name]).find(Boolean);
    // Batch answers can give Letterboxd out of 10 rather than 5.
    if (r) put(src.key, src.key === 'letterboxd' && r.value > 5 ? r.value / 2 : r.value, r.votes);
  }
  put('mdblist', m?.score);
  if (!out.trakt) put('trakt', extra.trakt * 10, extra.traktVotes);
  if (!out.tmdb && extra.tmdbVotes) put('tmdb', extra.tmdb * 10, extra.tmdbVotes);
  // RasenPlay's own combined score. Trakt's terms allow one only labeled as RasenPlay's and naming its sources: `from` does.
  const from = Object.keys(out).filter(k => k !== 'mdblist');
  if (from.length) {
    const avg = from.reduce((n, k) => n + out[k].score, 0) / from.length;
    out.rasenplay = { value: Math.round(avg), score: Math.round(avg * 10) / 10, from };
  }
  return out;
}

// "4.7", "8.8", "94%" or "81", as each source writes its own.
function ratingText(key, r) {
  const src = ratingSource(key);
  if (!r || !src) return '';
  return src.max <= 10 ? r.value.toFixed(1) : `${Math.round(r.value)}${src.unit ?? ''}`;
}
// The tooltip: what the number is, out of what, and how many voted.
function ratingTitle(key, r) {
  const src = ratingSource(key);
  if (!r || !src) return '';
  const of = src.unit === '%' ? '' : ` out of ${src.max}`;
  const votes = r.votes ? ` from ${compactNumber(r.votes)} votes` : '';
  const about = r.from ? `, the average of ${r.from.map(k => ratingSource(k).label).join(', ')}` : src.about ? ` (${src.about})` : '';
  return `${src.label}: ${ratingText(key, r)}${of}${votes}${about}`;
}
const compactNumber = n => n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n);

// A rating range filter, in the source's own scale.
function ratingFilter(key) {
  const { label, max } = ratingSource(key);
  return { key: `rate_${key}`, label, local: true, rating: key, range: [0, max], step: max <= 5 ? .1 : max <= 10 ? .5 : 5 };
}

// What a sort orders by: the score weighted toward an average one (RANK_PRIOR, out of 100) until it has `trust`
// votes, as IMDb's Top 250 does, so 8.4 from 300 votes doesn't beat 8.3 from two million. `raw` turns that off.
const RANK_PRIOR = 60;
function rankScore(key, r, raw = false) {
  const trust = ratingSource(key)?.trust;
  if (raw || !trust || !r.votes) return r.score;
  return (r.votes * r.score + trust * RANK_PRIOR) / (r.votes + trust);
}

// The local sort and filters in a set of filters: { sort, asc, raw, ranges: [{ key, lo, hi }], keepUnrated }.
// `rank` is the source, then `.asc` for lowest first and `.raw` for no weighting by votes, as in 'imdb.asc.raw'.
function rankSpec(filters) {
  const f = cleanFilters(filters);
  const [sort, ...how] = (f.rank ?? '').split('.');
  const ranges = Object.entries(f).filter(([k]) => filterDef(k).rating).map(([k, v]) => {
    const [lo, hi] = v.split('-').map(Number);
    return { key: filterDef(k).rating, lo: lo || 0, hi: Number.isFinite(hi) ? hi : Infinity };
  });
  return { sort: ratingSource(sort) ? sort : null, asc: how.includes('asc'), raw: how.includes('raw'), ranges, keepUnrated: f.rate_unrated === 'true' };
}
const rankValue = ({ sort, asc, raw }) => [sort, asc && 'asc', raw && 'raw'].filter(Boolean).join('.');
const rankActive = spec => !!(spec?.sort || spec?.ranges.length);
const rankSources = spec => [...new Set([spec.sort, ...spec.ranges.map(r => r.key)].filter(Boolean))];

// entries: [{ ratings }] from ratingsOf. Leaves out those outside a range (or without that rating, unless kept),
// then sorts by the chosen source. Titles without it go last. Equal scores put the more-voted first, then keep their
// original order.
function rankItems(entries, spec) {
  const kept = entries.filter(({ ratings }) => spec.ranges.every(({ key, lo, hi }) => {
    const r = ratings?.[key];
    return r ? r.value >= lo && r.value <= hi : spec.keepUnrated;
  }));
  if (!spec.sort) return kept;
  const dir = spec.asc ? 1 : -1;
  const votes = e => e.ratings?.[spec.sort]?.votes ?? 0;
  const score = e => { const r = e.ratings?.[spec.sort]; return r ? rankScore(spec.sort, r, spec.raw) : undefined; };
  return kept.map((e, i) => [e, i, score(e)]).sort(([a, i, x], [b, j, y]) => {
    if (x === undefined || y === undefined) return x === y ? i - j : x === undefined ? 1 : -1;
    return (x - y) * dir || votes(b) - votes(a) || i - j;
  }).map(([e]) => e);
}

const GRADES = ['None', 'Mild', 'Moderate', 'Severe'];
const parental = (key, label) => ({ key: `parental_${key}`, label, range: [0, 3], grades: GRADES, advancedOnly: true });
const FILTERS = [
  // shortcut: Trakt's "My favorites" option is left out of Genre and Availability, upgrade once Settings can show those favourites.
  { key: 'genres', label: 'Genre', source: 'genres', exclude: true },
  // shortcut: no individual streaming services, because their list returned 403 in the probe. Upgrade if Trakt opens /watchnow/sources.
  { key: 'watchnow', label: 'Availability', options: [{ label: 'Streaming now', value: 'subscriptions' }, { label: 'Free', value: 'free' }, { label: 'All digital releases', value: 'any' }] },
  { key: 'years', label: 'Decade', advancedLabel: 'Released', options: decadeOptions(), range: [1930, 2030] },
  { key: 'runtimes', label: 'Runtime', options: ['0-30', '31-60', '61-90', '91-120'].map(r => ({ label: `${r} min`, value: r })).concat({ label: '121+ min', value: '121-' }), range: [0, 500], unit: ' min' },
  { key: 'ratings', label: 'Trakt rating', advancedLabel: 'Ratings', range: [0, 100], unit: '%', simpleRange: true },
  { key: 'certifications', label: 'Certification', source: 'certifications', exclude: true, options: [
    { label: 'All Ages', value: 'g,tv-y,tv-y7,tv-g' }, { label: 'Parental Guidance', value: 'pg,tv-pg' }, { label: 'Teens', value: 'pg-13,tv-14' }, { label: 'Mature', value: 'r,tv-ma' }, { label: 'Unrated', value: 'nr' },
  ] },
  { key: 'countries', label: 'Region', advancedLabel: 'Country', source: 'countries', options: [
    { label: 'North America', value: 'us,ca' },
    { label: 'Latin America', value: 'mx,br,ar,cl,co,pe,ve,uy,cu' },
    { label: 'Europe', value: 'gb,fr,de,it,es,dk,ie,se,be,ru,no,pl,nl,at,fi,ro,gr,hu,is,ch,cz,ua,pt' },
    { label: 'Middle East', value: 'tr,il,ir,ae,sa,lb,iq,jo,kw,qa' },
    { label: 'Africa', value: 'za,ng,eg,ke,ma,gh,et,dz,tn,sn' },
    { label: 'Asia', value: 'in,jp,kr,hk,cn,tw,th,sg,my,id,ph,vn,pk,bd' },
    { label: 'Oceania', value: 'au,nz' },
  ] },
  { key: 'statuses', label: 'Status', options: [
    { label: 'Released', value: 'returning series,continuing,released' }, { label: 'Upcoming', value: 'upcoming,in production,planned,post production' },
    { label: 'Ended', value: 'ended' }, { label: 'Canceled', value: 'canceled' }, { label: 'Rumored', value: 'rumored' },
  ], multi: ['returning series', 'released', 'continuing', 'upcoming', 'in production', 'post production', 'planned', 'ended', 'canceled', 'rumored'] },
  parental('nudity', 'Nudity'), parental('violence', 'Violence'), parental('profanity', 'Profanity'), parental('alcohol', 'Alcohol'), parental('frightening', 'Frightening'),
  // Asking to see watched titles means not ignoring them, so Yes sends false.
  { key: 'ignore_watched', label: 'Watched', display: true, auth: true, flag: true, options: [{ label: 'Yes', value: 'false' }, { label: 'No', value: 'true' }] },
  { key: 'ignore_watchlisted', label: 'Watchlisted', display: true, auth: true, flag: true, options: [{ label: 'Yes', value: 'false' }, { label: 'No', value: 'true' }] },
  // Local ones: RasenPlay sorts and filters on these itself, over the titles it has loaded. They're never sent to Trakt.
  { key: 'rank', label: 'Sort by rating', local: true, sort: true },
  ...['nanocrowd', 'rasenplay', 'imdb', 'tomatoes', 'popcorn', 'metacritic', 'letterboxd', 'mdblist'].map(ratingFilter),
  { key: 'rate_unrated', label: 'Without that rating', local: true, flag: true, options: [{ label: 'Keep', value: 'true' }] },
  // Advanced's ratings slider also sets these, so they count as one filter.
  { key: 'imdb_ratings', alias: true, range: [0, 10] }, { key: 'rt_meters', alias: true, range: [0, 100] }, { key: 'rt_user_meters', alias: true, range: [0, 100] },
];
const filterDef = key => FILTERS.find(f => f.key === key);

function cleanFilters(filters) {
  const clean = {};
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return clean;
  for (const [key, value] of Object.entries(filters)) {
    const def = filterDef(key);
    if (!def || typeof value !== 'string') continue;
    const valid = def.flag ? /^(true|false)$/.test(value) : /^-?[\w +.-]+(,-?[\w +.-]+)*$/.test(value);
    const fullRange = def.range && value === def.range.join('-');
    if (valid && !fullRange) clean[key] = value;
  }
  return clean;
}

// Commas separate multiple values in Trakt's query strings, so they stay readable.
const filterQuery = filters => Object.entries(cleanFilters(filters)).filter(([k]) => !filterDef(k).local)
  .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ',')}`).join('&');
const filterCount = filters => Object.keys(cleanFilters(filters)).filter(k => !filterDef(k).alias).length;
const addQuery = (path, query) => query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path;

// Whether Simple's controls can show these values. If not, leaving Advanced has to clear them.
function fitsSimple(filters) {
  return Object.entries(cleanFilters(filters)).every(([key, value]) => {
    const def = filterDef(key);
    if (def.local) return true; // shown outside the Simple and Advanced tabs
    if (def.alias || def.advancedOnly) return false;
    if (def.simpleRange) return true;
    if (def.options) return def.options.some(o => o.value === value);
    return !value.includes(',') && !value.startsWith('-');
  });
}

// Where a page starts: back and forward return to the saved spot, anything else opens at the top.
const scrollTarget = (navType, saved) => navType === 'traverse' ? saved ?? 0 : 0;

// The small print on a Recently played card.
function playedNote(p, now = Date.now() / 1000) {
  if (p.duration > 0) {
    if (p.position / p.duration >= 0.95) return 'Finished';
    return `${Math.max(1, Math.round((p.duration - p.position) / 60))} min left`;
  }
  const mins = Math.floor((now - p.updated_at) / 60);
  if (mins < 1) return 'Opened just now';
  if (mins < 60) return `Opened ${mins} min ago`;
  if (mins < 1440) return `Opened ${Math.floor(mins / 60)} h ago`;
  return `Opened ${Math.floor(mins / 1440)} d ago`;
}

// Lays out a word cloud inside a circle, the strongest word in the middle. Each word is sized by its weight and set
// down at the first free spot on a spiral out from the centre; one that fits nowhere is left out.
// Returns { term, x, y, size } in a box `box` units square, with x and y at the word's centre.
function cloudLayout(words, box = 320, { min = 12, max = 40, width = .56 } = {}) {
  const sorted = [...words].filter(w => w.weight > 0).sort((a, b) => b.weight - a.weight);
  if (!sorted.length) return [];
  const top = Math.sqrt(sorted[0].weight);
  const r = box / 2;
  const placed = [];
  const overlaps = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 10 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 8;
  const inside = c => [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([sx, sy]) => Math.hypot(c.x + sx * c.w / 2 - r, c.y + sy * c.h / 2 - r) <= r - 4);
  for (const w of sorted) {
    const size = Math.round(min + (max - min) * Math.sqrt(w.weight) / top);
    const c = { term: w.term, size, w: w.term.length * size * width, h: size * .9, x: r, y: r };
    for (let t = 0; t < 600; t++) {
      const a = t * .35;
      c.x = r + a * 1.6 * Math.cos(a);
      c.y = r + a * 1.1 * Math.sin(a); // flatter than a circle, since words are wide
      if (inside(c) && !placed.some(p => overlaps(c, p))) { placed.push({ ...c }); break; }
    }
  }
  return placed.map(({ term, x, y, size, w, h }) => ({ term, x: Math.round(x), y: Math.round(y), size, w, h }));
}

// Takes one title from each list in turn, so every source shows near the start, and keeps each title once.
// Each list is { from, items }; a title gets `from` naming its source, or 'Both' when both lists have it.
// The title the page is about is left out.
function mergeSimilar(lists, self) {
  const seen = new Map([[`${self.type}:${self.id}`, null]]);
  const out = [];
  for (let i = 0; i < Math.max(0, ...lists.map(l => l.items.length)); i++) {
    for (const { from, items } of lists) {
      const it = items[i];
      if (!it) continue;
      const key = `${it.type}:${it.id}`;
      const kept = seen.get(key);
      if (kept && kept.from !== from) kept.from = 'Both';
      if (seen.has(key)) continue;
      const entry = { ...it, from };
      seen.set(key, entry);
      out.push(entry);
    }
  }
  return out;
}

// Merges saved Home row order and visibility with the current mode's defaults.
function homeRowPrefs(saved, defaults) {
  const byId = new Map((defaults ?? []).map(d => [d.id, d]));
  const out = [];
  const seen = new Set();
  for (const s of Array.isArray(saved) ? saved : []) {
    const d = s && typeof s.id === 'string' ? byId.get(s.id) : null;
    if (!d || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push({ id: d.id, title: d.title, hidden: !!s.hidden });
  }
  for (const d of defaults ?? []) {
    if (!seen.has(d.id)) out.push({ id: d.id, title: d.title, hidden: false });
  }
  return out;
}

// Discover Categories: regional cinema, anime, and popular genres backed by TMDB /discover.
const CATEGORIES = [
  { slug: 'all', label: 'All', about: 'Popular movies and shows across all regions.' },
  { slug: 'hollywood', label: 'Hollywood', about: 'English-language titles from the US.', base: { with_origin_country: 'US', with_original_language: 'en' } },
  { slug: 'bollywood', label: 'Bollywood', about: 'Hindi cinema and series from India.', base: { with_origin_country: 'IN', with_original_language: 'hi' } },
  { slug: 'south-indian', label: 'South Indian', about: 'Tamil, Telugu, Malayalam, and Kannada titles.', base: { with_origin_country: 'IN', with_original_language: 'ta|te|ml|kn' } },
  { slug: 'bangla', label: 'Bangla Cinema', about: 'Bengali movies and series.', base: { with_original_language: 'bn' } },
  { slug: 'anime', label: 'Anime', about: 'Japanese animation.', base: { with_genres: '16', with_original_language: 'ja' } },
  { slug: 'korean', label: 'Korean', about: 'Korean movies and K-dramas.', base: { with_original_language: 'ko' } },
  { slug: 'world', label: 'World Cinema', about: 'International non-English titles.', base: { with_original_language: 'fr|es|de|it|pt|tr|ru|zh|ja|ko|hi|bn' } },
  { slug: 'top-rated', label: 'Top Rated', about: 'Highest-rated titles with strong vote counts.', base: { sort_by: 'vote_average.desc', 'vote_count.gte': '200' } },
  { slug: 'action', label: 'Action', about: 'Action and adventure.', movie: { with_genres: '28' }, tv: { with_genres: '10759' } },
  { slug: 'comedy', label: 'Comedy', about: 'Comedies.', base: { with_genres: '35' } },
  { slug: 'crime', label: 'Crime', about: 'Crime and detective stories.', base: { with_genres: '80' } },
  { slug: 'drama', label: 'Drama', about: 'Drama.', base: { with_genres: '18' } },
  { slug: 'mystery', label: 'Horror & Mystery', about: 'Horror movies and mystery series.', movie: { with_genres: '27' }, tv: { with_genres: '9648' } },
  { slug: 'sci-fi', label: 'Sci-Fi & Fantasy', about: 'Science fiction and fantasy.', movie: { with_genres: '878|14' }, tv: { with_genres: '10765' } },
  { slug: 'documentary', label: 'Documentary', about: 'Documentaries and docuseries.', base: { with_genres: '99' } },
];

function categoryQuery(slug, type, page = 1) {
  const cat = CATEGORIES.find(c => c.slug === slug) ?? CATEGORIES[0];
  return {
    sort_by: 'popularity.desc',
    include_adult: 'false',
    page: String(page),
    ...(cat.base ?? {}),
    ...(type === 'tv' ? cat.tv : cat.movie),
  };
}

// TMDB /discover caps total_results at 20,001 (20,000+) per query; formats 'all' as ∞ and caps display at 40,000+.
function formatCategoryTotal(totals, slug = '') {
  if (slug === 'all') return '∞';
  const TMDB_CAP = 20001;
  let sum = 0;
  let capped = false;
  for (const t of totals) {
    const n = Number(t) || 0;
    if (n >= TMDB_CAP) { sum += 20000; capped = true; }
    else sum += n;
  }
  if (sum > 40000 || (sum === 40000 && capped)) return '40,000+';
  return sum > 0 ? `${sum.toLocaleString()}${capped ? '+' : ''}` : '';
}

// Builds a Trakt share URL for non-private lists (prefers Trakt's share_link when provided).
function listShareUrl(list, fallbackOwnerSlug = '') {
  if (!list || list.privacy === 'private') return null;
  if (typeof list.share_link === 'string' && list.share_link.startsWith('https://')) return list.share_link;
  const owner = list.user?.ids?.slug || fallbackOwnerSlug;
  const slug = list.ids?.slug;
  if (owner && slug) return `https://app.trakt.tv/users/${encodeURIComponent(owner)}/lists/${encodeURIComponent(slug)}`;
  if (list.ids?.trakt) return `https://app.trakt.tv/lists/${+list.ids.trakt}`;
  return null;
}

// Indexes Trakt /calendars/my/shows entries for today by show TMDB id.
function airingTodayMap(items) {
  const map = new Map();
  for (const x of items ?? []) {
    const id = x?.show?.ids?.tmdb;
    const ep = x?.episode;
    if (!id || !ep || ep.season === undefined || ep.number === undefined) continue;
    const key = Number(id);
    if (!Number.isInteger(key) || key <= 0) continue;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        season: ep.season,
        number: ep.number,
        title: ep.title ?? '',
        label: `S${ep.season}E${ep.number}`,
        count: 1,
      });
    } else {
      existing.count += 1;
    }
  }
  return map;
}

const LANG_ALIASES = {
  hi: ['hi', 'hin', 'hindi', 'हिन्दी'],
  en: ['en', 'eng', 'english'],
  bn: ['bn', 'ben', 'bengali', 'bangla', 'বাংলা'],
  ta: ['ta', 'tam', 'tamil', 'தமிழ்'],
  te: ['te', 'tel', 'telugu', 'తెలుగు'],
  ml: ['ml', 'mal', 'malayalam', 'മലയാളം'],
  kn: ['kn', 'kan', 'kannada', 'ಕನ್ನಡ'],
  ja: ['ja', 'jpn', 'japanese', '日本語'],
  ko: ['ko', 'kor', 'korean', '한국어'],
  es: ['es', 'spa', 'spanish', 'español'],
  fr: ['fr', 'fre', 'fra', 'french', 'français'],
  de: ['de', 'ger', 'deu', 'german', 'deutsch'],
  it: ['it', 'ita', 'italian', 'italiano'],
  pt: ['pt', 'por', 'portuguese', 'português'],
  zh: ['zh', 'chi', 'zho', 'cmn', 'chinese', 'mandarin', 'cantonese'],
  ru: ['ru', 'rus', 'russian', 'русский'],
  tr: ['tr', 'tur', 'turkish', 'türkçe'],
  ar: ['ar', 'ara', 'arabic', 'العربية'],
};
const REGIONAL_IN_LANGS = new Set(['ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu']);
function langAliases(code, detail) {
  const c = String(code ?? '').toLowerCase().trim();
  if (!c) return [];
  const out = [...(LANG_ALIASES[c] ?? [c])];
  for (const s of detail?.spoken_languages ?? []) {
    if (String(s?.iso_639_1 ?? '').toLowerCase() !== c) continue;
    for (const n of [s.english_name, s.name]) {
      const v = String(n ?? '').toLowerCase().trim();
      if (v && !out.includes(v)) out.push(v);
    }
  }
  return out;
}
// Picks default player audio candidates from TMDB metadata and keeps English as default subtitles.
function playerMediaPrefs(detail) {
  const orig = String(detail?.original_language ?? '').toLowerCase().trim();
  const countries = [
    ...(detail?.origin_country ?? []),
    ...((detail?.production_countries ?? []).map(c => c?.iso_3166_1)),
  ].map(c => String(c ?? '').toUpperCase());
  const spoken = (detail?.spoken_languages ?? []).map(s => String(s?.iso_639_1 ?? '').toLowerCase()).filter(Boolean);
  const bollywood = orig === 'hi' || (countries.includes('IN') && spoken.includes('hi') && (!orig || !REGIONAL_IN_LANGS.has(orig)));
  let audio;
  if (bollywood) {
    audio = [...new Set([...langAliases('hi', detail), 'original'])];
  } else if (orig === 'en' || (!orig && countries.some(c => ['US', 'GB', 'CA', 'AU', 'NZ'].includes(c)))) {
    audio = langAliases('en', detail);
  } else {
    audio = [...new Set([...langAliases(orig, detail), 'original', ...LANG_ALIASES.en])];
  }
  return { audio, subtitle: [...LANG_ALIASES.en] };
}

if (typeof module !== 'undefined') module.exports = { rankScore, rankValue, RATING_SOURCES, ratingSource, freeRating, ratingsOf, ratingText, ratingTitle, compactNumber, rankSpec, rankActive, rankSources, rankItems, mergeSimilar, cloudLayout, validProgress, playedNote, historyBody, youtubeKey, pickTrailer, newestCredits, newestTmdbCredits, homeRowPrefs, CATEGORIES, categoryQuery, formatCategoryTotal, listShareUrl, airingTodayMap, playerMediaPrefs, isEpisodeReleased, mergeEpisodeAirTimes, isoDate, shortDate, fullDate, addDays, weekStart, sortValue, hasEnded, sortLists, exactFirst, streakFrom, weekHeatmap, durationText, recentMonths, mergeContinue, nextEpisodeMap, startWatching, runtimeText, statusTag, navFor, modeOf, scopedKey, GLOBAL_PREFS, FILTERS, decadeOptions, cleanFilters, filterQuery, filterCount, addQuery, fitsSimple, scrollTarget, DEFAULT_SOURCES, QUALITIES, qualityOf, RACE_MAX_SERVERS, MOBILE_RACE_SERVERS, isMobileAgent, raceLimit, RACE_TIMEOUT_MS, raceTargets, raceEarlyDone, esc, safeDecode, parseSources, formatSources, fillTemplate, buildServer, splitServer, serverAfterRemove, betterServer, MOVIE_STRUCTURES, TV_STRUCTURES, episodeAfter, norm, normTmdb };
