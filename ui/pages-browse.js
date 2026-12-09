// Browsing pages: Home, Discover, Search.
const asTraktItem = it => it ? { [it.type === 'tv' ? 'show' : 'movie']: { title: it.title, year: it.year, released: it.released, ids: { tmdb: it.id } } } : null;
const interleave = (a, b) => a.flatMap((x, i) => b[i] ? [x, b[i]] : [x]).concat(b.slice(a.length));
async function tmdbChartItems(path, mode = getMode(), page = 1) {
  const q = { page: String(page) };
  const list = async (endpoint, type) => ((await tmdb(endpoint, q))?.results ?? []).map(x => asTraktItem(normTmdb(x, type))).filter(Boolean);
  if (path === 'trending') return list(`/trending/${mode === 'media' ? 'all' : mode === 'show' ? 'tv' : 'movie'}/week`, mode === 'show' ? 'tv' : 'movie');
  if (path === 'anticipated') {
    if (mode === 'movie') return list('/movie/upcoming', 'movie');
    if (mode === 'show') return list('/tv/on_the_air', 'tv');
    const [m, t] = await Promise.all([list('/movie/upcoming', 'movie'), list('/tv/on_the_air', 'tv')]);
    return interleave(m, t);
  }
  if (mode === 'movie') return list('/movie/popular', 'movie');
  if (mode === 'show') return list('/tv/popular', 'tv');
  const [m, t] = await Promise.all([list('/movie/popular', 'movie'), list('/tv/popular', 'tv')]);
  return interleave(m, t);
}
async function traktOrTmdb(traktPath, fallback) {
  try { return await traktGet(traktPath); }
  catch (e) { console.warn('Trakt unavailable, using TMDB fallback:', e); return fallback(); }
}

// A chart for the current mode. /media/popular has no type on its items, so bare ones fall back to movie.
// A rating sort or filter ranks 30 titles rather than the 10 a row shows (`rowLimit`), so the row still fills.
const chart = (title, path, label, more) => ({
  id: path, title, more, filtered: true, bright: true,
  load: async () => posters(await traktOrTmdb(
    withFilters(`${forMode('/media', '/shows', '/movies')}/${path}?limit=${more ? rowLimit(ROW_ITEMS) : 30}&extended=full`),
    () => tmdbChartItems(path),
  ), forMode('movie', 'show', 'movie'), label),
});
// Trakt ignores filters on recommendations, so this row doesn't take them.
const recommendedRow = more => ({
  id: 'recommended', title: 'Recommended', more, bright: true,
  load: traktPosters(`${forMode('/media/recommendations', '/recommendations/shows', '/recommendations/movies')}?limit=${more ? rowLimit(ROW_ITEMS) : 30}&extended=full`, forMode('movie', 'show', 'movie')),
});
const recentRow = () => ({ id: 'recent', title: 'Recently played', kind: 'landscape', load: recentCards });
const continueRow = () => ({
  id: 'continue', title: 'Continue Watching', kind: 'landscape', more: '#/progress', empty: 'Nothing in progress. Start something and it will show here.',
  load: async () => (await loadContinue(rowLimit(ROW_ITEMS))).map(continueCard).join(''),
});
const startRow = () => ({
  id: 'start', title: 'Start Watching', more: '#/watchlist', empty: 'Add something to your watchlist and it will show here.',
  load: async () => startWatching(await traktGet(`/sync/watchlist/${forMode('movie,show', 'shows', 'movies')}/released/asc?limit=100&extended=full`), isoDate(), nextEps).map(startCard).join(''),
});
// Premieres and finales only exist for shows.
let calendarKind = 'all';
const calendarRow = () => {
  const kind = getMode() === 'movie' ? 'all' : calendarKind;
  const path = kind === 'all' ? forMode('media', 'shows', 'movies') : `shows/${kind}`;
  return {
    id: 'calendar', title: 'Calendar', kind: 'landscape', more: '#/calendar', filtered: true, empty: 'Nothing coming up in the next two weeks.',
    actions: getMode() === 'movie' ? '' : segmented('calendar-kind', [{ value: 'all', label: 'All' }, { value: 'premieres', label: 'Premieres' }, { value: 'finales', label: 'Finales' }], kind,
      v => { calendarKind = v; route({ soft: true }); }, 'Calendar type'),
    load: async () => (await traktGet(withFilters(`/calendars/my/${path}/${isoDate()}/14`))).slice(0, rowLimit(ROW_ITEMS)).map(calendarCard).join(''),
  };
};
const historyRow = () => ({
  id: 'history', title: 'History', kind: 'landscape', more: '#/history', empty: 'What you watch will show here.',
  load: async () => (await traktGet(`/sync/history${forMode('', '/episodes', '/movies')}?limit=${rowLimit(ROW_ITEMS)}&extended=full`)).map(historyCard).join(''),
});
const releasesRow = () => ({
  id: 'releases', title: 'Releases', kind: 'landscape', more: '#/discover/releases', filtered: true, bright: true,
  load: async () => (await traktOrTmdb(
    withFilters(`/calendars/all/${forMode('media', 'shows', 'movies')}/${isoDate()}/30`),
    () => tmdbChartItems('anticipated'),
  )).slice(0, rowLimit(ROW_ITEMS)).map(x => calendarCard({ ...x, released: x.released ?? x.movie?.released ?? x.show?.released })).join(''),
});

