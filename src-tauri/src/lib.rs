mod auth;
mod db;
mod keys;
mod nanocrowd;
mod ratings;
mod secrets;
mod trakt;

use serde_json::{Value, json};
#[cfg(any(desktop, test))]
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
#[cfg(desktop)]
use std::io::Write;
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder, window::Color};
#[cfg(desktop)]
use tauri::{Theme, webview::NewWindowResponse};
use tauri_plugin_opener::OpenerExt;

const INJECT_PLAYER: &str = r##"
(() => {
  const top = (() => { try { return window.top === window; } catch { return false; } })();
  if (top || !/^https?:$/.test(location.protocol) || location.hostname === 'tauri.localhost') return;
  // Trailers. YouTube's terms forbid changing its player, and this script clicks settings menus and removes nodes.
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;

  const adSrc = /(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google|popads|popcash|propellerads|onclickads|adsterra|highperformanceformat|juicyads|exoclick|trafficjunky|revcontent|mgid\.com|taboola\.com|outbrain\.com)/i;
  const adNode = '[id*="ad-overlay" i],[class*="ad-overlay" i],[id*="ad-banner" i],[class*="ad-banner" i],[id^="div-gpt-ad" i],[id^="google_ads" i],[class*="adsbygoogle" i],[data-ad-slot],[data-ad-client],[aria-label*="advertisement" i]';
  const drop = root => {
    try {
      root.querySelectorAll('iframe').forEach(f => { if (adSrc.test(f.src || '')) f.remove(); });
      root.querySelectorAll(adNode).forEach(el => el.remove());
    } catch {}
  };
  const watchAds = () => {
    drop(document);
    try {
      new MutationObserver(ms => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'IFRAME' && adSrc.test(n.src || '')) { n.remove(); continue; }
          if (n.matches && n.matches(adNode)) { n.remove(); continue; }
          drop(n);
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch {}
  };
  const rootReady = fn => {
    if (document.documentElement) return fn();
    try {
      const mo = new MutationObserver(() => { if (document.documentElement) { mo.disconnect(); fn(); } });
      mo.observe(document, { childList: true });
    } catch {}
  };
  rootReady(watchAds);
  document.addEventListener('DOMContentLoaded', () => drop(document), { once: true });

  let quality = '1080p';
  let mediaPrefs = { audio: [], subtitle: ['en', 'eng', 'english'] };
  let probe = false; // a hidden frame in the app's server race: kept muted, and only reports its video height
  let audioApplied = false;
  let subApplied = false;
  let subStreak = 0;
  let subUiTries = 0;
  let audioUiTries = 0;
  let userTouchedTrack = false;
  let synthClick = false;
  let subLoading = 0;
  let lastSubState = '';
  const postSub = state => {
    if (probe) return;
    if (state === lastSubState && state !== 'downloading') return;
    lastSubState = state;
    try { window.top.postMessage({ __rasenplaySubStatus: { state, lang: 'en' } }, '*'); } catch {}
  };
  const subUrlRe = /\.(vtt|srt|ass|ssa|dfxp|ttml)(\?|#|$)/i;
  const nonEnSubRe = /[\/._-](?:ar|ara|arabic|es|spa|spanish|fr|fre|french|de|ger|german|pt|por|portuguese|ru|rus|russian|tr|tur|turkish|id|ind|vi|vie|th|tha|zh|chi|ja|jpn|ko|kor|it|ita|nl|dut|pl|pol|ro|ron|hi|hin|bn|ben)\.(?:vtt|srt|ass|ssa|dfxp|ttml)(?:\?|#|$)/i;
  const isTrackSubUrl = u => typeof u === 'string' && subUrlRe.test(u) && !nonEnSubRe.test(u);
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const langRank = (lang, name, cands) => {
    if (!Array.isArray(cands) || !cands.length) return Infinity;
    const l = String(lang ?? '').toLowerCase().trim();
    const n = String(name ?? '').toLowerCase().trim();
    if ((!l && !n) || /^(off|none|disabled?|auto)$/i.test(n)) return Infinity;
    for (let i = 0; i < cands.length; i++) {
      const c = String(cands[i] ?? '').toLowerCase().trim();
      if (!c) continue;
      const codeHit = l === c || l.startsWith(c + '-') || l.startsWith(c + '_');
      const wordHit = /^[a-z0-9]+$/.test(c)
        ? new RegExp('(?:^|[^a-z0-9])' + escRe(c) + '(?:$|[^a-z0-9])', 'i').test(n)
        : n.includes(c);
      if (codeHit || wordHit) {
        const secondary = /\b(forced|sdh|cc|sign)\b/i.test(n) ? 0.5 : 0;
        return i + secondary;
      }
    }
    return Infinity;
  };
  const pickTrack = (list, getLang, getName, cands) => {
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < (list?.length || 0); i++) {
      const item = list[i];
      const s = langRank(getLang(item), getName(item), cands);
      if (s < bestScore) { bestScore = s; bestIdx = i; }
    }
    return bestIdx;
  };
  const hlsList = [];
  const attachHls = (h, H) => {
    try {
      hlsList.push(h);
      if (hlsList.length > 4) hlsList.shift();
      const ev = H?.Events || {};
      const on = (k, def, fn) => { try { h.on?.(ev[k] || def, fn); } catch {} };
      on('MANIFEST_PARSED', 'hlsManifestParsed', () => { audioApplied = false; subApplied = false; subStreak = 0; applyMediaPrefs(); });
      on('AUDIO_TRACKS_UPDATED', 'hlsAudioTracksUpdated', () => { audioApplied = false; applyMediaPrefs(); });
      on('SUBTITLE_TRACKS_UPDATED', 'hlsSubtitleTracksUpdated', () => { subApplied = false; subStreak = 0; applyMediaPrefs(); });
      on('SUBTITLE_TRACK_LOADING', 'hlsSubtitleTrackLoading', () => { if (h?.subtitleTrack >= 0) postSub('downloading'); });
      on('SUBTITLE_FRAG_LOADING', 'hlsSubtitleFragLoading', () => { if (h?.subtitleTrack >= 0) postSub('downloading'); });
      on('SUBTITLE_TRACK_LOADED', 'hlsSubtitleTrackLoaded', () => { if (h?.subtitleTrack >= 0) postSub('ready'); });
      on('SUBTITLE_FRAG_PROCESSED', 'hlsSubtitleFragProcessed', () => { if (h?.subtitleTrack >= 0) postSub('ready'); });
      on('ERROR', 'hlsError', (_, data) => {
        if (data?.type === 'networkError' && /subtitle/i.test(String(data?.details || ''))) postSub('error');
      });
    } catch {}
  };
  // Buffers 3 minutes ahead in players built on a global hls.js, so seeking within that needs no network.
  // shortcut: players that bundle hls.js privately (or play DASH) keep their own buffer; reach them only if one exposes a config.
  const AHEAD = 180;
  const tuneConfig = c => {
    if (!c || typeof c !== 'object') return c;
    const out = { ...c };
    if (!(out.maxBufferLength >= AHEAD)) out.maxBufferLength = AHEAD;
    if (!(out.maxMaxBufferLength >= AHEAD * 2)) out.maxMaxBufferLength = AHEAD * 2;
    if (!(out.maxBufferSize >= 300e6)) out.maxBufferSize = 300e6;
    // Played-out video counts against the same memory, so keep only a minute behind.
    if (!(out.backBufferLength <= 60)) out.backBufferLength = 60;
    return out;
  };
  const tuneHls = H => {
    if (typeof H !== 'function' || H.__rasenplay || typeof H.isSupported !== 'function') return H;
    // Wraps the constructor rather than DefaultConfig, since a page's own `new Hls(config)` overrides the defaults.
    const T = class extends H {
      constructor(c, ...r) {
        super(tuneConfig(c || {}), ...r);
        attachHls(this, H);
      }
    };
    try { Object.defineProperty(T, '__rasenplay', { value: true }); } catch {}
    return T;
  };
  try {
    let hls = tuneHls(window.Hls);
    Object.defineProperty(window, 'Hls', { configurable: true, enumerable: true, get: () => hls, set: v => { hls = tuneHls(v); } });
  } catch {}
  let applied = null;
  let timer = null;
  let tickN = 0;
  let uiN = 0;
  const target = () => quality === 'auto' ? 0 : +quality.replace(/p$/i, '');
  const visible = el => {
    try {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
    } catch { return false; }
  };
  const label = el => (el.getAttribute?.('aria-label') || el.title || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const deep = (root, sel, out = []) => {
    try { root.querySelectorAll(sel).forEach(e => out.push(e)); } catch {}
    try { root.querySelectorAll('*').forEach(e => { if (e.shadowRoot) deep(e.shadowRoot, sel, out); }); } catch {}
    return out;
  };
  const click = el => {
    synthClick = true;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      try { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); } catch {}
    }
    try { el.click(); } catch {}
    setTimeout(() => { synthClick = false; }, 50);
  };
  try {
    document.addEventListener('pointerdown', e => {
      if (synthClick || !e.isTrusted) return;
      const btn = e.target?.closest?.('button,[role="button"],[role="menuitemradio"],[role="option"],[role="menuitem"],select');
      if (btn && /\b(cc|caption|subtitle|audio|language|track|english|hindi)\b/i.test(label(btn))) {
        userTouchedTrack = true;
      }
    }, true);
  } catch {}
  let autoDone = false;
  const autoPlay = () => {
    if (autoDone) return;
    try {
      const v = [...document.querySelectorAll('video')].find(x => x.readyState > 0);
      if (v) {
        if (!v.paused) { autoDone = true; return; }
        if (probe) v.muted = true; // probes have no autoplay permission, so only a muted video may start
        const p = v.play();
        if (p && p.then) p.then(() => { autoDone = true; }).catch(() => {});
        else autoDone = true;
        return;
      }
      const b = document.querySelector('#bigPlay, .jw-bigplay');
      if (b && visible(b)) { click(b); autoDone = true; }
    } catch {}
  };
  const startPlay = () => {
    autoPlay();
    setTimeout(autoPlay, 1500);
    setTimeout(autoPlay, 4000);
    setTimeout(autoPlay, 8000);
  };
  rootReady(startPlay);
  const norm = q => {
    const s = String(q ?? '').toLowerCase();
    if (s === 'auto') return 'auto';
    const n = +((s.match(/(\d{3,4})/) || [])[1] || 0);
    if (n >= 2160) return '2160p';
    if (n >= 1080) return '1080p';
    if (n >= 720) return '720p';
    if (n >= 480) return '480p';
    return '1080p';
  };
  const levels = p => {
    try { return (p.getQualityLevels() || []).map((l, i) => ({ i, h: +l.height || +((String(l.label || '').match(/(\d{3,4})/) || [])[1] || 0), a: /auto/i.test(String(l.label || '')), label: String(l.label || '') })); } catch { return []; }
  };
  const best = (ls, h) => {
    const exact = ls.find(l => !l.a && (l.h === h || new RegExp('^' + h + 'p?$', 'i').test(l.label)));
    if (exact) return exact.i;
    const hs = ls.filter(l => !l.a && l.h > 0);
    if (!hs.length) return -1;
    const lower = hs.filter(l => l.h <= h).sort((a, b) => b.h - a.h)[0];
    return (lower || hs.sort((a, b) => a.h - b.h)[0]).i;
  };
  const jw = () => {
    try {
      const f = window.jwplayer;
      if (typeof f !== 'function') return null;
      const p = f();
      return p && typeof p.getQualityLevels === 'function' ? p : null;
    } catch { return null; }
  };
  const apply = () => {
    if (quality === 'auto' || applied === quality) return true;
    const p = jw();
    if (p) {
      const ls = levels(p);
      if (!ls.length) return false;
      const i = best(ls, target());
      if (i < 0) return false;
      let cur = null; try { cur = p.getCurrentQuality(); } catch {}
      if (cur !== i) { try { p.setCurrentQuality(i); } catch {} }
      applied = quality;
      return true;
    }
    if (uiN >= 3) return false;
    const h = target();
    const opt = deep(document, 'button,[role="option"],[role="menuitemradio"],[role="menuitem"],li,a').find(el => visible(el) && !/auto/i.test(label(el)) && new RegExp('^' + h + 'p?$', 'i').test(label(el)));
    if (opt) {
      click(opt.closest('button,[role="option"],[role="menuitemradio"],[role="menuitem"],[tabindex],li') || opt);
      applied = quality;
      return true;
    }
    const q = deep(document, 'button,[role="button"],[aria-label],[tabindex]').find(el => visible(el) && /^(quality|settings)$/i.test(label(el)));
    if (q) { uiN++; click(q.closest('button,[role="button"],[tabindex]') || q); return false; }
    return false;
  };
  const closePlayerMenu = () => {
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })); } catch {}
  };
  const hookVideoTracks = v => {
    if (!v || v.__rpTrackHooked) return;
    v.__rpTrackHooked = 1;
    const resetSub = () => { if (!userTouchedTrack) { subApplied = false; subStreak = 0; applyMediaPrefs(); } };
    const resetAudio = () => { if (!userTouchedTrack) { audioApplied = false; applyMediaPrefs(); } };
    try { v.textTracks?.addEventListener?.('addtrack', resetSub); } catch {}
    try { v.audioTracks?.addEventListener?.('addtrack', resetAudio); } catch {}
    try { v.addEventListener('loadedmetadata', () => { resetAudio(); resetSub(); }); } catch {}
    try { v.addEventListener('play', () => { if (!userTouchedTrack) applyMediaPrefs(); }); } catch {}
  };
  const applyMediaPrefs = () => {
    if (probe || userTouchedTrack) return;
    try {
      const vids = deep(document, 'video');
      vids.forEach(hookVideoTracks);

      if (!audioApplied && mediaPrefs.audio.length) {
        for (const h of hlsList) {
          const ts = h?.audioTracks;
          if (ts?.length > 1) {
            const idx = pickTrack(ts, t => t.lang, t => t.name || t.groupId, mediaPrefs.audio);
            if (idx >= 0) { if (h.audioTrack !== idx) h.audioTrack = idx; audioApplied = true; break; }
          }
        }
        if (!audioApplied) {
          for (const mp of deep(document, 'media-player')) {
            const ts = mp?.audioTracks;
            if (ts?.length > 1) {
              const idx = pickTrack(ts, t => t.language, t => t.label, mediaPrefs.audio);
              if (idx >= 0) { ts[idx].selected = true; audioApplied = true; break; }
            }
          }
        }
        const p = !audioApplied && jw();
        const jwAudio = p && p.getAudioTracks?.();
        if (jwAudio?.length > 1) {
          const idx = pickTrack(jwAudio, t => t.language || t.lang, t => t.name || t.label, mediaPrefs.audio);
          if (idx >= 0) { try { p.setCurrentAudioTrack?.(idx); } catch {} audioApplied = true; }
        }
        if (!audioApplied && typeof window.videojs?.getAllPlayers === 'function') {
          for (const vp of window.videojs.getAllPlayers() || []) {
            const at = vp?.audioTracks?.();
            if (at?.length > 1) {
              const idx = pickTrack(at, t => t.language, t => t.label, mediaPrefs.audio);
              if (idx >= 0) {
                for (let k = 0; k < at.length; k++) at[k].enabled = k === idx;
                audioApplied = true;
                break;
              }
            }
          }
        }
        if (!audioApplied) {
          for (const v of vids) {
            const at = v?.audioTracks;
            if (at?.length > 1) {
              const idx = pickTrack(at, t => t.language, t => t.label, mediaPrefs.audio);
              if (idx >= 0) {
                for (let k = 0; k < at.length; k++) at[k].enabled = k === idx;
                audioApplied = true;
                break;
              }
            }
            const shaka = v?.shakaPlayer || window.player;
            if (typeof shaka?.selectAudioLanguage === 'function' && typeof shaka?.getAudioLanguages === 'function') {
              const langs = shaka.getAudioLanguages() || [];
              const idx = pickTrack(langs, x => x, x => x, mediaPrefs.audio);
              if (idx >= 0) { try { shaka.selectAudioLanguage(langs[idx]); } catch {} audioApplied = true; break; }
            }
          }
        }
        if (!audioApplied && tickN >= 3 && audioUiTries < 2) {
          const opts = deep(document, '[role="menuitemradio"],[role="option"],[role="menuitem"],li,button')
            .filter(el => visible(el) && !el.querySelector?.('button,input'));
          const bestOpt = pickTrack(opts, () => '', el => label(el), mediaPrefs.audio);
          if (bestOpt >= 0) {
            click(opts[bestOpt]);
            audioApplied = true;
            setTimeout(closePlayerMenu, 150);
          } else {
            const audBtn = deep(document, 'button,[role="button"],[aria-label]')
              .find(el => visible(el) && /^(audio|audio\s*track|language)$/i.test(label(el)));
            if (audBtn) { audioUiTries++; click(audBtn); }
          }
        }
      }

      if (!subApplied && mediaPrefs.subtitle.length) {
        for (const h of hlsList) {
          const ts = h?.subtitleTracks;
          if (ts?.length > 0) {
            const idx = pickTrack(ts, t => t.lang, t => t.name, mediaPrefs.subtitle);
            if (idx >= 0) {
              try { h.subtitleDisplay = true; } catch {}
              if (h.subtitleTrack !== idx) { postSub('downloading'); h.subtitleTrack = idx; }
              subApplied = true;
              break;
            }
          }
        }
        if (!subApplied) {
          for (const mp of deep(document, 'media-player')) {
            const subs = [...(mp?.textTracks || [])].filter(t => t.kind === 'subtitles' || t.kind === 'captions');
            const idx = pickTrack(subs, t => t.language, t => t.label, mediaPrefs.subtitle);
            if (idx >= 0) {
              subs.forEach((t, k) => { t.mode = k === idx ? 'showing' : 'disabled'; });
              if (subs[idx].mode === 'showing') subApplied = true;
              break;
            }
          }
        }
        const p = !subApplied && jw();
        const jwCaps = p && p.getCaptionsList?.();
        if (jwCaps?.length > 0) {
          const idx = pickTrack(jwCaps, t => t.id || t.language, t => t.label || t.name, mediaPrefs.subtitle);
          if (idx >= 0) {
            postSub('downloading');
            try { p.setCurrentCaptions?.(idx); } catch {}
            subApplied = true;
            setTimeout(() => postSub('ready'), 900);
          }
        }
        if (!subApplied && typeof window.videojs?.getAllPlayers === 'function') {
          for (const vp of window.videojs.getAllPlayers() || []) {
            const tt = vp?.textTracks?.();
            const subs = [];
            for (let k = 0; k < (tt?.length || 0); k++) {
              if (tt[k].kind === 'subtitles' || tt[k].kind === 'captions') subs.push(tt[k]);
            }
            const idx = pickTrack(subs, t => t.language, t => t.label, mediaPrefs.subtitle);
            if (idx >= 0) {
              for (let k = 0; k < subs.length; k++) subs[k].mode = k === idx ? 'showing' : 'disabled';
              subStreak++;
              if (subStreak >= 3) subApplied = true;
              break;
            }
          }
        }
        if (!subApplied) {
          for (const v of vids) {
            const plyr = v?.plyr || v.closest?.('.plyr')?.plyr || (window.player?.media === v ? window.player : null);
            const subs = [...(v?.textTracks || [])].filter(t => t.kind === 'subtitles' || t.kind === 'captions');
            const idx = pickTrack(subs, t => t.language, t => t.label, mediaPrefs.subtitle);
            if (plyr?.captions && idx >= 0) {
              try {
                if (typeof plyr.currentTrack === 'number' && plyr.currentTrack !== idx) plyr.currentTrack = idx;
                if (typeof plyr.toggleCaptions === 'function') plyr.toggleCaptions(true);
                else plyr.captions.active = true;
              } catch {}
            }
            if (idx >= 0) {
              const targetTrack = subs[idx];
              const wasShowing = targetTrack.mode === 'showing';
              for (let k = 0; k < subs.length; k++) subs[k].mode = k === idx ? 'showing' : 'disabled';
              if (wasShowing && targetTrack.mode === 'showing') subStreak++;
              else subStreak = 1;

              const domTracks = [...v.querySelectorAll('track')];
              const domMatch = domTracks.find(tr => tr.track === targetTrack)
                || domTracks.find(tr => langRank(tr.srclang, tr.label, mediaPrefs.subtitle) < Infinity);
              if (domMatch && !domMatch.__rpWatched) {
                domMatch.__rpWatched = 1;
                if (domMatch.readyState === 1 || domMatch.readyState === 0) {
                  postSub('downloading');
                  domMatch.addEventListener('load', () => postSub('ready'), { once: true });
                  domMatch.addEventListener('error', () => postSub('error'), { once: true });
                } else if (domMatch.readyState === 2) {
                  postSub('ready');
                }
              }
              if (subStreak >= 3) subApplied = true;
              break;
            }
            const shaka = v?.shakaPlayer || window.player;
            if (typeof shaka?.selectTextLanguage === 'function') {
              try {
                shaka.selectTextLanguage('en');
                shaka.setTextTrackVisibility?.(true);
                subApplied = true;
                break;
              } catch {}
            }
          }
        }
        if (!subApplied && tickN >= 3 && subUiTries < 2) {
          const opts = deep(document, '[role="menuitemradio"],[role="option"],[role="menuitem"],li,button')
            .filter(el => visible(el) && !el.querySelector?.('button,input'));
          const bestOpt = pickTrack(opts, () => '', el => label(el), mediaPrefs.subtitle);
          if (bestOpt >= 0) {
            click(opts[bestOpt]);
            subStreak = 3;
            subApplied = true;
            setTimeout(closePlayerMenu, 150);
          } else {
            const ccBtn = deep(document, 'button,[role="button"],[aria-label]')
              .find(el => visible(el) && /^(cc|captions?|subtitles?)$/i.test(label(el)));
            if (ccBtn) {
              const pressed = ccBtn.getAttribute('aria-pressed') === 'true' || ccBtn.getAttribute('aria-checked') === 'true';
              subUiTries++;
              if (!pressed) click(ccBtn);
            }
          }
        }
      }
    } catch {}
  };
  try {
    if (typeof window.fetch === 'function' && !window.fetch.__rasenplaySub) {
      const origFetch = window.fetch.bind(window);
      const wrappedFetch = function(input, init) {
        const url = typeof input === 'string' ? input : (input?.url || '');
        const isSub = !probe && isTrackSubUrl(url);
        if (isSub) { subLoading++; postSub('downloading'); }
        const p = origFetch(input, init);
        if (isSub && p && typeof p.then === 'function') {
          p.then(
            res => {
              subLoading = Math.max(0, subLoading - 1);
              if (res && !res.ok) postSub('error');
              else if (subLoading === 0) postSub('ready');
            },
            () => { subLoading = Math.max(0, subLoading - 1); postSub('error'); }
          );
        }
        return p;
      };
      try { Object.defineProperty(wrappedFetch, '__rasenplaySub', { value: true }); } catch {}
      window.fetch = wrappedFetch;
    }
    const XHR = window.XMLHttpRequest;
    if (XHR?.prototype && !XHR.prototype.__rasenplaySub) {
      const origOpen = XHR.prototype.open;
      const origSend = XHR.prototype.send;
      XHR.prototype.open = function(method, url, ...rest) {
        this.__rpSubUrl = typeof url === 'string' ? url : String(url || '');
        return origOpen.call(this, method, url, ...rest);
      };
      XHR.prototype.send = function(...args) {
        if (!probe && this.__rpSubUrl && isTrackSubUrl(this.__rpSubUrl)) {
          subLoading++;
          postSub('downloading');
          this.addEventListener('loadend', () => {
            subLoading = Math.max(0, subLoading - 1);
            if (this.status >= 200 && this.status < 400) {
              if (subLoading === 0) postSub('ready');
            } else {
              postSub('error');
            }
          }, { once: true });
        }
        return origSend.apply(this, args);
      };
      XHR.prototype.__rasenplaySub = true;
    }
  } catch {}
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const tick = () => {
    tickN++;
    if (tickN <= 10) relay(quality);
    applyMediaPrefs();
    const qDone = quality === 'auto' || applied === quality;
    if (!qDone) apply();
    if ((quality === 'auto' || applied === quality) && audioApplied && subApplied) { stop(); return; }
    if (tickN >= 40) stop();
  };
  const start = () => {
    if (timer) return;
    timer = setInterval(tick, 750);
    setTimeout(tick, 800);
  };
  const relay = q => {
    try {
      document.querySelectorAll('iframe').forEach(f => {
        try { f.contentWindow.postMessage({ __rasenplayQuality: q, __rasenplayMedia: mediaPrefs }, '*'); } catch {}
        if (probe) try { f.contentWindow.postMessage({ __rasenplayProbe: 1 }, '*'); } catch {}
      });
    } catch {}
  };
  const watchFrames = () => {
    try {
      const bindFrame = f => {
        if (!f || f.__rasenplayQ) return;
        f.__rasenplayQ = 1;
        f.addEventListener('load', () => relay(quality));
        relay(quality);
      };
      document.querySelectorAll('iframe').forEach(bindFrame);
      new MutationObserver(ms => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'IFRAME') bindFrame(n);
          else if (n.querySelectorAll) n.querySelectorAll('iframe').forEach(bindFrame);
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch {}
  };
  rootReady(watchFrames);

  // Reports playback to the app for its local "Recently played" list. Short videos are usually ads.
  let reported = -1;
  setInterval(() => {
    try {
      const list = document.querySelectorAll('video');
      const videos = list.length ? [...list] : deep(document, 'video');
      const v = videos.filter(x => Number.isFinite(x.duration) && x.duration >= 60).sort((a, b) => b.duration - a.duration)[0];
      if (probe || !v || v.currentTime < 1 || v.currentTime === reported) return;
      reported = v.currentTime;
      window.top.postMessage({ __rasenplayProgress: { t: v.currentTime, d: v.duration } }, '*');
    } catch {}
  }, 5000);

  // Reports the tallest main video to the app, which races its servers on it.
  let tallest = 0;
  let heightTicks = 0;
  setInterval(() => {
    // Every second through the race, then every 5 so idle frames don't walk their DOM forever.
    if (++heightTicks > 30 && heightTicks % 5) return;
    try {
      const list = document.querySelectorAll('video');
      const videos = list.length ? [...list] : deep(document, 'video');
      if (probe) videos.forEach(x => { x.muted = true; });
      const v = videos.filter(x => Number.isFinite(x.duration) && x.duration >= 60).sort((a, b) => b.duration - a.duration)[0];
      if (!v) return;
      const p = jw();
      const h = Math.max(v.videoHeight || 0, ...(p ? levels(p).map(l => l.h) : []));
      if (h <= tallest) return;
      tallest = h;
      window.top.postMessage({ __rasenplayVideo: { h } }, '*');
    } catch {}
  }, 1000);

  window.addEventListener('message', e => {
    const d = e.data;
    if (d && typeof d === 'object' && d.__rasenplayProbe && !probe) {
      probe = true;
      try { document.querySelectorAll('video').forEach(x => { x.muted = true; }); } catch {}
      relay(quality);
      return;
    }
    if (!d || typeof d !== 'object') return;
    let changed = false;
    if (d.__rasenplayMedia && typeof d.__rasenplayMedia === 'object') {
      const a = Array.isArray(d.__rasenplayMedia.audio) ? d.__rasenplayMedia.audio : [];
      const s = Array.isArray(d.__rasenplayMedia.subtitle) ? d.__rasenplayMedia.subtitle : ['en', 'eng', 'english'];
      if (JSON.stringify(a) !== JSON.stringify(mediaPrefs.audio) || JSON.stringify(s) !== JSON.stringify(mediaPrefs.subtitle)) {
        mediaPrefs = { audio: a, subtitle: s };
        audioApplied = false;
        subApplied = false;
        subStreak = 0;
        subUiTries = 0;
        audioUiTries = 0;
        changed = true;
      }
    }
    if ('__rasenplayQuality' in d) {
      const q = norm(d.__rasenplayQuality);
      if (q !== quality) { quality = q; applied = null; tickN = 0; uiN = 0; stop(); changed = true; }
      if (q === 'auto') applied = 'auto';
    } else if (!changed) return;
    relay(quality);
    if (changed) { applyMediaPrefs(); start(); }
  });
  setTimeout(() => { if (!applied) start(); }, 1000);
})();
"##;

