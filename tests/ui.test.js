// Run: node --test tests/ui.test.js
const test = require('node:test');
const assert = require('node:assert');
const { rankScore, rankValue, RATING_SOURCES, ratingsOf, ratingText, ratingTitle, compactNumber, rankSpec, rankActive, rankSources, rankItems, validProgress, playedNote, historyBody, youtubeKey, pickTrailer, newestCredits, newestTmdbCredits, homeRowPrefs, CATEGORIES, categoryQuery, formatCategoryTotal, listShareUrl, isoDate, shortDate, fullDate, addDays, weekStart, sortValue, hasEnded, sortLists, exactFirst, streakFrom, weekHeatmap, durationText, recentMonths, mergeContinue, nextEpisodeMap, startWatching, runtimeText, statusTag, navFor, modeOf, scopedKey, FILTERS, decadeOptions, cleanFilters, filterQuery, filterCount, addQuery, fitsSimple, scrollTarget, DEFAULT_SOURCES, QUALITIES, qualityOf, RACE_MAX_SERVERS, RACE_TIMEOUT_MS, raceTargets, raceEarlyDone, esc, safeDecode, parseSources, formatSources, fillTemplate, buildServer, splitServer, serverAfterRemove, betterServer, MOVIE_STRUCTURES, TV_STRUCTURES, episodeAfter, norm, normTmdb } = require('../ui/lib.js');

test('norm', () => {
  const ids = { trakt: 1, tmdb: 272 };
  assert.deepEqual(norm({ watchers: 5, movie: { title: 'B', year: 2005, ids } }), { type: 'movie', id: 272, title: 'B', year: 2005 });
  assert.deepEqual(norm({ type: 'show', show: { title: 'S', year: 2008, ids } }).type, 'tv');
  assert.deepEqual(norm({ title: 'P', year: 1, ids }, 'show'), { type: 'tv', id: 272, title: 'P', year: 1 });
  assert.equal(norm({ movie: { title: 'x', ids: { trakt: 2 } } }), null); // no TMDB id
  assert.equal(norm({ title: 'x', ids }), null); // bare item without a type
  assert.equal(norm(null, 'movie'), null);
  // /media/popular: bare items with no type
  assert.equal(norm({ title: 'S', ids, aired_episodes: 12 }, 'movie').type, 'tv');
  assert.equal(norm({ title: 'M', ids }, 'movie').type, 'movie');
  // extended=full, on each shape a list can return
  assert.deepEqual(norm({ watchers: 1, movie: { title: 'M', year: 2010, ids, runtime: 148, released: '2010-07-16', rating: 8.4, genres: ['sci-fi'], after_credits: true } }),
    { type: 'movie', id: 272, title: 'M', year: 2010, runtime: 148, released: '2010-07-16', rating: 8.4, genres: ['sci-fi'], postCredits: true });
  assert.deepEqual(norm({ list_count: 2, show: { title: 'S', year: 2008, ids, aired_episodes: 62, first_aired: '2008-01-20T00:00:00.000Z' } }),
    { type: 'tv', id: 272, title: 'S', year: 2008, episodes: 62, released: '2008-01-20T00:00:00.000Z' });
  assert.equal(norm({ movie: { title: 'M', ids, genres: [], after_credits: false } }).genres, undefined);
  assert.equal(norm({ movie: { title: 'M', ids, after_credits: false } }).postCredits, undefined);
  // recommendations, history and calendar items
  assert.equal(norm({ movie: { title: 'M', ids }, score: 1, sources: [] }).type, 'movie');
  assert.equal(norm({ id: 9, watched_at: 't', action: 'watch', type: 'episode', episode: { ids: {} }, show: { title: 'S', ids } }).type, 'tv');
  assert.equal(norm({ first_aired: 't', episode: { ids: {} }, show: { title: 'S', ids } }).title, 'S');
});

test('normTmdb normalizes TMDB list and multi-search items', () => {
  assert.deepEqual(normTmdb({ id: 27205, media_type: 'movie', title: 'Inception', release_date: '2010-07-16' }),
    { type: 'movie', id: 27205, title: 'Inception', year: 2010, released: '2010-07-16' });
  assert.deepEqual(normTmdb({ id: 1396, name: 'Breaking Bad', first_air_date: '2008-01-20' }),
    { type: 'tv', id: 1396, title: 'Breaking Bad', year: 2008, released: '2008-01-20' });
  assert.equal(normTmdb({ id: 1, media_type: 'person', name: 'Someone' }), null);
  assert.equal(normTmdb(null, 'movie'), null);
});

