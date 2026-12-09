// The player page, then the router and start-up.
const isMobile = isMobileAgent(typeof navigator !== 'undefined' ? navigator.userAgent : '');
document.body.classList.toggle('is-mobile', isMobile);

Object.assign(pages, {
  async play(type, id, s, e) {
    if (type !== 'movie' && type !== 'tv') throw new Error('Invalid media type.');
    const sources = getSources();
    [id, s, e] = [+id, s === undefined ? 1 : +s, e === undefined ? 1 : +e];
    if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid title ID.');
    if (type === 'tv' && (!Number.isInteger(s) || s < 0 || !Number.isInteger(e) || e < 1)) throw new Error('Invalid episode.');
    const token = routeToken;
    if (!sources.length) {
      closePlayerHost();
      const d = await tmdb(`/${type}/${id}`).catch(() => null);
      if (token !== routeToken) return;
      const name = d?.title ?? d?.name;
      const what = type === 'tv' && name ? `${name}, S${s}E${e}` : name;
      setBarTitle('Play');
      const admin = authUser?.role === 'admin';
      app.innerHTML = `<div class="page"><section class="no-server">
        ${d?.poster_path ? `<img class="no-server-poster" src="${IMG}w342${esc(d.poster_path)}" alt="" decoding="async">` : ''}
        <div class="no-server-text"><h1>${admin ? `Add a video server to play ${esc(what ?? 'this')}` : 'No video servers are set up yet'}</h1>
          <p>${admin ? 'RasenPlay ships with no video servers. Add one in Settings to play here.' : "Your admin hasn't added any video servers yet. Ask them to add one, then try again."}</p>
          ${admin ? '<ol><li>Open Settings and fill in the server form.</li><li>Enter the server link and its movie and TV URL templates.</li><li>Go back and start watching.</li></ol>' : ''}
          <div class="no-server-actions">${admin ? `<a class="btn primary" href="#/settings/servers">${icon('plus')}Add a server</a>` : ''}<a class="btn" href="#/title/${type === 'tv' ? 'tv' : 'movie'}/${id}">View details</a></div>
          ${admin ? '<p class="muted">Only add servers you have the right to use.</p>' : ''}</div></section></div>`;
      return;
    }
    const playerKey = type === 'tv' ? `${type}/${id}/${s}/${e}` : `${type}/${id}`;
    const playerHash = `#/play/${playerKey}`;
    if (activePlayer?.key === playerKey && playerHost.querySelector('.player-page')) {
      miniPlayer = false;
      document.body.classList.remove('mini-player');
      document.body.classList.add('playing');
      app.innerHTML = '';
      syncWindowButtons();
      return;
    }
    const stayMini = miniPlayer;
    activePlayer?.stop?.();
    activePlayer = null;
    nowPlaying = null;
    const auto = sources.length > 1 && getAutoServer();
    const remembered = auto ? rememberedServer(type, id, sources) : null;
    const server = remembered ?? getServer(sources.length);
    const tt = traktType(type);
    const today = isoDate();
    const d = await tmdb(`/${type}/${id}`);
    const seasonData = type === 'tv' ? await tmdb(`/tv/${id}/season/${s}`).catch(() => null) : null;
    if (token !== routeToken) return;
    const seasonEpisodes = type === 'tv' ? await withEpisodeAirTimes(id, s, seasonData?.episodes ?? []) : [];
    if (token !== routeToken) return;
    const nowMs = Date.now();
    const episode = seasonEpisodes.find(x => x.episode_number === e) ?? null;
    const movieDate = type === 'movie' ? d.release_date?.slice(0, 10) : null;
    const unreleased = type === 'tv' ? (episode && !isEpisodeReleased(episode, today, nowMs)) : (movieDate && movieDate > today);
    if (unreleased) {
      const airTime = episode?.first_aired && Number.isFinite(Date.parse(episode.first_aired))
        ? new Date(episode.first_aired).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
        : null;
      const when = type === 'tv' ? (airTime ?? (episode.air_date ? fullDate(episode.air_date) : 'TBA')) : fullDate(d.release_date);
      const what = type === 'tv' ? `${d.name ?? d.title} · S${s}E${e}` : (d.title ?? d.name);
      if (stayMini) {
        toast(`${what} is not released yet (${when}).`);
        return;
      }
      closePlayerHost();
      document.body.classList.remove('playing');
      setBar({ title: 'Not released yet', back: true });
      app.innerHTML = `<div class="page"><section class="no-server">
        ${d?.poster_path ? `<img class="no-server-poster" src="${IMG}w342${esc(d.poster_path)}" alt="" decoding="async">` : ''}
        <div class="no-server-text"><h1>${esc(what)} is not released yet</h1>
          <p class="muted">Scheduled release: ${esc(when)}.</p>
          <div class="no-server-actions"><a class="btn primary" href="#/title/${type === 'tv' ? `tv/${id}/${s}` : `movie/${id}`}">View details</a></div>
        </div></section></div>`;
      return;
    }
    const next = type === 'tv' ? episodeAfter(d, s, e, seasonEpisodes, today, nowMs) : null;
    const epName = episode?.name;
    const mediaPrefs = playerMediaPrefs(d);
    const src = fillTemplate(sources[server][type === 'movie' ? 'movie' : 'tv'], { tmdb_id: id, season: s, episode: e });
    const backHref = type === 'tv' ? `#/title/tv/${id}/${s}` : `#/title/movie/${id}`;
    const seasonOptions = (d.seasons ?? [])
      .filter(x => x.episode_count > 0 && (!x.air_date || x.air_date.slice(0, 10) <= today))
      .map(x => `<option value="${x.season_number}" ${x.season_number === s ? 'selected' : ''}>${esc(x.name)} (${x.episode_count})</option>`).join('');
    const episodeMenuHtml = type === 'tv' ? `<div class="episode-picker">
        <button id="episode-btn" class="btn episode-btn" aria-haspopup="true" aria-expanded="false" title="Choose a season and episode">
          ${icon('list')}<span class="label">Episodes</span><span class="episode-btn-now">S${s}E${e}</span>${icon('chevron')}
        </button>
        <div class="episode-menu" id="episode-menu" hidden>
          <div class="episode-menu-head"><b>Episodes</b><select id="episode-season" aria-label="Season">${seasonOptions}</select></div>
          <div class="episode-list" id="episode-list"><p class="menu-note">Loading…</p></div>
        </div>
      </div>` : '';
    const btn = (id, ic, label) => `<button id="${id}" class="btn">${icon(ic)}<span class="label">${label}</span></button>`;
    const serverOptions = sources.map((x, i) => `<button type="button" class="server-option" data-server="${i}" aria-pressed="${i === server}">
        ${x.accent ? `<span class="server-dot" style="background:${esc(x.accent)}" aria-hidden="true"></span>` : ''}
        <span class="server-option-text"><b>${esc(x.name)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}</span>
        ${icon('check')}
      </button>`).join('');
    const autoOption = sources.length > 1 ? `<button type="button" class="server-option" data-server="auto" aria-pressed="${auto}">
        <span class="server-option-text"><b>Auto</b><small>Tries every server and plays the sharpest</small></span>
        ${icon('check')}
      </button>` : '';
    // The bar sits above the iframe, never over it, so the player's own controls stay clickable.
    // The server list opens over the video only while choosing, so it costs the player no space.
    playerHost.hidden = false;
    playerHost.innerHTML = `<div class="player-page">
      <div class="player-bar">
        <a class="icon-btn ghost" href="${backHref}" data-player-back aria-label="Back" title="Back">${icon('back')}</a>
        <a class="icon-btn ghost" href="#/" data-player-home aria-label="Home" title="Home">${icon('home')}</a>
        <a class="player-title" href="${backHref}"><b>${esc(d.title ?? d.name)}</b>
          <span>${type === 'tv' ? `S${s} · E${e}${epName ? ` · ${esc(epName)}` : ''}` : esc(yearOf(d))}</span></a>
        <a class="btn" href="${backHref}" data-player-details title="Open the ${type === 'tv' ? 'show' : 'movie'}'s page">${icon('info')}<span class="label">Details</span></a>
        ${episodeMenuHtml}
        <div class="server-picker">
          <button id="server" class="btn server-btn" aria-haspopup="true" aria-expanded="false" title="Change server">
            <span class="server-btn-name">${esc(sources[server].name)}</span>${icon('chevron')}
          </button>
          <div class="server-menu" id="server-menu" role="group" aria-label="Video servers" hidden>
            ${autoOption}${serverOptions}
            <a class="server-menu-edit" href="#/settings">Edit servers</a>
          </div>
        </div>
        ${user ? `<span class="divider"></span>${btn('mark', 'check', 'Mark watched')}${btn('wl', 'plus', 'Watchlist')}` : ''}
        ${next ? `<a class="btn primary" href="#/play/tv/${id}/${next[0]}/${next[1]}" title="Next episode: S${next[0]} · E${next[1]}"><span class="label">Next</span>${icon('next')}</a>` : ''}
        <button type="button" class="icon-btn ghost external-play-btn" title="Open in external player / browser" aria-label="Open in external player">${icon('external')}</button>
        <button type="button" class="icon-btn ghost mini-btn" title="Mini-player" aria-label="Mini-player" aria-pressed="false">${icon('mini')}</button>
        <button type="button" class="icon-btn ghost mini-close" title="Close mini-player" aria-label="Close mini-player">${icon('close')}</button>
      </div>
      <iframe class="player" src="${esc(src)}" title="Video player" allow="autoplay *; fullscreen *; encrypted-media *; picture-in-picture *" allowfullscreen referrerpolicy="origin"></iframe>
      <div class="sub-status" id="sub-status" hidden role="status" aria-live="polite">
        <span class="sub-status-icon" aria-hidden="true">${icon('download')}</span>
        <span class="sub-status-text">Downloading English subtitles…</span>
        <span class="sub-status-bar" aria-hidden="true"></span>
      </div></div>`;
    if (!stayMini) app.innerHTML = '';
    miniPlayer = stayMini;
    document.body.classList.toggle('mini-player', stayMini);
    document.body.classList.toggle('playing', !stayMini);
    syncWindowButtons();
    nowPlaying = {
      entry: { kind: type, id, title: d.title ?? d.name, season: type === 'tv' ? s : null, episode: type === 'tv' ? e : null, position: 0, duration: 0 },
      runtime: type === 'movie' ? d.runtime : episode?.runtime,
    };
    savePlayed();
    const $ = elId => playerHost.querySelector(`#${elId}`);
    const serverBtn = $('server');
    const serverMenu = $('server-menu');
    const playerPage = playerHost.querySelector('.player-page');
    const playerFrame = playerHost.querySelector('.player');
    // Changing episode replaces the player's history entry, so Back leaves the player instead of replaying earlier episodes.
    // navigation.back() also steps over the entries the video iframe adds, which history.back() would walk through.
    playerPage.addEventListener('click', ev => {
      const a = ev.target.closest('a[href]');
      if (!a) return;
      const href = a.getAttribute('href');
      if (a.hasAttribute('data-player-back') && window.navigation?.canGoBack) { ev.preventDefault(); navigation.back(); }
      else if (href.startsWith('#/play/')) {
        ev.preventDefault();
        if (miniPlayer) {
          const [, , nextType, nextId, nextS, nextE] = href.split('/');
          pages.play(nextType, nextId, nextS, nextE).catch(toast);
        } else {
          location.replace(href);
        }
      }
    });
    const sendQuality = () => {
      if (!playerFrame.isConnected) return;
      try { playerFrame.contentWindow.postMessage({ __rasenplayQuality: getQuality(), __rasenplayMedia: mediaPrefs }, '*'); } catch {}
    };
    const subStatusEl = $('sub-status');
    const subIconEl = subStatusEl?.querySelector('.sub-status-icon');
    const subTextEl = subStatusEl?.querySelector('.sub-status-text');
    let subShownAt = 0;
    let subHideTimer = null;
    let subReadyTimer = null;
    let subFailSafeTimer = null;
    const hideSubStatus = () => {
      clearTimeout(subHideTimer);
      clearTimeout(subReadyTimer);
      clearTimeout(subFailSafeTimer);
      if (subStatusEl?.isConnected) subStatusEl.hidden = true;
    };
    const paintSubReady = () => {
      if (!subStatusEl?.isConnected) return;
      clearTimeout(subFailSafeTimer);
      subStatusEl.classList.remove('is-loading');
      subStatusEl.classList.add('is-ready');
      if (subIconEl) subIconEl.innerHTML = icon('check');
      if (subTextEl) subTextEl.textContent = 'English subtitles loaded';
      clearTimeout(subHideTimer);
      subHideTimer = setTimeout(() => { if (subStatusEl?.isConnected) subStatusEl.hidden = true; }, 2200);
    };
    const onSubMessage = ev => {
      const sStatus = ev.data?.__rasenplaySubStatus;
      if (!sStatus || !subStatusEl?.isConnected) return;
      if (sStatus.state === 'downloading') {
        clearTimeout(subHideTimer);
        clearTimeout(subReadyTimer);
        clearTimeout(subFailSafeTimer);
        subShownAt = Date.now();
        subStatusEl.hidden = false;
        subStatusEl.classList.add('is-loading');
        subStatusEl.classList.remove('is-ready');
        if (subIconEl) subIconEl.innerHTML = icon('download');
        if (subTextEl) subTextEl.textContent = 'Downloading English subtitles…';
        subFailSafeTimer = setTimeout(hideSubStatus, 7000);
      } else if (sStatus.state === 'ready' && !subStatusEl.hidden) {
        clearTimeout(subReadyTimer);
        const wait = Math.max(0, 700 - (Date.now() - subShownAt));
        subReadyTimer = setTimeout(paintSubReady, wait);
      } else if (sStatus.state === 'error') {
        hideSubStatus();
      }
    };
    addEventListener('message', onSubMessage);
    const stopSubStatus = () => {
      removeEventListener('message', onSubMessage);
      hideSubStatus();
    };
    const syncQuality = () => {
      sendQuality();
      setTimeout(sendQuality, 1200);
      setTimeout(sendQuality, 3500);
      setTimeout(sendQuality, 6500);
    };
    playerFrame.addEventListener('load', syncQuality);
    syncQuality();
    const closeMenu = () => { serverMenu.hidden = true; serverBtn.setAttribute('aria-expanded', 'false'); };
    serverBtn.onclick = () => {
      serverMenu.hidden = !serverMenu.hidden;
      serverBtn.setAttribute('aria-expanded', String(!serverMenu.hidden));
    };
    const srcFor = i => fillTemplate(sources[i][type === 'movie' ? 'movie' : 'tv'], { tmdb_id: id, season: s, episode: e });
    let current = server;
    const switchTo = i => {
      current = i;
      // replace() adds no history entry, where setting src would add one that Back then walks through.
      // src keeps the first server, which is why the player's allow list uses * and not the default of src's origin.
      try { playerFrame.contentWindow.location.replace(srcFor(i)); } catch { playerFrame.src = srcFor(i); }
      syncQuality();
      serverBtn.querySelector('.server-btn-name').textContent = sources[i].name;
      serverMenu.querySelectorAll('[data-server]').forEach(o => o.setAttribute('aria-pressed', String(o.dataset.server === String(i) || (o.dataset.server === 'auto' && getAutoServer()))));
    };
    // The race: up to RACE_MAX_SERVERS servers load in hidden, muted frames, each frame's injected script reports its video height,
    // and once all report or after RACE_TIMEOUT_MS the player moves to the tallest if it beats the current one.
    // shortcut: players that hide their <video> never report, so they lose the race; pin one from the menu to keep it.
    let stopRace = () => {};
    playerPage.querySelector('.external-play-btn')?.addEventListener('click', () => {
      stopRace();
      invoke('open_server_external', { url: srcFor(current) }).catch(toast);
    });
    const race = () => {
      stopRace();
      const targets = raceTargets(sources, current, raceLimit(isMobile));
      const targetSet = new Set(targets);
      const frames = sources.map((_, i) => {
        if (i === current) return playerFrame;
        if (!targetSet.has(i)) return null;
        const f = document.createElement('iframe');
        f.className = 'player-probe';
        f.tabIndex = -1;
        f.setAttribute('aria-hidden', 'true');
        f.allow = 'encrypted-media'; // no autoplay, so a probe can't play sound before it hears it is one
        f.referrerPolicy = 'origin';
        f.src = srcFor(i);
        const markProbe = () => { try { f.contentWindow.postMessage({ __rasenplayProbe: 1 }, '*'); } catch {} };
        f.addEventListener('load', () => {
          markProbe();
          setTimeout(markProbe, 1000);
          setTimeout(markProbe, 2500);
        });
        playerPage.append(f);
        return f;
      });
      const heights = sources.map(() => 0);
      let settled = false;
      const finishRace = () => {
        if (settled) return;
        settled = true;
        const at = current;
        stopRace();
        if (!playerFrame.isConnected || frames[at] !== playerFrame) return;
        const best = betterServer(heights, at);
        if (best !== null) {
          switchTo(best);
          toast(`Switched to ${sources[best].name}, ${heights[best]}p`);
        }
        // Whichever is playing now and showed a video is kept for this title, so its next episodes start there.
        if (heights[current] > 0) rememberServer(type, id, sources[current]);
      };
      const onMessage = ev => {
        const h = ev.data?.__rasenplayVideo?.h;
        if (!Number.isFinite(h) || h <= 0 || h > 10000) return;
        // The report comes from whichever nested frame holds the video, so climb to the frame this page made.
        for (let w = ev.source; w; w = w.parent) {
          const i = frames.findIndex(f => f && f.contentWindow === w);
          if (i >= 0) {
            heights[i] = Math.max(heights[i], h);
            if (raceEarlyDone(heights, targets)) finishRace();
            return;
          }
          if (w === w.parent) return;
        }
      };
      addEventListener('message', onMessage);
      const timer = setTimeout(finishRace, RACE_TIMEOUT_MS);
      stopRace = () => {
        clearTimeout(timer);
        removeEventListener('message', onMessage);
        frames.forEach(f => { if (f && f !== playerFrame) f.remove(); });
        stopRace = () => {};
      };
    };
    if (auto && remembered === null) race();
    activePlayer = { key: playerKey, hash: playerHash, backHref, stop: () => { stopRace(); stopSubStatus(); } };
    serverMenu.onclick = ev => {
      const option = ev.target.closest('[data-server]');
      if (!option) return;
      closeMenu();
      if (option.dataset.server === 'auto') {
        setAutoServer(true);
        option.setAttribute('aria-pressed', 'true');
        race();
        return;
      }
      stopRace();
      setAutoServer(false); // a server picked by hand stays until Auto is picked again
      setServer(+option.dataset.server);
      switchTo(+option.dataset.server);
    };
    const episodePicker = playerHost.querySelector('.episode-picker');
    if (episodePicker) {
      const episodeBtn = $('episode-btn');
      const episodeMenu = $('episode-menu');
      const episodeSeason = $('episode-season');
      const episodeList = $('episode-list');
      const seasons = new Map();
      const loadEpisodes = async n => {
        episodeList.innerHTML = '<p class="menu-note">Loading…</p>';
        try {
          let season = seasons.get(n);
          if (!season) {
            season = await tmdb(`/tv/${id}/season/${n}`);
            seasons.set(n, season);
          }
          if (!episodeMenu.isConnected || +episodeSeason.value !== n) return;
          const episodes = await withEpisodeAirTimes(id, n, season.episodes ?? []);
          if (!episodeMenu.isConnected || +episodeSeason.value !== n) return;
          const now = isoDate();
          const eps = episodes.filter(ep => isEpisodeReleased(ep, now, Date.now()));
          episodeList.innerHTML = eps.length ? eps.map(ep => {
            const active = n === s && ep.episode_number === e;
            const row = `<span class="episode-code">E${ep.episode_number}</span>
              <span class="episode-text"><b>${esc(ep.name || `Episode ${ep.episode_number}`)}</b><small>${esc(ep.air_date ?? 'TBA')}${ep.runtime ? ` · ${ep.runtime}m` : ''}</small></span>
              ${active ? icon('play') : ''}`;
            return active
              ? `<div class="episode-option current" aria-current="page">${row}</div>`
              : `<a class="episode-option" href="#/play/tv/${id}/${n}/${ep.episode_number}">${row}</a>`;
          }).join('') : '<p class="menu-note">No released episodes in this season.</p>';
          episodeList.scrollTop = 0;
          episodeList.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
        } catch (err) {
          if (episodeMenu.isConnected) episodeList.innerHTML = `<p class="menu-note">${esc(err)}</p>`;
        }
      };
      episodeBtn.onclick = () => {
        const open = episodeMenu.hidden;
        closeMenus(episodePicker);
        episodeMenu.hidden = !open;
        episodeBtn.setAttribute('aria-expanded', String(open));
        if (open) loadEpisodes(+episodeSeason.value);
      };
      episodeSeason.onchange = () => loadEpisodes(+episodeSeason.value);
    }
    if (!user) return;

    // Trakt actions are manual: nothing is sent until the user presses a button.
    const body = { [`${tt}s`]: [ids(id)] };
    let marked = tt === 'movie' && watchedMovie(id);
    let markedNow = false; // during this viewing; a rewatch is still offered the prompt
    const paint = () => {
      const set = (el, on, label, title) => { el.classList.toggle('on', on); el.querySelector('.label').textContent = label; el.title = title; };
      set($('mark'), marked, marked ? 'Watched' : 'Mark watched', marked ? 'Add another play to your Trakt history' : 'Add this to your Trakt history');
      const wl = inWatchlist(tt, id);
      set($('wl'), wl, wl ? 'On watchlist' : 'Watchlist', wl ? `Remove this ${tt} from your watchlist` : `Add this ${tt} to your watchlist`);
    };
    paint();
    busy($('mark'), async () => {
      await write('/sync/history', type === 'movie' ? body : episodeBody(id, s, e));
      if (type === 'tv') refreshProgress().catch(console.warn);
      marked = markedNow = true;
      paint();
      playerPage.querySelector('.finish-prompt')?.remove();
      toast('Marked watched on Trakt');
    });
    // Near the end, offer to record the watch. Nothing is sent unless it is pressed, as watch tracking stays manual.
    nowPlaying.onNearlyDone = () => {
      if (markedNow || !playerPage.isConnected) return;
      const what = type === 'tv' ? `S${s} · E${e}` : esc(d.title ?? d.name);
      playerPage.insertAdjacentHTML('beforeend', `<div class="finish-prompt" role="dialog" aria-label="Finished watching?">
        <p><b>Finished ${what}?</b><small class="muted">Add it to your Trakt history.</small></p>
        <div class="finish-actions"><button type="button" class="btn primary" data-finish="add">${icon('check')}Add to history</button>
        <button type="button" class="btn ghost" data-finish="later">Not now</button></div></div>`);
      const box = playerPage.lastElementChild;
      box.onclick = ev => {
        const choice = ev.target.closest('[data-finish]')?.dataset.finish;
        if (choice === 'add') $('mark').click();
        if (choice) box.remove();
      };
    };
    busy($('wl'), async () => {
      const wl = inWatchlist(tt, id);
      await write(wl ? '/sync/watchlist/remove' : '/sync/watchlist', body);
      paint();
      toast(wl ? 'Removed from watchlist' : 'Added to watchlist');
    });
  },
});