// The other free charts. Trakt has no Media version of these, so Media mode shows a row for each type.
function chartRows(id, title, path, label) {
  return forMode(['movies', 'shows'], ['shows'], ['movies']).map(t => ({
    id: `${id}-${t}`, title: getMode() === 'media' ? `${title} ${t}` : title, filtered: true, bright: true,
    load: traktPosters(withFilters(`/${t}/${path}?limit=30&extended=full`), t === 'movies' ? 'movie' : 'show', label),
  }));
}

// A full page of one chart, as summary cards. Trakt ignores `page` on recommendations.
const DISCOVER_GRIDS = {
  trending: { path: 'trending', label: watchers, filtered: true },
  anticipated: { path: 'anticipated', label: anticipated, filtered: true },
  popular: { path: 'popular', filtered: true },
  recommended: { recommended: true },
};
function discoverGrid(sub, into) {
  const { path, label, filtered, recommended } = DISCOVER_GRIDS[sub];
  const type = forMode('movie', 'show', 'movie');
  const url = page => recommended
    ? `${forMode('/media/recommendations', '/recommendations/shows', '/recommendations/movies')}?limit=100&extended=full`
    : withFilters(`${forMode('/media', '/shows', '/movies')}/${path}?page=${page}&limit=100&extended=full`);
  return renderGrid(into, {
    cls: 'summary-grid', filtered,
    load: async page => {
      if (recommended) return page > 1 ? [] : traktGet(url(page));
      return traktOrTmdb(url(page), () => tmdbChartItems(path, getMode(), page));
    },
    card: x => { const it = norm(x, type); return it ? summaryCard(it, { label: label?.(x) }) : ''; },
  });
}

// Releases as a calendar: landscape cards under a heading for each day.
const RELEASE_KINDS = [{ value: 'all', label: 'All' }, { value: 'new', label: 'New shows' }, { value: 'premieres', label: 'Premieres' }, { value: 'finales', label: 'Finales' }];
let releasesKind = 'all';
async function releasesPage(into) {
  const kind = getMode() === 'movie' ? 'all' : releasesKind;
  const path = kind === 'all' ? forMode('media', 'shows', 'movies') : `shows/${kind}`;
  if (getMode() !== 'movie') into.insertAdjacentHTML('beforeend', `<div class="page-tools">${segmented('release-kind', RELEASE_KINDS, kind, v => { releasesKind = v; route({ soft: true }); }, 'Release type')}</div>`);
  const all = (await traktOrTmdb(
    withFilters(`/calendars/all/${path}/${isoDate()}/30`),
    async () => (await tmdbChartItems('anticipated')).map(x => ({ ...x, released: x.movie?.released ?? x.show?.released })),
  )).sort(byAirDate);
  // Calendars ignore paging and can return over a thousand items, so this hands them out a screen at a time.
  return renderGrid(into, {
    cls: 'landscape-grid', filtered: true, empty: 'No releases in the next 30 days.', pageSize: 60,
    load: async page => all.slice((page - 1) * 60, page * 60),
    card: dayHeadings(calendarCard),
  });
}

