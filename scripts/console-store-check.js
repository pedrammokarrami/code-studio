import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { checkLaunchUrl } from '../server/console-launch-check.js';

/**
 * Browser verification of the AIGAMERIA Universal Console Stores.
 *
 * It serves site/console on a local port, opens it in a real Chromium and
 * checks every acceptance item against the live AIGAMERIA HTML5 Game Archive:
 * console selection, platform filtering, multi-platform records, real HTML
 * game launches, unavailable states, search/filter/sort, mobile layout,
 * navigation and refresh, and an archive/API failure with Retry.
 *
 * Every check records what the browser really did. Nothing is reported as
 * passing without its own evidence; the exit code is 0 only when all passed.
 *
 * Usage: node scripts/console-store-check.js [evidenceDir]
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const siteDir = path.join(projectRoot, 'site', 'console');
const [evidenceArg] = process.argv.slice(2);
const evidenceDir = path.resolve(evidenceArg || path.join(projectRoot, 'evidence', 'console-stores'));
const shotsDir = path.join(evidenceDir, 'screenshots');
const ARCHIVE_API = 'https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

await fsp.mkdir(shotsDir, { recursive: true });

const results = [];
const launchLogs = [];
const layoutLogs = [];
const screenshots = [];
const pageLogs = [];
let browser = null;
let server = null;

function record(name, passed, detail) {
  results.push({ name, status: passed ? 'PASS' : 'FAIL', detail: detail || '' });
  console.log(`[console-store] ${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

function noteScreenshot(label, file) {
  screenshots.push({ label, file: path.relative(evidenceDir, file) });
}

async function shot(page, name, options = {}) {
  const file = path.join(shotsDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: Boolean(options.fullPage) });
  noteScreenshot(name, file);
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

async function getJson(url, tries = 3) {
  let last = null;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
    }
  }
  throw last;
}

const rawCache = new Map();
async function rawPlatform(platformId) {
  if (!rawCache.has(platformId)) {
    rawCache.set(platformId, await getJson(`${ARCHIVE_API}/platforms/${platformId}.json`));
  }
  return rawCache.get(platformId);
}

function rawIds(payload) {
  return (payload.games || []).map((game) => String(game.id)).sort();
}

function rawGame(payload, gameId) {
  return (payload.games || []).find((game) => String(game.id) === String(gameId)) || null;
}

function rawPlayableGames(payload) {
  const list = [];
  for (const game of payload.games || []) {
    const ports = Array.isArray(game.web_ports) ? game.web_ports : [];
    const portIndex = ports.findIndex((port) => {
      const status = String((port && port.verification_status) || '').toUpperCase();
      return (status === 'PLAYABLE' || status === 'PARTIALLY_PLAYABLE') && /^https?:\/\//i.test(String(port.launch_url || ''));
    });
    if (portIndex >= 0) {
      const port = ports[portIndex];
      list.push({
        gameId: String(game.id),
        title: String(game.title || game.id),
        portIndex,
        portName: String(port.name || 'Web port'),
        launchUrl: String(port.launch_url),
        sourceUrl: String(port.source_url || ''),
        status: String(port.verification_status || '').toUpperCase(),
      });
    }
  }
  return list;
}

function unionIds(payloads) {
  const ids = new Set();
  for (const payload of payloads) {
    for (const id of rawIds(payload)) ids.add(id);
  }
  return [...ids].sort();
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

async function openPage(label, options = {}) {
  const context = await browser.newContext({
    viewport: options.viewport || { width: 1366, height: 900 },
    deviceScaleFactor: options.deviceScaleFactor || 1,
    isMobile: Boolean(options.isMobile),
    hasTouch: Boolean(options.hasTouch),
    locale: 'en-US',
  });
  const page = await context.newPage();
  const log = { label, consoleErrors: [], pageErrors: [], failedRequests: [] };
  pageLogs.push(log);
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (error) => log.pageErrors.push(error.message));
  page.on('requestfailed', (request) => {
    log.failedRequests.push({ url: request.url(), reason: (request.failure() && request.failure().errorText) || 'failed' });
  });
  page.on('response', (response) => {
    if (response.status() >= 400) log.failedRequests.push({ url: response.url(), status: response.status() });
  });
  return { context, page, log };
}

async function waitSnapshot(page, predicate, arg, timeout = 45000) {
  await page.waitForFunction(predicate, arg, { timeout });
  return page.evaluate(() => window.__consoleStore.snapshot());
}

async function waitIndex(page) {
  return waitSnapshot(
    page,
    () => Boolean(window.__consoleStoreSnapshot && (window.__consoleStoreSnapshot.indexReady || window.__consoleStoreSnapshot.indexError)),
    null,
    30000,
  );
}

async function navigate(page, hash) {
  await page.evaluate((value) => {
    if (window.location.hash === value) {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } else {
      window.location.hash = value;
    }
  }, hash);
}

async function waitStore(page, id, timeout = 60000) {
  return waitSnapshot(
    page,
    (wanted) => {
      const snapshot = window.__consoleStoreSnapshot;
      if (!snapshot || !snapshot.store) return false;
      const store = snapshot.store;
      const matches = store.id === wanted || store.archivePlatformId === wanted;
      return matches && ['ready', 'empty', 'error'].includes(store.status);
    },
    id,
    timeout,
  );
}

async function openStore(page, hash, id) {
  await navigate(page, hash);
  return waitStore(page, id);
}

async function openDetail(page, hash, gameId) {
  await navigate(page, hash);
  await page.waitForFunction(
    (wanted) => {
      const snapshot = window.__consoleStoreSnapshot;
      return Boolean(snapshot && snapshot.route && snapshot.route.gameId === wanted && snapshot.detailGameId === wanted);
    },
    gameId,
    { timeout: 45000 },
  );
  return page.evaluate(() => window.__consoleStore.snapshot());
}

async function waitStoreReady(page, id, timeout = 45000) {
  return waitSnapshot(
    page,
    (wanted) => {
      const snapshot = window.__consoleStoreSnapshot;
      if (!snapshot || !snapshot.store) return false;
      const store = snapshot.store;
      const matches = store.id === wanted || store.archivePlatformId === wanted;
      return matches && ['ready', 'empty'].includes(store.status);
    },
    id,
    timeout,
  );
}

function storeHasName(snapshot, catalogEntry) {
  if (!snapshot.store) return false;
  const wanted = catalogEntry ? catalogEntry.name : '';
  return snapshot.store.name === wanted;
}

async function measurePage(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { width: Math.round(box.width), height: Math.round(box.height) };
    };
    return {
      innerWidth: window.innerWidth,
      scrollWidth: Math.max(root.scrollWidth, body.scrollWidth),
      overflow: Math.max(root.scrollWidth, body.scrollWidth) - window.innerWidth,
      search: rect('[data-search]'),
      firstPlay: rect('[data-play]'),
      firstConsoleCard: rect('.cs-console-card'),
    };
  });
}

function independentStatus(game) {
  const ports = Array.isArray(game.web_ports) ? game.web_ports : [];
  const statuses = ports.map((port) => String((port && (port.verification_status || port.playability_class)) || '').toUpperCase());
  if (statuses.includes('PLAYABLE')) return 'PLAYABLE';
  if (statuses.includes('PARTIALLY_PLAYABLE')) return 'PARTIALLY_PLAYABLE';
  const execution = String(game.execution_status || '').toUpperCase();
  if (execution === 'NEEDS_USER_ASSETS' || statuses.includes('NEEDS_USER_ASSETS') || statuses.includes('NEEDS_ASSETS')) return 'NEEDS_USER_FILES';
  if (execution === 'EXTERNAL_ONLY' || statuses.includes('EXTERNAL_ONLY')) return 'EXTERNAL_ONLY';
  if (execution === 'BROKEN' || statuses.includes('BROKEN')) return 'BROKEN';
  if (execution === 'UNAVAILABLE' || statuses.includes('UNAVAILABLE')) return 'UNAVAILABLE';
  if (execution === 'RESEARCH_ONLY' || statuses.includes('RESEARCH_ONLY')) return 'RESEARCH_ONLY';
  if (execution === 'NEEDS_COMPATIBILITY_TEST' || statuses.includes('NEEDS_COMPATIBILITY_TEST')) return 'NEEDS_COMPATIBILITY_TEST';
  return 'UNVERIFIED';
}

async function main() {
  const catalog = JSON.parse(await fsp.readFile(path.join(siteDir, 'console-catalog.json'), 'utf8'));
  const consoleById = new Map(catalog.consoles.map((entry) => [entry.id, entry]));
  const registry = await getJson(`${ARCHIVE_API}/platforms.json`);
  const archivePlatforms = registry.platforms || [];
  const archiveById = new Map(archivePlatforms.map((platform) => [platform.id, platform]));
  console.log(`[console-store] archive API ${ARCHIVE_API}`);
  console.log(`[console-store] console catalog ${catalog.consoles.length} consoles, archive ${archivePlatforms.length} platforms`);

  server = await startStatic();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const pageUrl = `${base}console/`;
  browser = await chromium.launch({ headless: true });
  console.log(`[console-store] local page ${pageUrl}`);
  console.log(`[console-store] Chromium ${browser.version()}`);

  // ------------------------------------------------------- 1. wall & selection
  const main = await openPage('main');
  let indexSnapshot = null;
  try {
    await main.page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitSnapshot(main.page, () => Boolean(window.__consoleStore && window.__consoleStoreSnapshot), null, 30000);
    indexSnapshot = await waitIndex(main.page);
    const catalogIds = catalog.consoles.map((entry) => entry.id);
    const cards = await main.page.locator('.cs-console-card[data-console-id]').count();
    const archiveCards = await main.page.locator('.cs-console-card[data-archive-id]').count();
    const namesOk = await main.page.evaluate((items) => items.every((item) => {
      const card = document.querySelector(`.cs-console-card[data-console-id="${CSS.escape(item.id)}"]`);
      return Boolean(card && card.textContent.includes(item.name));
    }), catalog.consoles);
    const mapped = new Set();
    for (const ids of Object.values(indexSnapshot.index.mappings || {})) {
      for (const id of ids) mapped.add(id);
    }
    const orphanIds = indexSnapshot.index.archiveOnlyIds || [];
    const allCovered = archivePlatforms.every((platform) => mapped.has(platform.id) || orphanIds.includes(platform.id));
    const noDupOrphans = orphanIds.every((id) => !mapped.has(id));
    record(
      'console selection: every registered console has a card and an archive platform is never dropped',
      indexSnapshot.index.consoles === catalog.consoles.length
        && arraysEqual([...indexSnapshot.index.consoleIds].sort(), [...catalogIds].sort())
        && cards === catalog.consoles.length
        && archiveCards === orphanIds.length
        && namesOk
        && allCovered
        && noDupOrphans,
      `${cards} console cards, ${archiveCards} archive-only cards, ${mapped.size} matched platforms, ${orphanIds.length} archive-only platforms`,
    );
    await shot(main.page, 'desktop-wall', { fullPage: false });

    // ------------------------------------------------- 2. every console opens
    const storesEvidence = [];
    const storeFailures = [];
    const opened = [];
    const pending = [...catalog.consoles.map((entry) => ({ kind: 'console', hashId: entry.id, entry, rawIds: [] }))];
    for (const platform of archivePlatforms) {
      if (!orphanIds.includes(platform.id)) continue;
      const entry = {
        id: `archive:${platform.id}`,
        archivePlatformId: platform.id,
        name: platform.name || platform.id,
        archiveOnly: true,
      };
      pending.push({ kind: 'archive', hashId: platform.id, entry, rawIds: [platform.id] });
    }
    for (const item of pending) {
      try {
        const hash = item.kind === 'archive' ? `#/archive/${encodeURIComponent(item.hashId)}` : `#/console/${encodeURIComponent(item.hashId)}`;
        const snapshot = await openStore(main.page, hash, item.kind === 'archive' ? item.entry.id : item.hashId);
        if (snapshot.store.status === 'error') {
          storeFailures.push(`${item.entry.name}: ${snapshot.store.error}`);
          storesEvidence.push({ id: item.entry.id, name: item.entry.name, status: 'error', error: snapshot.store.error });
          continue;
        }
        const heading = await main.page.locator('#store h1').first().textContent().catch(() => '');
        const headingOk = String(heading || '').includes(item.entry.name);
        const shownPlatforms = snapshot.store.archivePlatformIds || [];
        let expectedRaw = [];
        if (item.kind === 'archive') {
          expectedRaw = rawIds(await rawPlatform(item.entry.archivePlatformId));
        } else {
          const payloads = [];
          for (const platformId of shownPlatforms) payloads.push(await rawPlatform(platformId));
          expectedRaw = unionIds(payloads);
        }
        const actual = [...snapshot.store.gameIds].sort();
        const idsMatch = arraysEqual(actual, expectedRaw);
        const expectedStatus = expectedRaw.length ? 'ready' : 'empty';
        const statusOk = snapshot.store.status === expectedStatus;
        const domCards = await main.page.locator('.cs-grid .cs-card').count();
        const domState = await main.page.locator('.cs-state--empty').count();
        const domOk = expectedStatus === 'ready' ? domCards === expectedRaw.length : domState > 0 && domCards === 0;
        if (!headingOk || !idsMatch || !statusOk || !domOk) {
          storeFailures.push(`${item.entry.name}: heading ${headingOk}, ids ${idsMatch} (${actual.length}/${expectedRaw.length}), status ${snapshot.store.status}/${expectedStatus}, dom ${domOk}`);
        }
        opened.push({ id: item.entry.id, name: item.entry.name, status: snapshot.store.status, games: actual.length, playable: snapshot.store.playableGames, platforms: shownPlatforms });
        storesEvidence.push({
          id: item.entry.id,
          name: item.entry.name,
          kind: item.kind,
          status: snapshot.store.status,
          archivePlatformIds: shownPlatforms,
          games: actual.length,
          playableGames: snapshot.store.playableGames,
          runtimeEntries: snapshot.store.runtimeEntries,
          domCards,
        });
        if (item.entry.id === 'ps2' || item.entry.id === 'nes' || item.entry.id === 'pcdesktop') {
          await shot(main.page, `desktop-store-${String(item.entry.id).replace(/[^a-z0-9]+/gi, '-')}`);
        }
      } catch (error) {
        storeFailures.push(`${item.entry.name}: ${String((error && error.message) || error)}`);
      }
    }
    record(
      `console selection: every registered console and archive-only platform opens its own store (${pending.length} stores)`,
      storeFailures.length === 0,
      storeFailures.length ? storeFailures.slice(0, 6).join(' | ') : `${pending.length} stores opened, every game list equals the archive platform file`,
    );
    await fsp.writeFile(path.join(evidenceDir, 'stores.json'), JSON.stringify(storesEvidence, null, 2));

    // --------------------------------------------- 3. platform filtering only
    try {
      const ps2Raw = await rawPlatform('playstation-2');
      const nesRaw = await rawPlatform('nes');
      const atariRaw = await rawPlatform('atari-2600');
      const winRaw = await rawPlatform('windows-classic');
      const dosRaw = await rawPlatform('ms-dos');
      const browserRaw = await rawPlatform('browser-html5');
      const pcUnion = unionIds([winRaw, dosRaw, browserRaw]);
      const ps2Ids = rawIds(ps2Raw);
      const nesIds = rawIds(nesRaw);
      const atariIds = rawIds(atariRaw);
      const nesPlayable = rawPlayableGames(nesRaw);
      const atariPlayable = rawPlayableGames(atariRaw);
      const browserPlayable = rawPlayableGames(browserRaw);
      const nesChoice = nesPlayable.find((item) => item.gameId === 'battle-city') || nesPlayable[0] || null;
      const atariChoice = atariPlayable.find((item) => item.gameId === 'river-raid') || atariPlayable[0] || null;

      const ps2 = await openStore(main.page, '#/console/ps2', 'ps2');
      const ps2Only = arraysEqual([...ps2.store.gameIds].sort(), ps2Ids)
        && arraysEqual(ps2.store.archivePlatformIds, ['playstation-2'])
        && !ps2.store.gameIds.includes(atariChoice && atariChoice.gameId)
        && !ps2.store.gameIds.includes(nesChoice && nesChoice.gameId);
      const nes = await openStore(main.page, '#/console/nes', 'nes');
      const nesOnly = arraysEqual([...nes.store.gameIds].sort(), nesIds)
        && arraysEqual(nes.store.archivePlatformIds, ['nes'])
        && !nes.store.gameIds.some((id) => atariIds.includes(id) && !nesIds.includes(id));
      const atari = await openStore(main.page, '#/console/atari2600', 'atari2600');
      const atariOnly = arraysEqual([...atari.store.gameIds].sort(), atariIds)
        && arraysEqual(atari.store.archivePlatformIds, ['atari-2600'])
        && !atari.store.gameIds.some((id) => nesIds.includes(id) && !atariIds.includes(id));
      let cardLabels = true;
      if (atariChoice) {
        const card = main.page.locator(`.cs-card[data-game-id="${atariChoice.gameId}"]`);
        const chips = await card.locator('.cs-chip--platform').allTextContents();
        cardLabels = chips.some((label) => /Atari 2600/i.test(label));
      }
      const pc = await openStore(main.page, '#/console/pcdesktop', 'pcdesktop');
      const pcOnly = arraysEqual([...pc.store.gameIds].sort(), pcUnion)
        && arraysEqual([...pc.store.archivePlatformIds].sort(), ['browser-html5', 'ms-dos', 'windows-classic'])
        && !pc.store.gameIds.includes(nesChoice && nesChoice.gameId)
        && !pc.store.gameIds.includes(atariChoice && atariChoice.gameId);

      await shot(main.page, 'desktop-nes-store');
      record(
        'platform filtering: PS2, NES, Atari 2600 and the PC stores show only their own archive games',
        ps2Only && nesOnly && atariOnly && pcOnly && cardLabels,
        `PS2 ${ps2.store.gameIds.length}/${ps2Ids.length}, NES ${nes.store.gameIds.length}/${nesIds.length}, Atari ${atari.store.gameIds.length}/${atariIds.length}, PC ${pc.store.gameIds.length}/${pcUnion.length}`,
      );

      // ------------------------------------- 4. multi-platform game handling
      const shared = ps2Ids.find((id) => rawIds(winRaw).includes(id) && rawGame(ps2Raw, id) && (rawGame(ps2Raw, id).platform_releases || []).length > 1);
      let multiOk = false;
      let multiDetail = 'no shared multi-platform game in the current archive snapshot';
      if (shared) {
        const pcAgain = await openStore(main.page, '#/console/pcdesktop', 'pcdesktop');
        const inPs2 = ps2.store.gameIds.includes(shared);
        const inPc = pcAgain.store.gameIds.includes(shared);
        const raw = rawGame(ps2Raw, shared);
        const releases = (raw.platform_releases || []).map((release) => release.platform);
        await openDetail(main.page, `#/console/ps2/game/${encodeURIComponent(shared)}`, shared);
        const domReleases = await main.page.locator('.cs-detail .cs-release').count();
        const detailText = await main.page.locator('.cs-detail').innerText();
        const showsPlatforms = releases.every((platformId) => {
          const platform = archiveById.get(platformId);
          return platform && detailText.includes(platform.name);
        });
        multiOk = inPs2 && inPc && domReleases >= releases.length && showsPlatforms;
        multiDetail = `${shared} in PS2=${inPs2}, in PC=${inPc}, releases ${domReleases}/${releases.length}`;
        await shot(main.page, 'desktop-detail-multi-platform');
        await main.page.locator('.cs-close').first().click();
      }
      record('multiple-platform handling: a shared game appears in every relevant store and lists all its original platforms', multiOk, multiDetail);

      // -------------------------------------------- 5. real HTML game launch
      let launched = false;
      let launchDetail = 'no playable NES game in the archive snapshot';
      if (nesChoice) {
        const hash = `#/console/nes/game/${encodeURIComponent(nesChoice.gameId)}`;
        await openDetail(main.page, hash, nesChoice.gameId);
        const detailPlay = main.page.locator(`.cs-detail [data-play="${nesChoice.gameId}"]`).first();
        const playVisible = await detailPlay.count();
        if (playVisible) {
          await detailPlay.click();
        } else {
          await openStore(main.page, '#/console/nes', 'nes');
          await main.page.locator(`.cs-card[data-game-id="${nesChoice.gameId}"] [data-play]`).first().click();
        }
        await main.page.waitForSelector('#player:not([hidden]) .cs-player-frame', { timeout: 15000 });
        const frameSrc = await main.page.locator('.cs-player-frame').getAttribute('src');
        const playerSnapshot = await main.page.evaluate(() => window.__consoleStore.snapshot());
        const openedLog = playerSnapshot.runtimeLog.find((item) => item.event === 'opened' && item.gameId === nesChoice.gameId);
        await main.page.waitForFunction(
          (wanted) => {
            const log = (window.__consoleStore && window.__consoleStore.runtimeLog()) || [];
            return log.some((item) => item.gameId === wanted && (item.event === 'loaded' || item.event === 'slow' || item.event === 'error'));
          },
          nesChoice.gameId,
          { timeout: 25000 },
        ).catch(() => {});
        await shot(main.page, 'desktop-player-nes');
        await main.page.locator('.cs-player [data-player="close"]').last().click();
        await main.page.waitForFunction(() => !document.querySelector('.cs-player'), null, { timeout: 10000 });
        const afterCloseLog = await main.page.evaluate(() => window.__consoleStore.runtimeLog());
        const afterCloseEvents = afterCloseLog.filter((item) => item.gameId === nesChoice.gameId).slice(0, 8);
        const sawLoadedOrSlow = afterCloseEvents.some((item) => ['loaded', 'slow', 'error'].includes(item.event));
        launched = frameSrc === nesChoice.launchUrl
          && playerSnapshot.player && playerSnapshot.player.gameId === nesChoice.gameId
          && playerSnapshot.player.portIndex === nesChoice.portIndex
          && Boolean(openedLog)
          && sawLoadedOrSlow
          && afterCloseEvents.some((item) => item.event === 'closed');
        launchDetail = `${nesChoice.title}: iframe=${frameSrc === nesChoice.launchUrl}, port ${nesChoice.portIndex}, events ${afterCloseEvents.map((item) => item.event).join('/')}`;
      }
      record('HTML game launch: Play opens the real archive game in the runtime with its id, port and launch URL', launched, launchDetail);

      // ------------------------------- 5b. real game pages in Chromium (logs)
      const directChoices = [];
      if (nesChoice) directChoices.push({ consoleId: 'nes', ...nesChoice });
      if (atariChoice) directChoices.push({ consoleId: 'atari2600', ...atariChoice });
      const browserChoice = browserPlayable.find((item) => item.gameId === 'hextris') || browserPlayable[0];
      if (browserChoice) directChoices.push({ consoleId: 'pcdesktop', ...browserChoice });
      const seenGames = new Set();
      for (const choice of directChoices) {
        if (seenGames.has(choice.gameId)) continue;
        seenGames.add(choice.gameId);
        const started = Date.now();
        const gameContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
        const gamePage = await gameContext.newPage();
        const logEntry = {
          gameId: choice.gameId,
          title: choice.title,
          consoleId: choice.consoleId,
          portIndex: choice.portIndex,
          url: choice.launchUrl,
          status: 'opening',
          surfaceVisible: false,
          surface: '',
          titleSeen: '',
          consoleErrors: [],
          pageErrors: [],
          elapsedMs: 0,
        };
        gamePage.on('console', (msg) => { if (msg.type() === 'error') logEntry.consoleErrors.push(msg.text().slice(0, 300)); });
        gamePage.on('pageerror', (error) => logEntry.pageErrors.push(String(error.message || error).slice(0, 300)));
        try {
          await gamePage.goto(choice.launchUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
          logEntry.status = 'page-loaded';
          logEntry.titleSeen = await gamePage.title().catch(() => '');
          const selectors = ['canvas', '#gamecontainer', '#gamescreen', '[role="application"]', '.game', 'svg'];
          let found = '';
          for (const selector of selectors) {
            try {
              await gamePage.waitForSelector(selector, { state: 'visible', timeout: 12000 });
              found = selector;
              break;
            } catch (error) {
              /* try the next surface */
            }
          }
          logEntry.surface = found;
          logEntry.surfaceVisible = Boolean(found);
          if (found) {
            await gamePage.waitForTimeout(1800);
            logEntry.status = 'surface-visible';
            await shot(gamePage, `game-${choice.gameId.replace(/[^a-z0-9]+/gi, '-')}`);
          } else {
            logEntry.status = 'no-surface';
            await shot(gamePage, `game-${choice.gameId.replace(/[^a-z0-9]+/gi, '-')}-no-surface`);
          }
        } catch (error) {
          logEntry.status = 'failed';
          logEntry.error = String((error && error.message) || error).slice(0, 400);
          try {
            await shot(gamePage, `game-${choice.gameId.replace(/[^a-z0-9]+/gi, '-')}-failed`);
          } catch (inner) {
            /* no screenshot for a page that never opened */
          }
        } finally {
          logEntry.elapsedMs = Date.now() - started;
          logEntry.consoleErrorCount = logEntry.consoleErrors.length;
          logEntry.pageErrorCount = logEntry.pageErrors.length;
          delete logEntry.consoleErrors;
          delete logEntry.pageErrors;
          launchLogs.push(logEntry);
          console.log(`[console-store] launch ${choice.gameId} ${logEntry.status} ${logEntry.surface || ''} ${logEntry.elapsedMs}ms`);
          await gameContext.close();
        }
      }
      const visibleLaunches = launchLogs.filter((item) => item.surfaceVisible).length;
      record(
        'HTML game launch: real archive game pages load in Chromium and show a game surface',
        visibleLaunches >= 2 && launchLogs.length >= 2,
        `${visibleLaunches}/${launchLogs.length} launches showed a game surface: ${launchLogs.map((item) => `${item.gameId}=${item.status}${item.surface ? `(${item.surface})` : ''}`).join(', ')}`,
      );
      await fsp.writeFile(path.join(evidenceDir, 'launch-logs.json'), JSON.stringify(launchLogs, null, 2));

      // -------------------------------------- 6. unavailable / incompatible
      const nesNonPlayable = (nesRaw.games || []).find((game) => independentStatus(game) === 'NEEDS_USER_FILES' || independentStatus(game) === 'NEEDS_COMPATIBILITY_TEST' || independentStatus(game) === 'RESEARCH_ONLY');
      let unavailableOk = false;
      let unavailableDetail = 'no non-playable NES game in the archive snapshot';
      if (nesNonPlayable) {
        await openDetail(main.page, `#/console/nes/game/${encodeURIComponent(nesNonPlayable.id)}`, nesNonPlayable.id);
        const detailPlayButtons = await main.page.locator('.cs-detail [data-play]').count();
        const detailText = await main.page.locator('.cs-detail').innerText();
        const noPlay = detailPlayButtons === 0;
        const saysWhy = /Requires user files|Compatibility not tested|Research only|Not verified|Source page only/i.test(detailText);
        unavailableOk = noPlay && saysWhy;
        unavailableDetail = `${nesNonPlayable.title}: ${independentStatus(nesNonPlayable)}, play buttons=${detailPlayButtons}`;
        await shot(main.page, 'desktop-detail-unavailable');
        await main.page.locator('.cs-close').first().click();
      }
      const ps3 = await openStore(main.page, '#/console/ps3', 'ps3');
      const ps3Empty = ps3.store.status === 'empty' && /Unsupported|Research/i.test(ps3.store.note || '');
      const ps5 = await openStore(main.page, '#/console/ps5', 'ps5');
      const ps5Empty = ps5.store.status === 'empty' && /no platform entry|not in the archive/i.test(ps5.store.note || '');
      const ps1Raw = await rawPlatform('playstation');
      const brokenRaw = (ps1Raw.games || []).find((game) => independentStatus(game) === 'BROKEN');
      let brokenOk = true;
      let brokenDetail = 'no broken game in the current archive snapshot';
      if (brokenRaw) {
        await openDetail(main.page, `#/console/ps1/game/${encodeURIComponent(brokenRaw.id)}`, brokenRaw.id);
        const playButtons = await main.page.locator('.cs-detail [data-play]').count();
        const text = await main.page.locator('.cs-detail').innerText();
        brokenOk = playButtons === 0 && /Browser build broken/i.test(text);
        brokenDetail = `${brokenRaw.title}: play buttons=${playButtons}, says broken=${/Browser build broken/i.test(text)}`;
        await main.page.locator('.cs-close').first().click();
      }
      record(
        'runtime unavailable state: non-playable games have no Play and say why; PS3 and PS5 empty stores are honest',
        unavailableOk && ps3Empty && ps5Empty && brokenOk,
        `${unavailableDetail}; PS3 empty=${ps3Empty}; PS5 empty=${ps5Empty}; ${brokenDetail}`,
      );

      // -------------------------------------------- 7. search, filter, sort
      await openStore(main.page, '#/console/pcdesktop', 'pcdesktop');
      const pcSnapshot = await main.page.evaluate(() => window.__consoleStore.snapshot());
      const pcGames = pcUnion.map((id) => rawGame(winRaw, id) || rawGame(dosRaw, id) || rawGame(browserRaw, id)).filter(Boolean);
      const queryGame = pcGames.find((game) => /^[A-Za-z]{4,}$/.test(String(game.title || '').split(/\s+/)[0])) || pcGames.find((game) => String(game.title || '').length >= 5);
      const queryWord = queryGame ? String(queryGame.title).split(/\s+/)[0] : '';
      const search = main.page.locator('[data-search]');
      await search.fill(queryWord);
      await waitSnapshot(main.page, (wanted) => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.query === wanted, queryWord, 10000);
      const searched = await main.page.evaluate(() => window.__consoleStore.snapshot());
      const searchOk = Boolean(queryWord)
        && searched.filters.query === queryWord
        && searched.store.shownGameIds.includes(String(queryGame.id))
        && searched.store.shownGameIds.length > 0
        && searched.store.shownGameIds.length <= pcSnapshot.store.gameIds.length;

      await search.fill('');
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.query === '', null, 10000);
      const category = (pcSnapshot.store.categories || []).find((name) => name !== 'Other') || '';
      let genreOk = false;
      let genreDetail = '';
      if (category) {
        const chip = main.page.locator(`[data-genre="${category.replace(/"/g, '\\"')}"]`).first();
        await chip.click();
        const filtered = await waitSnapshot(main.page, (wanted) => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.genre === wanted, category, 10000);
        const metas = await main.page.locator('.cs-card .cs-card-meta').allTextContents();
        genreOk = filtered.store.shownGameIds.length > 0 && metas.every((meta) => meta.toLowerCase().includes(category.toLowerCase()));
        genreDetail = `${category}: ${filtered.store.shownGameIds.length} games`;
        await main.page.locator('[data-genre="All"]').first().click();
      }

      const sortSelect = main.page.locator('[data-sort]');
      await sortSelect.selectOption('title-asc');
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.sort === 'title-asc', null, 10000);
      const ascTitles = await main.page.locator('.cs-card .cs-card-title').allTextContents();
      const ascOk = ascTitles.length > 1 && ascTitles.every((title, index) => index === 0 || ascTitles[index - 1].localeCompare(title) <= 0);
      await sortSelect.selectOption('year-desc');
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.sort === 'year-desc', null, 10000);
      const years = (await main.page.locator('.cs-card .cs-card-meta').allTextContents())
        .map((meta) => Number(String(meta).match(/\b(19|20)\d{2}\b/)?.[0] || 0));
      const numericYears = years.filter((year) => year > 0);
      const descOk = numericYears.length < 2 || numericYears.every((year, index) => index === 0 || numericYears[index - 1] >= year);
      await sortSelect.selectOption('featured');
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.sort === 'featured', null, 10000);

      await main.page.locator('[data-availability="playable"]').first().click();
      const playableFiltered = await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.filters.availability === 'playable', null, 10000);
      const playableFlags = await main.page.locator('.cs-grid .cs-card').evaluateAll((cards) => cards.map((card) => card.dataset.playable));
      const availabilityOk = playableFiltered.store.shownGameIds.length === pcSnapshot.store.playableGames
        && playableFlags.length === pcSnapshot.store.playableGames
        && playableFlags.every((flag) => flag === 'yes');
      await main.page.locator('[data-availability="all"]').first().click();

      const noMatchWord = 'zzzzzz-no-such-game';
      await search.fill(noMatchWord);
      await main.page.waitForSelector('.cs-noresult', { timeout: 10000 });
      const noResultOk = (await main.page.locator('.cs-noresult').count()) === 1
        && (await main.page.locator('.cs-grid .cs-card').count()) === 0;
      await shot(main.page, 'desktop-no-results');
      await main.page.locator('[data-clear-filters]').first().click();
      await main.page.waitForSelector('.cs-grid .cs-card', { timeout: 10000 });
      const clearedOk = (await main.page.locator('.cs-grid .cs-card').count()) === pcSnapshot.store.gameIds.length;
      record(
        'search, genre filter, availability, sort and the empty-result state work in the store',
        searchOk && genreOk && ascOk && descOk && availabilityOk && noResultOk && clearedOk,
        `search "${queryWord}"=${searchOk}, genre ${genreDetail || 'none'}, A-Z=${ascOk}, newest=${descOk}, playable=${availabilityOk}, no-result=${noResultOk}, clear=${clearedOk}`,
      );

      // ------------------------------------- 8. navigation, back and refresh
      await navigate(main.page, '#/');
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.route.view === 'wall', null, 15000);
      await main.page.locator('.cs-console-card[data-console-id="nes"]').click();
      const clickedStore = await waitStore(main.page, 'nes', 30000);
      const hashAfterClick = await main.page.evaluate(() => window.location.hash);
      await main.page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      const refreshed = await waitStore(main.page, 'nes', 60000);
      const detailLink = main.page.locator('.cs-grid .cs-card[data-game-id="battle-city"] [data-detail]').first();
      let detailOk = true;
      if (await detailLink.count()) {
        await detailLink.click();
        await main.page.waitForFunction(() => Boolean(window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.detailGameId === 'battle-city'), null, { timeout: 15000 });
        const detailHash = await main.page.evaluate(() => window.location.hash);
        await main.page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitStore(main.page, 'nes', 60000);
        await main.page.waitForFunction(() => Boolean(window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.detailGameId === 'battle-city'), null, { timeout: 15000 });
        await main.page.locator('.cs-close').first().click();
        await main.page.waitForFunction(() => !window.__consoleStoreSnapshot.detailGameId, null, { timeout: 10000 });
        detailOk = detailHash.includes('/game/battle-city') && !(await main.page.evaluate(() => window.location.hash)).includes('/game/');
      }
      // Browser back and forward over a fresh wall -> store entry.
      await navigate(main.page, '#/');
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.route.view === 'wall', null, 15000);
      await main.page.locator('.cs-console-card[data-console-id="nes"]').click();
      await waitStore(main.page, 'nes', 30000);
      await main.page.goBack();
      await waitSnapshot(main.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.route.view === 'wall', null, 15000).catch(() => {});
      const backOk = ['#/', ''].includes(await main.page.evaluate(() => window.location.hash));
      await main.page.goForward();
      const forward = await waitStore(main.page, 'nes', 30000).catch(() => null);
      const forwardOk = Boolean(forward && forward.store && forward.store.id === 'nes');
      const deep = await openPage('deep-link');
      let deepOk = false;
      let deepDetail = '';
      try {
        await deep.page.goto(`${pageUrl}#/console/nes`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        const snapshot = await waitStore(deep.page, 'nes', 45000);
        deepOk = snapshot.route.view === 'store' && snapshot.route.id === 'nes' && snapshot.store && snapshot.store.id === 'nes';
        deepDetail = `route ${snapshot.route.view}/${snapshot.route.id}, store ${snapshot.store && snapshot.store.id}`;
      } catch (error) {
        deepDetail = String((error && error.message) || error);
      } finally {
        await deep.context.close();
      }
      record(
        'navigation and refresh: a console store and a game detail survive reload, Back/Forward keep the route, and a cold deep link opens its store',
        clickedStore.store && clickedStore.store.id === 'nes'
          && hashAfterClick === '#/console/nes'
          && refreshed.store && refreshed.store.id === 'nes'
          && detailOk
          && backOk
          && forwardOk
          && deepOk,
        `click=${hashAfterClick}, refresh=${refreshed.store && refreshed.store.id}, detail reload=${detailOk}, back=${backOk}, forward=${forwardOk}, deep link=${deepDetail}`,
      );

      // ------------------------------------------- 9. archive/API failure
      const failure = await openPage('failure');
      try {
        let failList = true;
        await failure.page.route('**/platforms.json', (route) => {
          if (failList) route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"upstream down"}' });
          else route.continue();
        });
        let failPs2 = true;
        await failure.page.route('**/platforms/playstation-2.json', (route) => {
          if (failPs2) route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"platform down"}' });
          else route.continue();
        });
        let failRuntime = true;
        await failure.page.route('**/runtime/compatibility.json', (route) => {
          if (failRuntime) route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"runtime down"}' });
          else route.continue();
        });
        await failure.page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitSnapshot(failure.page, () => Boolean(window.__consoleStore && window.__consoleStoreSnapshot), null, 30000);
        const failedIndex = await waitIndex(failure.page);
        const alertText = await failure.page.locator('.cs-alert').first().innerText().catch(() => '');
        const alertOk = Boolean(failedIndex.index.platformError) && /did not answer/i.test(alertText) && (await failure.page.locator('.cs-console-card[data-console-id]').count()) === catalog.consoles.length;
        await shot(failure.page, 'failure-platform-registry');
        failList = false;
        await failure.page.locator('[data-retry="index"]').first().click();
        await waitSnapshot(failure.page, () => window.__consoleStoreSnapshot && window.__consoleStoreSnapshot.index && !window.__consoleStoreSnapshot.index.platformError, null, 30000);
        await navigate(failure.page, '#/console/ps2');
        const failedStore = await waitStore(failure.page, 'ps2', 30000);
        const storeErrorText = await failure.page.locator('.cs-state--error').first().innerText().catch(() => '');
        const storeErrorOk = failedStore.store.status === 'error'
          && /PlayStation 2 platform could not be read \(HTTP 500\)/i.test(storeErrorText)
          && (await failure.page.locator('.cs-grid .cs-card').count()) === 0;
        await shot(failure.page, 'failure-platform-detail');
        failPs2 = false;
        await failure.page.locator('[data-retry="store"]').first().click();
        const recovered = await waitStoreReady(failure.page, 'ps2', 45000);
        const recoveredIds = [...recovered.store.gameIds].sort();
        const recoveredOk = recovered.store.status === 'ready' && arraysEqual(recoveredIds, ps2Ids) && recovered.store.runtimeError !== '';
        const runtimeLine = await failure.page.locator('.cs-runtime-line.is-warn').first().innerText().catch(() => '');
        const runtimeNoteOk = /could not be read/i.test(runtimeLine);
        record(
          'archive/API failure: a failed registry and platform read are honest errors with Retry, never fake games',
          alertOk && storeErrorOk && recoveredOk && runtimeNoteOk,
          `registry=${alertOk}, store error=${storeErrorOk}, recovered games=${recovered.store.gameIds.length}/${ps2Ids.length}, runtime note=${runtimeNoteOk}`,
        );
      } catch (error) {
        record('archive/API failure: a failed registry and platform read are honest errors with Retry, never fake games', false, String((error && error.message) || error));
      } finally {
        await failure.context.close();
      }
    } catch (error) {
      record('browser checks: filtering, launch, unavailable, search, navigation and failures', false, String((error && error.message) || error));
    }

    // ------------------------------------------------- 10. responsive layouts
    const viewports = [
      { label: 'desktop', viewport: { width: 1366, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
      { label: 'tablet', viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      { label: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
    ];
    let layoutOk = true;
    const layoutDetails = [];
    for (const entry of viewports) {
      const session = await openPage(`layout-${entry.label}`, entry);
      try {
        await session.page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitIndex(session.page);
        const wallMetrics = await measurePage(session.page);
        await shot(session.page, `${entry.label}-wall`);
        await openStore(session.page, '#/console/nes', 'nes');
        const storeMetrics = await measurePage(session.page);
        await shot(session.page, `${entry.label}-nes-store`);
        const cards = await session.page.locator('.cs-console-card').count();
        const layout = {
          label: entry.label,
          viewport: entry.viewport,
          wall: wallMetrics,
          store: storeMetrics,
          consoleCards: cards,
          consoleErrors: session.log.consoleErrors.length,
          pageErrors: session.log.pageErrors.length,
        };
        layoutLogs.push(layout);
        const wallOk = wallMetrics.overflow <= 1 && wallMetrics.firstConsoleCard && wallMetrics.firstConsoleCard.height >= 44;
        const storeOk = storeMetrics.overflow <= 1
          && storeMetrics.search && storeMetrics.search.height >= 44
          && storeMetrics.firstPlay && storeMetrics.firstPlay.height >= 44;
        if (!wallOk || !storeOk) layoutOk = false;
        layoutDetails.push(`${entry.label}: wall overflow ${wallMetrics.overflow}px, store overflow ${storeMetrics.overflow}px, play ${storeMetrics.firstPlay ? storeMetrics.firstPlay.height : 0}px, search ${storeMetrics.search ? storeMetrics.search.height : 0}px`);
      } catch (error) {
        layoutOk = false;
        layoutDetails.push(`${entry.label}: ${String((error && error.message) || error)}`);
      } finally {
        await session.context.close();
      }
    }
    record('responsive layout: desktop, tablet and mobile have no overflow and keep 44px actions', layoutOk, layoutDetails.join('; '));
    await fsp.writeFile(path.join(evidenceDir, 'layout.json'), JSON.stringify(layoutLogs, null, 2));

    // ------------------------------------------- console errors in the main run
    const mainErrors = main.log.consoleErrors.length + main.log.pageErrors.length;
    record('console health: the main console-store session has no page or console errors', mainErrors === 0, `${main.log.consoleErrors.length} console, ${main.log.pageErrors.length} page`);

    // ----------------------------------------------- catalog counts for report
    const allIds = new Set();
    const uniqueGames = new Map();
    for (const payload of rawCache.values()) {
      for (const game of payload.games || []) {
        allIds.add(String(game.id));
        if (!uniqueGames.has(String(game.id))) uniqueGames.set(String(game.id), game);
      }
    }
    const statusCounts = {};
    const playabilityClasses = {};
    const executionStatuses = {};
    const webPortStatuses = {};
    const playableWebPorts = [];
    let playableUnique = 0;
    for (const game of uniqueGames.values()) {
      const status = independentStatus(game);
      statusCounts[status] = (statusCounts[status] || 0) + 1;
      if (status === 'PLAYABLE' || status === 'PARTIALLY_PLAYABLE') playableUnique += 1;
      const klass = String(game.playability_class || 'UNKNOWN').toUpperCase();
      playabilityClasses[klass] = (playabilityClasses[klass] || 0) + 1;
      const execution = String(game.execution_status || 'UNKNOWN').toUpperCase();
      executionStatuses[execution] = (executionStatuses[execution] || 0) + 1;
      for (const port of Array.isArray(game.web_ports) ? game.web_ports : []) {
        const value = String((port && (port.verification_status || port.playability_class)) || 'UNKNOWN').toUpperCase();
        webPortStatuses[value] = (webPortStatuses[value] || 0) + 1;
      }
      if (['PLAYABLE', 'PARTIALLY_PLAYABLE'].includes(status)) {
        playableWebPorts.push(String(game.id));
      }
    }
    const perConsole = [];
    for (const entry of catalog.consoles) {
      const ids = indexSnapshot.index.mappings[entry.id] || [];
      const payloads = [];
      for (const id of ids) {
        if (rawCache.has(id)) payloads.push(rawCache.get(id));
      }
      const mappedIds = unionIds(payloads);
      const playable = mappedIds.filter((id) => {
        const game = uniqueGames.get(id);
        return game && ['PLAYABLE', 'PARTIALLY_PLAYABLE'].includes(independentStatus(game));
      });
      perConsole.push({
        id: entry.id,
        name: entry.name,
        archivePlatformIds: ids,
        games: mappedIds.length,
        playable: playable.length,
      });
    }
    const counts = {
      generatedAt: new Date().toISOString(),
      archiveApi: ARCHIVE_API,
      consoles: catalog.consoles.length,
      archivePlatforms: archivePlatforms.length,
      archiveOnlyStores: indexSnapshot.index.archiveOnlyIds.length,
      archivePlatformsFetched: rawCache.size,
      uniqueGames: allIds.size,
      uniquePlayableGames: playableUnique,
      unplayableGames: allIds.size - playableUnique,
      statusCounts,
      archivePlayabilityClasses: playabilityClasses,
      archiveExecutionStatuses: executionStatuses,
      archiveWebPortStatuses: webPortStatuses,
      playableGameIds: playableWebPorts.sort(),
      perConsole,
    };
    await fsp.writeFile(path.join(evidenceDir, 'catalog-counts.json'), JSON.stringify(counts, null, 2));
    console.log(`[console-store] counts: ${counts.uniqueGames} games, ${counts.uniquePlayableGames} playable, statuses ${JSON.stringify(statusCounts)}`);
  } catch (error) {
    record('console stores: the browser suite ran to its end', false, String((error && error.stack) || error));
  } finally {
    if (main) await main.context.close().catch(() => {});
    // The main page may have been opened inside the try; it is always closed here.
  }
}

let exitCode = 1;
try {
  await main();
  exitCode = results.some((item) => item.status === 'FAIL') ? 1 : 0;
} catch (error) {
  record('console stores: setup', false, String((error && error.stack) || error));
  exitCode = 1;
} finally {
  const passed = results.filter((item) => item.status === 'PASS').length;
  const failed = results.filter((item) => item.status === 'FAIL').length;
  const evidence = {
    generatedAt: new Date().toISOString(),
    archiveApi: ARCHIVE_API,
    node: process.version,
    browser: browser ? browser.version() : '',
    passed,
    failed,
    results,
    screenshots,
    launchLogs,
    layoutLogs,
    pageLogs,
  };
  await fsp.writeFile(path.join(evidenceDir, 'playwright-evidence.json'), JSON.stringify(evidence, null, 2)).catch(() => {});
  await fsp.writeFile(
    path.join(evidenceDir, 'summary.md'),
    `# Console Stores Playwright evidence\n\n- ${passed} passed, ${failed} failed\n- ${new Date().toISOString()}\n\n${results.map((item) => `- ${item.status}: ${item.name}${item.detail ? ` — ${item.detail}` : ''}`).join('\n')}\n`,
  ).catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  console.log(`[console-store] ${passed} passed, ${failed} failed`);
  process.exit(exitCode);
}