test('dates for calendars and cards', () => {
  assert.equal(isoDate(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(shortDate(''), '');
  assert.equal(shortDate('2026-11-03'), 'Nov 3'); // a plain date doesn't shift with the timezone
  assert.match(shortDate('2026-11-03T12:00:00.000Z'), /^Nov [34]$/);
});

test('calendar date arithmetic', () => {
  assert.equal(addDays('2026-11-03', 7), '2026-11-10');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(weekStart('2026-11-03'), '2026-11-02'); // Tuesday
  assert.equal(weekStart('2026-11-02'), '2026-11-02'); // Monday stays
  assert.equal(weekStart('2026-11-08'), '2026-11-02'); // Sunday belongs to the week before it
  assert.equal(fullDate('2026-11-03'), 'Nov 3, 2026');
  assert.equal(fullDate(null), '');
});

test('sortValue shows what the list is sorted by', () => {
  const x = { rank: 4, listed_at: '2026-01-05', movie: { runtime: 148, rating: 8.4, released: '2010-07-16' } };
  assert.equal(sortValue(x, 'added'), 'Jan 5, 2026');
  assert.equal(sortValue(x, 'runtime'), '2h 28m');
  assert.equal(sortValue(x, 'my_rating', 8), '8/10');
  assert.equal(sortValue(x, 'my_rating'), undefined);
  assert.equal(sortValue(x, 'released'), 'Jul 16, 2010');
  assert.equal(sortValue(x, 'rank'), '#4');
  // These keep the rating.
  for (const by of ['', 'title', 'percentage']) assert.equal(sortValue(x, by), undefined);
  assert.equal(sortValue({ show: {} }, 'released'), undefined);
});

test('hasEnded and sortLists', () => {
  assert.ok(hasEnded('ended') && hasEnded('canceled'));
  assert.ok(!hasEnded('returning series') && !hasEnded(undefined));
  const a = { name: 'B', updated_at: '2026-01-01', created_at: '2026-03-01' };
  const b = { name: 'A', updated_at: '2026-02-01', created_at: '2026-01-01' };
  assert.deepEqual(sortLists([a, b], 'rank'), [a, b]);
  assert.deepEqual(sortLists([a, b], 'name'), [b, a]);
  assert.deepEqual(sortLists([a, b], 'updated'), [b, a]);
  assert.deepEqual(sortLists([a, b], 'created'), [a, b]);
});

test('exactFirst moves true title matches up and keeps the rest in order', () => {
  const near = { movie: { title: 'Heat Wave' } };
  const exact = { show: { title: 'HEAT' } };
  const other = { movie: { title: 'Hot' } };
  assert.deepEqual(exactFirst([near, other, exact], 'heat'), [exact, near, other]);
  assert.deepEqual(exactFirst([{ person: {} }], 'x'), [{ person: {} }]);
});

test('streakFrom counts days ending today or yesterday', () => {
  const today = '2026-11-03';
  assert.equal(streakFrom(['2026-11-03', '2026-11-02', '2026-11-01'], today), 3);
  assert.equal(streakFrom(['2026-11-02', '2026-11-01'], today), 2); // today isn't over yet
  assert.equal(streakFrom(['2026-11-01', '2026-10-31'], today), 0); // yesterday was missed
  assert.equal(streakFrom(['2026-11-03', '2026-11-01'], today), 1); // a gap ends it
  assert.equal(streakFrom(['2026-03-01', '2026-02-28'], '2026-03-01'), 2); // across a month
  assert.equal(streakFrom([], today), 0);
});

test('weekHeatmap marks the last seven days, today last', () => {
  assert.deepEqual(weekHeatmap(['2026-11-03', '2026-10-28', '2026-10-27'], '2026-11-03'), [true, false, false, false, false, false, true]); // Oct 27 is too old to show
  assert.deepEqual(weekHeatmap([], '2026-11-03'), Array(7).fill(false));
});

test('durationText and recentMonths', () => {
  assert.equal(durationText(0), '0m');
  assert.equal(durationText(undefined), '0m');
  assert.equal(durationText(45), '45m');
  assert.equal(durationText(125), '2h 5m');
  assert.equal(durationText(1440), '1d');
  assert.equal(durationText(1440 + 125), '1d 2h');
  assert.deepEqual(recentMonths([{ month: '2026-01', plays: 4 }, { month: '2025-12', plays: 2 }, { month: '2020-01', plays: 9 }], '2026-02-10', 3),
    [{ month: '2025-12', plays: 2 }, { month: '2026-01', plays: 4 }, { month: '2026-02', plays: 0 }]);
});

test('youtubeKey only takes YouTube video addresses', () => {
  for (const u of ['https://www.youtube.com/watch?v=abc-_1', 'https://youtube.com/watch?v=abc-_1&t=4', 'https://m.youtube.com/watch?list=x&v=abc-_1', 'https://youtu.be/abc-_1', 'https://www.youtube.com/embed/abc-_1?rel=0']) assert.equal(youtubeKey(u), 'abc-_1', u);
  for (const u of ['http://www.youtube.com/watch?v=abc', 'https://evil.test/watch?v=abc', 'https://youtube.com.evil.test/watch?v=abc', 'https://www.youtube.com/watch?v=a"b', 'https://www.youtube.com/channel/abc', '', null, undefined]) assert.equal(youtubeKey(u), null, u);
});

test('pickTrailer prefers an official trailer', () => {
  const v = (key, type, official, site = 'YouTube') => ({ key, type, official, site });
  assert.equal(pickTrailer([v('c', 'Clip', true), v('t', 'Teaser', true), v('u', 'Trailer', false), v('o', 'Trailer', true)]).key, 'o');
  assert.equal(pickTrailer([v('t', 'Teaser', false), v('u', 'Trailer', false)]).key, 'u');
  assert.equal(pickTrailer([v('t', 'Teaser', true)]).key, 't');
  assert.equal(pickTrailer([v('c', 'Clip', true), v('f', 'Featurette', true)]), null);
  assert.equal(pickTrailer([v('v', 'Trailer', true, 'Vimeo'), v('a"b', 'Trailer', true)]), null);
  assert.equal(pickTrailer(undefined), null);
});

test('mergeContinue puts the most recent first', () => {
  const show = { show: {}, progress: { last_watched_at: '2026-01-02T00:00:00Z' } };
  const movie = { movie: {}, paused_at: '2026-01-03T00:00:00Z' };
  const older = { show: {}, progress: { last_watched_at: '2025-12-01T00:00:00Z' } };
  assert.deepEqual(mergeContinue([older, show], [movie]), [movie, show, older]);
  assert.deepEqual(mergeContinue([], []), []);
});

test('startWatching hides what is unreleased or already started', () => {
  const out = { movie: { released: '2020-01-01', ids: { tmdb: 1 } } };
  const soon = { movie: { released: '2099-01-01', ids: { tmdb: 2 } } };
  const noDate = { movie: { ids: { tmdb: 3 } } };
  const newShow = { show: { first_aired: '2020-01-01T00:00:00.000Z', ids: { tmdb: 4 } } };
  const started = { show: { first_aired: '2020-01-01T00:00:00.000Z', ids: { tmdb: 5 } } };
  assert.deepEqual(startWatching([out, soon, noDate, newShow, started], '2026-11-03', new Set([5])), [out, newShow]);
});

test('nextEpisodeMap ignores watchlisted shows that were never played', () => {
  const progress = (id, extra) => ({ show: { ids: { tmdb: id } }, progress: { completed: 0, last_watched_at: null, stats: { play_count: 0 }, next_episode: { season: 1, number: 1 }, ...extra } });
  const watchlisted = progress(1, {});
  const watched = progress(2, { completed: 1, last_watched_at: '2026-01-01T00:00:00.000Z', stats: { play_count: 1 }, next_episode: { season: 1, number: 2 } });
  const played = progress(3, { last_watched_at: '2026-02-01T00:00:00.000Z', next_episode: { season: 2, number: 5 } });
  const done = progress(4, { completed: 3, last_watched_at: '2026-01-01T00:00:00.000Z', next_episode: null });
  const reset = progress(5, { completed: 1, last_watched_at: '2026-01-01T00:00:00.000Z', reset_at: '2026-02-01T00:00:00.000Z' });
  assert.deepEqual([...nextEpisodeMap([watchlisted, watched, played, done, reset])], [[2, [1, 2]], [3, [2, 5]]]);
  assert.deepEqual([...nextEpisodeMap(null)], []);
});

test('historyBody says what was watched and when', () => {
  assert.deepEqual(historyBody({ type: 'movie', id: 1 }), { movies: [{ ids: { tmdb: 1 } }] });
  assert.deepEqual(historyBody({ type: 'movie', id: 1 }, 'released'), { movies: [{ ids: { tmdb: 1 }, watched_at: 'released' }] });
  assert.deepEqual(historyBody({ type: 'tv', id: 2 }), { shows: [{ ids: { tmdb: 2 } }] });
  assert.deepEqual(historyBody({ type: 'tv', id: 2, season: 0, episode: 3 }, '2026-01-01T00:00:00.000Z'),
    { shows: [{ ids: { tmdb: 2 }, seasons: [{ number: 0, episodes: [{ number: 3, watched_at: '2026-01-01T00:00:00.000Z' }] }] }] });
});


test('newestCredits sorts and removes repeats', () => {
  const m = (id, year) => ({ movie: { year, ids: { tmdb: id } } });
  assert.deepEqual(newestCredits([m(1, 2000), m(2, 2020), m(1, 2000), { movie: { year: 2030, ids: {} } }, m(3)]).map(x => x.movie.ids.tmdb), [2, 1, 3]);
  assert.deepEqual(newestCredits(undefined), []);
});

test('runtimeText', () => {
  assert.equal(runtimeText(148), '2h 28m');
  assert.equal(runtimeText(45), '45m');
  assert.equal(runtimeText(120), '2h');
  assert.equal(runtimeText(0), '');
  assert.equal(runtimeText(undefined), '');
});

test('statusTag shows only the most important status', () => {
  assert.equal(statusTag({}), '');
  assert.equal(statusTag({ watchlisted: true }), 'Watchlist');
  assert.equal(statusTag({ postCredits: true, watchlisted: true }), 'Post-credits');
  assert.equal(statusTag({ started: true, watchlisted: true }), 'Started');
  assert.equal(statusTag({ watched: true, started: true, watchlisted: true }), 'Watched');
  assert.equal(statusTag({ dropped: true, watched: true }), 'Dropped');
  assert.equal(statusTag({ watched: false, watchlisted: false }), '');
});

const show = {
  seasons: [{ season_number: 0, episode_count: 3 }, { season_number: 1, episode_count: 2 }, { season_number: 2, episode_count: 2 }],
  last_episode_to_air: { season_number: 2, episode_number: 1 },
};

test('esc', () => assert.equal(esc(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;'));

const source = (extra = '') => `Home | https://h/m/{tmdb_id} | https://h/t/{tmdb_id}/{season}/{episode}${extra}`;

test('parseSources', () => {
  assert.deepEqual(parseSources(` ${source()} \n\n`),
    [{ name: 'Home', movie: 'https://h/m/{tmdb_id}', tv: 'https://h/t/{tmdb_id}/{season}/{episode}' }]);
  assert.throws(() => parseSources('X | http://h/{tmdb_id} | https://h/{tmdb_id}'), /Bad source/);
  assert.throws(() => parseSources('X | https://h/m | https://h/{tmdb_id}'), /Bad source/);
  assert.throws(() => parseSources('X | https://h/{tmdb_id}'), /Bad source/);
  assert.throws(() => parseSources('X | javascript:alert(1) | https://h/{tmdb_id}'), /Bad source/);
  assert.throws(() => parseSources(`${'N'.repeat(51)} | https://h/{tmdb_id} | https://h/t/{tmdb_id}/{season}/{episode}`), /Bad source/);
  assert.throws(() => parseSources(source(` | ${'n'.repeat(81)}`)), /at most 80 characters/);
});

test('per-server note and accent', () => {
  const base = { name: 'Home', movie: 'https://h/m/{tmdb_id}', tv: 'https://h/t/{tmdb_id}/{season}/{episode}' };
  assert.deepEqual(parseSources(source(' | 4K, faster | #12AB34')), [{ ...base, note: '4K, faster', accent: '#12ab34' }]);
  assert.deepEqual(parseSources(source(' | #123456')), [{ ...base, accent: '#123456' }]);
  assert.deepEqual(parseSources(source(' | Only a note')), [{ ...base, note: 'Only a note' }]);
  assert.throws(() => parseSources(source(' | note | red')), /Bad accent/);
  assert.throws(() => parseSources(source(' | note | #12345')), /Bad accent/);
  assert.throws(() => parseSources(source(' | note | #123456 | extra')), /Bad source/);
});

test('formatSources round-trips note and accent', () => {
  const list = [
    { name: 'A', movie: 'https://a/{tmdb_id}', tv: 'https://a/{tmdb_id}', note: 'Best picture', accent: '#123456' },
    { name: 'B', movie: 'https://b/{tmdb_id}', tv: 'https://b/{tmdb_id}', accent: '#abcdef' },
    { name: 'C', movie: 'https://c/{tmdb_id}', tv: 'https://c/{tmdb_id}', note: 'No accent' },
    { name: 'D', movie: 'https://d/{tmdb_id}', tv: 'https://d/{tmdb_id}' },
  ];
  assert.deepEqual(parseSources(formatSources(list)), list);
});

test('fillTemplate', () => {
  assert.equal(fillTemplate('https://h/tv/{tmdb_id}/{season}/{episode}', { tmdb_id: 1396, season: 1, episode: 2 }), 'https://h/tv/1396/1/2');
  assert.equal(fillTemplate('https://h/{tmdb_id}', { tmdb_id: 'a/b?c' }), 'https://h/a%2Fb%3Fc');
});

const form = (extra = {}) => ({ link: 'https://www.h.test', movie: '/movie/{tmdb_id}', tv: '/tv/{tmdb_id}/{season}/{episode}', ...extra });

test('buildServer needs only the link and the structures', () => {
  assert.deepEqual(buildServer(form()), { name: 'h.test', movie: 'https://www.h.test/movie/{tmdb_id}', tv: 'https://www.h.test/tv/{tmdb_id}/{season}/{episode}' });
  assert.deepEqual(buildServer(form({ link: ' https://h.test/api/ ', movie: 'm/{tmdb_id}', tv: '?id={tmdb_id}&s={season}&e={episode}', name: ' Home ', note: ' 4K ', accent: '#12AB34' })),
    { name: 'Home', movie: 'https://h.test/api/m/{tmdb_id}', tv: 'https://h.test/api?id={tmdb_id}&s={season}&e={episode}', note: '4K', accent: '#12ab34' });
});

test('buildServer rejects bad input with a helpful message', () => {
  for (const link of ['', 'h.test', 'not a url']) assert.throws(() => buildServer(form({ link })), /Enter the server link/);
  assert.throws(() => buildServer(form({ link: 'http://h.test' })), /must start with https/);
  for (const link of ['https://h.test/movie/{tmdb_id}', 'https://h.test?a=1', 'https://h.test#x']) assert.throws(() => buildServer(form({ link })), /only the address/);
  assert.throws(() => buildServer(form({ movie: '' })), /movie structure is required/);
  assert.throws(() => buildServer(form({ tv: '/tv/{tmdb_id}/{season}' })), /needs \{episode\}/);
  assert.throws(() => buildServer(form({ movie: '/movie/{id}' })), /can't use \{id\}/);
  assert.throws(() => buildServer(form({ movie: '/movie/{tmdb_id}/{season}' })), /can't use \{season\}/);
  assert.throws(() => buildServer(form({ movie: 'javascript:alert({tmdb_id})' })), /path or an https/);
  assert.throws(() => buildServer(form({ movie: 'http://h.test/{tmdb_id}' })), /path or an https/);
  assert.throws(() => buildServer(form({ movie: '/a b/{tmdb_id}' })), /spaces or \|/);
  assert.throws(() => buildServer(form({ name: 'a|b' })), /can't contain \|/);
  assert.throws(() => buildServer(form({ name: 'N'.repeat(51) })), /at most 50 characters/);
  assert.throws(() => buildServer(form({ note: 'n'.repeat(81) })), /at most 80 characters/);
  assert.throws(() => buildServer(form({ accent: 'red' })), /hex colour/);
});

test('saved servers survive the text format and the edit form', () => {
  const server = buildServer(form({ name: 'Home', note: 'Fast', accent: '#123456' }));
  assert.deepEqual(parseSources(formatSources([server])), [server]);
  assert.deepEqual(buildServer({ ...splitServer(server), name: server.name, note: server.note, accent: server.accent }), server);
  assert.deepEqual(splitServer(server), { link: 'https://www.h.test', movie: '/movie/{tmdb_id}', tv: '/tv/{tmdb_id}/{season}/{episode}' });
  const twoHosts = { movie: 'https://a.test/{tmdb_id}', tv: 'https://a.test.evil/{tmdb_id}/{season}/{episode}' };
  assert.deepEqual(splitServer(twoHosts), { link: 'https://a.test', movie: '/{tmdb_id}', tv: twoHosts.tv });
  assert.equal(buildServer({ ...splitServer(twoHosts) }).tv, twoHosts.tv);
});

test('every suggested structure is valid and names no host', () => {
  for (const movie of MOVIE_STRUCTURES) assert.ok(buildServer(form({ movie })).movie.startsWith('https://www.h.test'));
  for (const tv of TV_STRUCTURES) assert.ok(buildServer(form({ tv })).tv.startsWith('https://www.h.test'));
});

test('the default server follows the list when one is removed', () => {
  assert.equal(serverAfterRemove(2, 0), 1);
  assert.equal(serverAfterRemove(0, 2), 0);
  assert.equal(serverAfterRemove(2, 2), 0);
});

test('validProgress trusts only sensible reports from player frames', () => {
  assert.deepEqual(validProgress({ t: 600, d: 2400 }, 47), { t: 600, d: 2400 });
  assert.deepEqual(validProgress({ t: 0, d: 300 }), { t: 0, d: 300 });
  assert.equal(validProgress({ t: 10, d: 30 }), null); // shorter than a minute
  assert.equal(validProgress({ t: 10, d: 600 }, 47), null); // 10 minutes in a 47-minute title: an ad
  assert.equal(validProgress({ t: 900, d: 600 }), null);
  assert.equal(validProgress({ t: -1, d: 600 }), null);
  for (const bad of [null, undefined, 'x', {}, { t: '1', d: '600' }, { t: NaN, d: 600 }, { t: 1, d: Infinity }]) assert.equal(validProgress(bad), null);
});

test('navFor picks the rail items for a route', () => {
  assert.deepEqual(navFor(''), ['']);
  assert.deepEqual(navFor('discover'), ['discover']);
  assert.deepEqual(navFor('discover', 'trending'), ['discover/trending', 'discover']);
  assert.deepEqual(navFor('discover', 'recommended'), ['discover/recommended', '']);
  assert.deepEqual(navFor('discover', 'vibes'), ['discover/vibes', 'discover']);
  assert.deepEqual(navFor('progress'), ['progress', '']);
  assert.deepEqual(navFor('list'), ['lists']);
  assert.deepEqual(navFor('lists', 'shared'), ['lists/shared', 'lists']);
  assert.deepEqual(navFor('watchlist'), ['watchlist']);
  assert.deepEqual(navFor('history'), ['history']);
  assert.deepEqual(navFor('users'), ['settings']);
  for (const page of ['title', 'play', 'shows', 'movies', 'nope', 'constructor']) assert.deepEqual(navFor(page), []);
});

test('modeOf falls back to Media', () => {
  for (const m of ['media', 'show', 'movie']) assert.equal(modeOf(m), m);
  for (const m of [null, undefined, 'tv', 'constructor']) assert.equal(modeOf(m), 'media');
});

test('cleanFilters keeps only known, well-formed filters', () => {
  assert.deepEqual(cleanFilters({ genres: 'action,-drama', nope: 'x', years: '1990-1999', runtimes: 5, ignore_watched: 'maybe', statuses: 'in production' }),
    { genres: 'action,-drama', years: '1990-1999', statuses: 'in production' });
  for (const bad of [null, undefined, 'x', 3, []]) assert.deepEqual(cleanFilters(bad), {});
  assert.deepEqual(cleanFilters({ genres: '"><script>' }), {});
  // A slider at full range means no filter.
  assert.deepEqual(cleanFilters({ ratings: '0-100', years: '1930-2030', runtimes: '0-500', parental_nudity: '0-3' }), {});
  assert.deepEqual(cleanFilters({ ratings: '50-100', parental_nudity: '0-1' }), { ratings: '50-100', parental_nudity: '0-1' });
});

test('filterQuery builds the query the API takes', () => {
  assert.equal(filterQuery({}), '');
  assert.equal(filterQuery({ genres: 'action,-drama', years: '2020-2029' }), 'genres=action,-drama&years=2020-2029');
  assert.equal(filterQuery({ statuses: 'returning series,continuing' }), 'statuses=returning%20series,continuing');
  assert.equal(filterQuery({ ignore_watched: 'true', bad: '1' }), 'ignore_watched=true');
  assert.equal(addQuery('/movies/trending', 'a=1'), '/movies/trending?a=1');
  assert.equal(addQuery('/movies/trending?limit=30', 'a=1'), '/movies/trending?limit=30&a=1');
  assert.equal(addQuery('/movies/trending', ''), '/movies/trending');
});

test('filterCount counts what the person set', () => {
  assert.equal(filterCount({}), 0);
  assert.equal(filterCount({ genres: 'action', years: '2020-2029' }), 2);
  assert.equal(filterCount({ ratings: '50-100', imdb_ratings: '5-10', rt_meters: '50-100', rt_user_meters: '50-100' }), 1, "Advanced's rating slider sets four params");
  assert.equal(filterCount({ ratings: '0-100' }), 0);
});

test('fitsSimple spots filters only Advanced can show', () => {
  assert.equal(fitsSimple({ genres: 'action', certifications: 'pg,tv-pg', years: '1990-1999', ratings: '50-100', ignore_watched: 'true' }), true);
  assert.equal(fitsSimple({ genres: 'action,drama' }), false);
  assert.equal(fitsSimple({ genres: '-drama' }), false);
  assert.equal(fitsSimple({ certifications: 'pg' }), false);
  assert.equal(fitsSimple({ years: '1955-1972' }), false);
  assert.equal(fitsSimple({ parental_violence: '0-1' }), false);
  assert.equal(fitsSimple({ imdb_ratings: '5-10' }), false);
});

test('filter definitions are complete', () => {
  assert.deepEqual(decadeOptions(2026).slice(0, 3), [{ label: 'This year', value: '2026' }, { label: '2020s', value: '2020-2029' }, { label: '2010s', value: '2010-2019' }]);
  assert.equal(decadeOptions(2026).at(-1).value, '1960-1969');
  for (const f of FILTERS) {
    assert.ok(f.alias || f.label, f.key);
    for (const o of f.options ?? []) assert.deepEqual(cleanFilters({ [f.key]: o.value }), { [f.key]: o.value }, `${f.key} option ${o.label}`);
  }
  assert.ok(!FILTERS.some(f => f.key === 'status'), 'the API only honours statuses');
});

test('scrollTarget restores only on back and forward', () => {
  assert.equal(scrollTarget('traverse', 640), 640);
  assert.equal(scrollTarget('traverse', undefined), 0);
  assert.equal(scrollTarget('push', 640), 0);
  assert.equal(scrollTarget('replace', 640), 0);
});

test('playedNote', () => {
  const now = 1_000_000;
  assert.equal(playedNote({ position: 600, duration: 2400 }, now), '30 min left');
  assert.equal(playedNote({ position: 2395, duration: 2400 }, now), 'Finished');
  assert.equal(playedNote({ position: 0, duration: 0, updated_at: now }, now), 'Opened just now');
  assert.equal(playedNote({ position: 0, duration: 0, updated_at: now - 300 }, now), 'Opened 5 min ago');
  assert.equal(playedNote({ position: 0, duration: 0, updated_at: now - 7200 }, now), 'Opened 2 h ago');
  assert.equal(playedNote({ position: 0, duration: 0, updated_at: now - 172800 }, now), 'Opened 2 d ago');
});

// The README, TERMS.md and the website all state this, so a bundled server fails CI.
test('RasenPlay ships with no video servers', () => assert.deepEqual(DEFAULT_SOURCES, []));

test('preferred quality is 1080p unless chosen', () => {
  assert.deepEqual(QUALITIES, ['auto', '1080p', '720p', '480p']);
  assert.equal(qualityOf('1080p'), '1080p');
  assert.equal(qualityOf('auto'), 'auto');
  assert.equal(qualityOf('4k'), '1080p');
  assert.equal(qualityOf(null), '1080p');
  assert.equal(qualityOf(undefined), '1080p');
});

test('episodeAfter, isEpisodeReleased, and mergeEpisodeAirTimes', () => {
  const { isEpisodeReleased, mergeEpisodeAirTimes } = require('../ui/lib.js');
  assert.equal(isEpisodeReleased({ air_date: '2026-12-07' }, '2026-12-07'), true);
  assert.equal(isEpisodeReleased({ air_date: '2026-12-08' }, '2026-12-07'), false);
  assert.equal(isEpisodeReleased({ air_date: null }, '2026-12-07'), false);
  const beforeAir = Date.parse('2026-12-07T17:00:00.000Z');
  const atAir = Date.parse('2026-12-07T18:00:00.000Z');
  const merged = mergeEpisodeAirTimes(
    [
      { episode_number: 92, air_date: '2026-12-06' },
      { episode_number: 93, air_date: '2026-12-07' },
      { episode_number: 94, air_date: '2026-12-08' },
    ],
    [{ number: 93, first_aired: '2026-12-07T18:00:00.000Z' }],
  );
  assert.equal(isEpisodeReleased(merged[1], '2026-12-07', beforeAir), false);
  assert.equal(isEpisodeReleased(merged[1], '2026-12-07', atAir), true);
  assert.deepEqual(episodeAfter(show, 1, 1), [1, 2]);
  assert.deepEqual(episodeAfter(show, 1, 2), [2, 1]);
  assert.equal(episodeAfter(show, 2, 2), null);
  assert.equal(episodeAfter({ seasons: [{ season_number: 20, episode_count: 106 }] }, 20, 92, merged, '2026-12-07', beforeAir), null);
  assert.deepEqual(episodeAfter({ seasons: [{ season_number: 20, episode_count: 106 }] }, 20, 92, merged, '2026-12-07', atAir), [20, 93]);
  assert.equal(episodeAfter({ seasons: [{ season_number: 20, episode_count: 106 }] }, 20, 93, merged, '2026-12-07', atAir), null);
});

// lib.js alone passing says nothing about the page scripts: one bad line there leaves the app blank.
test('every script parses, loads from index.html, and its icons are in the sprite', () => {
  const read = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '../ui', f), 'utf8');
  const html = read('index.html');
  const scripts = require('node:fs').readdirSync(require('node:path').join(__dirname, '../ui')).filter(f => f.endsWith('.js'));
  for (const file of scripts) {
    const js = read(file);
    new (require('node:vm').Script)(js, { filename: file });
    assert.ok(html.includes(`src="${file}"`), `${file} is not loaded`);
    for (const [, name] of js.matchAll(/icon\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="i-${name}"`), `missing icon ${name} in ${file}`);
  }
});

test('betterServer switches only to a taller video', () => {
  assert.equal(betterServer([720, 1080, 0], 0), 1);
  assert.equal(betterServer([1080, 1080, 720], 1), null); // a tie keeps the current one
  assert.equal(betterServer([0, 720, 720], 0), 1); // the current one never showed a video
  assert.equal(betterServer([0, 0, 0], 2), null);
  assert.equal(betterServer([1080, undefined], 0), null);
});

test('raceTargets caps probed servers and raceEarlyDone detects full report', () => {
  assert.equal(RACE_MAX_SERVERS, 6);
  assert.equal(RACE_TIMEOUT_MS, 12000);
  const many = Array.from({ length: 10 }, (_, i) => ({ name: `S${i}` }));
  assert.deepEqual(raceTargets(many, 7), [7, 0, 1, 2, 3, 4]);
  assert.deepEqual(raceTargets(many.slice(0, 3), 1), [1, 0, 2]);
  assert.equal(raceEarlyDone([1080, 720, 0], [0, 1]), true);
  assert.equal(raceEarlyDone([1080, 0, 720], [0, 1]), false);
});

test('cloudLayout keeps words apart, inside the circle, strongest in the middle', () => {
  const { cloudLayout } = require('../ui/lib.js');
  const words = ['drugs', 'action', 'sci-fi', 'scientific', 'killing', 'gangster', 'car', 'cops', 'space', 'cool', 'philosophical', 'myth', 'thriller', 'violence', 'guns']
    .map((term, i) => ({ term, weight: 700 / (i + 1) }));
  const out = cloudLayout(words, 320);
  assert.ok(out.length >= 12, `placed ${out.length}`);
  assert.equal(out[0].term, 'drugs');
  assert.ok(Math.hypot(out[0].x - 160, out[0].y - 160) < 30);
  assert.ok(out[0].size > out.at(-1).size);
  for (const a of out) {
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) assert.ok(Math.hypot(a.x + sx * a.w / 2 - 160, a.y + sy * a.h / 2 - 160) <= 160, a.term);
    for (const b of out) if (a !== b) assert.ok(!(Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h), `${a.term} overlaps ${b.term}`);
  }
  assert.deepEqual(cloudLayout([]), []);
});

test('mergeSimilar takes turns, keeps each title once and leaves out the title the page is about', () => {
  const { mergeSimilar } = require('../ui/lib.js');
  const m = id => ({ type: 'movie', id });
  const out = mergeSimilar([{ from: 'Nanocrowd', items: [m(1), m(2), m(3)] }, { from: 'Trakt', items: [m(2), m(9), m(4)] }], m(4));
  assert.deepEqual(out.map(x => [x.id, x.from]), [[1, 'Nanocrowd'], [2, 'Both'], [9, 'Trakt'], [3, 'Nanocrowd']]);
  assert.deepEqual(mergeSimilar([{ from: 'Nanocrowd', items: [] }, { from: 'Trakt', items: [m(5)] }], m(1)).map(x => x.id), [5]);
  assert.deepEqual(mergeSimilar([{ from: 'Nanocrowd', items: [] }, { from: 'Trakt', items: [] }], m(1)), []);
  assert.equal(mergeSimilar([{ from: 'Nanocrowd', items: [{ type: 'tv', id: 1 }] }, { from: 'Trakt', items: [m(1)] }], m(2)).length, 2); // a show and a movie can share an id
});

test('ratingsOf puts every source on its own scale and on 0-100', () => {
  const raw = {
    nanocrowd: { rating: 4.6843, size: 5.06 },
    mdblist: { score: 91, ratings: { imdb: { value: 8.8, votes: 2600000 }, tomatoes: { value: 87 }, tomatoesaudience: { value: 91 }, letterboxd: { value: 8.4 }, metacritic: { value: 74 } } },
  };
  const r = ratingsOf(raw);
  assert.deepEqual(r.nanocrowd, { value: 4.68, score: 93.6 });
  assert.deepEqual(r.imdb, { value: 8.8, score: 88, votes: 2600000 });
  assert.equal(r.popcorn.value, 91);
  assert.equal(r.letterboxd.value, 4.2); // a batch answer out of 10
  assert.equal(r.mdblist.value, 91);
  // RasenPlay's score averages the sources, but not MDBList's own blend of them, and names them.
  assert.deepEqual(r.rasenplay.from, ['nanocrowd', 'imdb', 'tomatoes', 'popcorn', 'metacritic', 'letterboxd']);
  assert.equal(r.rasenplay.value, Math.round((93.6 + 88 + 87 + 91 + 74 + 84) / 6));
  // Nanocrowd's top films pass 5, so it's capped.
  assert.equal(ratingsOf({ nanocrowd: { rating: 5.11 } }).nanocrowd.score, 100);
  // Free sources from the title's own record. TMDB needs a few votes, and MDBList's Trakt wins over the item's.
  assert.deepEqual(ratingsOf(null, { trakt: 8.12, traktVotes: 40, tmdb: 7.9, tmdbVotes: 5 }), {
    trakt: { value: 81.2, score: 81.2, votes: 40 }, rasenplay: { value: 81, score: 81.2, from: ['trakt'] },
  });
  assert.equal(ratingsOf({ mdblist: { ratings: { trakt: { value: 70 } } } }, { trakt: 9 }).trakt.value, 70);
  assert.equal(ratingsOf(null, { tmdb: 7.9, tmdbVotes: 300 }).tmdb.value, 79);
  assert.deepEqual(ratingsOf(undefined), {});
  assert.deepEqual(ratingsOf({ nanocrowd: { rating: 0 }, mdblist: null }), {});
});

test('ratingText and ratingTitle write each source its own way', () => {
  assert.equal(ratingText('nanocrowd', { value: 4.6843 }), '4.7');
  assert.equal(ratingText('imdb', { value: 8 }), '8.0');
  assert.equal(ratingText('tomatoes', { value: 87.4 }), '87%');
  assert.equal(ratingText('metacritic', { value: 74 }), '74');
  assert.equal(ratingText('imdb', null), '');
  assert.equal(ratingTitle('imdb', { value: 8.8, votes: 2600000 }), 'IMDb: 8.8 out of 10 from 2.6M votes');
  assert.equal(ratingTitle('tomatoes', { value: 87 }), 'Rotten Tomatoes: 87% (critics)');
  assert.equal(ratingTitle('rasenplay', { value: 80, from: ['nanocrowd', 'imdb'] }), 'RasenPlay score: 80 out of 100, the average of Nanocrowd, IMDb');
  assert.equal(compactNumber(1500), '1.5K');
  assert.equal(compactNumber(12), '12');
  assert.ok(RATING_SOURCES.every(s => s.key && s.label && s.tag && s.max));
});

test('the rating sort and filters are local, and never reach Trakt', () => {
  const f = { rank: 'imdb.asc', rate_imdb: '7-10', rate_nanocrowd: '0-5', rate_unrated: 'true', genres: 'drama' };
  assert.deepEqual(cleanFilters(f), { rank: 'imdb.asc', rate_imdb: '7-10', rate_unrated: 'true', genres: 'drama' }); // full range is no filter
  assert.equal(filterQuery(f), 'genres=drama');
  assert.equal(filterCount(f), 4);
  assert.ok(fitsSimple({ rank: 'imdb', rate_imdb: '7-10' }));
  assert.deepEqual(rankSpec(f), { sort: 'imdb', asc: true, raw: false, ranges: [{ key: 'imdb', lo: 7, hi: 10 }], keepUnrated: true });
  assert.deepEqual(rankSpec({ rank: 'nope' }), { sort: null, asc: false, raw: false, ranges: [], keepUnrated: false });
  assert.deepEqual(rankSpec({ rate_nanocrowd: '3.5-5' }).ranges, [{ key: 'nanocrowd', lo: 3.5, hi: 5 }]);
  assert.ok(rankActive(rankSpec({ rank: 'rasenplay' })));
  assert.ok(!rankActive(rankSpec({ genres: 'drama' })));
  assert.deepEqual(rankSources(rankSpec({ rank: 'imdb', rate_imdb: '7-10', rate_tomatoes: '60-100' })), ['imdb', 'tomatoes']);
  // Every local filter is known to FILTERS, so cleanFilters keeps it.
  assert.ok(FILTERS.filter(d => d.rating).every(d => d.local && d.range[1] === RATING_SOURCES.find(s => s.key === d.rating).max));
});

test('rankItems filters by range, then sorts with unrated last and ties in order', () => {
  const e = (name, imdb) => ({ name, ratings: imdb === undefined ? {} : { imdb: { value: imdb, score: imdb * 10 } } });
  const items = [e('a', 7.1), e('b'), e('c', 8.5), e('d', 6), e('e', 8.5)];
  const names = (spec) => rankItems(items, { sort: null, asc: false, ranges: [], keepUnrated: false, ...spec }).map(x => x.name).join('');
  assert.equal(names({ sort: 'imdb' }), 'ceadb');
  assert.equal(names({ sort: 'imdb', asc: true }), 'daceb');
  assert.equal(names({ ranges: [{ key: 'imdb', lo: 7, hi: 10 }] }), 'ace');
  assert.equal(names({ ranges: [{ key: 'imdb', lo: 7, hi: 10 }], keepUnrated: true, sort: 'imdb' }), 'ceab');
  assert.equal(names({}), 'abcde');
});

test('a rating from too few votes is left out, and ties go to the more-voted', () => {
  assert.deepEqual(ratingsOf({ mdblist: { ratings: { trakt: { value: 100, votes: 1 } } } }), {});
  assert.deepEqual(ratingsOf(null, { trakt: 10, traktVotes: 1 }), {});
  assert.equal(ratingsOf({ mdblist: { ratings: { imdb: { value: 7, votes: null } } } }).imdb.value, 7); // no count: kept
  assert.equal(ratingsOf({ mdblist: { ratings: { metacritic: { value: 70, votes: 3 } } } }).metacritic, undefined);
  const e = (name, votes) => ({ name, ratings: { imdb: { value: 8, score: 80, votes } } });
  const spec = { sort: 'imdb', asc: false, raw: true, ranges: [], keepUnrated: false };
  assert.deepEqual(rankItems([e('a', 100), e('b', 5000), e('c')], spec).map(x => x.name), ['b', 'a', 'c']);
});

// Classic scripts share one global scope, so a name declared with const or let in two of them stops the second loading.
test('the page scripts declare no top-level name twice', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([\w.-]+\.js)"><\/script>/g)].map(m => m[1]);
  assert.ok(files.length > 5);
  const all = files.map(f => fs.readFileSync(path.join(__dirname, '../ui', f), 'utf8')).join('\n;\n');
  assert.doesNotThrow(() => new (require('node:vm').Script)(all, { filename: 'page.js' }));
});

test('preferences are scoped to the signed-in account, except layout choices', () => {
  assert.equal(scopedKey('sources', 'abc-123'), 'u:abc-123:sources');
  assert.equal(scopedKey('home-rows-auth', 'abc-123'), 'u:abc-123:home-rows-auth');
  assert.equal(scopedKey('sources', null), 'sources');
  assert.equal(scopedKey('sources', ''), 'sources');
  assert.equal(scopedKey('rail', 'abc-123'), 'rail');
  assert.equal(scopedKey('filters-tab', 'abc-123'), 'filters-tab');
  // Two accounts on one PC must not read each other's values.
  assert.notEqual(scopedKey('server', 'one'), scopedKey('server', 'two'));
});

test('the avatar gallery matches the account server list', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const gallery = fs.readFileSync(path.join(__dirname, '../ui/avatars.js'), 'utf8');
  const ui = [...gallery.matchAll(/\bid:\s*'([\w-]+)'/g)].map(m => m[1]);
  const server = fs.readFileSync(path.join(__dirname, '../server/src/validate.ts'), 'utf8');
  const start = server.indexOf('export const AVATARS');
  const block = server.slice(start, server.indexOf('] as const', start));
  const ids = [...block.matchAll(/"([\w-]+)"/g)].map(m => m[1]);
  assert.ok(ui.length >= 8);
  assert.deepEqual(ui, ids);
});

test('sorting weighs a rating by its votes, unless asked not to', () => {
  const e = (name, value, votes) => ({ name, ratings: { imdb: { value, score: value * 10, votes } } });
  const items = [e('obscure', 8.6, 300), e('famous', 8.3, 2000000), e('unknown count', 7)];
  const order = raw => rankItems(items, { sort: 'imdb', asc: false, raw, ranges: [], keepUnrated: false }).map(x => x.name);
  assert.deepEqual(order(false), ['famous', 'unknown count', 'obscure']);
  assert.deepEqual(order(true), ['obscure', 'famous', 'unknown count']);
  assert.equal(rankScore('imdb', { score: 86, votes: 5000 }), 73); // halfway to the prior at `trust` votes
  assert.equal(rankScore('nanocrowd', { score: 90 }), 90); // no votes to weigh
  assert.equal(rankValue({ sort: 'imdb', asc: true, raw: true }), 'imdb.asc.raw');
  assert.deepEqual(rankSpec({ rank: rankValue({ sort: 'tomatoes', raw: true }) }).raw, true);
});

test('safeDecode handles valid and malformed URI sequences without throwing', () => {
  assert.equal(safeDecode('hello%20world'), 'hello world');
  assert.equal(safeDecode('%E0%A4%A'), '%E0%A4%A');
  assert.equal(safeDecode(undefined), '');
});

test('newestTmdbCredits sorts newest first and deduplicates repeated titles', () => {
  const out = newestTmdbCredits([
    { id: 1, title: 'Old', release_date: '2010-01-01', character: 'A' },
    { id: 2, title: 'New', release_date: '2024-05-01', character: 'B' },
    { id: 2, title: 'New', release_date: '2024-05-01', character: 'C' },
    { id: 3, title: 'Undated', character: 'D' },
  ], 'movie');
  assert.deepEqual(out.map(x => [x.item.id, x.label]), [[2, 'B'], [1, 'A'], [3, 'D']]);
});

test('homeRowPrefs preserves saved order, visibility, and appends new defaults', () => {
  const defaults = [{ id: 'continue', title: 'Continue' }, { id: 'start', title: 'Start' }, { id: 'recent', title: 'Recent' }];
  const prefs = homeRowPrefs([{ id: 'recent', hidden: true }, { id: 'stale', hidden: false }], defaults);
  assert.deepEqual(prefs, [
    { id: 'recent', title: 'Recent', hidden: true },
    { id: 'continue', title: 'Continue', hidden: false },
    { id: 'start', title: 'Start', hidden: false },
  ]);
});

test('CATEGORIES and categoryQuery build valid TMDB discover queries', () => {
  assert.ok(CATEGORIES.length >= 10);
  assert.equal(categoryQuery('bollywood', 'movie', 2).with_original_language, 'hi');
  assert.equal(categoryQuery('bollywood', 'movie', 2).page, '2');
  assert.equal(categoryQuery('action', 'movie').with_genres, '28');
  assert.equal(categoryQuery('action', 'tv').with_genres, '10759');
  assert.equal(categoryQuery('unknown', 'movie').sort_by, 'popularity.desc');
  assert.equal(formatCategoryTotal([20001, 20001], 'all'), '∞');
  assert.equal(formatCategoryTotal([20001, 20001], 'hollywood'), '40,000+');
  assert.equal(formatCategoryTotal([20001, 1000], 'drama'), '21,000+');
  assert.equal(formatCategoryTotal([20001], 'hollywood'), '20,000+');
  assert.equal(formatCategoryTotal([4708, 320], 'bangla'), '5,028');
  assert.equal(formatCategoryTotal([0], 'bangla'), '');
});

test('listShareUrl builds Trakt share URLs for non-private lists', () => {
  assert.equal(listShareUrl({ privacy: 'private', ids: { trakt: 1, slug: 'x' } }, 'u'), null);
  assert.equal(listShareUrl({ privacy: 'link', share_link: 'https://trakt.tv/lists/99', ids: { trakt: 99 } }), 'https://trakt.tv/lists/99');
  assert.equal(listShareUrl({ privacy: 'link', ids: { trakt: 99, slug: 'my-list' } }, 'md rasen'), 'https://app.trakt.tv/users/md%20rasen/lists/my-list');
  assert.equal(listShareUrl({ privacy: 'public', ids: { trakt: 42 } }), 'https://app.trakt.tv/lists/42');
});

test('airingTodayMap indexes today calendar shows by TMDB id', () => {
  const { airingTodayMap } = require('../ui/lib.js');
  const map = airingTodayMap([
    { show: { ids: { tmdb: 1396 } }, episode: { season: 5, number: 14, title: 'Ozymandias' } },
    { show: { ids: { tmdb: 1396 } }, episode: { season: 5, number: 15, title: 'Granite State' } },
    { show: { ids: { tmdb: 0 } }, episode: { season: 1, number: 1 } },
    { movie: { ids: { tmdb: 99 } } },
  ]);
  assert.equal(map.size, 1);
  assert.deepEqual(map.get(1396), { season: 5, number: 14, title: 'Ozymandias', label: 'S5E14', count: 2 });
  assert.equal(airingTodayMap(null).size, 0);
});

test('isMobileAgent and raceLimit scale server racing safely', () => {
  const { isMobileAgent, raceLimit } = require('../ui/lib.js');
  assert.equal(isMobileAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile'), true);
  assert.equal(isMobileAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), false);
  assert.equal(raceLimit(true), 2);
  assert.equal(raceLimit(false), 6);
});

test('playerMediaPrefs picks Hindi for Bollywood, English for Hollywood, original/English for foreign, and English subtitles', () => {
  const { playerMediaPrefs } = require('../ui/lib.js');
  const bollywood = playerMediaPrefs({ original_language: 'hi', origin_country: ['IN'] });
  assert.ok(bollywood.audio.includes('hi') && bollywood.audio.includes('hindi'));
  assert.ok(!bollywood.audio.includes('en'));
  assert.ok(bollywood.subtitle.includes('en') && bollywood.subtitle.includes('english'));

  const indianCoProd = playerMediaPrefs({ original_language: '', production_countries: [{ iso_3166_1: 'IN' }], spoken_languages: [{ iso_639_1: 'hi', english_name: 'Hindi' }] });
  assert.ok(indianCoProd.audio.includes('hindi'));

  const hollywood = playerMediaPrefs({ original_language: 'en', production_countries: [{ iso_3166_1: 'US' }] });
  assert.deepEqual(hollywood.audio, ['en', 'eng', 'english']);
  assert.deepEqual(hollywood.subtitle, ['en', 'eng', 'english']);

  const korean = playerMediaPrefs({ original_language: 'ko', spoken_languages: [{ iso_639_1: 'ko', english_name: 'Korean' }] });
  assert.equal(korean.audio[0], 'ko');
  assert.ok(korean.audio.includes('korean'));
  assert.ok(korean.audio.includes('en') && korean.audio.indexOf('ko') < korean.audio.indexOf('en'));
  assert.deepEqual(korean.subtitle, ['en', 'eng', 'english']);

  const tamil = playerMediaPrefs({ original_language: 'ta', origin_country: ['IN'], spoken_languages: [{ iso_639_1: 'ta', english_name: 'Tamil' }, { iso_639_1: 'hi', english_name: 'Hindi' }] });
  assert.equal(tamil.audio[0], 'ta');
  assert.ok(tamil.audio.includes('tamil') && tamil.audio.includes('en'));
  assert.ok(!tamil.audio.includes('hindi'));
});