// With no server to play, this is an ordinary page and keeps the rail and top bar.
const showsPlayer = page => page === 'play' && getSources().length > 0;
pages.play.bar = () => showsPlayer('play') ? {} : { title: 'Play', back: true };

// ---------- router
const searchBox = document.getElementById('q');

// Each history entry remembers its own scroll position, so Back can return to it.
history.scrollRestoration = 'manual';
const savedScroll = new Map();
let navType = 'push';
let traversing = false; // this page was reached with Back or Forward
window.navigation?.addEventListener('navigate', ev => {
  navType = ev.navigationType;
  savedScroll.set(navigation.currentEntry.key, scrollY);
});

// The top bar. Each page sets `bar`, or a function of its route arguments returning one.
const topbar = document.getElementById('topbar');
const filterButton = document.getElementById('filter-btn');
let bar = {};
function updateFilterButton() {
  const count = filterCount(activeFilters());
  const label = filterKinds.rank ? 'Sort and filter' : 'Filters';
  filterButton.disabled = !bar.filters;
  filterButton.title = label;
  filterButton.querySelector('.badge').textContent = count || '';
  filterButton.setAttribute('aria-label', count ? `${label}, ${count} active` : label);
  updateSortButton();
}
// The sort menu sits beside the filter button on every page that lists titles, so the order is always one click away.
const sortMenuButton = document.getElementById('sort-btn');
function updateSortButton() {
  const shown = !!bar.filters && (filterKinds.rank || !!bar.sorts);
  sortMenuButton.hidden = !shown;
  sortMenuButton.popoverTargetElement = null; // route() removed the last menu, and its choices may be stale
  if (!shown) return;
  const label = sortLabel();
  sortMenuButton.querySelector('.sort-label').textContent = label;
  sortMenuButton.classList.toggle('on', !!(filterKinds.rank && currentRank().sort));
  sortMenuButton.setAttribute('aria-label', `Sort: ${label}`);
}
// The button's own popover behaviour opens the menu right after this click.
sortMenuButton.addEventListener('click', () => { if (!sortMenuButton.popoverTargetElement) menu(sortMenuButton, sortMenuItems()); });
function setBar(next = {}) {
  bar = next;
  filterScope = next.filters ?? false;
  filterKinds = { trakt: !!next.filters && next.trakt !== false, rank: !!next.filters && next.rank !== false };
  topbar.querySelector('.topbar-left').innerHTML = `<button type="button" class="icon-btn ghost rail-open-btn" data-rail-open aria-label="Open navigation">${icon('menu')}</button>${next.back ? `<button type="button" class="icon-btn ghost" data-back aria-label="Back">${icon('back')}</button>` : ''}
    <div class="topbar-title"><b>${esc(next.title ?? '')}</b>${next.meta ? `<small>${esc(next.meta)}</small>` : ''}</div>`;
  // Kept between pages so the indicator slides and keyboard focus stays on the switch.
  const center = topbar.querySelector('.topbar-center');
  const shown = next.mode === 'bar' || next.mode === 'search' ? next.mode : '';
  if (center.dataset.shown !== shown) {
    center.dataset.shown = shown;
    center.innerHTML = shown === 'bar' ? segmented('mode', MODE_OPTIONS, getMode(), setMode, 'Media type')
      : shown === 'search' ? segmented('search-mode', SEARCH_OPTIONS, getSearchMode(), setSearchMode, 'Search for') : '';
  } else if (shown) center.querySelector(`input[value="${shown === 'search' ? getSearchMode() : getMode()}"]`).checked = true;
  updateFilterButton();
}
busy(filterButton, openFilterDrawer);
const setBarTitle = title => { topbar.querySelector('.topbar-title b').textContent = title; };
// navigation.back() skips the entries a video iframe left behind, which history.back() would step through one by one.
topbar.addEventListener('click', ev => {
  if (ev.target.closest('[data-rail-open]')) { setRail(true); return; }
  if (ev.target.closest('[data-back]')) window.navigation?.canGoBack ? navigation.back() : history.back();
});
addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > 0), { passive: true });

