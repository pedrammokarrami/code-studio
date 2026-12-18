// The Universal HTML game runtime: launches the real HTML game an archive
// web port names and keeps a local launch log for evidence.
//
// It uses the runtime's supported launch interface only: a web port whose
// verification_status is PLAYABLE or PARTIALLY_PLAYABLE and whose launch_url
// is a real http(s) URL. The game id, the port index, the source page and
// the repository are carried into every launch and into the log. Nothing
// here invents a game or simulates gameplay.

import { esc } from './console-logos.js?v=1';

const LOG_KEY = 'aigameria.console.runtime-log';
const LOG_LIMIT = 40;
const SLOW_MS = 14000;
const PREFLIGHT_MS = 8000;

// A launch site whose own certificate is invalid cannot load in an iframe and
// its error page fires a load event, which would hide the failure. The one
// verified fallback here is the official gh-pages build of the same game. The
// raw HTML is fetched from the game's own repository and shown with a base URL
// pointing at raw.githack, so its own scripts, styles and images load too.
// This is launch compatibility data, never a game or a copied game list.
const FRAME_FALLBACKS = {
  'https://hextris.io/': {
    mirror: 'https://raw.githack.com/Hextris/hextris/gh-pages/',
    html: 'https://raw.githubusercontent.com/Hextris/hextris/gh-pages/index.html',
    note: 'The direct hextris.io site has an invalid TLS certificate; the same official gh-pages build is shown through raw.githack.',
  },
};

function withBase(html, base) {
  const tag = `<base href="${base}">`;
  if (/<base\b[^>]*>/i.test(html)) return html.replace(/<base\b[^>]*>/i, tag);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (match) => `${match}\n${tag}`);
  return `${tag}\n${html}`;
}

function readLog() {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function writeLog(entry) {
  const log = [entry, ...readLog()].slice(0, LOG_LIMIT);
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(log));
  } catch (error) {
    /* private mode: the in-memory history below still answers this session */
  }
  memoryLog.unshift(entry);
  if (memoryLog.length > LOG_LIMIT) memoryLog.length = LOG_LIMIT;
  try {
    console.info('[aigameria-console-runtime]', JSON.stringify(entry));
  } catch (error) {
    /* no console */
  }
  return entry;
}

const memoryLog = [];

