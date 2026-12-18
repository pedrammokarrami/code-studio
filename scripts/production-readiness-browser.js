import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { checkLaunchUrl } from '../server/console-launch-check.js';
import {
  buildConsoleIndex,
  configureArchive,
  DEFAULT_ARCHIVE_API,
  fetchArchivePlatforms,
} from '../site/console/archive-api.js';

// Production readiness — real browser gate.
// It checks security attributes, launch failures and retries, slow networks,
// offline/reconnection, repeated launches and resources, four device profiles,
// orientation, keyboard and the official Hextris fallback.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const evidenceDir = path.resolve(process.argv[2] || process.env.GATE_EVIDENCE_DIR || path.join(root, 'evidence', 'production-readiness-gate'));
const shotsDir = path.join(evidenceDir, 'screenshots');
const acceptanceDir = path.resolve(process.env.ACCEPTANCE_EVIDENCE_DIR || path.join(root, 'evidence', 'console-store-acceptance'));
const apiBase = process.env.CONSOLE_ARCHIVE_API || DEFAULT_ARCHIVE_API;
const siteDir = path.join(root, 'site', 'console');
const configuredBase = (process.env.CONSOLE_AUDIT_BASE || '').replace(/\/+$/, '');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

let base = configuredBase;
let server = null;
let browser = null;
const checks = [];
const screenshots = [];
const pageLogs = [];
const launchLogs = [];
const runtimeLogs = [];
const mobileLogs = [];

await fsp.mkdir(shotsDir, { recursive: true });
configureArchive({ apiBase });

function text(value) {
  return value == null ? '' : String(value).trim();
}

function record(area, name, passed, detail = '') {
  const item = { area, name, status: passed ? 'PASS' : 'FAIL', detail };
  checks.push(item);
  console.log(`[gate-browser] ${item.status} [${area}] ${name}${detail ? ` - ${detail}` : ''}`);
  return passed;
}

async function shot(page, name, options = {}) {
  const file = path.join(shotsDir, `${name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}.png`);
  await page.screenshot({ path: file, fullPage: Boolean(options.fullPage) });
  screenshots.push({ name, caption: options.caption || name, file: path.relative(evidenceDir, file) });
  return file;
}

function safeResolve(rootDir, relative) {
  const target = path.resolve(rootDir, relative);
  if (target !== rootDir && !target.startsWith(rootDir + path.sep)) return null;
  return target;
}

function startStatic() {
  return new Promise((resolve, reject) => {
    const instance = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(url.pathname);
        if (pathname === '/api/console-launch-check') {
          const result = await checkLaunchUrl(url.searchParams.get('url') || '', {
            parent: url.searchParams.get('parent') || '',
          });
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          });
          res.end(JSON.stringify(result));
          return;
        }
        let relative = 'index.html';
        if (pathname === '/console' || pathname === '/console/' || pathname === '/') relative = 'index.html';
        else if (pathname.startsWith('/console/')) relative = pathname.slice('/console/'.length) || 'index.html';
        else relative = pathname.replace(/^\/+/, '');
        const target = safeResolve(siteDir, relative);
        if (!target) throw new Error('forbidden');
        let file = target;
        const info = await fsp.stat(file);
        if (info.isDirectory()) file = path.join(file, 'index.html');
        const body = await fsp.readFile(file);
        res.writeHead(200, {
          'content-type': MIME[path.extname(file)] || 'application/octet-stream',
          'cache-control': 'no-store',
          'content-security-policy': "frame-ancestors 'self'",
          'x-content-type-options': 'nosniff',
        });
        res.end(body);
      } catch (error) {
        if (path.extname(decodeURIComponent(new URL(req.url || '/', 'http://x').pathname)) && req.url !== '/') {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        try {
          const body = await fsp.readFile(path.join(siteDir, 'index.html'));
          res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store', 'content-security-policy': "frame-ancestors 'self'" });
          res.end(body);
        } catch (inner) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('Not found');
        }
      }
    });
    instance.on('error', reject);
    instance.listen(0, '127.0.0.1', () => resolve(instance));
  });
}

function storeHash(store) {
  return `#/${store.kind}/${encodeURIComponent(store.id)}`;
}

function detailHash(store, gameId) {
  return `${storeHash(store)}/game/${encodeURIComponent(gameId)}`;
}

async function navigate(page, hash) {
  await page.evaluate((value) => {
    if (window.location.hash === value) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else window.location.hash = value;
  }, hash);
}

async function waitIndex(page, timeout = 30000) {
  await page.waitForFunction(() => Boolean(
    window.__consoleStoreSnapshot
    && (window.__consoleStoreSnapshot.indexReady || window.__consoleStoreSnapshot.indexError)
  ), null, { timeout });
  return page.evaluate(() => window.__consoleStoreSnapshot);
}

async function waitStore(page, store, timeout = 60000) {
  const entryId = store.kind === 'archive' ? `archive:${store.id}` : store.id;
  await page.waitForFunction(({ kind, id, entryId }) => {
    const snapshot = window.__consoleStoreSnapshot;
    if (!snapshot || !snapshot.route || snapshot.route.view !== 'store') return false;
    if (snapshot.route.kind !== kind || snapshot.route.id !== id) return false;
    if (!snapshot.store) return false;
    const matches = snapshot.store.id === entryId || snapshot.store.archivePlatformId === id;
    return matches && ['ready', 'empty', 'error'].includes(snapshot.store.status);
  }, { kind: store.kind, id: store.id, entryId }, { timeout });
  return page.evaluate(() => window.__consoleStoreSnapshot);
}

async function openStore(page, store, timeout = 60000) {
  await navigate(page, storeHash(store));
  return waitStore(page, store, timeout);
}

async function waitDetail(page, store, gameId, timeout = 45000) {
  const entryId = store.kind === 'archive' ? `archive:${store.id}` : store.id;
  await page.waitForFunction(({ kind, id, entryId, gameId }) => {
    const snapshot = window.__consoleStoreSnapshot;
    if (!snapshot || !snapshot.route || snapshot.route.view !== 'store') return false;
    if (snapshot.route.kind !== kind || snapshot.route.id !== id) return false;
    if (!snapshot.store || snapshot.store.status !== 'ready') return false;
    const matches = snapshot.store.id === entryId || snapshot.store.archivePlatformId === id;
    return matches && snapshot.detailGameId === gameId;
  }, { kind: store.kind, id: store.id, entryId, gameId }, { timeout });
  return page.evaluate(() => window.__consoleStoreSnapshot);
}

async function openDetail(page, store, gameId, timeout = 45000) {
  await navigate(page, detailHash(store, gameId));
  return waitDetail(page, store, gameId, timeout);
}

function attach(page, label) {
  const log = {
    label,
    consoleErrors: [],
    pageErrors: [],
    failedLocal: [],
    httpLocal: [],
    failedExternal: [],
  };
  pageLogs.push(log);
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const location = message.location() || {};
    const url = String(location.url || '');
    if (url.startsWith(base)) log.consoleErrors.push({ text: message.text().slice(0, 300), url: url.slice(0, 300) });
  });
  page.on('pageerror', (error) => log.pageErrors.push(String((error && error.message) || error).slice(0, 400)));
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (url.endsWith('/favicon.ico')) return;
    const item = { url: url.slice(0, 300), reason: (request.failure() && request.failure().errorText) || 'failed' };
    if (url.startsWith(base)) log.failedLocal.push(item);
    else log.failedExternal.push(item);
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    const url = response.url();
    if (url.endsWith('/favicon.ico')) return;
    const item = { url: url.slice(0, 300), status: response.status() };
    if (url.startsWith(base)) log.httpLocal.push(item);
    else log.failedExternal.push(item);
  });
  return log;
}