// Every pop-up is denied. Only links to these sites open, in the system browser.
const EXTERNAL_HOSTS: &[&str] = &[
    "imdb.com",
    "letterboxd.com",
    "trakt.tv",
    "themoviedb.org",
    "rottentomatoes.com",
    "metacritic.com",
    "youtube.com",
    "myanimelist.net",
    "mdblist.com",
    "github.com",
];

const RELEASES_API: &str = "https://api.github.com/repos/MdRasen/RasenPlay/releases/latest";
const RELEASES_PAGE: &str = "https://github.com/MdRasen/RasenPlay/releases";
const UPDATE_USER_AGENT: &str = concat!("RasenPlay/", env!("CARGO_PKG_VERSION"));

fn is_external_allowed(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|h| EXTERNAL_HOSTS.iter().any(|d| h == *d || h.ends_with(&format!(".{d}"))))
}

#[tauri::command]
fn open_external(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|e| e.to_string())?;
    if !is_external_allowed(&parsed) {
        return Err("Blocked external link.".into());
    }
    app.opener().open_url(parsed.as_str(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_server_external(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|e| e.to_string())?;
    if parsed.scheme() != "https" || parsed.host_str().is_none() {
        return Err("Only HTTPS server links can be opened externally.".into());
    }
    app.opener().open_url(parsed.as_str(), None::<&str>).map_err(|e| e.to_string())
}

fn is_app_page(url: &Url) -> bool {
    url.host_str() == Some("tauri.localhost") || (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
}

fn is_bearer_token(key: &str) -> bool {
    key.contains('.')
}

async fn tmdb_fetch(s: &trakt::State, path: &str, query: &BTreeMap<String, String>) -> Result<Value, String> {
    let req = s.http.get(format!("https://api.themoviedb.org/3{path}"));
    let req = if is_bearer_token(keys::TMDB.as_str()) {
        req.bearer_auth(keys::TMDB.as_str())
    } else {
        req.query(&[("api_key", keys::TMDB.as_str())])
    };
    let res = req
        .query(query)
        .send()
        .await
        // reqwest names the URL in its errors, and this one carries the API key.
        .map_err(|e| e.without_url().to_string())?;
    let status = res.status();
    trakt::log_request("tmdb", "GET", status.as_u16(), path);
    // An error page may not be JSON; the status still says what went wrong, and art() needs to see a 404.
    let body: Value = if status.is_success() {
        res.json().await.map_err(|e| e.without_url().to_string())?
    } else {
        res.json().await.unwrap_or(Value::Null)
    };
    if status.is_success() {
        Ok(body)
    } else {
        Err(format!("{} TMDB: {}", status.as_u16(), body["status_message"].as_str().unwrap_or("request failed")))
    }
}

#[tauri::command]
async fn tmdb(s: tauri::State<'_, trakt::State>, path: String, query: Option<BTreeMap<String, String>>) -> Result<Value, String> {
    s.require_user().await?;
    if !path.starts_with('/') {
        return Err("bad path".into());
    }
    tmdb_cached(&s, &path, &query.unwrap_or_default()).await
}

/// A TMDB GET through the local cache, for the frontend and for other commands.
pub(crate) async fn tmdb_cached(s: &trakt::State, path: &str, query: &BTreeMap<String, String>) -> Result<Value, String> {
    // Airing shows gain episodes; a movie's details rarely change. TMDB's terms allow caching for up to 6 months.
    let ttl = if path.starts_with("/find/") || path.ends_with("/external_ids") {
        30 * 86_400 // an IMDb id always maps to the same TMDB id
    } else if path.starts_with("/movie/") {
        7 * 86_400
    } else {
        86_400
    };
    // The key leaves out the API key, and BTreeMap keeps the query in a stable order.
    let key = format!("tmdb {path} {}", serde_json::to_string(query).map_err(|e| e.to_string())?);
    s.db.through(&key, ttl, false, tmdb_fetch(s, path, query)).await
}

/// A title's external ids, for the ratings lookup. A 404 is remembered as `{}`, as `art` does, so a title TMDB has
/// dropped isn't asked for again, and only a few run at once, since one page of cards can ask for many.
pub(crate) async fn tmdb_ids(s: &trakt::State, kind: &str, id: u64) -> Result<Value, String> {
    static TURNS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(6);
    let path = format!("/{kind}/{id}/external_ids");
    // The same key tmdb_cached would use, so either fills the cache for the other.
    let fetch = async {
        let _turn = TURNS.acquire().await.map_err(|e| e.to_string())?;
        match tmdb_fetch(s, &path, &BTreeMap::new()).await {
            Err(e) if e.starts_with("404") => Ok(json!({})),
            other => other,
        }
    };
    s.db.through(&format!("tmdb {path} {{}}"), 30 * 86_400, false, fetch).await
}

/// All a card draws from TMDB's record for a title.
fn art_of(d: &Value) -> Value {
    json!({
        "poster": d["poster_path"].as_str().or(d["profile_path"].as_str()),
        "backdrop": d["backdrop_path"].as_str(),
        "logo": d["images"]["logos"][0]["file_path"].as_str(),
    })
}

/// Artwork for a card. Pictures rarely change, so one small entry lasts a month, whichever kind of card asks,
/// where storing the whole record for each card cost a request a day per show and many times the disk space.
#[tauri::command]
async fn art(s: tauri::State<'_, trakt::State>, kind: String, id: u64) -> Result<Value, String> {
    s.require_user().await?;
    if !["movie", "tv", "person"].contains(&kind.as_str()) {
        return Err("bad art kind".into());
    }
    let query = BTreeMap::from([
        ("append_to_response".to_string(), "images".to_string()),
        ("include_image_language".to_string(), "en,null".to_string()),
    ]);
    let path = format!("/{kind}/{id}");
    let fetch = async {
        match tmdb_fetch(&s, &path, &query).await {
            Ok(d) => Ok(art_of(&d)),
            // Gone from TMDB, so remember that rather than asking again for every card.
            Err(e) if e.starts_with("404") => Ok(json!({})),
            Err(e) => Err(e),
        }
    };
    s.db.through(&format!("art {kind} {id}"), 30 * 86_400, false, fetch).await
}

/// Drops cached TMDB details, seasons, and artwork for a title or person so the next load pulls fresh metadata.
#[tauri::command]
fn tmdb_forget(s: tauri::State<'_, trakt::State>, kind: String, id: u64) -> Result<(), String> {
    s.check_signed_in()?;
    if !["movie", "tv", "person"].contains(&kind.as_str()) {
        return Err("bad kind".into());
    }
    s.db.forget_prefix(&format!("tmdb /{kind}/{id} "));
    s.db.forget_prefix(&format!("tmdb /{kind}/{id}/"));
    s.db.forget(&format!("art {kind} {id}"));
    Ok(())
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64, bool)> {
    let trimmed = raw.trim().strip_prefix('v').unwrap_or(raw.trim());
    let (core, pre) = match trimmed.split_once('-') {
        Some((c, p)) => (c, !p.is_empty()),
        None => (trimmed, false),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch, pre))
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    let (Some((la, lb, lc, l_pre)), Some((ca, cb, cc, c_pre))) = (parse_semver(latest), parse_semver(current)) else {
        return false;
    };
    (la, lb, lc, !l_pre) > (ca, cb, cc, !c_pre)
}

fn build_update_info(release: &Value, current: &str) -> Value {
    let tag = release["tag_name"].as_str().unwrap_or("").trim();
    let html_url = release["html_url"].as_str().filter(|u| u.starts_with("https://")).unwrap_or(RELEASES_PAGE);
    let assets = release["assets"].as_array();
    let find_asset = |pred: &dyn Fn(&str) -> bool| {
        assets.and_then(|list| {
            list.iter().find_map(|a| {
                let name = a["name"].as_str()?;
                let url = a["browser_download_url"].as_str()?;
                (pred(name) && url.starts_with("https://")).then_some((name, url))
            })
        })
    };
    #[cfg(not(target_os = "android"))]
    let (download_url, sha256_url) = {
        let exe = find_asset(&|n| n == "RasenPlay-Setup-x64.exe").or_else(|| find_asset(&|n| n.ends_with(".exe")));
        let sha_name = exe.map(|(n, _)| format!("{n}.sha256"));
        let sha =
            sha_name.as_deref().and_then(|target| find_asset(&|n| n == target)).or_else(|| find_asset(&|n| n.ends_with(".exe.sha256")));
        (exe.map(|(_, u)| u).unwrap_or(html_url), sha.map(|(_, u)| u))
    };
    #[cfg(target_os = "android")]
    let (download_url, sha256_url): (&str, Option<&str>) = {
        let apk = find_asset(&|n| n == "RasenPlay-Android.apk").or_else(|| find_asset(&|n| n.ends_with(".apk")));
        (apk.map(|(_, u)| u).unwrap_or(html_url), None)
    };
    let available = !tag.is_empty() && is_newer_version(tag, current);
    json!({
        "current": current,
        "latest": (!tag.is_empty()).then_some(tag),
        "available": available,
        "url": html_url,
        "download_url": download_url,
        "sha256_url": sha256_url,
        "published_at": release["published_at"].as_str(),
    })
}

#[cfg(any(desktop, test))]
fn is_trusted_github_asset(raw: &str) -> bool {
    let Ok(url) = Url::parse(raw) else { return false };
    url.scheme() == "https" && url.host_str().is_some_and(|h| h == "github.com" || h.ends_with(".githubusercontent.com"))
}

#[cfg(any(desktop, test))]
fn parse_sha256_digest(text: &str) -> Option<String> {
    let token = text.split_whitespace().next()?;
    (token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit())).then(|| token.to_ascii_lowercase())
}