function homeRowDefs(signedIn) {
  return signedIn
    ? [recentRow(), continueRow(), startRow(), calendarRow(), recommendedRow('#/discover/recommended'), historyRow()]
    : [recentRow(), chart('Trending', 'trending', watchers, '#/discover/trending'), chart('Popular', 'popular', null, '#/discover/popular'), chart('Most anticipated', 'anticipated', anticipated, '#/discover/anticipated')];
}

function openHomeCustomizeDrawer(signedIn = !!user) {
  const scope = signedIn ? 'auth' : 'guest';
  const defaults = homeRowDefs(signedIn).map(r => ({ id: r.id, title: r.title }));
  let items = homeRowPrefs(getHomeRowsPref(scope), defaults);
  const d = drawer({ title: 'Customize Home', width: 420, body: '<div id="home-custom-list"></div>' });
  const box = d.querySelector('#home-custom-list');
  const save = () => {
    setHomeRowsPref(scope, items.map(({ id, hidden }) => ({ id, hidden })));
    if (location.hash === '#/' || !location.hash) route({ soft: true });
  };
  const draw = () => {
    box.innerHTML = `<p class="muted filter-hint">Show, hide, or reorder sections on Home.</p>
      <div class="home-rows-list">${items.map((it, i) => `<div class="home-row-item" data-index="${i}">
        <label class="check"><input type="checkbox"${it.hidden ? '' : ' checked'} data-toggle="${i}"><span>${esc(it.title)}</span></label>
        <div class="home-row-move">
          <button type="button" class="icon-btn ghost" data-move="-1" aria-label="Move ${esc(it.title)} up"${i === 0 ? ' disabled' : ''}>${icon('chevron')}</button>
          <button type="button" class="icon-btn ghost down" data-move="1" aria-label="Move ${esc(it.title)} down"${i === items.length - 1 ? ' disabled' : ''}>${icon('chevron')}</button>
        </div>
      </div>`).join('')}</div>
      <div class="card-actions"><button type="button" class="btn" data-home-reset>Reset to default</button></div>`;
  };
  box.onchange = ev => {
    const i = ev.target.dataset?.toggle;
    if (i === undefined) return;
    items[+i].hidden = !ev.target.checked;
    save();
  };
  box.onclick = ev => {
    if (ev.target.closest('[data-home-reset]')) {
      items = homeRowPrefs(null, defaults);
      setHomeRowsPref(scope, []);
      draw();
      if (location.hash === '#/' || !location.hash) route({ soft: true });
      return;
    }
    const move = ev.target.closest('[data-move]');
    if (!move) return;
    const row = move.closest('[data-index]');
    const i = +row.dataset.index;
    const j = i + +move.dataset.move;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    save();
    draw();
  };
  draw();
}