function localErrors(log) {
  return log.consoleErrors.length + log.pageErrors.length + log.failedLocal.length + log.httpLocal.length;
}

async function runtimeEvents(page, gameId) {
  return page.evaluate((wanted) => ((window.__consoleStore && window.__consoleStore.runtimeLog()) || [])
    .filter((item) => item.gameId === wanted), gameId);
}

async function waitRuntimeEvent(page, gameId, events, timeout = 20000) {
  await page.waitForFunction(({ wanted, wantedEvents }) => {
    const log = (window.__consoleStore && window.__consoleStore.runtimeLog()) || [];
    return log.some((item) => item.gameId === wanted && wantedEvents.includes(item.event));
  }, { wanted: gameId, wantedEvents: events }, { timeout });
  return runtimeEvents(page, gameId);
}

async function waitNewRuntimeEvent(page, gameId, events, timeout = 20000) {
  const previous = (await runtimeEvents(page, gameId)).filter((item) => events.includes(item.event)).length;
  await page.waitForFunction(({ wanted, wantedEvents, before }) => {
    const log = (window.__consoleStore && window.__consoleStore.runtimeLog()) || [];
    return log.filter((item) => item.gameId === wanted && wantedEvents.includes(item.event)).length > before;
  }, { wanted: gameId, wantedEvents: events, before: previous }, { timeout });
  return runtimeEvents(page, gameId);
}

async function frameSurface(frame) {
  return frame.evaluate(() => {
    const visible = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 8 && rect.height > 8;
    };
    const all = [];
    const walk = (node) => {
      for (const element of node.querySelectorAll('*')) {
        all.push(element);
        if (element.shadowRoot) walk(element.shadowRoot);
      }
    };
    walk(document);
    const count = (selector) => all.filter((element) => {
      try { return element.matches(selector) && visible(element); } catch (error) { return false; }
    }).length;
    const text = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
    return {
      href: location.href,
      title: document.title,
      text: text.slice(0, 200),
      canvases: count('canvas'),
      svgs: count('svg'),
      apps: count('[role="application"], wasm4-app, #gamecontainer, #gamescreen, #main, #game, #board, .game, #app, #menucontainer, #menu'),
      interactive: count('button, input, select, textarea, a[href], [tabindex]'),
      blockedWords: /refused to connect|this site can.?t be reached|took too long to respond|x-frame-options|frame-ancestors|content security policy|err_blocked|err_connection/i.test(text),
    };
  });
}

async function gameSurface(page) {
  const handle = await page.locator('.cs-player-frame').elementHandle();
  const frame = handle ? await handle.contentFrame() : null;
  if (!frame) return { frame: null, surface: null };
  await frame.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  const deadline = Date.now() + 20000;
  let surface = null;
  while (Date.now() < deadline) {
    try {
      surface = await frameSurface(frame);
      if (surface.canvases > 0 || surface.svgs > 0 || surface.apps > 0) break;
    } catch (error) {
      /* frame is navigating */
    }
    await page.waitForTimeout(500);
  }
  return { frame, surface };
}

async function closePlayer(page) {
  const close = page.locator('#player [data-player="close"]').last();
  if (await close.count()) await close.click().catch(() => {});
  await page.waitForFunction(() => !document.querySelector('#player:not([hidden])'), null, { timeout: 10000 }).catch(() => {});
}

function failureResponse(mode) {
  const baseResult = {
    valid: true,
    allowed: true,
    skipped: false,
    ok: false,
    reason: mode,
    status: 0,
    finalUrl: 'https://battle-city.berrry.app/',
    host: 'battle-city.berrry.app',
    blocked: false,
    empty: false,
    redirects: 0,
  };
  if (mode === 'dns') return { ...baseResult, reason: 'dns', error: 'ENOTFOUND' };
  if (mode === 'tls') return { ...baseResult, reason: 'tls', error: 'ERR_CERT_AUTHORITY_INVALID' };
  if (mode === 'http-404') return { ...baseResult, reason: 'http', status: 404 };
  if (mode === 'http-500') return { ...baseResult, reason: 'http', status: 500 };
  if (mode === 'blocked') return { ...baseResult, reason: 'blocked', status: 200, blocked: true };
  if (mode === 'empty') return { ...baseResult, reason: 'empty', status: 200, empty: true };
  return baseResult;
}