// soft: refresh this page in place, for changes the user didn't navigate to. It renders into a hidden copy,
// which comes first in the document so the pages' getElementById calls find it, then swaps in one step.
async function route({ soft = false } = {}) {
  const token = ++routeToken;
  // The login screen covers the app, so a hash change before sign-in only leaves the URL alone.
  if (!authUser) return;
  document.getElementById('soft-render')?.remove();
  document.querySelectorAll('.menu').forEach(m => m.remove()); // their actions belong to the page being left
  growGrid = null;
  app = main;
  const [page, ...args] = location.hash.slice(2).split('/');
  // Shows and Movies are now Discover in that mode.
  if (page === 'shows' || page === 'movies') {
    saveMode(page === 'shows' ? 'show' : 'movie');
    location.replace('#/discover');
    return;
  }
  const name = Object.hasOwn(pages, page || 'home') ? page || 'home' : 'home';
  const open = pages[name];
  const opening = navType;
  traversing = opening === 'traverse';
  navType = 'push'; // route() also runs without a navigation, as after signing out
  setBar(typeof open.bar === 'function' ? open.bar(...args) : open.bar);
  if (soft) {
    app = main.cloneNode(false);
    app.id = 'soft-render';
    app.hidden = true;
    main.before(app);
  } else {
    document.querySelectorAll('dialog.video-dialog[open]').forEach(d => d.close()); // or its sound carries on behind the new page
    const current = navFor(page, args[0]);
    document.querySelectorAll('[data-nav]').forEach(a => {
      const i = current.indexOf(a.dataset.nav);
      a.classList.toggle('active', i >= 0);
      if (i < 0) a.removeAttribute('aria-current');
      else a.setAttribute('aria-current', i === 0 ? 'page' : 'true');
    });
    const playing = showsPlayer(page);
    if (!playing && !miniPlayer && activePlayer) closePlayerHost();
    document.body.classList.toggle('playing', playing);
    if (isCompactViewport() && document.body.classList.contains('rail-wide')) setRail(false);
    syncRailGroups();
    document.body.classList.toggle('searching', page === 'search');
    if (page !== 'search') searchBox.value = '';
    scrollTo(0, 0);
    main.innerHTML = skeleton(SKELETONS[name]);
    (page === 'search' ? searchBox : main).focus({ preventScroll: true });
    main.setAttribute('aria-busy', 'true');
  }
  restoreTarget = soft ? 0 : scrollTarget(opening, savedScroll.get(window.navigation?.currentEntry.key));
  try { await open(...args); }
  catch (e) { if (token === routeToken) app.innerHTML = `<div class="page"><p class="error">${esc(e)}</p></div>`; }
  if (token !== routeToken) return;
  main.removeAttribute('aria-busy'); // a soft refresh can overtake a page that was still loading
  if (soft) {
    // The swap replaces whatever had keyboard focus, so it moves to the same control in the new copy.
    const focused = main.contains(document.activeElement) ? document.activeElement : null;
    const again = focused?.id ? `#${CSS.escape(focused.id)}` : focused?.name ? `[name="${CSS.escape(focused.name)}"]:checked` : focused?.hasAttribute('data-sort-open') ? '[data-sort-open]' : null;
    main.replaceChildren(...app.childNodes);
    app.remove();
    app = main;
    if (again) main.querySelector(again)?.focus({ preventScroll: true });
    return;
  }
  if (restoreTarget) scrollTo(0, restoreTarget);
}

