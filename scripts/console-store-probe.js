import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import {
  configureArchive,
  DEFAULT_ARCHIVE_API,
  buildConsoleIndex,
  fetchArchivePlatforms,
  loadConsoleStore,
  archiveLinks,
} from '../site/console/archive-api.js';

// A diagnostic probe: launch every playable archive game through the real
// Console Store runtime overlay, against the published preview, and record
// what the game frame actually shows. It creates no fixtures and no games.

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '..');
const evidenceDir = path.resolve(process.argv[2] || path.join(root, 'evidence', 'console-store-probe'));
const shotsDir = path.join(evidenceDir, 'screenshots');
const configuredBase = (process.env.CONSOLE_AUDIT_BASE || '').replace(/\/+$/, '');
const apiBase = process.env.CONSOLE_ARCHIVE_API || DEFAULT_ARCHIVE_API;
const siteDir = path.join(root, 'site', 'console');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
let base = configuredBase;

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
          res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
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

await fsp.mkdir(shotsDir, { recursive: true });
configureArchive({ apiBase });

const lines = [];
function note(message) {
  lines.push(message);
  console.log(`[acceptance-probe] ${message}`);
}

function storeForPlatform(index, platformId) {
  for (const entry of index.consoles) {
    if ((entry.archivePlatformIds || []).includes(platformId)) return { entry, kind: 'console', id: entry.id };
  }
  const orphan = index.archiveOnly.find((entry) => entry.archivePlatformId === platformId);
  if (orphan) return { entry: orphan, kind: 'archive', id: orphan.archivePlatformId };
  return null;
}

function routeFor(store, gameId) {
  return `#/${store.kind}/${encodeURIComponent(store.id)}/game/${encodeURIComponent(gameId)}`;
}

async function visibleState(frame) {
  return frame.evaluate(() => {
    const visible = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 8 && rect.height > 8;
    };
    const all = [];
    const walk = (root) => {
      for (const element of root.querySelectorAll('*')) {
        all.push(element);
        if (element.shadowRoot) walk(element.shadowRoot);
      }
    };
    walk(document);
    const count = (selector) => all.filter((element) => {
      try {
        return element.matches(selector) && visible(element);
      } catch (error) {
        return false;
      }
    }).length;
    const text = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
    return {
      href: location.href,
      title: document.title,
      text: text.slice(0, 500),
      textLength: text.length,
      canvases: count('canvas'),
      svgs: count('svg'),
      apps: count('[role="application"], wasm4-app, #gamecontainer, #gamescreen, #main, #game, #board, .game, #app, #menucontainer'),
      buttons: count('button'),
      inputs: count('input, select, textarea'),
      interactive: count('button, input, select, textarea, a[href], [tabindex]'),
      blockedWords: /refused to connect|this site can.?t be reached|took too long to respond|x-frame-options|frame-ancestors|content security policy|err_blocked|err_connection/i.test(text),
    };
  });
}