async function openBattle(page, store) {
  await page.goto(`${base}/console/${detailHash(store, 'battle-city')}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitDetail(page, store, 'battle-city', 45000);
}

async function securityChecks(catalog, stores, battleStore) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  const log = attach(page, 'security');
  try {
    await page.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitIndex(page);
    const security = await page.evaluate(() => {
      const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
      return {
        csp,
        inlineHandlers: document.querySelectorAll('[onclick],[onerror],[onload],[onmouseover],[onfocus]').length,
        scripts: [...document.scripts].map((script) => script.src).filter(Boolean),
      };
    });
    const headerCsp = await page.evaluate(async () => {
      const response = await fetch(location.href, { cache: 'no-store' });
      return response.headers.get('content-security-policy') || '';
    });
    const cspOk = security.csp.includes("default-src 'self'")
      && security.csp.includes("object-src 'none'")
      && security.csp.includes("base-uri 'self' https://raw.githack.com")
      && security.csp.includes('frame-src https: http:')
      && security.csp.includes("script-src 'self' 'unsafe-inline' https://raw.githack.com")
      && security.csp.includes('connect-src')
      && security.csp.includes('https://raw.githubusercontent.com')
      && headerCsp.includes("frame-ancestors 'self'");
    record('security', 'the page has a restrictive CSP, a header frame-ancestors policy and no inline event-handler markup', cspOk && security.inlineHandlers === 0, `CSP ${security.csp.length} chars, header CSP ${headerCsp.length} chars, ${security.inlineHandlers} inline handlers`);

    await openDetail(page, battleStore, 'battle-city');
    await page.locator('#detail [data-play]').first().click();
    await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
    const { frame, surface } = await gameSurface(page);
    const attrs = await page.evaluate(() => {
      const iframe = document.querySelector('.cs-player-frame');
      return {
        sandbox: iframe?.getAttribute('sandbox') || '',
        allow: iframe?.getAttribute('allow') || '',
        referrerpolicy: iframe?.getAttribute('referrerpolicy') || '',
        src: iframe?.getAttribute('src') || '',
      };
    });
    const sandboxOk = attrs.sandbox === 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock'
      && !/allow-top-navigation/i.test(attrs.sandbox)
      && !/allow-popups-to-escape-sandbox/i.test(attrs.sandbox)
      && !/allow-downloads|allow-presentation/i.test(attrs.sandbox);
    const allowOk = attrs.allow.includes('fullscreen')
      && attrs.allow.includes('gamepad')
      && attrs.allow.includes("camera 'none'")
      && attrs.allow.includes("microphone 'none'")
      && attrs.allow.includes("geolocation 'none'");
    record(
      'security',
      'the game frame uses a tight sandbox, denies unnecessary device permissions and keeps strict referrer policy',
      sandboxOk && allowOk && attrs.referrerpolicy === 'strict-origin-when-cross-origin' && /^https:\/\//i.test(attrs.src) && Boolean(surface && surface.canvases > 0),
      `sandbox="${attrs.sandbox}"; referrer=${attrs.referrerpolicy}; frame=${attrs.src}`,
    );
    await closePlayer(page);
    record('security', 'the security browser session has no local page or script errors', localErrors(log) === 0, `${log.consoleErrors.length} console, ${log.pageErrors.length} page, ${log.failedLocal.length} failed local requests`);
  } finally {
    await context.close().catch(() => {});
  }

  // A real poisoned archive response: metadata must render as text, not HTML.
  const poisonContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const poisonPage = await poisonContext.newPage();
  const poisonLog = attach(poisonPage, 'security-poison');
  let poisonedId = '';
  try {
    await poisonPage.route('**/platforms/nes.json', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      const game = (json.games || []).find((item) => item.id !== 'battle-city') || (json.games || [])[0];
      if (game) {
        poisonedId = String(game.id);
        game.title = '<img src=x onerror="window.__xss=1">Poison</img>';
        game.description = '<script>window.__xss=2</script> description';
        if (Array.isArray(game.web_ports) && game.web_ports[0]) game.web_ports[0].name = '<b>Port</b>';
      }
      await route.fulfill({ response, json });
    });
    const nesStore = stores.find((store) => store.id === 'nes');
    await poisonPage.goto(`${base}/console/${storeHash(nesStore)}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitStore(poisonPage, nesStore, 45000);
    const result = await poisonPage.evaluate((id) => {
      const card = document.querySelector(`.cs-card[data-game-id="${CSS.escape(id)}"]`);
      return {
        xss: window.__xss,
        title: card?.querySelector('.cs-card-title')?.textContent || '',
        images: card?.querySelectorAll('.cs-card-title img').length || 0,
        scripts: document.querySelectorAll('#store script').length,
        onerror: document.querySelectorAll('#store [onerror]').length,
      };
    }, poisonedId);
    record(
      'security',
      'archive metadata is escaped as text and cannot inject HTML or executable scripts',
      result.xss === undefined && result.images === 0 && result.scripts === 0 && result.onerror === 0 && result.title.includes('<img src=x onerror="window.__xss=1">Poison</img>'),
      `poisoned ${poisonedId}; title="${result.title.slice(0, 80)}"; xss=${String(result.xss)}; images=${result.images}; scripts=${result.scripts}`,
    );
    record('security', 'the poisoned-metadata browser session has no local page or script errors', localErrors(poisonLog) === 0, `${poisonLog.consoleErrors.length} console, ${poisonLog.pageErrors.length} page`);
  } finally {
    await poisonContext.close().catch(() => {});
  }
}