Object.assign(pages, {
  async home() {
    const scope = user ? 'auth' : 'guest';
    const defs = homeRowDefs(!!user);
    const prefs = homeRowPrefs(getHomeRowsPref(scope), defs.map(r => ({ id: r.id, title: r.title })));
    const byId = new Map(defs.map(r => [r.id, r]));
    const visibleRows = prefs.filter(p => !p.hidden).map(p => byId.get(p.id)).filter(Boolean);
    const footer = '<div class="home-customize"><button type="button" class="btn ghost" id="home-customize-btn">Customize Home</button></div>';
    if (!user) {
      app.innerHTML = `<div class="page"><h1 class="sr-only">Home</h1><section class="callout"><h2>Welcome to RasenPlay</h2>
        <p>Sign in with Trakt to see your up next, watchlist, lists and recommendations, and track what you watch.</p>
        <a class="btn primary" href="#/settings">Sign in with Trakt</a></section></div>`;
      const into = app.firstElementChild;
      if (visibleRows.length) await renderRows(visibleRows, into);
      else into.insertAdjacentHTML('beforeend', '<div class="row-empty"><p class="muted">All Home rows are hidden.</p><button type="button" class="btn" id="home-customize-btn">Customize Home</button></div>');
      if (visibleRows.length) into.insertAdjacentHTML('beforeend', footer);
      into.querySelector('#home-customize-btn')?.addEventListener('click', () => openHomeCustomizeDrawer(false));
      return;
    }
    const token = routeToken;
    const [stats] = await Promise.all([
      invoke('stats', { kind: null }).catch(() => null),
      getMode() !== 'movie' ? loadAiringToday().catch(console.warn) : Promise.resolve(),
    ]);
    if (token !== routeToken) return;
    app.innerHTML = '<div class="page"><h1 class="sr-only">Home</h1></div>';
    const into = app.firstElementChild;
    const rows = visibleRows.length ? renderRows(visibleRows, into) : Promise.resolve();
    const streak = streakCallout(stats?.days ?? []);
    if (streak) {
      const cal = into.querySelector('[data-row="calendar"]');
      if (cal) cal.insertAdjacentHTML('beforebegin', streak);
      else into.querySelector('h1').insertAdjacentHTML('afterend', streak);
    }
    if (!visibleRows.length) into.insertAdjacentHTML('beforeend', '<div class="row-empty"><p class="muted">All Home rows are hidden.</p><button type="button" class="btn" id="home-customize-btn">Customize Home</button></div>');
    await rows;
    if (token !== routeToken) return;
    if (visibleRows.length) into.insertAdjacentHTML('beforeend', footer);
    into.querySelector('#home-customize-btn')?.addEventListener('click', () => openHomeCustomizeDrawer(true));
  },

  async discover(sub, term) {
    if (sub === 'recommended' && !user) { app.innerHTML = signInPrompt('recommendations'); return; }
    app.innerHTML = `<div class="page"><h1 class="sr-only">${esc(discoverTitle(sub))}</h1></div>`;
    const into = app.firstElementChild;
    if (sub === 'releases') return releasesPage(into);
    if (sub === 'categories') return categoriesPage(into, term);
    if (sub === 'vibes') return vibesPage(into, term);
    if (Object.hasOwn(DISCOVER_GRIDS, sub ?? '')) return discoverGrid(sub, into);
    await renderRows([
      chart('Trending', 'trending', watchers, '#/discover/trending'),
      releasesRow(),
      chart('Anticipated', 'anticipated', anticipated, '#/discover/anticipated'),
      chart('Popular', 'popular', null, '#/discover/popular'),
      ...chartRows('watched', 'Most watched', 'watched/weekly', x => `${num(x.watcher_count)} watchers`),
      ...chartRows('played', 'Most played', 'played/weekly', x => `${num(x.play_count)} plays`),
      ...chartRows('collected', 'Most collected', 'collected/weekly', x => `${num(x.collected_count)} collected`),
      ...chartRows('favorited', 'Most favorited', 'favorited/weekly', x => `${num(x.user_count)} favorites`),
      getMode() !== 'show' && { id: 'boxoffice', title: 'Box office', bright: true, load: async () => posters(await traktOrTmdb('/movies/boxoffice', () => ((tmdb('/movie/now_playing')).then(r => (r?.results ?? []).map(x => asTraktItem(normTmdb(x, 'movie'))).filter(Boolean)))), 'movie', x => x.revenue ? `$${num(x.revenue)}` : '') },
    ], into);
  },

  async search(q) {
    const query = safeDecode(q);
    if (traversing || !query || !searchBox.value) searchBox.value = query; // otherwise it holds what's being typed right now
    const mode = getSearchMode();
    searchBox.placeholder = SEARCH_PLACEHOLDERS[mode];
    searchBox.setAttribute('aria-label', SEARCH_PLACEHOLDERS[mode]);
    app.innerHTML = `<div class="page"><h1 class="sr-only">${query ? `Results for ${esc(query)}` : 'Search'}</h1></div>`;
    const into = app.firstElementChild;
    return query ? searchResults(into, query, mode) : searchEmpty(into, mode);
  },
});