async function auditGame(browser, item) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  const log = {
    gameId: item.game.id,
    title: item.game.title,
    storeId: item.store.id,
    storeName: item.store.entry.name,
    consoleId: item.store.entry.id,
    launchUrl: item.game.playablePort.launchUrl,
    portIndex: item.game.playablePort.index,
    startedAt: new Date().toISOString(),
    status: 'opening',
    frameUrl: '',
    surface: null,
    runtimeEvents: [],
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    fullscreen: 'not-tested',
    screenshot: '',
  };
  page.on('console', (message) => {
    if (message.type() === 'error') log.consoleErrors.push({ text: message.text().slice(0, 300), location: message.location() });
  });
  page.on('pageerror', (error) => log.pageErrors.push(String((error && error.message) || error).slice(0, 300)));
  page.on('requestfailed', (request) => {
    log.failedRequests.push({
      url: request.url().slice(0, 300),
      reason: (request.failure() && request.failure().errorText) || 'failed',
      resourceType: request.resourceType(),
    });
  });
  const started = Date.now();
  try {
    const url = `${base}/console/${routeFor(item.store, item.game.id)}`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction((gameId) => {
      const snapshot = window.__consoleStoreSnapshot;
      return Boolean(snapshot && snapshot.store && snapshot.store.status === 'ready' && snapshot.detailGameId === gameId);
    }, item.game.id, { timeout: 45000 });
    const detailPlay = page.locator('#detail [data-play]').first();
    await detailPlay.waitFor({ state: 'visible', timeout: 10000 });
    log.status = 'detail-ready';
    await detailPlay.click();
    await page.waitForSelector('#player:not([hidden]) .cs-player-frame', { state: 'visible', timeout: 15000 });
    const frameElement = await page.locator('.cs-player-frame').elementHandle();
    const frame = frameElement ? await frameElement.contentFrame() : null;
    log.runtimeEvents = await page.evaluate(() => (window.__consoleStore && window.__consoleStore.runtimeLog()) || []);
    if (!frame) {
      log.status = 'no-frame';
      return log;
    }
    await frame.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
    const deadline = Date.now() + 22000;
    let state = null;
    let pressedStart = false;
    while (Date.now() < deadline) {
      const events = await page.evaluate(() => (window.__consoleStore && window.__consoleStore.runtimeLog()) || []);
      const currentEvents = events.filter((event) => event.gameId === item.game.id).slice(0, 8);
      if (currentEvents.some((event) => event.event === 'error')) break;
      try {
        state = await visibleState(frame);
        if (state.canvases > 0 || state.svgs > 0 || state.apps > 0) break;
        if (!pressedStart) {
          for (const selector of ['#start', '#ctrl-help']) {
            const button = frame.locator(selector).first();
            if (await button.count() && await button.isVisible().catch(() => false)) {
              await button.click({ timeout: 3000 }).catch(() => {});
              pressedStart = true;
              await page.waitForTimeout(3500);
            }
          }
        }
      } catch (error) {
        log.frameError = String((error && error.message) || error).slice(0, 300);
      }
      await page.waitForTimeout(1000);
    }
    await page.waitForTimeout(2500);
    try {
      state = await visibleState(frame);
    } catch (error) {
      log.frameError = String((error && error.message) || error).slice(0, 300);
    }
    log.frameUrl = frame.url();
    log.surface = state;
    log.elapsedMs = Date.now() - started;
    log.runtimeEvents = await page.evaluate(() => (window.__consoleStore && window.__consoleStore.runtimeLog()) || []);
    const loaded = log.runtimeEvents.some((event) => event.gameId === item.game.id && ['loaded', 'slow', 'error'].includes(event.event));
    const fellBack = log.runtimeEvents.some((event) => event.gameId === item.game.id && event.event === 'fallback');
    const failed = log.runtimeEvents.some((event) => event.gameId === item.game.id && event.event === 'error');
    const frameOk = (fellBack && log.frameUrl === 'about:srcdoc') || (/^https?:\/\//i.test(log.frameUrl) && !/^chrome-error:/i.test(log.frameUrl));
    const surfaceOk = Boolean(state) && !state.blockedWords && (
      state.canvases > 0 || state.svgs > 0 || state.apps > 0 || state.interactive >= 2
    );
    log.loaded = loaded;
    log.fellBack = fellBack;
    log.failed = failed;
    log.frameOk = frameOk;
    log.surfaceOk = surfaceOk;
    log.status = failed ? 'runtime-error' : (frameOk && surfaceOk ? 'surface-visible' : (frameOk ? 'no-surface' : 'frame-blocked'));

    const fullscreenButton = page.locator('#player [data-player="fullscreen"]').first();
    if (await fullscreenButton.count()) {
      try {
        await fullscreenButton.click();
        await page.waitForTimeout(500);
        const active = await page.evaluate(() => Boolean(document.fullscreenElement || document.webkitFullscreenElement));
        log.fullscreen = active ? 'entered' : 'not-entered-headless';
        if (active) await page.keyboard.press('Escape');
      } catch (error) {
        log.fullscreen = `error: ${String((error && error.message) || error).slice(0, 120)}`;
      }
    }

    const screenshot = path.join(shotsDir, `runtime-${item.game.id.replace(/[^a-z0-9]+/gi, '-')}.png`);
    await page.screenshot({ path: screenshot, fullPage: false });
    log.screenshot = path.relative(evidenceDir, screenshot);
    await page.locator('#player [data-player="close"]').last().click();
    await page.waitForFunction(() => !document.querySelector('#player:not([hidden])'), null, { timeout: 10000 }).catch(() => {});
    const closedLog = await page.evaluate(() => (window.__consoleStore && window.__consoleStore.runtimeLog()) || []);
    log.closed = closedLog.some((event) => event.gameId === item.game.id && event.event === 'closed');
  } catch (error) {
    log.status = 'error';
    log.error = String((error && error.stack) || error).slice(0, 800);
    log.elapsedMs = Date.now() - started;
    try {
      const screenshot = path.join(shotsDir, `runtime-${item.game.id.replace(/[^a-z0-9]+/gi, '-')}-error.png`);
      await page.screenshot({ path: screenshot, fullPage: false });
      log.screenshot = path.relative(evidenceDir, screenshot);
    } catch (error) {
      /* no screenshot */
    }
  } finally {
    await context.close().catch(() => {});
  }
  return log;
}