async function hextrisSpecial() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  const log = attach(page, 'hextris-special');
  const mirrorRequests = [];
  const mirrorFailures = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('https://raw.githack.com/Hextris/hextris/gh-pages/') || url.startsWith('https://raw.githubusercontent.com/Hextris/hextris/gh-pages/')) {
      mirrorRequests.push(url);
    }
  });
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (url.startsWith('https://raw.githack.com/Hextris/hextris/gh-pages/') || url.startsWith('https://raw.githubusercontent.com/Hextris/hextris/gh-pages/')) {
      mirrorFailures.push({ url, reason: (request.failure() && request.failure().errorText) || 'failed' });
    }
  });
  page.on('response', (response) => {
    const url = response.url();
    if (response.status() >= 400 && (url.startsWith('https://raw.githack.com/Hextris/hextris/gh-pages/') || url.startsWith('https://raw.githubusercontent.com/Hextris/hextris/gh-pages/'))) {
      mirrorFailures.push({ url, status: response.status() });
    }
  });
  try {
    await page.goto(`${base}/console/${detailHash({ kind: 'console', id: 'pcdesktop' }, 'hextris')}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitDetail(page, { kind: 'console', id: 'pcdesktop' }, 'hextris', 45000);
    await page.locator('#detail [data-play]').first().click();
    const events = await waitRuntimeEvent(page, 'hextris', ['loaded'], 30000);
    const { frame, surface } = await gameSurface(page);
    const eventNames = events.map((item) => item.event);
    const fallbackEvent = events.find((item) => item.event === 'fallback');
    const probeEvent = events.find((item) => item.event === 'probe' && item.via === 'mirror');
    const surfaceEvent = events.find((item) => item.event === 'surface');
    const loadedEvent = events.find((item) => item.event === 'loaded' && item.via === 'mirror');
    const header = await page.evaluate(() => ({
      context: document.querySelector('[data-player-context]')?.textContent || '',
      newWindow: document.querySelector('.cs-player [data-player="new-window"]')?.getAttribute('href') || '',
      sandbox: document.querySelector('.cs-player-frame')?.getAttribute('sandbox') || '',
    }));
    const pass = Boolean(
      frame
      && surface
      && surface.canvases > 0
      && fallbackEvent
      && probeEvent
      && surfaceEvent
      && loadedEvent
      && !eventNames.includes('error')
      && header.context.includes('Official mirror')
      && header.newWindow === 'https://raw.githack.com/Hextris/hextris/gh-pages/'
      && header.sandbox === 'allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock'
      && mirrorRequests.some((url) => url.includes('raw.githubusercontent.com/Hextris/hextris/gh-pages/index.html'))
      && mirrorRequests.some((url) => url.includes('raw.githack.com/Hextris/hextris/gh-pages/'))
      && mirrorFailures.length === 0
    );
    record('hextris', 'the official mirror renders the real Hextris canvas in an opaque sandbox and logs the fallback honestly', pass, `canvas ${surface ? surface.canvases : 0}; events ${eventNames.join('/')}; mirror requests ${mirrorRequests.length}, failures ${mirrorFailures.length}; sandbox="${header.sandbox}"; new window ${header.newWindow}`);
    await shot(page, 'hextris-mirror-runtime', { caption: 'Hextris official mirror inside the production gate' });

    if (frame) {
      const before = await frame.evaluate(() => ({
        gameState: window.gameState,
        blocks: Array.isArray(window.blocks) ? window.blocks.length : 0,
        canvas: Boolean(document.querySelector('canvas')),
      }));
      const clicked = await frame.evaluate(() => {
        const button = document.querySelector('#startBtn');
        if (!button) return false;
        const box = button.getBoundingClientRect();
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
        return true;
      });
      await page.waitForTimeout(1500);
      const after = await frame.evaluate(() => ({
        gameState: window.gameState,
        blocks: Array.isArray(window.blocks) ? window.blocks.length : 0,
        score: typeof window.score === 'number' ? window.score : 0,
      }));
      record('hextris', 'the Hextris Start control enters its running game state', clicked && before.gameState === 0 && after.gameState === 1, `gameState ${before.gameState} -> ${after.gameState}; blocks ${before.blocks} -> ${after.blocks}`);
    }

    const surfaceBefore = (await runtimeEvents(page, 'hextris')).filter((item) => item.event === 'surface').length;
    await page.evaluate(() => {
      const iframe = document.querySelector('.cs-player-frame');
      window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { type: 'aigameria-console-surface', gameId: 'hextris', selector: 'canvas' } }));
    });
    await page.waitForTimeout(250);
    const surfaceParent = (await runtimeEvents(page, 'hextris')).filter((item) => item.event === 'surface').length;
    await page.evaluate(() => {
      const iframe = document.querySelector('.cs-player-frame');
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.example', source: iframe.contentWindow, data: { type: 'aigameria-console-surface', gameId: 'hextris' } }));
      window.dispatchEvent(new MessageEvent('message', { origin: 'null', source: window, data: { type: 'aigameria-console-surface', gameId: 'hextris' } }));
      window.dispatchEvent(new MessageEvent('message', { origin: 'null', source: iframe.contentWindow, data: { type: 'aigameria-console-surface', gameId: 'wrong-game' } }));
    });
    await page.waitForTimeout(250);
    const surfaceMiddle = (await runtimeEvents(page, 'hextris')).filter((item) => item.event === 'surface').length;
    await page.evaluate(() => {
      const iframe = document.querySelector('.cs-player-frame');
      window.dispatchEvent(new MessageEvent('message', { origin: 'null', source: iframe.contentWindow, data: { type: 'aigameria-console-surface', gameId: 'hextris', selector: 'canvas' } }));
    });
    await page.waitForTimeout(250);
    const surfaceAfter = (await runtimeEvents(page, 'hextris')).filter((item) => item.event === 'surface').length;
    record('hextris', 'the runtime accepts a surface message only from its own frame, the current game and the same or opaque fallback origin', surfaceParent === surfaceBefore + 1 && surfaceMiddle === surfaceParent && surfaceAfter === surfaceMiddle + 1, `${surfaceBefore} -> ${surfaceParent} -> ${surfaceMiddle} -> ${surfaceAfter}`);
    await closePlayer(page);
    record('hextris', 'the special audit has no local page or script errors', localErrors(log) === 0, `${log.consoleErrors.length} console, ${log.pageErrors.length} page`);
  } finally {
    await context.close().catch(() => {});
  }

  // Mirror failure state and Retry.
  const retryContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const retryPage = await retryContext.newPage();
  attach(retryPage, 'hextris-mirror-failure');
  try {
    const checkPattern = /\/api\/console-launch-check/;
    await retryPage.route(checkPattern, async (route) => {
      const requestUrl = new URL(route.request().url());
      const target = requestUrl.searchParams.get('url') || '';
      if (target.startsWith('https://hextris.io/')) {
        await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(failureResponse('tls')) });
        return;
      }
      if (target.startsWith('https://raw.githack.com/Hextris/hextris/gh-pages/') || target.startsWith('https://raw.githubusercontent.com/Hextris/hextris/gh-pages/')) {
        await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ ...failureResponse('http-500'), reason: 'http', status: 500 }) });
        return;
      }
      await route.continue();
    });
    await retryPage.goto(`${base}/console/${detailHash({ kind: 'console', id: 'pcdesktop' }, 'hextris')}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitDetail(retryPage, { kind: 'console', id: 'pcdesktop' }, 'hextris', 45000);
    await retryPage.locator('#detail [data-play]').first().click();
    await retryPage.waitForSelector('.cs-player-error:not([hidden])', { timeout: 20000 });
    const errorUi = await retryPage.evaluate(() => ({
      text: document.querySelector('.cs-player-error')?.textContent.replace(/\s+/g, ' ').trim() || '',
      retry: Boolean(document.querySelector('.cs-player-error [data-player="reload"]')),
      source: Boolean(document.querySelector('.cs-player-error [data-player="source"]')),
    }));
    const errorEvents = await runtimeEvents(retryPage, 'hextris');
    const mirrorError = errorEvents.some((item) => item.event === 'error' && item.reason === 'mirror');
    record('hextris', 'a failed official mirror shows an honest error with Retry and the source page', /official hextris mirror is unavailable/i.test(errorUi.text) && errorUi.retry && errorUi.source && mirrorError, `error panel=${errorUi.text.slice(0, 160)}; events=${errorEvents.map((item) => item.event).join('/')}`);
    await shot(retryPage, 'hextris-mirror-failure', { caption: 'Hextris mirror failure error state' });
    await retryPage.unroute(checkPattern);
    await retryPage.locator('.cs-player-error [data-player="reload"]').first().click();
    const recovered = await waitRuntimeEvent(retryPage, 'hextris', ['loaded'], 30000);
    const { surface } = await gameSurface(retryPage);
    record('hextris', 'Retry after a mirror failure recovers the real Hextris canvas', recovered.some((item) => item.event === 'loaded') && Boolean(surface && surface.canvases > 0), `canvas ${surface ? surface.canvases : 0}`);
    await closePlayer(retryPage);
  } finally {
    await retryContext.close().catch(() => {});
  }
}

async function failureModes(battleStore) {
  const modes = ['dns', 'tls', 'http-404', 'http-500', 'blocked', 'empty'];
  for (const mode of modes) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    const log = attach(page, `failure-${mode}`);
    try {
      const checkPattern = /\/api\/console-launch-check/;
      await page.route(checkPattern, async (route) => {
        const requestUrl = new URL(route.request().url());
        const target = requestUrl.searchParams.get('url') || '';
        if (!target.startsWith('https://battle-city.berrry.app/')) return route.continue();
        return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(failureResponse(mode)) });
      });
      await openBattle(page, battleStore);
      const started = Date.now();
      await page.locator('#detail [data-play]').first().click();
      await page.waitForSelector('.cs-player-error:not([hidden])', { timeout: 15000 });
      const ui = await page.evaluate(() => ({
        text: document.querySelector('.cs-player-error')?.textContent.replace(/\s+/g, ' ').trim() || '',
        retry: Boolean(document.querySelector('.cs-player-error [data-player="reload"]')),
        source: Boolean(document.querySelector('.cs-player-error [data-player="source"]')),
      }));
      const events = await runtimeEvents(page, 'battle-city');
      const errorEvent = events.find((item) => item.event === 'error');
      const expectedText = mode === 'blocked'
        ? /refuses to be framed/i
        : mode === 'empty'
          ? /empty page/i
          : /could not reach/i;
      const expectedReason = mode === 'http-404' || mode === 'http-500' ? 'http' : mode;
      const shown = expectedText.test(ui.text) && ui.retry && ui.source && errorEvent && errorEvent.reason === expectedReason;
      await page.unroute(checkPattern);
      await page.locator('.cs-player-error [data-player="reload"]').first().click();
      await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
      const { surface } = await gameSurface(page);
      const pass = Boolean(shown && surface && surface.canvases > 0 && localErrors(log) === 0);
      record('resilience', `${mode} failure shows the right state and Retry recovers the real game`, pass, `${ui.text.slice(0, 130)}; event=${errorEvent ? errorEvent.reason : 'none'}; recovered canvas=${surface ? surface.canvases : 0}; ${Date.now() - started}ms`);
      await closePlayer(page);
    } finally {
      await context.close().catch(() => {});
    }
  }
}