const SEARCH_PLACEHOLDERS = { media: 'Search movies and shows', show: 'Search shows', movie: 'Search movies', person: 'Search people', list: 'Search lists' };
const SEARCH_PAGE = 40;
const publicListTile = l => l?.ids?.trakt ? listTile(l, `#/list/${+l.ids.trakt}/public`) : '';
// Trakt has no photos we can load, so this asks TMDB for one when the card comes near the screen.
const searchPersonCard = p => p?.ids?.tmdb ? `<div class="media-card"><a class="person" href="#/person/${+p.ids.tmdb}" data-type="person" data-id="${+p.ids.tmdb}" title="${esc(p.name)}"><div class="art">${icon('user')}</div><b>${esc(p.name)}</b>${p.known_for_department ? `<span>${esc(statusText(p.known_for_department))}</span>` : ''}</a></div>` : '';

function searchResults(into, query, mode) {
  const enc = encodeURIComponent(query);
  const page = (type, n) => traktGet(`/search/${type}?query=${enc}&page=${n}&limit=${SEARCH_PAGE}&extended=full`);
  const empty = `Nothing found for “${query}”.`;
  if (mode === 'person' || mode === 'list') {
    return renderGrid(into, {
      cls: mode === 'list' ? 'list-grid' : '', empty, pageSize: SEARCH_PAGE,
      load: async n => {
        try { return await page(mode, n); }
        catch (e) {
          if (mode === 'list') throw e;
          const res = (await tmdb('/search/person', { query, page: String(n) }))?.results ?? [];
          return res.map(p => ({ person: { name: p.name, known_for_department: p.known_for_department, ids: { tmdb: p.id } } }));
        }
      },
      card: x => mode === 'list' ? publicListTile(x.list) : searchPersonCard(x.person),
    });
  }
  // Exact title matches first, then broader results, as Trakt recommends. A title can come back from both.
  const seen = new Set();
  return renderGrid(into, {
    empty, pageSize: SEARCH_PAGE,
    load: async n => {
      try {
        const broad = await page({ media: 'movie,show', show: 'show', movie: 'movie' }[mode], n);
        if (n > 1) return broad;
        const exact = await Promise.all({ media: ['movie', 'show'], show: ['show'], movie: ['movie'] }[mode].map(t => traktGet(`/search/${t}/exact?query=${enc}&limit=5&extended=full`).catch(() => [])));
        return exactFirst([...exact.flat(), ...broad], query);
      } catch {
        const ep = { media: '/search/multi', show: '/search/tv', movie: '/search/movie' }[mode];
        const fallbackType = mode === 'show' ? 'tv' : 'movie';
        return ((await tmdb(ep, { query, page: String(n) }))?.results ?? []).map(x => asTraktItem(normTmdb(x, fallbackType))).filter(Boolean);
      }
    },
    card: x => {
      const it = norm(x);
      if (!it || seen.has(it.type + it.id)) return '';
      seen.add(it.type + it.id);
      return posterCard(it);
    },
  });
}

// What an empty search box shows: what others are searching for, or popular lists.
// shortcut: no Birthdays This Month for People, because the free API has no route for it. Upgrade if Trakt adds one.
function searchEmpty(into, mode) {
  const top = type => traktGet(`/search/recent_by_id/global/${type}?limit=30&extended=full`).catch(() => []);
  into.insertAdjacentHTML('beforeend', `<h2 class="search-heading">${mode === 'list' ? 'Popular Lists' : 'Top Searches'}</h2>`);
  const grid = { pageSize: Infinity, empty: 'Nothing to show right now. Type above to search.' };
  if (mode === 'list') return renderGrid(into, { ...grid, cls: 'list-grid', load: () => traktGet('/lists/popular?limit=30').catch(() => []), card: x => publicListTile(x.list) });
  if (mode === 'person') {
    return renderGrid(into, {
      ...grid,
      load: async () => {
        const res = await top('people');
        if (res.length) return res;
        return ((await tmdb('/trending/person/week'))?.results ?? []).map(p => ({ person: { name: p.name, known_for_department: p.known_for_department, ids: { tmdb: p.id } } }));
      },
      card: x => searchPersonCard(x.person),
    });
  }
  return renderGrid(into, {
    ...grid,
    load: async () => {
      const res = (await Promise.all({ media: ['movies', 'shows'], show: ['shows'], movie: ['movies'] }[mode].map(top))).flat();
      return res.length ? res : tmdbChartItems('trending', mode);
    },
    card: x => { const it = norm(x); return it ? posterCard(it) : ''; },
  });
}