#[cfg(any(desktop, test))]
fn finish_sha256(hasher: Sha256) -> String {
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(any(desktop, test))]
fn safe_tag_slug(tag: &str) -> String {
    let cleaned: String = tag.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_').collect();
    let trimmed = cleaned.trim_start_matches('.');
    if trimmed.is_empty() || trimmed.contains("..") { "latest".to_string() } else { trimmed.to_string() }
}

fn release_tag_from_location(location: &str) -> Option<String> {
    let base = Url::parse("https://github.com/").ok()?;
    let url = base.join(location.trim()).ok()?;
    if url.scheme() != "https" || url.host_str() != Some("github.com") {
        return None;
    }
    let (_, raw_tag) = url.path().split_once("/releases/tag/")?;
    let tag = raw_tag.trim().trim_matches('/');
    (!tag.is_empty() && !tag.contains('/') && !tag.contains("..")).then(|| tag.to_string())
}

fn release_json_from_tag(tag: &str) -> Value {
    json!({
        "tag_name": tag,
        "html_url": format!("{RELEASES_PAGE}/tag/{tag}"),
        "assets": [
            { "name": "RasenPlay-Setup-x64.exe", "browser_download_url": format!("{RELEASES_PAGE}/download/{tag}/RasenPlay-Setup-x64.exe") },
            { "name": "RasenPlay-Setup-x64.exe.sha256", "browser_download_url": format!("{RELEASES_PAGE}/download/{tag}/RasenPlay-Setup-x64.exe.sha256") }
        ]
    })
}

