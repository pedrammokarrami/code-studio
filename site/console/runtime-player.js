// The Universal HTML game runtime: launches the real HTML game an archive
// web port names and keeps a local launch log for evidence.
//
// It uses the runtime's supported launch interface only: a web port whose
// verification_status is PLAYABLE or PARTIALLY_PLAYABLE and whose launch_url
// is a real http(s) URL. The game id, the port index, the source page and
// the repository are carried into every launch and into the log. Nothing
// here invents a game or simulates gameplay.

import { esc } from './console-logos.js?v=1';
import { safeLaunchUrl } from './archive-api.js?v=1';

const LOG_KEY = 'aigameria.console.runtime-log';
const LOG_LIMIT = 40;
const SLOW_MS = 14000;
const PREFLIGHT_MS = 8000;
const FALLBACK_MS = 12000;
const OBSERVE_MS = 1200;
const SURFACE_MS = 10000;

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
    source: 'Hextris/hextris@gh-pages',
    note: 'The direct hextris.io site has an invalid TLS certificate; the same official gh-pages build is shown through raw.githack.',
  },
};

// The fallback HTML is rendered with srcdoc: with allow-same-origin it would
// inherit this page's origin, so third-party game code could read the parent
// DOM and the site's localStorage. The mirror runs in an opaque origin with
// an in-memory storage shim instead; the direct cross-origin games keep
// allow-same-origin for their own origin's storage.
const FALLBACK_SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock';