// Nanocrowd's genres, from /api/fundamentals. They are the only words its API can list films for.
const VIBES_GENRES = [
  'action', 'adventure', 'animation', 'biography', 'comedy', 'cops', 'documentary', 'drama', 'fantasy', 'historical', 'horror', 'kids', 'musical',
  'mystery', 'quest', 'relationships', 'romance', 'romantic-comedy', 'sci-fi', 'sports', 'spy', 'superhero', 'thriller', 'war', 'western',
];

// #/discover/categories/<slug>: regional cinema, anime, and genres backed by TMDB /discover.
async function categoriesPage(into, term) {
  const cat = CATEGORIES.find(c => c.slug === term) ?? CATEGORIES[0];
  into.innerHTML = `<div class="vibes-hero"><p class="muted">Browse by region, industry, anime, or genre.</p>
    <div class="vibes-pills categories-pills">${CATEGORIES.map(c => `<a class="vibe-pill${c.slug === cat.slug ? ' on' : ''}" href="#/discover/categories/${c.slug}">${esc(c.label)}</a>`).join('')}</div></div>
    <div class="row-head"><div class="row-heading"><h2 id="category-heading">${esc(cat.label)}${cat.slug === 'all' ? ' <span class="muted">(∞)</span>' : ''}</h2><small class="muted">${esc(cat.about)}</small></div></div>`;
  const heading = into.querySelector('#category-heading');
  const mode = getMode();
  const fetchSide = async (type, page) => {
    const res = await tmdb(`/discover/${type}`, categoryQuery(cat.slug, type, page));
    return {
      total: Number(res?.total_results) || 0,
      items: (res?.results ?? []).map(x => normTmdb(x, type)).filter(Boolean),
    };
  };
  await renderGrid(into, {
    pageSize: 20,
    empty: 'No titles found for this category.',
    load: async page => {
      if (mode === 'movie' || mode === 'show') {
        const res = await fetchSide(mode === 'movie' ? 'movie' : 'tv', page);
        const count = page === 1 ? formatCategoryTotal([res.total], cat.slug) : '';
        if (count && heading?.isConnected) heading.innerHTML = `${esc(cat.label)} <span class="muted">(${esc(count)})</span>`;
        return res.items;
      }
      const [movies, shows] = await Promise.all([fetchSide('movie', page), fetchSide('tv', page)]);
      const count = page === 1 ? formatCategoryTotal([movies.total, shows.total], cat.slug) : '';
      if (count && heading?.isConnected) heading.innerHTML = `${esc(cat.label)} <span class="muted">(${esc(count)})</span>`;
      return interleave(movies.items, shows.items);
    },
    card: it => posterCard(it, { titled: true }),
  });
}

// #/discover/vibes/<genre>: Nanocrowd's films for a genre, in its order, with the mood words viewers use for it.
async function vibesPage(into, term) {
  const genre = VIBES_GENRES.includes(term) ? term : VIBES_GENRES[0]; // the bare page opens on the first genre
  into.innerHTML = `<div class="vibes-hero"><p class="muted">Films grouped by what viewers say about them, from Nanocrowd.</p>
    <div class="vibes-pills">${VIBES_GENRES.map(g => `<a class="vibe-pill${g === genre ? ' on' : ''}" href="#/discover/vibes/${g}">${esc(g)}</a>`).join('')}</div></div>`;
  const token = routeToken;
  const tier = await invoke('nanocrowd_tier', { genre }).catch(e => { console.warn(e); return null; });
  if (token !== routeToken) return;
  if (!tier) { into.insertAdjacentHTML('beforeend', '<div class="row-empty"><p class="muted">Nanocrowd is not reachable right now.</p></div>'); return; }
  const moods = (tier.subtierList ?? []).map(x => x.subtier).slice(0, 12).join(', ');
  // Signed in, films already in the Trakt history can be left out.
  const unwatched = !!user && getVibesUnwatched();
  const show = user ? `<label class="check"><input type="checkbox" id="vibes-hide-watched"${unwatched ? ' checked' : ''}>Hide watched</label>` : '';
  into.insertAdjacentHTML('beforeend', `<div class="row-head"><div class="row-heading"><h2 class="vibes-genre">${esc(genre)}</h2>${moods ? `<small class="muted">${esc(moods)}</small>` : ''}</div>${show ? `<div class="row-tools">${show}</div>` : ''}</div>`);
  const hide = into.querySelector('#vibes-hide-watched');
  if (hide) hide.onchange = () => { setVibesUnwatched(hide.checked); route({ soft: true }); };
  const films = (tier.titleList ?? []).filter(x => x.imdbId);
  const pageSize = 40;
  await renderGrid(into, {
    pageSize,
    empty: unwatched ? 'You have watched every film Nanocrowd lists for this genre.' : 'Nanocrowd has no films for this genre.',
    load: async page => {
      const slice = films.slice((page - 1) * pageSize, page * pageSize);
      const found = await Promise.all(slice.map(x => tmdbByImdb(x.imdbId)));
      // A page where none matched TMDB would otherwise end the grid early.
      return slice.length === pageSize ? found.map(it => it ?? {}) : found.filter(Boolean);
    },
    card: it => it.id && !(unwatched && watchedMovie(it.id)) ? posterCard(it) : '',
  });
}