// Search as you type. The box only shows on the search page, so each query replaces the last in history,
// and the results swap in place so the page doesn't flash between keystrokes.
let searchTimer;
let typing = false;
searchBox.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (!location.hash.startsWith('#/search')) return; // the person left before the timer ran
    const q = searchBox.value.trim();
    const target = q ? `#/search/${encodeURIComponent(q)}` : '#/search';
    if (target === location.hash) return;
    typing = true;
    location.replace(target);
  }, 130);
});

// Ctrl+K toggles the palette and / opens it, except in the player. / is still a character inside a text field.
const TEXT_FIELD = 'input:not([type="radio"], [type="range"], [type="checkbox"]), textarea, select, [contenteditable]';
document.addEventListener('keydown', ev => {
  if (document.body.classList.contains('playing')) return;
  const toggle = ev.ctrlKey && ev.key.toLowerCase() === 'k';
  const slash = ev.key === '/' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.target.closest?.(TEXT_FIELD);
  if (!toggle && !slash) return;
  ev.preventDefault();
  togglePalette();
});

// The rail starts narrow, and a saved 'wide' widens it on desktop; on narrow viewports it acts as a temporary overlay drawer.
const railToggle = document.getElementById('rail-toggle');
const railBackdrop = document.getElementById('rail-backdrop');
const compactRailQuery = window.matchMedia?.('(max-width: 760px)');
const isCompactViewport = () => !!compactRailQuery?.matches;
function setRail(wide) {
  document.body.classList.toggle('rail-wide', wide);
  railToggle.setAttribute('aria-expanded', String(wide));
  railToggle.setAttribute('aria-label', wide ? 'Collapse navigation' : 'Expand navigation');
  if (railBackdrop) railBackdrop.hidden = !(wide && isCompactViewport());
}
try { setRail(!isCompactViewport() && localStorage.getItem('rail') === 'wide'); } catch {}
railToggle.onclick = () => {
  const wide = !document.body.classList.contains('rail-wide');
  setRail(wide);
  if (!isCompactViewport()) {
    try { localStorage.setItem('rail', wide ? 'wide' : 'narrow'); } catch {}
  }
};
railBackdrop?.addEventListener('click', () => setRail(false));
document.querySelector('.rail')?.addEventListener('click', ev => {
  if (isCompactViewport() && ev.target.closest('a[href], button.fs-btn')) setRail(false);
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && isCompactViewport() && document.body.classList.contains('rail-wide')) setRail(false);
});
compactRailQuery?.addEventListener('change', e => {
  if (e.matches) setRail(false);
  else { try { setRail(localStorage.getItem('rail') === 'wide'); } catch {} }
});