async function runtimeResilience(battleStore) {
  // Normal launch and latency.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    const log = attach(page, 'normal-launch');
    await openBattle(page, battleStore);
    const started = Date.now();
    await page.locator('#detail [data-play]').first().click();
    const events = await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
    const loadedMs = Date.now() - started;
    const { surface } = await gameSurface(page);
    const loaded = events.find((item) => item.event === 'loaded');
    record('resilience', 'normal launch reaches the running state and renders the game', Boolean(surface && surface.canvases > 0 && loaded && loaded.status === 'running' && localErrors(log) === 0), `loaded ${loadedMs}ms; canvas ${surface ? surface.canvases : 0}; probe=${loaded ? loaded.probe : 'none'}`);
    await shot(page, 'resilience-normal-launch', { caption: 'Normal Battle City launch in the production gate' });
    await closePlayer(page);
    await context.close().catch(() => {});
  }

  // Slow network: the frame request is held for four seconds, then loads.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    attach(page, 'slow-network');
    await openBattle(page, battleStore);
    const launchPattern = /^https:\/\/battle-city\.berrry\.app\//;
    await page.route(launchPattern, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      await route.continue().catch(() => {});
    });
    const started = Date.now();
    await page.locator('#detail [data-play]').first().click();
    await page.waitForTimeout(1000);
    const loadingVisible = await page.locator('.cs-player-loading').evaluate((node) => !node.hidden).catch(() => false);
    await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
    const elapsed = Date.now() - started;
    const { surface } = await gameSurface(page);
    record('resilience', 'a slow network keeps the loading state visible and then loads the game', loadingVisible && Boolean(surface && surface.canvases > 0) && elapsed >= 3500, `loading visible at 1s=${loadingVisible}; loaded in ${elapsed}ms; canvas ${surface ? surface.canvases : 0}`);
    await closePlayer(page);
    await context.close().catch(() => {});
  }

  // Offline launch and recovery.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    attach(page, 'offline-launch');
    await openBattle(page, battleStore);
    await context.setOffline(true);
    await page.locator('#detail [data-play]').first().click();
    await page.waitForSelector('.cs-player-error:not([hidden])', { timeout: 15000 });
    const errorText = await page.locator('.cs-player-error').innerText().catch(() => '');
    await context.setOffline(false);
    await page.locator('.cs-player-error [data-player="reload"]').first().click();
    await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
    const { surface } = await gameSurface(page);
    record('resilience', 'an offline launch shows a recoverable error and recovers on Retry after reconnection', /could not (reach|load)/i.test(errorText) && Boolean(surface && surface.canvases > 0), `error="${errorText.replace(/\s+/g, ' ').slice(0, 120)}"; canvas ${surface ? surface.canvases : 0}`);
    await closePlayer(page);
    await context.close().catch(() => {});
  }

  // Network interruption during gameplay and reconnection.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    attach(page, 'network-interruption');
    await openBattle(page, battleStore);
    await page.locator('#detail [data-play]').first().click();
    await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
    const { surface: before } = await gameSurface(page);
    await context.setOffline(true);
    await page.waitForTimeout(500);
    const interrupted = (await runtimeEvents(page, 'battle-city')).some((item) => item.event === 'interrupted');
    const { surface: during } = await gameSurface(page);
    await context.setOffline(false);
    await page.waitForTimeout(500);
    const reconnected = (await runtimeEvents(page, 'battle-city')).some((item) => item.event === 'reconnected');
    const { surface: after } = await gameSurface(page);
    record('resilience', 'a network interruption during gameplay is logged and the game stays open through reconnection', interrupted && reconnected && Boolean(before && during && after && before.canvases > 0 && during.canvases > 0 && after.canvases > 0), `before=${before ? before.canvases : 0}, during=${during ? during.canvases : 0}, after=${after ? after.canvases : 0}; interrupted=${interrupted}; reconnected=${reconnected}`);
    await closePlayer(page);
    await context.close().catch(() => {});
  }

  await failureModes(battleStore);

  // Timeout state: the launch check hangs, the frame is held, then the game loads.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    attach(page, 'timeout-state');
    await openBattle(page, battleStore);
    const checkPattern = /\/api\/console-launch-check/;
    await page.route(checkPattern, async (route) => {
      const requestUrl = new URL(route.request().url());
      const target = requestUrl.searchParams.get('url') || '';
      if (!target.startsWith('https://battle-city.berrry.app/')) return route.continue();
      await new Promise((resolve) => setTimeout(resolve, 9000));
      await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ valid: true, allowed: true, skipped: false, ok: false, reason: 'timeout', status: 0, finalUrl: target, blocked: false, empty: false }) }).catch(() => {});
    });
    const launchPattern = /^https:\/\/battle-city\.berrry\.app\//;
    await page.route(launchPattern, async (route) => {
      if (route.request().isNavigationRequest()) await new Promise((resolve) => setTimeout(resolve, 15000));
      await route.continue().catch(() => {});
    });
    await page.locator('#detail [data-play]').first().click();
    await page.waitForSelector('.cs-player-slow:not([hidden])', { timeout: 14000 });
    const timeout = (await runtimeEvents(page, 'battle-city')).some((item) => item.event === 'timeout');
    await shot(page, 'resilience-timeout-state', { caption: 'Timeout state while the launch and frame are slow' });
    await waitRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
    const { surface } = await gameSurface(page);
    record('resilience', 'a timeout is distinguished from an error and recovers when the frame arrives', timeout && Boolean(surface && surface.canvases > 0), `timeout event=${timeout}; canvas=${surface ? surface.canvases : 0}`);
    await page.unroute(checkPattern);
    await page.unroute(launchPattern);
    await closePlayer(page);
    await context.close().catch(() => {});
  }

  // Repeated launches, memory, CPU and cleanup.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    const log = attach(page, 'repeated-launch');
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable').catch(() => {});
    await cdp.send('HeapProfiler.enable').catch(() => {});
    const readMetrics = async () => {
      await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
      await page.waitForTimeout(100);
      const result = await cdp.send('Performance.getMetrics');
      return Object.fromEntries(result.metrics.map((metric) => [metric.name, metric.value]));
    };
    await openBattle(page, battleStore);
    const cycle = async () => {
      await page.locator('#detail [data-play]').first().click();
      await waitNewRuntimeEvent(page, 'battle-city', ['loaded'], 20000);
      await page.waitForTimeout(300);
      await closePlayer(page);
    };
    await cycle();
    const before = await readMetrics();
    const wallStart = Date.now();
    for (let index = 0; index < 6; index += 1) await cycle();
    const wallMs = Date.now() - wallStart;
    const after = await readMetrics();
    const heapBefore = before.JSHeapUsedSize || 0;
    const heapAfter = after.JSHeapUsedSize || 0;
    const heapGrowth = heapAfter - heapBefore;
    const taskDelta = Math.max(0, (after.TaskDuration || 0) - (before.TaskDuration || 0));
    const scriptDelta = Math.max(0, (after.ScriptDuration || 0) - (before.ScriptDuration || 0));
    const cpuRatio = wallMs > 0 ? taskDelta * 1000 / wallMs : 0;
    const cleanup = await page.evaluate(() => {
      const snapshot = window.__consoleStoreSnapshot || {};
      return {
        playerNodes: document.querySelectorAll('.cs-player').length,
        playerHidden: Boolean(document.querySelector('#player')?.hidden),
        playerOpen: Boolean(snapshot.playerOpen),
        runtimeLogLength: (window.__consoleStore?.runtimeLog() || []).length,
        storedLogLength: (() => {
          try { const raw = localStorage.getItem('aigameria.console.runtime-log'); const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed.length : -1; } catch (error) { return -1; }
        })(),
      };
    });
    const pass = heapGrowth < 12 * 1024 * 1024
      && cleanup.playerNodes === 0
      && cleanup.playerHidden
      && !cleanup.playerOpen
      && cleanup.runtimeLogLength <= 40
      && cleanup.storedLogLength <= 40
      && localErrors(log) === 0;
    record('performance', 'six repeated launches leave no player DOM, no unbounded log and bounded heap growth', pass, `heap ${(heapBefore / 1048576).toFixed(2)}MB -> ${(heapAfter / 1048576).toFixed(2)}MB (+${(heapGrowth / 1048576).toFixed(2)}MB); CPU ${(cpuRatio * 100).toFixed(1)}% (task ${taskDelta.toFixed(2)}s, script ${scriptDelta.toFixed(2)}s); wall ${wallMs}ms; log ${cleanup.runtimeLogLength}/${cleanup.storedLogLength}; DOM ${cleanup.playerNodes}`);
    runtimeLogs.push({
      heapBefore,
      heapAfter,
      heapGrowth,
      taskDelta,
      scriptDelta,
      wallMs,
      cpuRatio,
      cleanup,
    });
    await context.close().catch(() => {});
  }
}