async fn fetch_latest_release_via_web() -> Result<Option<Value>, String> {
    let client = trakt::http_builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("Could not initialize update client: {e}"))?;
    let resp = client
        .head(format!("{RELEASES_PAGE}/latest"))
        .header("User-Agent", UPDATE_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Could not check GitHub releases page: {e}"))?;
    let status = resp.status();
    trakt::log_request("github-web", "HEAD", status.as_u16(), "/MdRasen/RasenPlay/releases/latest");
    if status.is_redirection() {
        let Some(loc) = resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()) else {
            return Ok(None);
        };
        return Ok(release_tag_from_location(loc).map(|t| release_json_from_tag(&t)));
    }
    if status.as_u16() == 404 {
        return Ok(None);
    }
    Err(format!("GitHub releases page returned status {}", status.as_u16()))
}

async fn fetch_latest_release(s: &trakt::State) -> Result<Value, String> {
    let resp = s
        .http
        .get(RELEASES_API)
        .header("User-Agent", UPDATE_USER_AGENT)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?;
    let status = resp.status();
    trakt::log_request("github", "GET", status.as_u16(), "/repos/MdRasen/RasenPlay/releases/latest");
    if status.as_u16() == 404 {
        return Ok(json!({}));
    }
    if matches!(status.as_u16(), 403 | 429 | 500..=599) {
        if let Ok(Some(web_release)) = fetch_latest_release_via_web().await {
            return Ok(web_release);
        }
        if status.as_u16() == 403 {
            return Err("GitHub returned status 403 (API rate-limited, or repository is private).".into());
        }
    }
    if !status.is_success() {
        return Err(format!("GitHub returned status {}", status.as_u16()));
    }
    resp.json::<Value>().await.map_err(|e| format!("Invalid update response: {e}"))
}