// On a wide rail one group's sub-pages show at a time, starting with the group of the current page.
const railGroups = [...document.querySelectorAll('.rail-group')];
function openRailGroup(group) {
  for (const g of railGroups) {
    const on = g === group;
    g.classList.toggle('open', on);
    const toggle = g.querySelector('.rail-group-toggle');
    toggle.setAttribute('aria-expanded', String(on));
    toggle.setAttribute('aria-label', `${on ? 'Hide' : 'Show'} ${g.dataset.group} pages`);
  }
}
function syncRailGroups() {
  const current = railGroups.find(g => g.querySelector('.active'));
  if (current) openRailGroup(current);
}
for (const g of railGroups) g.querySelector('.rail-group-toggle').onclick = () => openRailGroup(g.classList.contains('open') ? null : g);
openRailGroup(null);

// On a narrow rail the groups and the bottom menu open beside it, on hover or keyboard focus. The delay lets the pointer cross the gap.
const railFlyouts = [...railGroups, document.getElementById('rail-bottom')];
for (const el of railFlyouts) {
  let timer;
  const open = () => {
    clearTimeout(timer);
    railFlyouts.forEach(other => other.classList.toggle('flyout', other === el));
  };
  const close = () => { timer = setTimeout(() => el.classList.remove('flyout'), 150); };
  el.addEventListener('mouseenter', open);
  el.addEventListener('focusin', open);
  el.addEventListener('mouseleave', close);
  el.addEventListener('focusout', close);
}

window.addEventListener('hashchange', () => {
  const soft = typing;
  typing = false;
  if (soft) scrollTo(0, 0);
  route({ soft });
});
// Only text fields and selected text get a menu; the rest of the app shouldn't offer "Reload" or "Save as".
document.addEventListener('contextmenu', ev => { if (!ev.target.closest('input, textarea') && !String(getSelection())) ev.preventDefault(); });
setInterval(() => syncInBackground().catch(console.warn), 15 * 60e3);
// The account screen decides between setup, sign-in, a forced password change and the app itself.
startAuth().catch(e => {
  console.error(e);
  toast(authMessage(e));
});