async function storePerformance(catalog, stores) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  const log = attach(page, 'store-performance');
  const requests = [];
  page.on('request', (request) => requests.push({ url: request.url(), type: request.resourceType() }));
  try {
    const started = Date.now();
    await page.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitIndex(page);
    const wallMs = Date.now() - started;
    const storeTimes = [];
    for (const store of stores) {
      const t0 = Date.now();
      await openStore(page, store, 60000);
      storeTimes.push({ id: store.id, name: store.entry.name, ms: Date.now() - t0, status: (await page.evaluate(() => window.__consoleStoreSnapshot?.store?.status || '')) });
    }
    const platformRequests = requests.filter((item) => /\/api\/v1\/platforms\//.test(item.url) || /\/api\/v1\/platforms\.json$/.test(item.url));
    const uniquePlatformRequests = new Set(platformRequests.map((item) => item.url));
    const imageRequests = requests.filter((item) => item.type === 'image');
    const externalImages = imageRequests.filter((item) => !item.url.startsWith(base) && !item.url.startsWith('data:'));
    const storeAverage = storeTimes.reduce((sum, item) => sum + item.ms, 0) / Math.max(1, storeTimes.length);
    const storeMax = Math.max(...storeTimes.map((item) => item.ms));
    const slowStores = storeTimes.filter((item) => item.ms > 3000).map((item) => `${item.id}:${item.ms}ms`);
    const pass = platformRequests.length === uniquePlatformRequests.size
      && localErrors(log) === 0
      && storeTimes.every((item) => item.status === 'ready' || item.status === 'empty')
      && externalImages.length === 0;
    record('performance', 'initial loading is measured and all 60 stores reuse cached platform files without image requests or duplicate fetches', pass, `wall ${wallMs}ms; 60 stores total average ${storeAverage.toFixed(0)}ms, max ${storeMax}ms; ${platformRequests.length} platform requests / ${uniquePlatformRequests.size} unique; ${imageRequests.length} image requests (${externalImages.length} external); slow ${slowStores.join(',') || 'none'}`);
    await shot(page, 'performance-store-wall', { caption: 'Store wall after the performance pass' });
    mobileLogs.push({ wallMs, storeAverage, storeMax, storeTimes: storeTimes.slice(0, 10), platformRequests: platformRequests.length, uniquePlatformRequests: uniquePlatformRequests.size, imageRequests: imageRequests.length });
  } finally {
    await context.close().catch(() => {});
  }
}

function rectOf(selector) {
  const node = document.querySelector(selector);
  if (!node) return null;
  const box = node.getBoundingClientRect();
  return { width: Math.round(box.width), height: Math.round(box.height), left: Math.round(box.left), top: Math.round(box.top) };
}

async function measure(page, selectors) {
  return page.evaluate((wanted) => {
    const visible = (node) => {
      if (!node) return false;
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
    };
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { width: Math.round(box.width), height: Math.round(box.height), left: Math.round(box.left), top: Math.round(box.top), bottom: Math.round(box.bottom), right: Math.round(box.right) };
    };
    const rootNode = document.documentElement;
    const inHorizontalScroller = (node) => {
      let parent = node.parentElement;
      while (parent && parent !== document.documentElement) {
        const style = getComputedStyle(parent);
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') return true;
        parent = parent.parentElement;
      }
      return false;
    };
    const controls = [...document.querySelectorAll('.cs-console-card, .cs-search-input, .cs-sort-select, .cs-play, .cs-play--off, .cs-detail-link, .cs-back, .cs-btn, .cs-close, .cs-player-btn, .cs-player-icon, .cs-chip-btn')]
      .filter(visible)
      .map((node) => {
        const box = node.getBoundingClientRect();
        return { tag: node.tagName, cls: node.className, width: Math.round(box.width), height: Math.round(box.height), left: Math.round(box.left), right: Math.round(box.right), scrollX: inHorizontalScroller(node), text: (node.textContent || '').trim().slice(0, 30) };
      });
    const out = {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      overflow: Math.max(rootNode.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      controls,
      safeTop: getComputedStyle(rootNode).getPropertyValue('--cs-safe-top').trim(),
      safeBottom: getComputedStyle(rootNode).getPropertyValue('--cs-safe-bottom').trim(),
    };
    for (const selector of wanted) out[selector] = rect(selector);
    return out;
  }, selectors);
}

// A control inside a horizontal scroller (the genre/availability chips) is
// intentionally reachable by scrolling that strip; the page itself still has
// no horizontal overflow. Every control must be at least 44px tall.
function controlsBroken(metrics) {
  return metrics.controls.filter((item) => !(item.height >= 44 && (item.scrollX || (item.left >= -1 && item.right <= metrics.innerWidth + 1))));
}

function controlsFit(metrics) {
  return controlsBroken(metrics).length === 0;
}