/// Checks GitHub Releases for a newer installer. Cached for 24 hours unless `force` is true.
#[tauri::command]
async fn check_update(s: tauri::State<'_, trakt::State>, force: Option<bool>) -> Result<Value, String> {
    const CACHE_KEY: &str = "app update";
    if force.unwrap_or(false) {
        s.db.forget(CACHE_KEY);
    }
    let current = env!("CARGO_PKG_VERSION");
    let release = s.db.through(CACHE_KEY, 86_400, false, fetch_latest_release(&s)).await?;
    Ok(build_update_info(&release, current))
}

/// Downloads the latest Windows installer, verifies it against its SHA-256 checksum asset, launches it, and exits.
#[cfg(desktop)]
#[tauri::command]
async fn install_update(app: tauri::AppHandle, s: tauri::State<'_, trakt::State>) -> Result<(), String> {
    use tauri::Emitter;
    if trakt::test_dir().is_some() {
        return Err("Update install is disabled in RASENPLAY_DATA_DIR test runs.".into());
    }
    let release = fetch_latest_release(&s).await?;
    let info = build_update_info(&release, env!("CARGO_PKG_VERSION"));
    if !info["available"].as_bool().unwrap_or(false) {
        return Err("You are already on the latest version.".into());
    }
    let tag = info["latest"].as_str().unwrap_or("latest");
    let exe_url = info["download_url"].as_str().filter(|u| is_trusted_github_asset(u)).ok_or("Missing installer asset.")?;
    let sha_url = info["sha256_url"].as_str().filter(|u| is_trusted_github_asset(u)).ok_or("Missing SHA-256 checksum asset.")?;

    let _ = app.emit("update-progress", json!({ "stage": "checksum", "downloaded": 0, "total": 0 }));
    let sha_resp = s
        .http
        .get(sha_url)
        .header("User-Agent", UPDATE_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Could not download checksum: {e}"))?;
    if !sha_resp.status().is_success() {
        return Err(format!("Checksum download returned status {}", sha_resp.status().as_u16()));
    }
    let expected_hash = parse_sha256_digest(&sha_resp.text().await.map_err(|e| format!("Could not read checksum: {e}"))?)
        .ok_or("Invalid SHA-256 checksum format.")?;

    let mut resp = s
        .http
        .get(exe_url)
        .header("User-Agent", UPDATE_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Could not download installer: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Installer download returned status {}", resp.status().as_u16()));
    }
    let total = resp.content_length().unwrap_or(0);
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("updates");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let slug = safe_tag_slug(tag);
    let part_path = dir.join(format!("RasenPlay-Setup-x64-{slug}.exe.part"));
    let final_path = dir.join(format!("RasenPlay-Setup-x64-{slug}.exe"));
    let mut file = std::fs::File::create(&part_path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;

    let download_result: Result<(), String> = async {
        while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Download interrupted: {e}"))? {
            file.write_all(&chunk).map_err(|e| e.to_string())?;
            hasher.update(&chunk);
            downloaded += chunk.len() as u64;
            let _ = app.emit("update-progress", json!({ "stage": "downloading", "downloaded": downloaded, "total": total }));
        }
        file.flush().map_err(|e| e.to_string())?;
        Ok(())
    }
    .await;
    drop(file);
    if let Err(e) = download_result {
        let _ = std::fs::remove_file(&part_path);
        return Err(e);
    }

    let _ = app.emit("update-progress", json!({ "stage": "verifying", "downloaded": downloaded, "total": total }));
    let actual_hash = finish_sha256(hasher);
    if actual_hash != expected_hash {
        let _ = std::fs::remove_file(&part_path);
        return Err("SHA-256 verification failed. The downloaded file was deleted.".into());
    }
    let _ = std::fs::remove_file(&final_path);
    std::fs::rename(&part_path, &final_path).map_err(|e| e.to_string())?;

    let _ = app.emit("update-progress", json!({ "stage": "launching", "downloaded": downloaded, "total": total }));
    std::process::Command::new(&final_path).spawn().map_err(|e| format!("Could not launch installer: {e}"))?;
    let exit_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        exit_handle.exit(0);
    });
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
async fn install_update(_app: tauri::AppHandle, _s: tauri::State<'_, trakt::State>) -> Result<(), String> {
    Err("Self-update installer is only available on desktop.".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = match trakt::test_dir() {
                Some(dir) => dir,
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&data_dir)?;
            secrets::init(&data_dir).map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            app.manage(auth::AuthState::new(data_dir.clone()));
            // No account signed in yet: keep an empty store until one is, so the old global data stays untouched.
            app.manage(trakt::State::new(std::path::PathBuf::new(), db::Db::open(":memory:")));
            app.manage(nanocrowd::NanocrowdState::new());
            app.manage(ratings::MdbState::default());

            #[cfg(desktop)]
            let handle = app.handle().clone();
            #[allow(unused_mut)]
            let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("RasenPlay")
                // Matches --bg in style.css, so the window never flashes white or gets a light title bar.
                .background_color(Color(19, 22, 29, 255))
                // shortcut: browser accelerator keys (reload, find) stay on, turning them off needs webview2-com through with_webview.
                .initialization_script_for_all_frames(INJECT_PLAYER)
                // Stops embedded players from redirecting the whole app to an ad.
                .on_navigation(is_app_page);
            #[cfg(desktop)]
            {
                window =
                    window.inner_size(1280.0, 820.0).min_inner_size(800.0, 500.0).theme(Some(Theme::Dark)).on_new_window(move |url, _| {
                        if is_external_allowed(&url) {
                            let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                        }
                        NewWindowResponse::Deny
                    });
                let extensions = app.path().resource_dir().ok().map(|p| p.join("extensions")).filter(|p| p.is_dir()).or_else(|| {
                    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("extensions");
                    p.is_dir().then_some(p)
                });
                if let Some(extensions) = extensions {
                    window = window.browser_extensions_enabled(true).extensions_path(extensions);
                }
            }
            window.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::auth_state,
            auth::auth_set_server,
            auth::auth_login,
            auth::auth_validate,
            auth::auth_logout,
            auth::auth_update_profile,
            auth::auth_change_password,
            auth::auth_servers,
            auth::auth_save_servers,
            auth::auth_admin_list_users,
            auth::auth_admin_create_user,
            auth::auth_admin_update_user,
            auth::auth_admin_reset_password,
            tmdb,
            tmdb_forget,
            check_update,
            install_update,
            open_external,
            open_server_external,
            art,
            trakt::trakt,
            trakt::device_start,
            trakt::device_poll,
            trakt::sign_out,
            trakt::status,
            trakt::sync,
            trakt::library,
            trakt::avatar,
            trakt::history_sync,
            db::history_save,
            db::history_list,
            db::history_clear,
            db::cache_info,
            db::cache_clear,
            db::stats,
            nanocrowd::nanocrowd_title_info,
            nanocrowd::nanocrowd_tier,
            ratings::ratings,
            ratings::mdblist_status,
            ratings::mdblist_set_key,
            ratings::mdblist_forget_key
        ])
        .run(tauri::generate_context!())
        .expect("error while running RasenPlay");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn art_keeps_only_what_a_card_draws() {
        let movie = json!({ "title": "x", "poster_path": "/p.jpg", "backdrop_path": "/b.jpg", "images": { "logos": [{ "file_path": "/l.png" }, { "file_path": "/m.png" }] } });
        assert_eq!(art_of(&movie), json!({ "poster": "/p.jpg", "backdrop": "/b.jpg", "logo": "/l.png" }));
        assert_eq!(art_of(&json!({ "profile_path": "/f.jpg" })), json!({ "poster": "/f.jpg", "backdrop": null, "logo": null }));
        assert_eq!(
            art_of(&json!({ "poster_path": null, "images": { "logos": [] } })),
            json!({ "poster": null, "backdrop": null, "logo": null })
        );
    }

    #[test]
    fn external_links_allowlist() {
        let ok = |u: &str| is_external_allowed(&Url::parse(u).unwrap());
        assert!(ok("https://www.imdb.com/title/tt0372784/"));
        assert!(ok("https://letterboxd.com/tmdb/272/"));
        assert!(ok("https://auth.trakt.tv/activate"));
        assert!(ok("https://github.com/MdRasen/RasenPlay/releases"));
        assert!(!ok("http://www.imdb.com/")); // https only
        assert!(!ok("https://evilimdb.com/")); // suffix must be a real subdomain
        assert!(!ok("https://imdb.com.evil.io/"));
        assert!(!ok("https://ads.example.com/pop"));
    }

    #[test]
    fn semver_comparison_detects_newer_releases() {
        assert!(is_newer_version("v0.2.0", "0.1.0"));
        assert!(is_newer_version("0.2.0", "0.2.0-beta.1"));
        assert!(!is_newer_version("v0.1.0", "0.1.0"));
        assert!(!is_newer_version("v0.1.0-beta.1", "0.1.0"));
        assert!(!is_newer_version("bad-tag", "0.1.0"));
        let info = build_update_info(
            &json!({
                "tag_name": "v0.2.0",
                "html_url": "https://github.com/MdRasen/RasenPlay/releases/tag/v0.2.0",
                "published_at": "2026-12-08T00:00:00Z",
                "assets": [
                    { "name": "RasenPlay-Setup-x64.exe", "browser_download_url": "https://github.com/MdRasen/RasenPlay/releases/download/v0.2.0/RasenPlay-Setup-x64.exe" },
                    { "name": "RasenPlay-Setup-x64.exe.sha256", "browser_download_url": "https://github.com/MdRasen/RasenPlay/releases/download/v0.2.0/RasenPlay-Setup-x64.exe.sha256" }
                ]
            }),
            "0.1.0",
        );
        assert_eq!(info["available"], json!(true));
        assert_eq!(info["latest"], json!("v0.2.0"));
        assert_eq!(info["download_url"], json!("https://github.com/MdRasen/RasenPlay/releases/download/v0.2.0/RasenPlay-Setup-x64.exe"));
        assert_eq!(
            info["sha256_url"],
            json!("https://github.com/MdRasen/RasenPlay/releases/download/v0.2.0/RasenPlay-Setup-x64.exe.sha256")
        );
    }

    #[test]
    fn sha256_parsing_hashing_and_asset_trust() {
        assert_eq!(
            parse_sha256_digest("BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD  RasenPlay-Setup-x64.exe"),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".to_string())
        );
        assert_eq!(parse_sha256_digest("short"), None);
        let mut h = Sha256::new();
        h.update(b"abc");
        assert_eq!(finish_sha256(h), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert!(is_trusted_github_asset("https://github.com/MdRasen/RasenPlay/releases/download/v0.2.0/RasenPlay-Setup-x64.exe"));
        assert!(is_trusted_github_asset("https://objects.githubusercontent.com/github-production-release-asset/123"));
        assert!(!is_trusted_github_asset("http://github.com/foo"));
        assert!(!is_trusted_github_asset("https://evil.example.com/setup.exe"));
        assert_eq!(safe_tag_slug("../v0.2.0"), "v0.2.0");
        assert_eq!(safe_tag_slug(".."), "latest");
        assert_eq!(release_tag_from_location("https://github.com/MdRasen/RasenPlay/releases/tag/v0.2.0"), Some("v0.2.0".to_string()));
        assert_eq!(release_tag_from_location("/MdRasen/RasenPlay/releases/tag/v0.2.0"), Some("v0.2.0".to_string()));
        assert_eq!(release_tag_from_location("https://evil.example.com/MdRasen/RasenPlay/releases/tag/v0.2.0"), None);
        assert_eq!(release_tag_from_location("https://github.com/MdRasen/RasenPlay/releases/tag/v0.2.0/extra"), None);
        let fallback_info = build_update_info(&release_json_from_tag("v0.2.0"), "0.1.0");
        assert_eq!(fallback_info["available"], json!(true));
        assert_eq!(fallback_info["latest"], json!("v0.2.0"));
        assert!(fallback_info["sha256_url"].as_str().is_some_and(is_trusted_github_asset));
    }

    #[test]
    fn only_app_pages_navigate() {
        assert!(is_app_page(&Url::parse("http://tauri.localhost/index.html").unwrap()));
        assert!(is_app_page(&Url::parse("https://tauri.localhost/index.html").unwrap()));
        assert!(is_app_page(&Url::parse("tauri://localhost/index.html").unwrap()));
        assert!(!is_app_page(&Url::parse("https://ads.example.com/").unwrap()));
    }

    #[test]
    fn tmdb_token_detects_jwt_vs_v3_key() {
        assert!(!is_bearer_token("0123456789abcdef0123456789abcdef"));
        assert!(is_bearer_token("eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJ4In0.sig"));
    }
}