export function runtimeLog() {
  const stored = readLog();
  const seen = new Set(stored.map((item) => `${item.at}:${item.event}:${item.gameId}:${item.portIndex}`));
  const merged = [...stored];
  for (const item of memoryLog) {
    const key = `${item.at}:${item.event}:${item.gameId}:${item.portIndex}`;
    if (!seen.has(key)) merged.push(item);
  }
  return merged.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export function clearRuntimeLog() {
  memoryLog.length = 0;
  try {
    localStorage.removeItem(LOG_KEY);
  } catch (error) {
    /* private mode */
  }
}

export function createRuntimePlayer({ root, onOpen, onClosed }) {
  let state = null;
  let previousFocus = null;

  function patch(extra) {
    if (!state) return;
    Object.assign(state, extra);
  }

  function emit(event, extra) {
    if (!state) return null;
    return writeLog({
      at: new Date().toISOString(),
      event,
      gameId: state.game.id,
      title: state.game.title,
      consoleId: state.entry.id,
      consoleName: state.entry.name,
      portIndex: state.port.index,
      portName: state.port.name,
      launchUrl: state.port.launchUrl,
      launchMethod: state.port.launchMethod,
      sourceUrl: state.port.sourceUrl,
      sourceRepository: state.port.sourceRepository,
      elapsedMs: Date.now() - state.startedAt,
      ...extra,
    });
  }

  function setSlow(visible) {
    if (!state) return;
    state.el.slow.hidden = !visible;
  }

  function setLoading(visible) {
    if (!state) return;
    state.el.loading.hidden = !visible;
  }

  function setError(message) {
    if (!state) return;
    clearTimeout(state.slowTimer);
    state.el.errorText.textContent = message;
    state.el.error.hidden = false;
    setSlow(false);
    setLoading(false);
  }

  function armSlow() {
    if (!state) return;
    clearTimeout(state.slowTimer);
    state.slowTimer = window.setTimeout(() => {
      if (!state || state.loaded) return;
      state.timedOut = true;
      setSlow(true);
      emit('slow', { status: 'slow' });
    }, SLOW_MS);
  }

  function emitLoaded() {
    if (!state || state.loaded) return;
    state.loaded = true;
    clearTimeout(state.slowTimer);
    setLoading(false);
    setSlow(false);
    emit('loaded', { status: 'loaded', via: state.fallbackUsed ? 'mirror' : 'direct' });
  }

  function startFallback(fallback, run) {
    if (!state || state.run !== run) return;
    state.fallbackUsed = true;
    state.fallbackPending = true;
    state.frameLoaded = false;
    state.loaded = false;
    state.acceptLoad = false;
    setError('');
    state.el.error.hidden = true;
    setSlow(false);
    setLoading(true);
    armSlow();
    if (state.el.context) {
      state.el.context.textContent = `${state.entry.name} \u00b7 ${state.port.name} \u00b7 Official mirror (direct site TLS error)`;
    }
    if (state.el.newWindow) {
      state.el.newWindow.href = fallback.mirror;
      state.el.newWindow.textContent = 'Open mirror in new window';
    }
    emit('fallback', { status: 'fallback', mirrorUrl: fallback.mirror, note: fallback.note });
    fetch(fallback.html, { mode: 'cors', cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((html) => {
        if (!state || state.run !== run || !state.fallbackPending) return;
        state.fallbackPending = false;
        state.acceptLoad = false;
        state.el.frame.removeAttribute('src');
        state.el.frame.srcdoc = withBase(html, fallback.mirror);
        state.acceptLoad = true;
      })
      .catch((error) => {
        if (!state || state.run !== run) return;
        state.fallbackPending = false;
        state.acceptLoad = false;
        const message = String((error && error.message) || error);
        setError(`The direct site has a certificate error and the official mirror could not be loaded (${message}). Open the source page in a new window instead.`);
        emit('error', { status: 'error', reason: 'mirror', error: message });
      });
  }

  function load() {
    if (!state) return;
    const run = ++state.run;
    state.loaded = false;
    state.timedOut = false;
    state.frameLoaded = false;
    state.preflightDone = false;
    state.fallbackUsed = false;
    state.fallbackPending = false;
    state.acceptLoad = false;
    clearTimeout(state.slowTimer);
    clearTimeout(state.preflightTimer);
    if (state.preflightController) state.preflightController.abort();
    state.preflightController = null;
    setError('');
    state.el.error.hidden = true;
    setSlow(false);
    setLoading(true);
    if (state.el.context) {
      state.el.context.textContent = `${state.entry.name} \u00b7 ${state.port.name} \u00b7 ${state.port.statusKey === 'PARTIALLY_PLAYABLE' ? 'Partially verified in the HTML runtime' : 'Verified in the HTML runtime'}`;
    }
    if (state.el.newWindow) {
      state.el.newWindow.href = state.port.launchUrl;
      state.el.newWindow.textContent = 'Open in new window';
    }
    state.el.frame.removeAttribute('srcdoc');
    state.el.frame.removeAttribute('src');
    state.el.frame.src = state.port.launchUrl;
    state.acceptLoad = true;
    armSlow();
    const fallback = FRAME_FALLBACKS[state.port.launchUrl] || null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    state.preflightController = controller;
    state.preflightTimer = window.setTimeout(() => {
      if (controller) controller.abort();
    }, PREFLIGHT_MS);
    fetch(state.port.launchUrl, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    }).then(() => {
      if (!state || state.run !== run) return;
      clearTimeout(state.preflightTimer);
      state.preflightDone = true;
      if (state.frameLoaded) emitLoaded();
    }).catch((error) => {
      if (!state || state.run !== run) return;
      clearTimeout(state.preflightTimer);
      state.preflightDone = true;
      if (error && error.name === 'AbortError') {
        if (state.frameLoaded) emitLoaded();
        return;
      }
      const message = String((error && error.message) || error || 'the network request failed');
      if (fallback) {
        startFallback(fallback, run);
        return;
      }
      state.acceptLoad = false;
      setError(`The browser could not reach ${state.port.name} (${message}). Open the source page in a new window instead.`);
      emit('error', { status: 'error', reason: 'network', error: message });
    });
  }

  function onFrameLoad() {
    if (!state || !state.acceptLoad) return;
    if (state.fallbackPending) return;
    state.frameLoaded = true;
    clearTimeout(state.slowTimer);
    if (!state.preflightDone) return;
    emitLoaded();
  }

  function onFrameError() {
    if (!state) return;
    state.frameLoaded = false;
    state.acceptLoad = false;
    setError(`The browser could not load ${state.port.name}. Open the source page in a new window instead.`);
    emit('error', { status: 'error', reason: 'frame' });
  }

  function openSource() {
    if (!state) return;
    const target = state.port.sourceUrl || state.port.launchUrl;
    emit('source', { status: 'source-opened', opened: target });
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  function toggleFullscreen() {
    if (!state) return;
    const doc = document;
    const active = doc.fullscreenElement || doc.webkitFullscreenElement;
    try {
      if (active) {
        const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
        if (exit) exit.call(doc);
      } else {
        const request = state.el.player.requestFullscreen || state.el.player.webkitRequestFullscreen;
        if (request) {
          const answer = request.call(state.el.player);
          if (answer && typeof answer.catch === 'function') answer.catch(() => {});
        }
      }
    } catch (error) {
      /* fullscreen is a convenience; the frame still fills the page */
    }
  }

  function onFullscreenChange() {
    if (!state) return;
    const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    state.el.fullscreenLabel.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
    state.el.fullscreen.setAttribute('aria-pressed', String(active));
  }

  function onKeyDown(event) {
    if (!state) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const active = document.fullscreenElement || document.webkitFullscreenElement;
      if (active) return;
      close();
      return;
    }
    const target = event.target;
    const typing = Boolean(target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable));
    if (!typing && (event.key === 'f' || event.key === 'F')) {
      event.preventDefault();
      toggleFullscreen();
    }
  }

  function close() {
    if (!state) return;
    const current = state;
    state = null;
    clearTimeout(current.slowTimer);
    clearTimeout(current.preflightTimer);
    if (current.preflightController) current.preflightController.abort();
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    try {
      if (current.el.frame) {
        current.el.frame.removeAttribute('srcdoc');
        current.el.frame.src = 'about:blank';
      }
    } catch (error) {
      /* the frame is already gone */
    }
    writeLog({
      at: new Date().toISOString(),
      event: 'closed',
      gameId: current.game.id,
      title: current.game.title,
      consoleId: current.entry.id,
      consoleName: current.entry.name,
      portIndex: current.port.index,
      portName: current.port.name,
      launchUrl: current.port.launchUrl,
      launchMethod: current.port.launchMethod,
      sourceUrl: current.port.sourceUrl,
      sourceRepository: current.port.sourceRepository,
      elapsedMs: Date.now() - current.startedAt,
      via: current.fallbackUsed ? 'mirror' : 'direct',
      status: 'closed',
    });
    current.el.player.remove();
    root.hidden = true;
    if (typeof onClosed === 'function') onClosed();
    if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
    previousFocus = null;
  }

  function open({ entry, game, port }) {
    if (!entry || !game || !port) return false;
    if (!port.canPlay || !port.launchUrl) return false;
    if (state) close();
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const statusLine = port.statusKey === 'PARTIALLY_PLAYABLE'
      ? 'Partially verified in the HTML runtime'
      : 'Verified in the HTML runtime';
    const host = (() => {
      try {
        return new URL(port.launchUrl).hostname;
      } catch (error) {
        return port.launchUrl;
      }
    })();

    root.innerHTML = `
      <section class="cs-player" role="dialog" aria-modal="true" aria-label="Playing ${esc(game.title)} on ${esc(entry.name)}">
        <header class="cs-player-bar">
          <div class="cs-player-id">
            <button class="cs-player-icon" type="button" data-player="close" aria-label="Close the game and return to the store">${esc((entry.badge || entry.label || entry.name || 'C').slice(0, 3).toUpperCase())}</button>
            <div class="cs-player-copy">
              <strong>${esc(game.title)}</strong>
              <span class="cs-player-context" data-player-context>${esc(entry.name)} \u00b7 ${esc(port.name)} \u00b7 ${esc(statusLine)}</span>
            </div>
          </div>
          <div class="cs-player-actions">
            <button class="cs-player-btn" type="button" data-player="reload">Reload</button>
            <button class="cs-player-btn" type="button" data-player="source">Source page</button>
            <button class="cs-player-btn" type="button" data-player="fullscreen" aria-pressed="false">Fullscreen</button>
            <button class="cs-player-btn cs-player-btn--close" type="button" data-player="close">Close</button>
          </div>
        </header>
        <div class="cs-player-stage">
          <iframe class="cs-player-frame" title="${esc(game.title)} on ${esc(entry.name)}" allowfullscreen
            allow="fullscreen; gamepad; autoplay; clipboard-write; picture-in-picture"
            referrerpolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-pointer-lock allow-downloads allow-presentation"></iframe>
          <div class="cs-player-loading" role="status">
            <span class="cs-spinner" aria-hidden="true"></span>
            <p>Launching <strong>${esc(game.title)}</strong> from ${esc(host)}\u2026</p>
          </div>
          <div class="cs-player-slow" role="status" hidden>
            <p><strong>${esc(game.title)}</strong> is taking a while to appear.</p>
            <p>Some game sites refuse to be framed. Open its source page in a new window if the stage stays empty.</p>
            <button class="cs-btn cs-btn--primary" type="button" data-player="source">Open source page</button>
          </div>
          <div class="cs-player-error" role="alert" hidden>
            <p class="cs-player-error-text"></p>
            <button class="cs-btn cs-btn--primary" type="button" data-player="source">Open source page</button>
            <button class="cs-btn" type="button" data-player="reload">Try again</button>
          </div>
        </div>
        <footer class="cs-player-foot">
          <span>Game <code>${esc(game.id)}</code> \u00b7 port ${esc(String(port.index))} \u00b7 ${esc(port.launchMethod)}</span>
          <span class="cs-player-foot-links">
            <a href="${esc(port.launchUrl)}" target="_blank" rel="noopener noreferrer" data-player="new-window">Open in new window</a>
            ${port.sourceUrl && port.sourceUrl !== port.launchUrl ? `<a href="${esc(port.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source</a>` : ''}
            ${port.sourceRepository ? `<a href="${esc(port.sourceRepository)}" target="_blank" rel="noopener noreferrer">Repository</a>` : ''}
          </span>
        </footer>
      </section>`;

    root.hidden = false;
    const player = root.querySelector('.cs-player');
    const el = {
      player,
      frame: player.querySelector('.cs-player-frame'),
      loading: player.querySelector('.cs-player-loading'),
      slow: player.querySelector('.cs-player-slow'),
      error: player.querySelector('.cs-player-error'),
      errorText: player.querySelector('.cs-player-error-text'),
      fullscreen: player.querySelector('[data-player="fullscreen"]'),
      fullscreenLabel: player.querySelector('[data-player="fullscreen"]'),
      context: player.querySelector('[data-player-context]'),
      newWindow: player.querySelector('[data-player="new-window"]'),
    };
    state = {
      entry,
      game,
      port,
      el,
      startedAt: Date.now(),
      run: 0,
      loaded: false,
      timedOut: false,
      frameLoaded: false,
      preflightDone: false,
      fallbackUsed: false,
      fallbackPending: false,
      acceptLoad: false,
      preflightController: null,
      preflightTimer: 0,
      slowTimer: 0,
    };

    player.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('[data-player]') : null;
      if (!button || !state) return;
      const action = button.dataset.player;
      if (action === 'close') close();
      else if (action === 'reload') {
        emit('reload', { status: 'reloading' });
        load();
      } else if (action === 'source') openSource();
      else if (action === 'fullscreen') toggleFullscreen();
    });

    el.frame.addEventListener('load', onFrameLoad);
    el.frame.addEventListener('error', onFrameError);
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    emit('opened', { status: 'launching' });
    load();
    if (typeof onOpen === 'function') onOpen();
    window.setTimeout(() => {
      if (state) el.fullscreen.focus({ preventScroll: true });
    }, 40);
    return true;
  }

  return {
    open,
    close,
    get isOpen() {
      return Boolean(state);
    },
    get current() {
      return state ? { entry: state.entry, game: state.game, port: state.port } : null;
    },
  };
}