function withBase(html, base, gameId) {
  const safe = safeLaunchUrl(base);
  if (!safe) return html;
  const tag = `<base href="${esc(safe)}">`;
  const meta = `<meta name="aigameria-game-id" content="${esc(gameId || '')}">`;
  const storage = `<script>(function(){try{var data={};var store={getItem:function(key){return Object.prototype.hasOwnProperty.call(data,key)?data[key]:null;},setItem:function(key,value){data[String(key)]=String(value);},removeItem:function(key){delete data[String(key)];},clear:function(){data={};},key:function(index){return Object.keys(data)[index]||null;}};try{Object.defineProperty(store,'length',{get:function(){return Object.keys(data).length;}});}catch(e){}try{Object.defineProperty(window,'localStorage',{configurable:true,get:function(){return store;}});}catch(e){try{window.localStorage=store;}catch(e2){}}}catch(e){}})();</script>`;
  const observer = `<script>(function(){var sent=false;function visible(el){if(!el)return false;var s=getComputedStyle(el);var r=el.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0&&r.width>8&&r.height>8;}function check(){if(sent)return;var selector='canvas,svg,[role="application"],#gamecontainer,#gamescreen,#main,#game,.game,#app';var found=[].slice.call(document.querySelectorAll(selector)).filter(visible)[0];if(!found)return;sent=true;var id='';var meta=document.querySelector('meta[name="aigameria-game-id"]');if(meta)id=meta.getAttribute('content')||'';try{parent.postMessage({type:'aigameria-console-surface',gameId:id,selector:found.tagName.toLowerCase()},'*');}catch(e){}}function arm(){try{new MutationObserver(check).observe(document.documentElement,{childList:true,subtree:true});}catch(e){}window.addEventListener('load',function(){check();setTimeout(check,1200);});setTimeout(check,800);setTimeout(check,2500);}if(document.documentElement)arm();else document.addEventListener('DOMContentLoaded',arm,{once:true});})();</script>`;
  const inject = `${tag}\n${meta}\n${storage}\n${observer}`;
  if (/<base\b[^>]*>/i.test(html)) return html.replace(/<base\b[^>]*>/i, inject);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (match) => `${match}\n${inject}`);
  return `${inject}\n${html}`;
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
      launchUrl: state.launchUrl || state.port.launchUrl,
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
      state.status = 'timeout';
      setSlow(true);
      emit('slow', { status: 'slow' });
    }, SLOW_MS);
  }

  function probeLaunch(url, signal) {
    const query = new URLSearchParams({ url, parent: window.location.origin });
    return fetch(`/api/console-launch-check?${query.toString()}`, { cache: 'no-store', signal })
      .then((response) => {
        if (!response.ok) return null;
        return response.json().catch(() => null);
      })
      .then((data) => {
        if (data && data.valid === false) return { ...data, kind: 'invalid', via: 'server' };
        if (data && data.valid === true && data.skipped !== true) {
          const kind = data.ok ? 'ok' : (data.reason === 'blocked' ? 'blocked' : data.reason === 'empty' ? 'empty' : data.reason === 'timeout' ? 'timeout' : 'unavailable');
          return { ...data, kind, via: 'server' };
        }
        return null;
      })
      .catch((error) => {
        if (error && error.name === 'AbortError') {
          return { kind: 'timeout', via: 'server', reason: 'timeout', error: 'the launch check timed out' };
        }
        return null;
      })
      .then((serverResult) => {
        if (serverResult) return serverResult;
        return fetch(url, { mode: 'no-cors', cache: 'no-store', signal })
          .then(() => ({ kind: 'ok', via: 'no-cors', reason: 'ok' }))
          .catch((error) => {
            if (error && error.name === 'AbortError') return { kind: 'timeout', via: 'no-cors', reason: 'timeout' };
            return { kind: 'unavailable', via: 'no-cors', reason: 'network', error: String((error && error.message) || error || 'the network request failed') };
          });
      });
  }

  function checkResource(url, signal) {
    const query = new URLSearchParams({ url, parent: window.location.origin });
    return fetch(`/api/console-launch-check?${query.toString()}`, { cache: 'no-store', signal })
      .then((response) => response.ok ? response.json().catch(() => null) : null)
      .catch(() => null);
  }

  function resourceOk(result) {
    if (!result) return true;
    if (result.valid === false) return false;
    if (result.skipped === true) return true;
    if (result.ok === true) return true;
    return result.reason === 'blocked' && result.status >= 200 && result.status < 400 && result.empty !== true;
  }

  function scheduleRunning() {
    if (!state || state.loaded || !state.readyScheduled || !state.acceptLoad || !state.frameLoaded) return;
    clearTimeout(state.readyTimer);
    if (state.offline) return;
    state.readyTimer = window.setTimeout(() => {
      if (!state || state.loaded || !state.acceptLoad || !state.frameLoaded || state.offline) return;
      state.loaded = true;
      state.status = 'running';
      clearTimeout(state.slowTimer);
      setLoading(false);
      setSlow(false);
      emit('loaded', { status: 'running', via: state.fallbackUsed ? 'mirror' : 'direct', probe: state.probe || 'ok' });
    }, OBSERVE_MS);
  }

  function readyIfPossible() {
    if (!state || state.loaded || state.readyScheduled) return;
    if (!state.frameLoaded || !state.probeDone || !state.acceptLoad) return;
    if (state.probe !== 'ok' && state.probe !== 'timeout') return;
    if (state.fallbackUsed && !state.surfaceSeen) return;
    state.readyScheduled = true;
    state.status = 'ready';
    emit('ready', { status: 'ready', probe: state.probe });
    scheduleRunning();
  }

  function onOnline() {
    if (!state) return;
    state.offline = false;
    emit('reconnected', { status: 'reconnected' });
    if (state.readyScheduled && !state.loaded) scheduleRunning();
  }

  function onOffline() {
    if (!state) return;
    state.offline = true;
    emit('interrupted', { status: 'interrupted', phase: state.status });
  }

  function onMessage(event) {
    if (!state) return;
    const opaqueFallback = event.origin === 'null' && state.fallbackUsed;
    if (event.origin !== window.location.origin && !opaqueFallback) return;
    if (!state.el.frame || event.source !== state.el.frame.contentWindow) return;
    const data = event.data && typeof event.data === 'object' ? event.data : {};
    if (data.type !== 'aigameria-console-surface') return;
    if (data.gameId && data.gameId !== state.game.id) return;
    state.surfaceSeen = true;
    clearTimeout(state.surfaceTimer);
    emit('surface', { status: 'surface', selector: data.selector || '' });
    readyIfPossible();
  }

  function startFallback(fallback, run) {
    if (!state || state.run !== run) return;
    const mirror = safeLaunchUrl(fallback.mirror);
    const htmlUrl = safeLaunchUrl(fallback.html);
    state.fallbackUsed = true;
    state.fallbackPending = true;
    state.frameLoaded = false;
    state.loaded = false;
    state.readyScheduled = false;
    state.surfaceSeen = false;
    state.acceptLoad = false;
    state.probeDone = false;
    state.probe = '';
    state.status = 'loading';
    clearTimeout(state.readyTimer);
    clearTimeout(state.surfaceTimer);
    setError('');
    state.el.error.hidden = true;
    setSlow(false);
    setLoading(true);
    armSlow();
    if (!mirror || !htmlUrl) {
      state.fallbackPending = false;
      setError('The official mirror address is not a safe http(s) URL.');
      emit('error', { status: 'error', reason: 'mirror', error: 'unsafe mirror URL' });
      return;
    }
    if (state.el.context) {
      state.el.context.textContent = `${state.entry.name} \u00b7 ${state.port.name} \u00b7 Official mirror (direct site TLS error)`;
    }
    if (state.el.newWindow) {
      state.el.newWindow.href = mirror;
      state.el.newWindow.textContent = 'Open mirror in new window';
    }
    emit('fallback', { status: 'fallback', mirrorUrl: mirror, source: fallback.source || 'official gh-pages', note: fallback.note });
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    state.fallbackController = controller;
    const signal = controller ? controller.signal : undefined;
    const timer = window.setTimeout(() => {
      if (controller) controller.abort();
    }, FALLBACK_MS);
    Promise.all([checkResource(mirror, signal), checkResource(htmlUrl, signal)])
      .then(([mirrorCheck, htmlCheck]) => {
        if (!state || state.run !== run || !state.fallbackPending) return;
        if (!resourceOk(mirrorCheck) || !resourceOk(htmlCheck)) {
          clearTimeout(timer);
          state.fallbackPending = false;
          state.acceptLoad = false;
          setError('The official Hextris mirror is unavailable. The direct site has a certificate error; try again or open its source page.');
          emit('error', { status: 'error', reason: 'mirror', error: 'the official mirror did not answer' });
          return;
        }
        return fetch(htmlUrl, { mode: 'cors', cache: 'no-store', signal })
          .then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.text();
          })
          .then((html) => {
            if (!html || !html.trim()) throw new Error('the mirror returned an empty page');
            if (!state || state.run !== run || !state.fallbackPending) return;
            clearTimeout(timer);
            state.fallbackPending = false;
            state.acceptLoad = false;
            state.el.frame.setAttribute('sandbox', FALLBACK_SANDBOX);
            state.el.frame.removeAttribute('src');
            state.el.frame.srcdoc = withBase(html, mirror, state.game.id);
            state.acceptLoad = true;
            state.probeDone = true;
            state.probe = 'ok';
            emit('probe', { status: 'ok', via: 'mirror', finalUrl: mirror });
            if (state.frameLoaded) readyIfPossible();
          });
      })
      .catch((error) => {
        if (!state || state.run !== run) return;
        clearTimeout(timer);
        state.fallbackPending = false;
        state.acceptLoad = false;
        const message = String((error && error.message) || error);
        setError(`The direct site has a certificate error and the official mirror could not be loaded (${message}). Open the source page in a new window instead.`);
        emit('error', { status: 'error', reason: 'mirror', error: message });
      });
  }

  function load() {
    if (!state) return;
    const launchUrl = safeLaunchUrl(state.launchUrl || state.port.launchUrl);
    if (!launchUrl) {
      state.acceptLoad = false;
      state.status = 'unavailable';
      setError('The launch URL is not a safe http(s) address. Open the source page in a new window instead.');
      emit('error', { status: 'error', reason: 'url', error: 'unsafe launch URL' });
      return;
    }
    state.launchUrl = launchUrl;
    const run = ++state.run;
    state.loaded = false;
    state.timedOut = false;
    state.frameLoaded = false;
    state.probeDone = false;
    state.probe = '';
    state.readyScheduled = false;
    state.surfaceSeen = false;
    state.fallbackUsed = false;
    state.fallbackPending = false;
    state.acceptLoad = false;
    state.status = 'loading';
    clearTimeout(state.slowTimer);
    clearTimeout(state.readyTimer);
    clearTimeout(state.surfaceTimer);
    clearTimeout(state.preflightTimer);
    if (state.preflightController) state.preflightController.abort();
    if (state.fallbackController) state.fallbackController.abort();
    state.preflightController = null;
    state.fallbackController = null;
    setError('');
    state.el.error.hidden = true;
    setSlow(false);
    setLoading(true);
    if (state.el.context) {
      state.el.context.textContent = `${state.entry.name} \u00b7 ${state.port.name} \u00b7 ${state.port.statusKey === 'PARTIALLY_PLAYABLE' ? 'Partially verified in the HTML runtime' : 'Verified in the HTML runtime'}`;
    }
    if (state.el.newWindow) {
      state.el.newWindow.href = launchUrl;
      state.el.newWindow.textContent = 'Open in new window';
    }
    state.el.frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock');
    state.el.frame.removeAttribute('srcdoc');
    state.el.frame.removeAttribute('src');
    state.el.frame.src = launchUrl;
    state.acceptLoad = true;
    armSlow();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    state.preflightController = controller;
    state.preflightTimer = window.setTimeout(() => {
      if (controller) controller.abort();
    }, PREFLIGHT_MS);
    probeLaunch(launchUrl, controller ? controller.signal : undefined).then((result) => {
      if (!state || state.run !== run) return;
      clearTimeout(state.preflightTimer);
      state.probeDone = true;
      state.probe = result.kind;
      emit('probe', { status: result.kind, via: result.via, httpStatus: result.status, reason: result.reason, finalUrl: result.finalUrl });
      if (result.kind === 'ok') {
        readyIfPossible();
        return;
      }
      if (result.kind === 'timeout') {
        state.status = 'timeout';
        emit('timeout', { status: 'timeout', via: result.via });
        if (state.frameLoaded) {
          readyIfPossible();
        } else {
          clearTimeout(state.slowTimer);
          setSlow(true);
        }
        return;
      }
      state.acceptLoad = false;
      if (result.kind === 'blocked') {
        state.status = 'blocked';
        setError('This game site refuses to be framed in the HTML runtime. Open its source page in a new window instead.');
        emit('error', { status: 'error', reason: 'blocked' });
        return;
      }
      if (result.kind === 'empty') {
        state.status = 'unavailable';
        setError('The launch page answered with an empty page, so no game is shown.');
        emit('error', { status: 'error', reason: 'empty' });
        return;
      }
      if (result.kind === 'invalid') {
        state.status = 'unavailable';
        setError('The launch URL is not a valid http(s) address. Open the source page in a new window instead.');
        emit('error', { status: 'error', reason: 'url' });
        return;
      }
      const fallback = FRAME_FALLBACKS[launchUrl] || null;
      if (fallback) {
        startFallback(fallback, run);
        return;
      }
      state.status = 'unavailable';
      const label = result.status ? `HTTP ${result.status}` : (result.error || 'the network request failed');
      setError(`The browser could not reach ${state.port.name} (${label}). Open the source page in a new window instead.`);
      emit('error', { status: 'error', reason: result.reason || 'network', error: label, httpStatus: result.status });
    });
  }

  function onFrameLoad() {
    if (!state || !state.acceptLoad) return;
    if (state.fallbackPending) return;
    state.frameLoaded = true;
    clearTimeout(state.slowTimer);
    if (state.fallbackUsed && !state.surfaceSeen) {
      clearTimeout(state.surfaceTimer);
      state.surfaceTimer = window.setTimeout(() => {
        if (!state || state.surfaceSeen || !state.fallbackUsed) return;
        state.acceptLoad = false;
        state.status = 'unavailable';
        setError('The official mirror loaded, but no game surface appeared. Try again or open the source page.');
        emit('error', { status: 'error', reason: 'surface' });
      }, SURFACE_MS);
      return;
    }
    readyIfPossible();
  }

  function onFrameError() {
    if (!state) return;
    state.frameLoaded = false;
    if (state.fallbackPending) return;
    if (!state.probeDone && FRAME_FALLBACKS[state.launchUrl]) return;
    state.acceptLoad = false;
    if (state.fallbackUsed) {
      state.status = 'unavailable';
      setError('The official mirror frame could not load. Try again or open the source page.');
      emit('error', { status: 'error', reason: 'mirror' });
      return;
    }
    state.status = 'unavailable';
    setError(`The browser could not load ${state.port.name}. Open the source page in a new window instead.`);
    emit('error', { status: 'error', reason: 'frame' });
  }

  function openSource() {
    if (!state) return;
    const target = state.port.sourceUrl || state.launchUrl || state.port.launchUrl;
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
    clearTimeout(current.readyTimer);
    clearTimeout(current.surfaceTimer);
    if (current.preflightController) current.preflightController.abort();
    if (current.fallbackController) current.fallbackController.abort();
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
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
      launchUrl: current.launchUrl || current.port.launchUrl,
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
    const launchUrl = safeLaunchUrl(port.launchUrl);
    if (!port.canPlay || !launchUrl) return false;
    if (state) close();
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const statusLine = port.statusKey === 'PARTIALLY_PLAYABLE'
      ? 'Partially verified in the HTML runtime'
      : 'Verified in the HTML runtime';
    const host = (() => {
      try {
        return new URL(launchUrl).hostname;
      } catch (error) {
        return launchUrl;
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
            allow="fullscreen; gamepad; autoplay; clipboard-write; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'"
            referrerpolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock"></iframe>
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
            <a href="${esc(launchUrl)}" target="_blank" rel="noopener noreferrer" data-player="new-window">Open in new window</a>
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
      launchUrl,
      el,
      startedAt: Date.now(),
      run: 0,
      status: 'loading',
      loaded: false,
      timedOut: false,
      frameLoaded: false,
      probeDone: false,
      probe: '',
      readyScheduled: false,
      surfaceSeen: false,
      offline: typeof navigator !== 'undefined' && navigator.onLine === false,
      fallbackUsed: false,
      fallbackPending: false,
      acceptLoad: false,
      preflightController: null,
      fallbackController: null,
      preflightTimer: 0,
      readyTimer: 0,
      surfaceTimer: 0,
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
    window.addEventListener('message', onMessage);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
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