async function main() {
  let server = null;
  if (!base) {
    server = await startStatic();
    base = `http://127.0.0.1:${server.address().port}`;
  }
  note(`base ${base}`);
  note(`archive API ${apiBase}`);
  // Node's fetch does not read file: URLs; the browser module fetches this
  // beside itself. In Node the same catalog is read from the same file.
  const catalog = JSON.parse(await fsp.readFile(path.join(root, 'site', 'console', 'console-catalog.json'), 'utf8'));
  const registry = await fetchArchivePlatforms();
  const index = buildConsoleIndex(catalog, registry.platforms);
  note(`catalog ${catalog.consoles.length} consoles, archive ${registry.platforms.length} platforms, archive-only ${index.archiveOnly.length}`);
  const stores = [
    ...index.consoles.map((entry) => ({ entry, kind: 'console', id: entry.id })),
    ...index.archiveOnly.map((entry) => ({ entry, kind: 'archive', id: entry.archivePlatformId })),
  ];
  const loads = new Map();
  for (const store of stores) loads.set(store.id, await loadConsoleStore(store.entry));
  const playable = new Map();
  for (const store of stores) {
    const result = loads.get(store.id);
    for (const game of result.games) {
      if (!game.canPlay || !game.playablePort) continue;
      if (!playable.has(game.id)) playable.set(game.id, { game, store });
    }
  }
  note(`${playable.size} playable games in ${stores.length} stores`);
  const browser = await chromium.launch({ headless: true });
  note(`Chromium ${browser.version()}`);
  const logs = [];
  try {
    for (const item of playable.values()) {
      const result = await auditGame(browser, item);
      logs.push(result);
      note(`${result.status.toUpperCase()} ${result.gameId} frame=${result.frameUrl || 'none'} canvases=${result.surface ? result.surface.canvases : 0} svgs=${result.surface ? result.surface.svgs : 0} apps=${result.surface ? result.surface.apps : 0} interactive=${result.surface ? result.surface.interactive : 0} blocked=${result.surface ? result.surface.blockedWords : 'n/a'} loaded=${Boolean(result.loaded)} fallback=${Boolean(result.fellBack)} consoleErrors=${result.consoleErrors.length}${result.surface ? ` title=${JSON.stringify(result.surface.title)} text=${JSON.stringify((result.surface.text || '').slice(0, 120))}` : ''}`);
    }
  } finally {
    await browser.close().catch(() => {});
    if (server) await new Promise((resolve) => server.close(resolve));
  }
  const summary = {
    generatedAt: new Date().toISOString(),
    base,
    archiveApi: apiBase,
    archiveLinks: archiveLinks(),
    stores: stores.length,
    playableGames: playable.size,
    statuses: logs.reduce((counts, item) => {
      counts[item.status] = (counts[item.status] || 0) + 1;
      return counts;
    }, {}),
    logs,
  };
  await fsp.writeFile(path.join(evidenceDir, 'probe-evidence.json'), JSON.stringify(summary, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'summary.md'), `# Console store playable probe\n\n${lines.map((line) => `- ${line}`).join('\n')}\n`);
  console.log(`[acceptance-probe] ${JSON.stringify(summary.statuses)}`);
  process.exitCode = Object.keys(summary.statuses).every((status) => status === 'surface-visible') ? 0 : 1;
}

await main();