const movieCard = m => m ? { type: 'movie', id: m.id, title: m.title, year: m.release_date?.slice(0, 4) || undefined } : null;
const showCard = m => m ? { type: 'tv', id: m.id, title: m.name, year: m.first_air_date?.slice(0, 4) || undefined } : null;
const tmdbByImdb = async imdb => {
  const it = movieCard((await tmdb(`/find/${imdb}`, { external_source: 'imdb_id' }).catch(() => null))?.movie_results?.[0]);
  return it && { ...it, imdb };
};
// Nanocrowd's similar titles carry only a title and year, so they are matched to TMDB by those. A movie's `year` matches
// any release, not just the first, because Nanocrowd's year can be a later country's (Snowpiercer: 2014, not 2013).
const tmdbMatch = async (type, title, year) => {
  const tv = type === 'tv';
  const query = { query: title, ...(year ? { [tv ? 'first_air_date_year' : 'year']: String(year) } : {}) };
  const results = (await tmdb(tv ? '/search/tv' : '/search/movie', query).catch(() => null))?.results ?? [];
  const name = m => (tv ? m.name : m.title) ?? '';
  const date = m => (tv ? m.first_air_date : m.release_date)?.slice(0, 4);
  // TMDB may know the title by another name, so a different name only counts when the year agrees.
  const pick = results.find(m => name(m).toLowerCase() === title.toLowerCase()) ?? results.find(m => !year || (Number.isFinite(+date(m)) && Math.abs(+date(m) - year) <= 1));
  return (tv ? showCard : movieCard)(pick);
};

const DISCOVER_TITLES = { trending: 'Trending', releases: 'Releases', anticipated: 'Anticipated', popular: 'Popular', recommended: 'Recommended', categories: 'Categories', vibes: 'Vibes' };
const discoverTitle = sub => DISCOVER_TITLES[sub] ?? { media: 'Discover', show: 'Shows', movie: 'Movies' }[getMode()];

// `filters` names the set of filters a page uses. `trakt: false` leaves out Trakt's, for endpoints that don't take
// them, and `rank: false` the rating sort and filters. Every page listing titles takes those.
pages.home.bar = { title: 'Home', mode: 'bar', filters: 'global' };
pages.discover.bar = sub => sub === 'vibes'
  ? { title: 'Vibes', filters: 'vibes', trakt: false } // movies only, so no switch; Trakt's filters don't apply to Nanocrowd's lists
  : { title: discoverTitle(sub), mode: 'bar', filters: sub ? 'local' : 'global', trakt: sub !== 'recommended' && sub !== 'categories' }; // Trakt filters don't apply to recommendations or TMDB discover categories
// People and Lists have no ratings. Every search shares one set until the app closes.
pages.search.bar = () => ({ title: 'Search', mode: 'search', ...(['person', 'list'].includes(getSearchMode()) ? {} : { filters: 'search', trakt: false }) });