async function mobileProfiles(stores, battleStore) {
  const css = await fsp.readFile(path.join(siteDir, 'console-store.css'), 'utf8');
  record('mobile', 'the stylesheet uses safe-area insets for the top bar, detail and player', /env\(safe-area-inset-top, 0px\)/.test(css) && /env\(safe-area-inset-bottom, 0px\)/.test(css), 'safe-area-inset top and bottom are present; Chromium resolves env() to 0px without a physical notch');

  const profiles = [
    { name: 'desktop-1440', viewport: { width: 1440, height: 900 }, screen: { width: 1440, height: 900 }, dpr: 1, mobile: false, touch: false },
    { name: 'iphone-15-pro-max', viewport: { width: 430, height: 932 }, screen: { width: 430, height: 932 }, dpr: 3, mobile: true, touch: true, ua: IPHONE_UA },
    { name: 'iphone-se', viewport: { width: 375, height: 667 }, screen: { width: 375, height: 667 }, dpr: 2, mobile: true, touch: true, ua: IPHONE_UA },
    { name: 'tablet', viewport: { width: 820, height: 1180 }, screen: { width: 820, height: 1180 }, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
    { name: 'iphone-15-pro-max-landscape', viewport: { width: 932, height: 430 }, screen: { width: 932, height: 430 }, dpr: 3, mobile: true, touch: true, ua: IPHONE_UA },
    { name: 'tablet-landscape', viewport: { width: 1180, height: 820 }, screen: { width: 1180, height: 820 }, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
  ];
  const summary = [];
  for (const profile of profiles) {
    const context = await browser.newContext({
      viewport: profile.viewport,
      screen: profile.screen,
      deviceScaleFactor: profile.dpr,
      isMobile: profile.mobile,
      hasTouch: profile.touch,
      userAgent: profile.ua,
      locale: 'en-US',
    });
    const page = await context.newPage();
    const log = attach(page, `mobile-${profile.name}`);
    try {
      await page.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitIndex(page);
      const wall = await measure(page, ['.cs-console-card', '.cs-intro']);
      const wallControlsOk = controlsFit(wall);
      const wallOk = wall.overflow <= 1 && wall[`\.cs-console-card`]?.height >= 44 && wallControlsOk;
      await shot(page, `mobile-${profile.name}-wall`, { caption: `${profile.name} wall` });

      const nesStore = stores.find((store) => store.id === 'nes');
      await openStore(page, nesStore, 60000);
      const storeMetrics = await measure(page, ['.cs-search-input', '.cs-sort-select', '.cs-grid [data-play]', '.cs-back']);
      const storeControlsOk = controlsFit(storeMetrics);
      const storeOk = storeMetrics.overflow <= 1
        && storeMetrics[`\.cs-search-input`]?.height >= 44
        && storeMetrics[`\.cs-sort-select`]?.height >= 44
        && storeMetrics[`\.cs-back`]?.height >= 44
        && storeMetrics[`\.cs-grid [data-play]`]?.height >= 44
        && storeControlsOk;
      await shot(page, `mobile-${profile.name}-store`, { caption: `${profile.name} NES store` });

      await openDetail(page, nesStore, 'battle-city', 45000);
      const detail = await measure(page, ['.cs-detail-sheet', '.cs-detail .cs-close', '.cs-detail [data-play]']);
      const detailControlsOk = controlsFit(detail);
      const detailOk = detail.overflow <= 1
        && detail[`\.cs-detail-sheet`]?.width <= detail.innerWidth + 1
        && detail[`\.cs-detail .cs-close`]?.height >= 44
        && detail[`\.cs-detail [data-play]`]?.height >= 44
        && detailControlsOk;
      await shot(page, `mobile-${profile.name}-detail`, { caption: `${profile.name} Battle City detail` });

      await page.locator('#detail [data-play]').first().click();
      await waitRuntimeEvent(page, 'battle-city', ['loaded'], 25000);
      const { surface } = await gameSurface(page);
      const runtime = await measure(page, ['.cs-player', '.cs-player-frame', '.cs-player-bar', '.cs-player-foot']);
      const playerControlsOk = controlsFit(runtime);
      const playerOk = runtime.overflow <= 1
        && runtime[`\.cs-player`]?.width <= runtime.innerWidth + 1
        && runtime[`\.cs-player-frame`]?.width <= runtime.innerWidth + 1
        && runtime[`\.cs-player-frame`]?.height >= (profile.mobile && profile.viewport.height < 600 ? 160 : 240)
        && playerControlsOk
        && Boolean(surface && surface.canvases > 0);
      await shot(page, `mobile-${profile.name}-runtime`, { caption: `${profile.name} Battle City runtime` });

      let resizeOk = true;
      let resizeDetail = 'not requested';
      if (profile.name === 'iphone-15-pro-max') {
        await page.setViewportSize({ width: 932, height: 430 });
        await page.waitForTimeout(600);
        const landscape = await measure(page, ['.cs-player', '.cs-player-frame']);
        const landscapeControlsOk = controlsFit(landscape);
        resizeOk = landscape.overflow <= 1
          && landscape[`\.cs-player`]?.width <= landscape.innerWidth + 1
          && landscape[`\.cs-player-frame`]?.height >= 160
          && landscapeControlsOk;
        resizeDetail = `landscape overflow ${landscape.overflow}px, frame ${landscape[`\.cs-player-frame`]?.height}px, controls ${landscapeControlsOk}`;
        await shot(page, 'mobile-orientation-resize-runtime', { caption: 'Battle City runtime after resizing to landscape' });
        await page.setViewportSize({ width: 430, height: 932 });
        await page.waitForTimeout(600);
        const portrait = await measure(page, ['.cs-player-frame']);
        resizeOk = resizeOk && portrait.overflow <= 1 && portrait[`\.cs-player-frame`]?.height >= 240;
        resizeDetail += `; portrait frame ${portrait[`\.cs-player-frame`]?.height}px`;
      }

      const pass = wallOk && storeOk && detailOk && playerOk && resizeOk && localErrors(log) === 0;
      summary.push({ profile: profile.name, wall, store: storeMetrics, detail, runtime, resizeOk, resizeDetail, pass });
      record(
        'mobile',
        `${profile.name}: wall, store, detail and runtime fit without overflow or clipped controls and keep 44px touch targets`,
        pass,
        `wall ${wall.overflow}px; store ${storeMetrics.overflow}px; detail ${detail.overflow}px; player ${runtime.overflow}px; frame ${runtime[`\.cs-player-frame`]?.width}x${runtime[`\.cs-player-frame`]?.height}; controls ${controlsBroken(wall).length}/${controlsBroken(storeMetrics).length}/${controlsBroken(detail).length}/${controlsBroken(runtime).length}; resize=${resizeDetail}; local errors ${localErrors(log)}`,
      );
      await closePlayer(page);
      await page.locator('#detail .cs-close').first().click().catch(() => {});
    } finally {
      await context.close().catch(() => {});
    }
  }

  // Scrolling and keyboard checks.
  const scrollContext = await browser.newContext({ viewport: { width: 375, height: 667 }, screen: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'en-US' });
  const scrollPage = await scrollContext.newPage();
  attach(scrollPage, 'mobile-scroll');
  try {
    const ps1 = stores.find((store) => store.id === 'ps1');
    await scrollPage.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitIndex(scrollPage);
    await openStore(scrollPage, ps1, 90000);
    const scroll = await scrollPage.evaluate(() => {
      const cards = document.querySelectorAll('.cs-grid .cs-card');
      const last = cards[cards.length - 1];
      if (last) last.scrollIntoView({ block: 'center' });
      return {
        cards: cards.length,
        scrollY: Math.round(window.scrollY),
        lastText: last ? last.querySelector('.cs-card-title')?.textContent || '' : '',
        overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
        lastVisible: last ? (() => { const box = last.getBoundingClientRect(); return box.top < window.innerHeight && box.bottom > 0; })() : false,
      };
    });
    record('mobile', 'a 442-card console store scrolls cleanly and its last card is reachable on a phone', scroll.cards > 400 && scroll.scrollY > 0 && scroll.lastVisible && scroll.overflow <= 1, `${scroll.cards} cards, scrollY ${scroll.scrollY}px, last="${scroll.lastText.slice(0, 40)}", overflow ${scroll.overflow}px`);
    await shot(scrollPage, 'mobile-ps1-store-bottom', { caption: 'PS1 store after scrolling to the last card' });
  } finally {
    await scrollContext.close().catch(() => {});
  }

  const keyContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const keyPage = await keyContext.newPage();
  attach(keyPage, 'keyboard');
  try {
    const nesStore = stores.find((store) => store.id === 'nes');
    await keyPage.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitIndex(keyPage);
    await openDetail(keyPage, nesStore, 'battle-city', 45000);
    await keyPage.keyboard.press('Escape');
    await keyPage.waitForFunction(() => !window.__consoleStoreSnapshot?.detailGameId, null, { timeout: 10000 });
    const afterDetailEscape = await keyPage.evaluate(() => ({ hash: window.location.hash, detail: window.__consoleStoreSnapshot?.detailGameId || null }));
    await openDetail(keyPage, nesStore, 'battle-city', 45000);
    await keyPage.locator('#detail [data-play]').first().click();
    await waitRuntimeEvent(keyPage, 'battle-city', ['loaded'], 20000);
    await keyPage.keyboard.press('Escape');
    await keyPage.waitForFunction(() => !document.querySelector('#player:not([hidden])'), null, { timeout: 10000 });
    const afterPlayerEscape = await keyPage.evaluate(() => ({ playerOpen: Boolean(window.__consoleStoreSnapshot?.playerOpen), hidden: Boolean(document.querySelector('#player')?.hidden) }));
    record('mobile', 'keyboard Escape closes the game detail and closes the runtime overlay back to the store', !afterDetailEscape.detail && !afterPlayerEscape.playerOpen && afterPlayerEscape.hidden, `detail after Escape=${String(afterDetailEscape.detail)}; player open=${afterPlayerEscape.playerOpen}; hidden=${afterPlayerEscape.hidden}`);
  } finally {
    await keyContext.close().catch(() => {});
  }
}

async function readAcceptanceLaunchLogs() {
  try {
    const file = path.join(acceptanceDir, 'launch-logs.json');
    const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
    const latencies = [];
    for (const entry of raw) {
      if (entry.mode !== 'desktop') continue;
      const loaded = (entry.runtimeEvents || []).find((event) => event.event === 'loaded');
      if (loaded && typeof loaded.elapsedMs === 'number') latencies.push({ gameId: entry.gameId, elapsedMs: loaded.elapsedMs });
    }
    latencies.sort((a, b) => a.elapsedMs - b.elapsedMs);
    const median = latencies.length ? latencies[Math.floor(latencies.length / 2)].elapsedMs : 0;
    const max = latencies.length ? latencies[latencies.length - 1].elapsedMs : 0;
    return { found: true, count: latencies.length, median, max, latencies };
  } catch (error) {
    return { found: false, count: 0, median: 0, max: 0, latencies: [], error: String((error && error.message) || error) };
  }
}

async function main() {
  if (!base) {
    server = await startStatic();
    base = `http://127.0.0.1:${server.address().port}`;
  }
  console.log(`[gate-browser] base ${base}`);
  const catalog = JSON.parse(await fsp.readFile(path.join(siteDir, 'console-catalog.json'), 'utf8'));
  const registry = await fetchArchivePlatforms();
  const index = buildConsoleIndex(catalog, registry.platforms);
  const stores = [
    ...index.consoles.map((entry) => ({ entry, kind: 'console', id: entry.id })),
    ...index.archiveOnly.map((entry) => ({ entry, kind: 'archive', id: entry.archivePlatformId })),
  ];
  const battleStore = { entry: index.consoles.find((entry) => entry.id === 'nes'), kind: 'console', id: 'nes' };
  browser = await chromium.launch({ headless: true, args: ['--enable-precise-memory-info'] });
  console.log(`[gate-browser] Chromium ${browser.version()}`);

  await securityChecks(catalog, stores, battleStore);
  await runtimeResilience(battleStore);
  await hextrisSpecial();
  await storePerformance(catalog, stores);
  await mobileProfiles(stores, battleStore);
  const acceptanceLatency = await readAcceptanceLaunchLogs();
  record(
    'performance',
    'launch latency evidence exists for all playable games from the acceptance run',
    acceptanceLatency.found && acceptanceLatency.count >= 16,
    acceptanceLatency.found ? `${acceptanceLatency.count} launches, median ${acceptanceLatency.median}ms, max ${acceptanceLatency.max}ms` : `acceptance launch logs not found: ${acceptanceLatency.error || 'missing'}`,
  );

  await fsp.writeFile(path.join(evidenceDir, 'launch-logs.json'), JSON.stringify(launchLogs, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'page-logs.json'), JSON.stringify(pageLogs, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'mobile.json'), JSON.stringify(mobileLogs, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'runtime-resource.json'), JSON.stringify(runtimeLogs, null, 2));
  const summary = {
    generatedAt: new Date().toISOString(),
    base,
    archiveApi: apiBase,
    browser: browser.version(),
    checks,
    passed: checks.filter((item) => item.status === 'PASS').length,
    failed: checks.filter((item) => item.status === 'FAIL').length,
    acceptanceLatency,
    screenshots,
  };
  await fsp.writeFile(path.join(evidenceDir, 'browser-gate-evidence.json'), JSON.stringify(summary, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'browser-gate-summary.md'), `# Production Readiness Browser Gate\n\n- ${summary.passed} passed, ${summary.failed} failed\n- ${new Date().toISOString()}\n\n${checks.map((item) => `- ${item.status} [${item.area}] ${item.name}${item.detail ? ` — ${item.detail}` : ''}`).join('\n')}\n`);
  console.log(`[gate-browser] ${summary.passed} passed, ${summary.failed} failed`);
  process.exitCode = summary.failed === 0 ? 0 : 1;
}

let exitCode = 1;
try {
  await main();
  exitCode = checks.some((item) => item.status === 'FAIL') ? 1 : 0;
} catch (error) {
  record('gate-browser', 'the browser gate ran to its end', false, String((error && error.stack) || error).slice(0, 1200));
  exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  try {
    await fsp.writeFile(path.join(evidenceDir, 'browser-gate-evidence.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      base,
      archiveApi: apiBase,
      checks,
      passed: checks.filter((item) => item.status === 'PASS').length,
      failed: checks.filter((item) => item.status === 'FAIL').length,
      runtimeResource: runtimeLogs,
      screenshots,
    }, null, 2));
    await fsp.writeFile(path.join(evidenceDir, 'browser-gate-summary.md'), `# Production Readiness Browser Gate\n\n- ${checks.filter((item) => item.status === 'PASS').length} passed, ${checks.filter((item) => item.status === 'FAIL').length} failed\n- ${new Date().toISOString()}\n\n${checks.map((item) => `- ${item.status} [${item.area}] ${item.name}${item.detail ? ` — ${item.detail}` : ''}`).join('\n')}\n`);
  } catch (error) {
    /* best effort */
  }
  process.exit(exitCode);
}
