import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { checkLaunchUrl } from '../server/console-launch-check.js';
import {
  configureArchive,
  DEFAULT_ARCHIVE_API,
  archiveLinks,
  buildConsoleIndex,
  fetchArchivePlatforms,
  loadConsoleStore,
} from '../site/console/archive-api.js';

// The real acceptance audit for the Universal Console Stores.
//
// It opens every registered console store in Chromium against the live archive,
// checks every card against the archive metadata, launches every playable game
// through the actual runtime overlay, exercises the runtime error state, checks
// every non-playable status detail and the mobile store and player layouts.
// Only what the browser did is recorded; no fixture fills a gap.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const evidenceDir = path.resolve(process.argv[2] || path.join(root, 'evidence', 'console-store-acceptance'));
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
let server = null;
let browser = null;

await fsp.mkdir(shotsDir, { recursive: true });
configureArchive({ apiBase });

const checks = [];
const screenshots = [];
const storeAudits = [];
const launchAudits = [];
const detailAudits = [];
const mobileAudits = [];
const imageAudits = [];
const pageLogs = [];

function oneLine(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function slug(value) {
  return String(value || 'x').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'item';
}

function record(phase, name, passed, detail = '') {
  const item = { phase, name, status: passed ? 'PASS' : 'FAIL', detail };
  checks.push(item);
  console.log(`[acceptance] ${item.status} [${phase}] ${name}${detail ? ` - ${detail}` : ''}`);
  return passed;
}

async function shot(page, name, options = {}) {
  const file = path.join(shotsDir, `${slug(name)}.png`);
  await page.screenshot({ path: file, fullPage: Boolean(options.fullPage) });
  screenshots.push({ name, caption: options.caption || name, file: path.relative(evidenceDir, file) });
  return file;
}

async function shotClip(page, name, locator, options = {}) {
  const box = await locator.boundingBox().catch(() => null);
  if (!box || box.width < 8 || box.height < 8) return null;
  const file = path.join(shotsDir, `${slug(name)}.png`);
  await page.screenshot({ path: file, clip: box });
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

function storeHash(store) {
  return `#/${store.kind}/${encodeURIComponent(store.id)}`;
}

function storeHashPath(store) {
  return `/console/#/${store.kind}/${encodeURIComponent(store.id)}`;
}

function detailHash(store, gameId) {
  return `${storeHash(store)}/game/${encodeURIComponent(gameId)}`;
}

function detailPath(store, gameId) {
  return `${storeHashPath(store)}/game/${encodeURIComponent(gameId)}`;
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

function attachLogs(page, label) {
  const log = {
    label,
    consoleErrors: [],
    externalConsoleErrors: [],
    pageErrors: [],
    failedLocal: [],
    httpLocal: [],
    failedExternal: [],
    httpExternal: [],
  };
  pageLogs.push(log);
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const location = message.location() || {};
    const item = { text: message.text().slice(0, 300), url: String(location.url || '').slice(0, 300) };
    if (item.url.startsWith(base)) log.consoleErrors.push(item);
    else log.externalConsoleErrors.push(item);
  });
  page.on('pageerror', (error) => {
    log.pageErrors.push(String((error && error.message) || error).slice(0, 400));
  });
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (url.endsWith('/favicon.ico')) return;
    const item = {
      url: url.slice(0, 300),
      reason: (request.failure() && request.failure().errorText) || 'failed',
      resourceType: request.resourceType(),
    };
    if (url.startsWith(base)) log.failedLocal.push(item);
    else log.failedExternal.push(item);
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    const url = response.url();
    if (url.endsWith('/favicon.ico')) return;
    const item = { url: url.slice(0, 300), status: response.status() };
    if (url.startsWith(base)) log.httpLocal.push(item);
    else log.httpExternal.push(item);
  });
  return log;
}

function localErrorCount(log) {
  return log.consoleErrors.length + log.pageErrors.length + log.failedLocal.length + log.httpLocal.length;
}

function linkProblems(links) {
  const problems = [];
  for (const link of links) {
    const href = String(link.href || '');
    if (!href) {
      problems.push('a link has an empty href');
      continue;
    }
    if (/^\s*javascript:/i.test(href)) problems.push(`unsafe link ${href.slice(0, 80)}`);
    else if (!(href.startsWith('#') || href.startsWith('/') || /^https?:\/\//i.test(href))) {
      problems.push(`unexpected link scheme ${href.slice(0, 80)}`);
    }
    if (link.target === '_blank' && (!/\bnoopener\b/.test(link.rel) || !/\bnoreferrer\b/.test(link.rel))) {
      problems.push(`new-tab link without noopener noreferrer: ${href.slice(0, 80)}`);
    }
  }
  return problems;
}

async function validateImage(url) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 12000) : 0;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'image/*' },
      signal: controller ? controller.signal : undefined,
    });
    const type = response.headers.get('content-type') || '';
    const ok = response.ok && /^image\//i.test(type);
    if (response.body && typeof response.body.cancel === 'function') {
      await response.body.cancel().catch(() => {});
    }
    return { url, ok, status: response.status, type };
  } catch (error) {
    return { url, ok: false, status: 0, type: '', error: String((error && error.message) || error).slice(0, 200) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function validateImages(urls, limit = 200) {
  const list = [...urls].slice(0, limit);
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const index = next;
      next += 1;
      results[index] = await validateImage(list[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, list.length)) }, worker));
  return { results, total: urls.size, checked: list.length };
}

function oneLineCardMeta(game) {
  const year = game.year == null ? 'Year not stated' : String(game.year);
  return `${year} \u00b7 ${game.genre || 'Genre not stated'}`;
}

function expectedCard(game, store) {
  const canPlay = Boolean(game.canPlay);
  return {
    id: game.id,
    title: oneLine(game.title),
    meta: oneLine(oneLineCardMeta(game)),
    desc: oneLine(game.description || 'No description in the archive yet.'),
    pill: oneLine(game.status.short || game.status.label),
    off: oneLine(game.status.label),
    canPlay,
    playIndex: canPlay ? String(game.playablePort.index) : '',
    playLabel: canPlay ? `Play ${game.title} in the HTML runtime` : '',
    detailHref: detailPath(store, game.id),
    art: game.coverSource ? 'archive' : 'generated',
    artSrc: game.coverSource || '',
    artAlt: game.coverSource ? `${game.title} cover from the archive` : '',
    genLabel: game.coverSource ? '' : `${game.title} generated cover`,
    platformChips: (game.platformNames || []).slice(0, 3),
    allPlatformNames: game.platformNames || [],
    releases: game.platformReleases.length,
  };
}

function cardProblems(card, expected, store) {
  const problems = [];
  if (!card) return [`${expected.id} has no card`];
  if (card.title !== expected.title) problems.push(`${expected.id} title '${card.title}' != '${expected.title}'`);
  if (card.meta !== expected.meta) problems.push(`${expected.id} meta '${card.meta}' != '${expected.meta}'`);
  if (card.desc !== expected.desc) problems.push(`${expected.id} description differs`);
  if (card.pill !== expected.pill) problems.push(`${expected.id} status pill '${card.pill}' != '${expected.pill}'`);
  if (card.playable !== (expected.canPlay ? 'yes' : 'no')) problems.push(`${expected.id} playable flag is ${card.playable}`);
  if (card.detailHref !== expected.detailHref) problems.push(`${expected.id} detail href '${card.detailHref}' != '${expected.detailHref}'`);
  const storePlatforms = (store.entry.archivePlatformIds || []).slice().sort();
  const cardPlatforms = card.platforms.slice().sort();
  if (JSON.stringify(storePlatforms) !== JSON.stringify(cardPlatforms)) {
    problems.push(`${expected.id} platform metadata [${cardPlatforms}] != store [${storePlatforms}]`);
  }
  if (card.art !== expected.art) problems.push(`${expected.id} artwork is ${card.art}, expected ${expected.art}`);
  if (expected.art === 'archive') {
    if (card.artSrc !== expected.artSrc) problems.push(`${expected.id} archive artwork URL differs`);
    if (card.artAlt !== expected.artAlt) problems.push(`${expected.id} archive artwork alt differs`);
  } else if (card.genLabel !== expected.genLabel) {
    problems.push(`${expected.id} generated artwork label differs`);
  }
  if (card.platformChips.length !== expected.platformChips.length) {
    problems.push(`${expected.id} platform chips ${card.platformChips.length}/${expected.platformChips.length}`);
  }
  for (const chip of card.platformChips) {
    if (!expected.allPlatformNames.includes(chip)) problems.push(`${expected.id} unrelated platform chip '${chip}'`);
  }
  if (expected.canPlay) {
    if (!card.play) problems.push(`${expected.id} has no Play button`);
    else {
      if (card.play.id !== expected.id) problems.push(`${expected.id} Play id '${card.play.id}'`);
      if (card.play.port !== expected.playIndex) problems.push(`${expected.id} Play port '${card.play.port}' != '${expected.playIndex}'`);
      if (card.play.label !== expected.playLabel) problems.push(`${expected.id} Play label differs`);
    }
  } else {
    if (card.play) problems.push(`${expected.id} non-playable card has a Play button`);
    if (card.off !== expected.off) problems.push(`${expected.id} unavailable label '${card.off}' != '${expected.off}'`);
  }
  return problems;
}

async function readStoreDom(page) {
  return page.evaluate(() => {
    const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    const cards = [...document.querySelectorAll('.cs-card')].map((card) => {
      const image = card.querySelector('img.cs-card-art');
      const generated = card.querySelector('.cs-card-art--gen');
      const play = card.querySelector('button[data-play]');
      const off = card.querySelector('.cs-play--off');
      const detail = card.querySelector('a[data-detail]');
      return {
        id: card.dataset.gameId || '',
        playable: card.dataset.playable || '',
        platforms: String(card.dataset.platforms || '').split(',').filter(Boolean),
        title: clean(card.querySelector('.cs-card-title')?.textContent),
        meta: clean(card.querySelector('.cs-card-meta')?.textContent),
        desc: clean(card.querySelector('.cs-card-desc')?.textContent),
        pill: clean(card.querySelector('.cs-card-pill')?.textContent),
        off: clean(off?.textContent),
        play: play ? {
          id: play.dataset.play || '',
          port: play.dataset.port || '',
          label: play.getAttribute('aria-label') || '',
        } : null,
        detailHref: detail?.getAttribute('href') || '',
        art: image ? 'archive' : (generated ? 'generated' : 'missing'),
        artSrc: image?.getAttribute('src') || '',
        artAlt: clean(image?.getAttribute('alt')),
        genLabel: clean(generated?.getAttribute('aria-label')),
        platformChips: [...card.querySelectorAll('.cs-chip--platform')].map((node) => clean(node.textContent)),
      };
    });
    const genreButtons = [...document.querySelectorAll('[data-genre]')].map((button) => ({
      name: button.dataset.genre || '',
      selected: button.getAttribute('aria-selected') === 'true',
    }));
    const availabilityButtons = [...document.querySelectorAll('[data-availability]')].map((button) => ({
      value: button.dataset.availability || '',
      pressed: button.getAttribute('aria-pressed') === 'true',
      count: Number(clean(button.querySelector('span')?.textContent).replace(/[^0-9]/g, '')) || 0,
    }));
    const links = [...document.querySelectorAll('a[href]')].map((anchor) => ({
      href: anchor.getAttribute('href') || '',
      target: anchor.getAttribute('target') || '',
      rel: anchor.getAttribute('rel') || '',
    }));
    return {
      heading: clean(document.querySelector('#store h1')?.textContent),
      cards,
      genreButtons,
      availabilityButtons,
      links,
      empty: document.querySelectorAll('.cs-state--empty').length,
      noresult: document.querySelectorAll('.cs-noresult').length,
      countText: clean(document.querySelector('.cs-count')?.textContent),
      stateNote: clean(document.querySelector('.cs-state--empty')?.textContent),
    };
  });
}

function availabilityCounts(result) {
  const counts = { all: result.games.length, playable: 0, pending: 0, unavailable: 0 };
  for (const game of result.games) {
    if (counts[game.availability] !== undefined) counts[game.availability] += 1;
    else counts.pending += 1;
  }
  return counts;
}

async function auditStore(page, store, result, pageLog, beforeErrors) {
  const snapshot = await openStore(page, store);
  const dom = await readStoreDom(page);
  const expectedStatus = result.games.length ? 'ready' : 'empty';
  const problems = [];

  if (snapshot.store.status !== expectedStatus) {
    problems.push(`snapshot store status ${snapshot.store.status}, expected ${expectedStatus}`);
  }
  if (!dom.heading.includes(store.entry.name)) {
    problems.push(`heading '${dom.heading}' does not name ${store.entry.name}`);
  }
  if (result.games.length === 0) {
    if (dom.cards.length !== 0) problems.push(`${dom.cards.length} cards in an empty store`);
    if (dom.empty !== 1) problems.push(`empty state count ${dom.empty}`);
    if (!dom.stateNote.includes(oneLine(result.note))) problems.push('empty state does not show the archive note');
    if (dom.noresult !== 0) problems.push('no-result state appeared in an empty store');
  } else {
    if (dom.empty !== 0) problems.push(`empty state count ${dom.empty} in a ready store`);
    if (dom.cards.length !== result.games.length) {
      problems.push(`${dom.cards.length} cards, expected ${result.games.length}`);
    }
    const cards = new Map(dom.cards.map((card) => [card.id, card]));
    const expected = result.games.map((game) => expectedCard(game, store));
    const expectedIds = new Set(expected.map((item) => item.id));
    for (const item of expected) {
      const found = cards.get(item.id);
      if (!found) problems.push(`missing card ${item.id}`);
      else problems.push(...cardProblems(found, item, store));
    }
    for (const id of cards.keys()) {
      if (!expectedIds.has(id)) problems.push(`unexpected card ${id}`);
    }
    const expectedGenres = ['All', ...result.categories];
    const actualGenres = dom.genreButtons.map((button) => button.name);
    if (JSON.stringify(expectedGenres) !== JSON.stringify(actualGenres)) {
      problems.push(`genre chips [${actualGenres.join(', ')}] != [${expectedGenres.join(', ')}]`);
    }
    if (dom.genreButtons.some((button) => button.selected !== (button.name === 'All'))) {
      problems.push('initial genre selection is not All only');
    }
    const availability = availabilityCounts(result);
    if (dom.availabilityButtons.length !== 4) {
      problems.push(`${dom.availabilityButtons.length} availability buttons`);
    } else {
      for (const button of dom.availabilityButtons) {
        if (button.count !== availability[button.value]) {
          problems.push(`availability ${button.value} count ${button.count} != ${availability[button.value]}`);
        }
        if (button.pressed !== (button.value === 'all')) problems.push(`availability ${button.value} initial pressed is wrong`);
      }
    }
    if (!dom.countText.includes(String(result.games.length))) problems.push('store count line does not show the archive game count');
  }
  problems.push(...linkProblems(dom.links));
  const newErrors = localErrorCount(pageLog) - beforeErrors;
  if (newErrors > 0) {
    problems.push(`${newErrors} new local browser errors: ${[
      ...pageLog.consoleErrors.slice(Math.max(0, pageLog.consoleErrors.length - newErrors)),
      ...pageLog.pageErrors.slice(Math.max(0, pageLog.pageErrors.length - newErrors)),
    ].map((item) => (typeof item === 'string' ? item : item.text)).join(' | ').slice(0, 300)}`);
  }

  const audit = {
    id: store.id,
    kind: store.kind,
    name: store.entry.name,
    family: store.family,
    status: snapshot.store.status,
    expectedGames: result.games.length,
    expectedPlayable: result.games.filter((game) => game.canPlay).length,
    domCards: dom.cards.length,
    domPlayable: dom.cards.filter((card) => card.play).length,
    problems,
  };
  storeAudits.push(audit);
  await shot(page, `store-${store.kind}-${store.id}`, { caption: `${store.entry.name} store at desktop size` });
  return audit;
}

async function main() {
  if (!base) {
    server = await startStatic();
    base = `http://127.0.0.1:${server.address().port}`;
  }
  console.log(`[acceptance] base ${base}`);
  console.log(`[acceptance] archive API ${apiBase}`);

  const catalog = JSON.parse(await fsp.readFile(path.join(siteDir, 'console-catalog.json'), 'utf8'));
  const registry = await fetchArchivePlatforms();
  const index = buildConsoleIndex(catalog, registry.platforms);
  const stores = [
    ...index.consoles.map((entry) => ({ entry, kind: 'console', id: entry.id, family: entry.familyLabel || 'Console' })),
    ...index.archiveOnly.map((entry) => ({ entry, kind: 'archive', id: entry.archivePlatformId, family: entry.familyLabel || 'Archive-only' })),
  ];
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const storeResults = new Map();
  for (const store of stores) storeResults.set(store.id, await loadConsoleStore(store.entry));

  const gameStoreIds = new Map();
  const uniqueGames = new Map();
  for (const store of stores) {
    for (const game of storeResults.get(store.id).games) {
      if (!gameStoreIds.has(game.id)) gameStoreIds.set(game.id, []);
      gameStoreIds.get(game.id).push(store.id);
      if (!uniqueGames.has(game.id)) uniqueGames.set(game.id, game);
    }
  }
  const playableGames = [...uniqueGames.values()].filter((game) => game.canPlay);
  const nonPlayableGames = [...uniqueGames.values()].filter((game) => !game.canPlay);
  const statusCounts = {};
  for (const game of uniqueGames.values()) {
    statusCounts[game.statusKey] = (statusCounts[game.statusKey] || 0) + 1;
  }
  const uniqueArchiveCovers = [...uniqueGames.values()].filter((game) => game.coverSource).length;
  const coverUrls = new Set();
  const screenshotUrls = new Set();
  for (const game of uniqueGames.values()) {
    if (game.coverSource) coverUrls.add(game.coverSource);
    for (const url of game.screenshots || []) screenshotUrls.add(url);
  }
  console.log(`[acceptance] ${catalog.consoles.length} consoles, ${registry.platforms.length} archive platforms, ${stores.length} stores, ${uniqueGames.size} unique games, ${playableGames.length} playable HTML games`);

  // ---------------------------------------------------- console selection
  browser = await chromium.launch({ headless: true });
  console.log(`[acceptance] Chromium ${browser.version()}`);
  const desktopContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const desktopPage = await desktopContext.newPage();
  const desktopLog = attachLogs(desktopPage, 'desktop-main');
  await desktopPage.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const indexSnapshot = await waitIndex(desktopPage);
  const wall = await desktopPage.evaluate(() => ({
    consoles: document.querySelectorAll('.cs-console-card[data-console-id]').length,
    archiveOnly: document.querySelectorAll('.cs-console-card[data-archive-id]').length,
    names: [...document.querySelectorAll('.cs-console-card[data-console-id]')].map((card) => ({
      id: card.dataset.consoleId || '',
      text: card.textContent.replace(/\s+/g, ' ').trim(),
    })),
    summary: document.querySelector('.cs-summary')?.textContent.replace(/\s+/g, ' ').trim() || '',
  }));
  const namesOk = catalog.consoles.every((entry) => wall.names.some((card) => card.id === entry.id && card.text.includes(entry.name)));
  const indexIds = [...indexSnapshot.index.consoleIds].sort();
  const catalogIds = catalog.consoles.map((entry) => entry.id).sort();
  const indexById = new Map(index.consoles.map((entry) => [entry.id, entry]));
  const mappingsOk = catalog.consoles.every((entry) => {
    const enriched = indexById.get(entry.id) || {};
    return JSON.stringify((indexSnapshot.index.mappings[entry.id] || []).slice().sort())
      === JSON.stringify((enriched.archivePlatformIds || []).slice().sort());
  });
  record(
    'selection',
    'every registered console and archive-only platform has its own card',
    wall.consoles === catalog.consoles.length
      && wall.archiveOnly === index.archiveOnly.length
      && namesOk
      && JSON.stringify(indexIds) === JSON.stringify(catalogIds)
      && mappingsOk
      && wall.summary.includes(String(stores.length)),
    `${wall.consoles} console cards, ${wall.archiveOnly} archive-only cards, ${stores.length} stores`,
  );
  await shot(desktopPage, 'desktop-wall', { caption: 'Console wall at desktop size' });

  // ---------------------------------------------------------- all 60 stores
  for (const store of stores) {
    const before = localErrorCount(desktopLog);
    try {
      await auditStore(desktopPage, store, storeResults.get(store.id), desktopLog, before);
    } catch (error) {
      storeAudits.push({
        id: store.id,
        kind: store.kind,
        name: store.entry.name,
        family: store.family,
        problems: [`browser exception: ${String((error && error.message) || error).slice(0, 400)}`],
      });
    }
  }
  const familyGroups = new Map();
  for (const audit of storeAudits) {
    const group = familyGroups.get(audit.family) || [];
    group.push(audit);
    familyGroups.set(audit.family, group);
  }
  for (const [family, audits] of familyGroups) {
    const failed = audits.filter((audit) => audit.problems.length > 0);
    const games = audits.reduce((sum, audit) => sum + (audit.expectedGames || 0), 0);
    const playable = audits.reduce((sum, audit) => sum + (audit.expectedPlayable || 0), 0);
    record(
      'stores',
      `${family}: every store opens with only its archive games`,
      failed.length === 0,
      `${audits.length} stores, ${games} game records, ${playable} playable HTML${failed.length ? ` — ${failed.map((audit) => `${audit.name}: ${audit.problems.slice(0, 2).join('; ')}`).join(' | ').slice(0, 600)}` : ''}`,
    );
  }
  const storeFailures = storeAudits.filter((audit) => audit.problems.length > 0);
  record(
    'stores',
    'all registered console stores open with real archive metadata, artwork, controls and no unrelated games',
    storeFailures.length === 0,
    `${storeAudits.length} stores, ${storeAudits.reduce((sum, audit) => sum + (audit.domCards || 0), 0)} DOM cards${storeFailures.length ? ` — ${storeFailures.length} failing` : ''}`,
  );
  const mainLocalErrors = localErrorCount(desktopLog);
  record(
    'stores',
    'no page or script errors in the desktop store session',
    mainLocalErrors === 0,
    `${desktopLog.consoleErrors.length} console, ${desktopLog.pageErrors.length} page, ${desktopLog.failedLocal.length} failed local requests, ${desktopLog.httpLocal.length} local HTTP errors${desktopLog.consoleErrors.length ? ` — ${desktopLog.consoleErrors.slice(0, 2).map((item) => `${item.text} @ ${item.url}`).join(' | ').slice(0, 300)}` : ''}`,
  );
  await fsp.writeFile(path.join(evidenceDir, 'stores.json'), JSON.stringify(storeAudits, null, 2));

  // ----------------------------------------------------- non-playable details
  const statusSamples = new Map();
  for (const game of nonPlayableGames) {
    if (!statusSamples.has(game.statusKey)) statusSamples.set(game.statusKey, game);
  }
  let statusPassed = 0;
  const statusDetails = [];
  for (const [statusKey, game] of statusSamples) {
    const ids = gameStoreIds.get(game.id) || [];
    const preferred = ['pcdesktop', 'nes', 'atari2600', 'arcade'].find((id) => ids.includes(id)) || ids[0];
    const store = storeById.get(preferred);
    if (!store) {
      statusDetails.push(`${statusKey}: no store`);
      continue;
    }
    const before = localErrorCount(desktopLog);
    try {
      const snapshot = await openDetail(desktopPage, store, game.id);
      const detail = await desktopPage.evaluate(() => {
        const rootNode = document.querySelector('#detail');
        const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
        const links = [...(rootNode?.querySelectorAll('a[href]') || [])].map((anchor) => ({
          href: anchor.getAttribute('href') || '',
          target: anchor.getAttribute('target') || '',
          rel: anchor.getAttribute('rel') || '',
        }));
        return {
          id: clean(document.querySelector('#cs-detail-title')?.textContent),
          text: clean(rootNode?.textContent),
          playButtons: rootNode ? rootNode.querySelectorAll('[data-play]').length : -1,
          releases: rootNode ? rootNode.querySelectorAll('.cs-release').length : -1,
          links,
        };
      });
      const problems = [];
      if (detail.id !== oneLine(game.title)) problems.push(`detail title '${detail.id}' != '${oneLine(game.title)}'`);
      if (detail.playButtons !== 0) problems.push(`${detail.playButtons} Play buttons on a non-playable game`);
      if (!detail.text.includes(game.status.label)) problems.push(`detail does not say '${game.status.label}'`);
      if (detail.releases !== game.platformReleases.length) problems.push(`releases ${detail.releases}/${game.platformReleases.length}`);
      if (game.requiredUserAssets.length && (!detail.text.includes('Files you must supply') || !detail.text.includes(game.requiredUserAssets[0]))) {
        problems.push('required user files are not named');
      }
      if (game.knownIssues.length && !detail.text.includes('Known issues')) problems.push('known issues are not shown');
      problems.push(...linkProblems(detail.links));
      if (localErrorCount(desktopLog) > before) problems.push('new local browser errors');
      const passed = problems.length === 0;
      if (passed) statusPassed += 1;
      statusDetails.push(`${statusKey}: ${passed ? 'PASS' : `FAIL (${problems.join('; ')})`}`);
      detailAudits.push({ kind: 'status', statusKey, gameId: game.id, store: store.id, passed, problems, snapshot: snapshot.detailGameId });
      await shot(desktopPage, `detail-status-${statusKey}`, { caption: `${game.title} detail with ${game.status.label}` });
      if (snapshot.detailGameId) {
        await desktopPage.locator('#detail .cs-close').first().click().catch(() => {});
        await desktopPage.waitForFunction(() => !window.__consoleStoreSnapshot?.detailGameId, null, { timeout: 10000 }).catch(() => {});
      }
    } catch (error) {
      statusDetails.push(`${statusKey}: FAIL (${String((error && error.message) || error).slice(0, 200)})`);
      detailAudits.push({ kind: 'status', statusKey, gameId: game.id, store: store.id, passed: false, problems: [String((error && error.message) || error)] });
    }
  }
  record(
    'unavailable',
    'every non-playable status has no Play button and states the archive reason, files and known issues',
    statusPassed === statusSamples.size && statusSamples.size > 0,
    statusDetails.join(' | ').slice(0, 900),
  );

  // ------------------------------------------------------ multiple platforms
  const multiGame = [...uniqueGames.values()].find((game) => game.platformReleases.length > 1 && (gameStoreIds.get(game.id) || []).length > 1);
  let multiOk = false;
  let multiDetail = 'no multi-platform game in the current archive';
  if (multiGame) {
    const releasePlatforms = new Set(multiGame.platformReleases.map((release) => release.platform));
    const expectedStoreIds = stores.filter((store) => (store.entry.archivePlatformIds || []).some((id) => releasePlatforms.has(id))).map((store) => store.id).sort();
    const actualStoreIds = (gameStoreIds.get(multiGame.id) || []).slice().sort();
    const storesMatch = JSON.stringify(expectedStoreIds) === JSON.stringify(actualStoreIds);
    const ids = gameStoreIds.get(multiGame.id) || [];
    const store = storeById.get(['pcdesktop', 'ps2'].find((id) => ids.includes(id)) || ids[0]);
    const before = localErrorCount(desktopLog);
    try {
      await openDetail(desktopPage, store, multiGame.id);
      const detail = await desktopPage.evaluate(() => {
        const rootNode = document.querySelector('#detail');
        return {
          releases: rootNode ? rootNode.querySelectorAll('.cs-release').length : -1,
          releaseText: [...(rootNode?.querySelectorAll('.cs-release') || [])].map((node) => node.textContent.replace(/\s+/g, ' ').trim()),
          text: (rootNode?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      });
      const releasesShown = multiGame.platformReleases.every((release) => detail.text.includes(release.platformName));
      const detailOk = detail.releases === multiGame.platformReleases.length && releasesShown;
      multiOk = storesMatch && detailOk && localErrorCount(desktopLog) === before;
      multiDetail = `${multiGame.id}: stores ${actualStoreIds.join(', ')}; releases ${detail.releases}/${multiGame.platformReleases.length}`;
      detailAudits.push({ kind: 'multi-platform', gameId: multiGame.id, store: store.id, passed: multiOk, expectedStoreIds, actualStoreIds, releases: detail.releases });
      await shot(desktopPage, 'desktop-detail-multi-platform', { caption: `${multiGame.title} detail with all original platforms` });
      if (await desktopPage.locator('#detail .cs-close').count()) {
        await desktopPage.locator('#detail .cs-close').first().click().catch(() => {});
        await desktopPage.waitForFunction(() => !window.__consoleStoreSnapshot?.detailGameId, null, { timeout: 10000 }).catch(() => {});
      }
    } catch (error) {
      multiDetail = `${multiGame.id}: ${String((error && error.message) || error).slice(0, 250)}`;
    }
  }
  record('multi-platform', 'a game with multiple original platforms appears in every relevant store and lists every release', multiOk, multiDetail);

  await desktopContext.close().catch(() => {});

  // ---------------------------------------------------------- 16 game launches
  const frameSurface = async (frame) => frame.evaluate(() => {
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
      text: text.slice(0, 300),
      canvases: count('canvas'),
      svgs: count('svg'),
      apps: count('[role="application"], wasm4-app, #gamecontainer, #gamescreen, #main, #game, #board, .game, #app, #menucontainer'),
      interactive: count('button, input, select, textarea, a[href], [tabindex]'),
      blockedWords: /refused to connect|this site can.?t be reached|took too long to respond|x-frame-options|frame-ancestors|content security policy|err_blocked|err_connection/i.test(text),
    };
  });

  const launchGame = async (game, store, options = {}) => {
    const mobile = Boolean(options.mobile);
    const context = await browser.newContext(mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'en-US' }
      : { viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    const pageLog = attachLogs(page, `launch-${mobile ? 'mobile' : 'desktop'}-${game.id}`);
    const started = Date.now();
    const entry = {
      mode: mobile ? 'mobile' : 'desktop',
      gameId: game.id,
      title: game.title,
      storeId: store.id,
      storeName: store.entry.name,
      launchUrl: game.playablePort.launchUrl,
      portIndex: game.playablePort.index,
      status: 'opening',
      problems: [],
      runtimeEvents: [],
      pageErrors: pageLog.pageErrors,
      consoleErrors: pageLog.consoleErrors,
      externalConsoleErrors: pageLog.externalConsoleErrors,
      screenshot: '',
      frameScreenshot: '',
      frameScreenshotBytes: 0,
    };
    try {
      await page.goto(`${base}/console/${detailHash(store, game.id)}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitDetail(page, store, game.id, 45000);
      const detailPlay = page.locator('#detail [data-play]').first();
      await detailPlay.waitFor({ state: 'visible', timeout: 10000 });
      if (mobile) {
        const playBox = await detailPlay.boundingBox();
        if (!playBox || playBox.height < 44) entry.problems.push(`detail Play button height ${playBox ? Math.round(playBox.height) : 0}px`);
      }
      await detailPlay.click();
      await page.waitForSelector('#player:not([hidden]) .cs-player-frame', { state: 'visible', timeout: 15000 });
      const frameElement = await page.locator('.cs-player-frame').elementHandle();
      const frame = frameElement ? await frameElement.contentFrame() : null;
      if (!frame) entry.problems.push('the runtime created no game frame');
      await page.waitForFunction((wanted) => {
        const log = window.__consoleStore && window.__consoleStore.runtimeLog();
        return Array.isArray(log) && log.some((item) => item.gameId === wanted && item.event === 'opened');
      }, game.id, { timeout: 10000 }).catch(() => entry.problems.push('the opened launch log is missing'));

      let surface = null;
      let clickedPlay = false;
      let clickedContinue = false;
      if (frame) {
        await frame.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
        const deadline = Date.now() + 24000;
        while (Date.now() < deadline) {
          const events = await page.evaluate(() => (window.__consoleStore?.runtimeLog() || []));
          const current = events.filter((item) => item.gameId === game.id);
          if (current.some((item) => item.event === 'error')) break;
          try {
            surface = await frameSurface(frame);
            if (surface.canvases > 0) break;
            const clickThrough = game.id === 'hexgl';
            if (clickThrough && !clickedPlay) {
              await page.waitForFunction(() => {
                const loading = document.querySelector('.cs-player-loading');
                return !loading || loading.hidden;
              }, null, { timeout: 12000 }).catch(() => {});
              const start = frame.locator('#start').first();
              if (await start.count() && await start.isVisible().catch(() => false)) {
                await start.click({ timeout: 3000 }).then(() => { clickedPlay = true; }).catch(() => {});
                if (clickedPlay) await page.waitForTimeout(1800);
                surface = await frameSurface(frame);
              }
            }
            if (clickThrough && clickedPlay && !clickedContinue) {
              const cont = frame.locator('#ctrl-help').first();
              if (await cont.count() && await cont.isVisible().catch(() => false)) {
                await cont.click({ timeout: 3000 }).then(() => { clickedContinue = true; }).catch(() => {});
                if (clickedContinue) await page.waitForTimeout(3500);
                surface = await frameSurface(frame);
              }
            }
            if (surface.canvases > 0) break;
            const waitingForContinue = clickThrough && clickedPlay && !clickedContinue;
            if (!waitingForContinue && (surface.svgs > 0 || surface.apps > 0 || surface.interactive >= 2)) break;
          } catch (error) {
            entry.frameError = String((error && error.message) || error).slice(0, 250);
          }
          await page.waitForTimeout(1000);
        }
        await page.waitForTimeout(2500);
        await page.waitForFunction((wanted) => {
          const log = window.__consoleStore && window.__consoleStore.runtimeLog();
          return Array.isArray(log) && log.some((item) => item.gameId === wanted && ['loaded', 'slow', 'error'].includes(item.event));
        }, game.id, { timeout: 14000 }).catch(() => {});
        try {
          surface = await frameSurface(frame);
        } catch (error) {
          entry.frameError = String((error && error.message) || error).slice(0, 250);
        }
        entry.frameUrl = frame.url();
      }

      entry.runtimeEvents = await page.evaluate(() => (window.__consoleStore?.runtimeLog() || []));
      const events = entry.runtimeEvents.filter((item) => item.gameId === game.id);
      const fellBack = events.some((item) => item.event === 'fallback');
      const runtimeError = events.some((item) => item.event === 'error');
      const loaded = events.some((item) => item.event === 'loaded');
      const slow = events.some((item) => item.event === 'slow');
      const closed = events.some((item) => item.event === 'closed');
      const frameOk = fellBack ? entry.frameUrl === 'about:srcdoc' : (/^https?:\/\//i.test(entry.frameUrl || '') && !/^chrome-error:/i.test(entry.frameUrl || ''));
      const surfaceOk = Boolean(surface) && !surface.blockedWords && (surface.canvases > 0 || surface.svgs > 0 || surface.apps > 0);
      if (!frameOk) entry.problems.push(`game frame URL ${entry.frameUrl || 'missing'}`);
      if (!surfaceOk) entry.problems.push('no visible game surface inside the console runtime');
      if (game.id === 'hexgl' && (!surface || surface.canvases < 1)) entry.problems.push('HexGL did not reach its WebGL canvas after Start/Continue');
      if (runtimeError) entry.problems.push('the runtime emitted an error event');
      if (!loaded && !slow) entry.problems.push('the runtime emitted neither loaded nor slow');
      if (!fellBack && entry.frameUrl && entry.frameUrl !== game.playablePort.launchUrl) entry.problems.push('frame URL differs from the archive launch URL');

      const overlay = page.locator('.cs-player');
      const links = await page.evaluate(() => ({
        newWindow: document.querySelector('.cs-player [data-player="new-window"]')?.getAttribute('href') || '',
        source: document.querySelector('.cs-player-foot a[href][target="_blank"]:not([data-player])')?.getAttribute('href') || '',
        all: [...document.querySelectorAll('.cs-player a[href]')].map((anchor) => ({
          href: anchor.getAttribute('href') || '',
          target: anchor.getAttribute('target') || '',
          rel: anchor.getAttribute('rel') || '',
        })),
      }));
      entry.newWindow = links.newWindow;
      entry.fallback = fellBack;
      entry.loaded = loaded;
      entry.slow = slow;
      entry.runtimeError = runtimeError;
      entry.surface = surface;
      if (!links.newWindow) entry.problems.push('no new-window link in the runtime');
      else if (fellBack && !links.newWindow.startsWith('https://raw.githack.com/')) entry.problems.push('fallback new-window link is not the mirror');
      else if (!fellBack && links.newWindow !== game.playablePort.launchUrl) entry.problems.push('new-window link differs from the launch URL');
      entry.problems.push(...linkProblems(links.all).slice(0, 4));

      if (mobile) {
        const metrics = await page.evaluate(() => {
          const rect = (selector) => {
            const node = document.querySelector(selector);
            if (!node) return null;
            const box = node.getBoundingClientRect();
            return { left: Math.round(box.left), top: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) };
          };
          const player = document.querySelector('.cs-player');
          const buttons = [...document.querySelectorAll('.cs-player-btn')].map((button) => {
            const box = button.getBoundingClientRect();
            return { text: button.textContent.trim(), width: Math.round(box.width), height: Math.round(box.height) };
          });
          return {
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            player: rect('.cs-player'),
            frame: rect('.cs-player-frame'),
            stage: rect('.cs-player-stage'),
            buttons,
            playerOverflow: player ? player.scrollWidth - window.innerWidth : 0,
            locked: document.documentElement.classList.contains('cs-locked'),
          };
        });
        entry.mobileMetrics = metrics;
        if (!metrics.player || metrics.player.width > metrics.innerWidth + 1 || metrics.player.width < metrics.innerWidth - 2) entry.problems.push('mobile player width does not fit the viewport');
        if (metrics.playerOverflow > 1) entry.problems.push(`mobile player overflow ${metrics.playerOverflow}px`);
        if (!metrics.frame || metrics.frame.width < metrics.innerWidth - 4 || metrics.frame.height < 260) entry.problems.push('mobile game frame is too small');
        if (!metrics.locked) entry.problems.push('the page behind the mobile player is not scroll-locked');
        if (metrics.buttons.some((button) => button.height < 44)) entry.problems.push('a runtime button is shorter than 44px on mobile');
        await shot(page, `mobile-runtime-${game.id}`, { caption: `${game.title} inside the mobile console runtime` });
      }

      const fullscreen = page.locator('#player [data-player="fullscreen"]').first();
      if (await fullscreen.count()) {
        const box = await fullscreen.boundingBox();
        entry.fullscreenButton = box ? { width: Math.round(box.width), height: Math.round(box.height) } : null;
        if (box && box.height < 44) entry.problems.push(`fullscreen button height ${Math.round(box.height)}px`);
        try {
          await fullscreen.click();
          await page.waitForTimeout(500);
          const active = await page.evaluate(() => Boolean(document.fullscreenElement || document.webkitFullscreenElement));
          entry.fullscreen = active ? 'entered' : 'not-entered-headless';
          if (active) {
            await page.evaluate(async () => {
              const exit = document.exitFullscreen || document.webkitExitFullscreen;
              if (exit) await exit.call(document);
            }).catch(() => {});
          }
        } catch (error) {
          entry.fullscreen = `error: ${String((error && error.message) || error).slice(0, 120)}`;
        }
      } else {
        entry.problems.push('no fullscreen control');
      }

      const overlayShot = await shot(page, `${mobile ? 'mobile' : 'desktop'}-runtime-${game.id}`, { caption: `${game.title} inside the ${mobile ? 'mobile ' : ''}console runtime` });
      entry.screenshot = path.relative(evidenceDir, overlayShot);
      const frameShot = await shotClip(page, `${mobile ? 'mobile' : 'desktop'}-runtime-frame-${game.id}`, page.locator('.cs-player-frame'), { caption: `${game.title} game frame` });
      if (frameShot) {
        entry.frameScreenshot = path.relative(evidenceDir, frameShot);
        entry.frameScreenshotBytes = (await fsp.stat(frameShot)).size;
      }

      await page.locator('#player [data-player="close"]').last().click();
      await page.waitForFunction(() => !document.querySelector('#player:not([hidden])'), null, { timeout: 10000 }).catch(() => entry.problems.push('the runtime did not close'));
      const afterClose = await page.evaluate(() => (window.__consoleStore?.runtimeLog() || []));
      entry.closed = afterClose.some((item) => item.gameId === game.id && item.event === 'closed');
      if (!entry.closed) entry.problems.push('the closed launch log is missing');
      entry.pageErrorCount = pageLog.pageErrors.length;
      entry.consoleErrorCount = pageLog.consoleErrors.length;
      entry.externalConsoleErrorCount = pageLog.externalConsoleErrors.length;
      entry.status = entry.problems.length ? 'failed' : 'passed';
    } catch (error) {
      entry.status = 'failed';
      entry.problems.push(String((error && error.message) || error).slice(0, 400));
      try {
        const file = await shot(page, `${mobile ? 'mobile' : 'desktop'}-runtime-${game.id}-failed`, { caption: `${game.title} launch failure` });
        entry.screenshot = path.relative(evidenceDir, file);
      } catch (inner) {
        /* no screenshot for a page that never opened */
      }
    } finally {
      entry.elapsedMs = Date.now() - started;
      launchAudits.push(entry);
      await context.close().catch(() => {});
    }
    return entry;
  };

  const preferredStore = (game) => {
    const ids = gameStoreIds.get(game.id) || [];
    const preferredOrder = ['pcdesktop', 'nes', 'atari2600', 'arcade'];
    const preferred = preferredOrder.find((id) => ids.includes(id)) || ids[0];
    return preferred ? storeById.get(preferred) : null;
  };

  let desktopLaunchesPassed = 0;
  for (const game of playableGames) {
    const store = preferredStore(game);
    if (!store) {
      record('launches', `${game.title}: launch store`, false, 'no store contains this game');
      continue;
    }
    const entry = await launchGame(game, store, { mobile: false });
    if (entry.status === 'passed') desktopLaunchesPassed += 1;
    record(
      'launches',
      `${game.title} launches the real game inside the ${store.entry.name} runtime`,
      entry.status === 'passed',
      `${entry.surface ? `canvas ${entry.surface.canvases}, svg ${entry.surface.svgs}, app ${entry.surface.apps}` : 'no surface'}${entry.fallback ? ', off-site TLS fallback used' : ''}${entry.problems.length ? ` — ${entry.problems.join('; ').slice(0, 500)}` : ''}`,
    );
  }
  record(
    'launches',
    'every verified HTML game launches through the runtime and renders inside its console store',
    desktopLaunchesPassed === playableGames.length && playableGames.length > 0,
    `${desktopLaunchesPassed}/${playableGames.length} playable HTML games rendered inside the runtime`,
  );

  // -------------------------------------------------------- runtime error state
  const errorContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const errorPage = await errorContext.newPage();
  const errorLog = attachLogs(errorPage, 'runtime-error');
  const battleGame = uniqueGames.get('battle-city') || playableGames[0];
  const battleStore = preferredStore(battleGame);
  let errorStateOk = false;
  let errorDetail = '';
  try {
    if (battleStore) {
      const blockedRoute = /^https:\/\/battle-city\.berrry\.app\//;
      const checkRoute = /\/api\/console-launch-check/;
      await errorPage.route(blockedRoute, (route) => route.abort());
      await errorPage.route(checkRoute, (route) => route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          valid: true,
          allowed: true,
          skipped: false,
          ok: false,
          reason: 'http',
          status: 503,
          finalUrl: 'https://battle-city.berrry.app/',
          host: 'battle-city.berrry.app',
          blocked: false,
          empty: false,
          redirects: 0,
        }),
      }));
      await errorPage.goto(`${base}/console/${detailHash(battleStore, battleGame.id)}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitDetail(errorPage, battleStore, battleGame.id, 45000);
      await errorPage.locator('#detail [data-play]').first().click();
      await errorPage.waitForSelector('.cs-player-error:not([hidden])', { timeout: 20000 });
      const errorUi = await errorPage.evaluate(() => ({
        text: document.querySelector('.cs-player-error')?.textContent.replace(/\s+/g, ' ').trim() || '',
        source: Boolean(document.querySelector('.cs-player-error [data-player="source"]')),
        retry: Boolean(document.querySelector('.cs-player-error [data-player="reload"]')),
        attempts: (window.__consoleStore?.runtimeLog() || []).filter((item) => item.gameId === 'battle-city').map((item) => item.event),
      }));
      const shown = /could not (reach|load)/i.test(errorUi.text) && errorUi.source && errorUi.retry;
      await shot(errorPage, 'desktop-runtime-error-state', { caption: 'The runtime error state when the launch site cannot be reached' });
      await errorPage.unroute(blockedRoute);
      await errorPage.unroute(checkRoute);
      await errorPage.locator('.cs-player-error [data-player="reload"]').first().click();
      await errorPage.waitForFunction(() => {
        const log = window.__consoleStore?.runtimeLog() || [];
        return log.some((item) => item.gameId === 'battle-city' && item.event === 'loaded');
      }, null, { timeout: 30000 });
      const recovered = await errorPage.evaluate(() => ({
        errorHidden: Boolean(document.querySelector('.cs-player-error')?.hidden),
        loaded: (window.__consoleStore?.runtimeLog() || []).some((item) => item.gameId === 'battle-city' && item.event === 'loaded'),
      }));
      errorStateOk = shown && recovered.errorHidden && recovered.loaded && errorLog.pageErrors.length === 0;
      errorDetail = `error shown=${shown}, retry recovered=${recovered.loaded}, events=${errorUi.attempts.join('/')}`;
    }
  } catch (error) {
    errorDetail = String((error && error.message) || error).slice(0, 300);
  } finally {
    await errorContext.close().catch(() => {});
  }
  record('runtime-error', 'a launch site that cannot be reached shows an honest runtime error with Retry that recovers', errorStateOk, errorDetail);

  // --------------------------------------------------------------- mobile
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'en-US' });
  const mobilePage = await mobileContext.newPage();
  const mobileLog = attachLogs(mobilePage, 'mobile');
  await mobilePage.goto(`${base}/console/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitIndex(mobilePage);
  const mobileWall = await mobilePage.evaluate(() => {
    const rootNode = document.documentElement;
    const firstCard = document.querySelector('.cs-console-card');
    const box = firstCard ? firstCard.getBoundingClientRect() : null;
    return {
      overflow: Math.max(rootNode.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      cardHeight: box ? Math.round(box.height) : 0,
      cards: document.querySelectorAll('.cs-console-card').length,
    };
  });
  record(
    'mobile',
    'the mobile console wall fits the viewport and its console cards stay tappable',
    mobileWall.overflow <= 1 && mobileWall.cardHeight >= 44 && mobileWall.cards === stores.length,
    `overflow ${mobileWall.overflow}px, cards ${mobileWall.cards}/${stores.length}, first card ${mobileWall.cardHeight}px`,
  );
  await shot(mobilePage, 'mobile-wall', { caption: 'Console wall at mobile size' });

  const mobileShotIds = new Set(['ps1', 'nes', 'xbox', 'genesis', 'atari2600', 'pcdesktop', 'steam', 'steamdeck', 'ps5', 'switch2', 'arcade']);
  let mobileStorePassed = 0;
  const mobileStoreProblems = [];
  for (const store of stores) {
    try {
      const result = storeResults.get(store.id);
      await openStore(mobilePage, store, 60000);
      const metrics = await mobilePage.evaluate(() => {
        const rootNode = document.documentElement;
        const rect = (selector) => {
          const node = document.querySelector(selector);
          if (!node) return null;
          const box = node.getBoundingClientRect();
          return { width: Math.round(box.width), height: Math.round(box.height) };
        };
        return {
          overflow: Math.max(rootNode.scrollWidth, document.body.scrollWidth) - window.innerWidth,
          search: rect('[data-search]'),
          sort: rect('[data-sort]'),
          play: rect('.cs-grid [data-play]'),
          back: rect('.cs-back'),
          retry: rect('[data-retry="store"]'),
          ready: Boolean(document.querySelector('.cs-grid')),
          empty: Boolean(document.querySelector('.cs-state--empty')),
        };
      });
      const problems = [];
      if (metrics.overflow > 1) problems.push(`overflow ${metrics.overflow}px`);
      if (!metrics.back || metrics.back.height < 44) problems.push('back control under 44px');
      if (result.games.length > 0) {
        if (!metrics.ready) problems.push('grid missing');
        if (!metrics.search || metrics.search.height < 44) problems.push('search under 44px');
        if (!metrics.sort || metrics.sort.height < 44) problems.push('sort under 44px');
        if (result.games.some((game) => game.canPlay) && (!metrics.play || metrics.play.height < 44)) problems.push('Play under 44px');
      } else {
        if (!metrics.empty) problems.push('empty state missing');
        if (!metrics.retry || metrics.retry.height < 44) problems.push('empty-store action under 44px');
      }
      if (problems.length) mobileStoreProblems.push(`${store.id}: ${problems.join(', ')}`);
      else mobileStorePassed += 1;
      if (mobileShotIds.has(store.id)) {
        await shot(mobilePage, `mobile-store-${store.id}`, { caption: `${store.entry.name} store at mobile size` });
      }
    } catch (error) {
      mobileStoreProblems.push(`${store.id}: ${String((error && error.message) || error).slice(0, 160)}`);
    }
  }
  record(
    'mobile',
    'every console store at mobile size has no overflow and keeps its primary controls at least 44px',
    mobileStorePassed === stores.length,
    `${mobileStorePassed}/${stores.length} stores${mobileStoreProblems.length ? ` — ${mobileStoreProblems.slice(0, 5).join(' | ')}` : ''}`,
  );
  record(
    'mobile',
    'the mobile store session has no page or script errors',
    localErrorCount(mobileLog) === 0,
    `${mobileLog.consoleErrors.length} console, ${mobileLog.pageErrors.length} page, ${mobileLog.failedLocal.length} failed local requests, ${mobileLog.httpLocal.length} local HTTP errors${mobileLog.consoleErrors.length ? ` — ${mobileLog.consoleErrors.slice(0, 2).map((item) => `${item.text} @ ${item.url}`).join(' | ').slice(0, 300)}` : ''}`,
  );

  const mobileDetailGame = uniqueGames.get('battle-city') || playableGames[0];
  const mobileDetailStore = preferredStore(mobileDetailGame);
  let mobileDetailOk = false;
  let mobileDetailMessage = '';
  if (mobileDetailStore) {
    try {
      await openDetail(mobilePage, mobileDetailStore, mobileDetailGame.id, 45000);
      const metrics = await mobilePage.evaluate(() => {
        const rootNode = document.documentElement;
        const rect = (selector) => {
          const node = document.querySelector(selector);
          if (!node) return null;
          const box = node.getBoundingClientRect();
          return { left: Math.round(box.left), width: Math.round(box.width), height: Math.round(box.height) };
        };
        return {
          overflow: Math.max(rootNode.scrollWidth, document.body.scrollWidth) - window.innerWidth,
          sheet: rect('.cs-detail-sheet'),
          close: rect('.cs-detail .cs-close'),
          play: rect('.cs-detail [data-play]'),
        };
      });
      mobileDetailOk = metrics.overflow <= 1
        && metrics.sheet && metrics.sheet.width <= 392 && metrics.sheet.left >= -1
        && metrics.close && metrics.close.height >= 44
        && metrics.play && metrics.play.height >= 44;
      mobileDetailMessage = `overflow ${metrics.overflow}px, sheet ${metrics.sheet ? metrics.sheet.width : 0}px, close ${metrics.close ? metrics.close.height : 0}px, Play ${metrics.play ? metrics.play.height : 0}px`;
      await shot(mobilePage, 'mobile-detail-battle-city', { caption: 'Battle City detail at mobile size' });
    } catch (error) {
      mobileDetailMessage = String((error && error.message) || error).slice(0, 250);
    }
  }
  record('mobile', 'the game detail fits a phone and keeps Close and Play at least 44px', mobileDetailOk, mobileDetailMessage);

  if (multiGame) {
    const ids = gameStoreIds.get(multiGame.id) || [];
    const store = storeById.get(['pcdesktop', 'ps2'].find((id) => ids.includes(id)) || ids[0]);
    if (store) {
      try {
        await openDetail(mobilePage, store, multiGame.id, 45000);
        const metrics = await mobilePage.evaluate(() => {
          const rootNode = document.documentElement;
          const releases = [...document.querySelectorAll('#detail .cs-release')];
          const sheet = document.querySelector('.cs-detail-sheet')?.getBoundingClientRect();
          return {
            overflow: Math.max(rootNode.scrollWidth, document.body.scrollWidth) - window.innerWidth,
            releases: releases.length,
            sheetWidth: sheet ? Math.round(sheet.width) : 0,
          };
        });
        record(
          'mobile',
          'a multi-platform detail lists every release without overflowing a phone',
          metrics.overflow <= 1 && metrics.sheetWidth <= 392 && metrics.releases === multiGame.platformReleases.length,
          `overflow ${metrics.overflow}px, sheet ${metrics.sheetWidth}px, releases ${metrics.releases}/${multiGame.platformReleases.length}`,
        );
        await shot(mobilePage, 'mobile-detail-multi-platform', { caption: `${multiGame.title} detail at mobile size` });
      } catch (error) {
        record('mobile', 'a multi-platform detail lists every release without overflowing a phone', false, String((error && error.message) || error).slice(0, 250));
      }
    }
  }
  await mobileContext.close().catch(() => {});

  const mobileLaunchIds = ['2048', 'battle-city', 'river-raid', 'pac-man', 'hextris', 'hexgl'].filter((id) => uniqueGames.has(id));
  for (const id of mobileLaunchIds) {
    const game = uniqueGames.get(id);
    const store = preferredStore(game);
    if (!store) continue;
    const entry = await launchGame(game, store, { mobile: true });
    record(
      'mobile-runtime',
      `${game.title} launches inside the ${store.entry.name} runtime at mobile size`,
      entry.status === 'passed',
      `${entry.surface ? `canvas ${entry.surface.canvases}, svg ${entry.surface.svgs}, app ${entry.surface.apps}` : 'no surface'}${entry.fallback ? ', TLS fallback' : ''}${entry.problems.length ? ` — ${entry.problems.join('; ').slice(0, 400)}` : ''}`,
    );
  }

  // ------------------------------------------------------------- artwork
  const coverReport = await validateImages(coverUrls);
  const screenshotReport = await validateImages(screenshotUrls);
  imageAudits.push({
    covers: { total: coverReport.total, checked: coverReport.checked, failed: coverReport.results.filter((item) => !item.ok), results: coverReport.results },
    screenshots: { total: screenshotReport.total, checked: screenshotReport.checked, failed: screenshotReport.results.filter((item) => !item.ok), results: screenshotReport.results },
    generatedCovers: uniqueGames.size - uniqueArchiveCovers,
  });
  const coverFailed = coverReport.results.filter((item) => !item.ok).length;
  const shotFailed = screenshotReport.results.filter((item) => !item.ok).length;
  record(
    'artwork',
    'every archive cover image and game screenshot loads; cards without one use a generated metadata cover',
    coverFailed === 0 && shotFailed === 0,
    `${uniqueArchiveCovers} archive cover images, ${uniqueGames.size - uniqueArchiveCovers} generated covers, ${coverFailed} failed cover images, ${shotFailed} failed screenshots${coverReport.total > coverReport.checked || screenshotReport.total > screenshotReport.checked ? ', capped at 200 each' : ''}`,
  );

  await fsp.writeFile(path.join(evidenceDir, 'stores.json'), JSON.stringify(storeAudits, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'launch-logs.json'), JSON.stringify(launchAudits, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'details.json'), JSON.stringify(detailAudits, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'mobile.json'), JSON.stringify({ wall: mobileWall, stores: mobileStorePassed, failures: mobileStoreProblems, launches: launchAudits.filter((item) => item.mode === 'mobile') }, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'images.json'), JSON.stringify(imageAudits, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'page-logs.json'), JSON.stringify(pageLogs, null, 2));

  const summary = {
    generatedAt: new Date().toISOString(),
    repository: archiveLinks(),
    base,
    archiveApi: apiBase,
    codes: {
      consoles: catalog.consoles.length,
      archivePlatforms: registry.platforms.length,
      archiveOnlyPlatforms: index.archiveOnly.length,
      stores: stores.length,
      uniqueGames: uniqueGames.size,
      playableHtmlGames: playableGames.length,
      unavailableGames: nonPlayableGames.length,
      statusCounts,
      archiveCoverImages: uniqueArchiveCovers,
      generatedCovers: uniqueGames.size - uniqueArchiveCovers,
    },
    checks,
    passed: checks.filter((item) => item.status === 'PASS').length,
    failed: checks.filter((item) => item.status === 'FAIL').length,
    storeAudits,
    launchAudits,
    detailAudits,
    mobileAudits,
    imageAudits,
    screenshots,
  };
  await fsp.writeFile(path.join(evidenceDir, 'acceptance-evidence.json'), JSON.stringify(summary, null, 2));
  const reportLines = [
    '# Console Store Acceptance Evidence',
    '',
    `Generated: ${summary.generatedAt}`,
    `Base: ${base}`,
    `Archive API: ${apiBase}`,
    `Checks: ${summary.passed} passed, ${summary.failed} failed`,
    '',
    ...checks.map((item) => `- ${item.status} [${item.phase}] ${item.name} — ${item.detail}`),
    '',
    '## Launches',
    '',
    ...launchAudits.map((item) => `- ${item.mode} ${item.gameId}: ${item.status}${item.problems.length ? ` — ${item.problems.join('; ')}` : ''}`),
  ];
  await fsp.writeFile(path.join(evidenceDir, 'summary.md'), `${reportLines.join('\n')}\n`);
  summaryWritten = true;
  console.log(`[acceptance] ${summary.passed} passed, ${summary.failed} failed`);
  process.exitCode = summary.failed === 0 ? 0 : 1;
}

let exitCode = 1;
let summaryWritten = false;
try {
  await main();
  exitCode = checks.some((item) => item.status === 'FAIL') ? 1 : 0;
} catch (error) {
  record('acceptance', 'the acceptance audit ran to its end', false, String((error && error.stack) || error).slice(0, 1200));
  exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  if (!checks.length) {
    const failed = { phase: 'acceptance', name: 'no checks ran', status: 'FAIL', detail: '' };
    checks.push(failed);
  }
  try {
    if (!summaryWritten) {
      await fsp.writeFile(path.join(evidenceDir, 'acceptance-evidence.json'), JSON.stringify({
        generatedAt: new Date().toISOString(),
        base,
        archiveApi: apiBase,
        checks,
        passed: checks.filter((item) => item.status === 'PASS').length,
        failed: checks.filter((item) => item.status === 'FAIL').length,
        storeAudits,
        launchAudits,
        detailAudits,
        imageAudits,
        screenshots,
      }, null, 2));
      await fsp.writeFile(path.join(evidenceDir, 'summary.md'), `# Console Store Acceptance Evidence\n\n- ${checks.filter((item) => item.status === 'PASS').length} passed, ${checks.filter((item) => item.status === 'FAIL').length} failed\n- ${new Date().toISOString()}\n\n${checks.map((item) => `- ${item.status} [${item.phase}] ${item.name}${item.detail ? ` — ${item.detail}` : ''}`).join('\n')}\n`);
    }
  } catch (error) {
    /* best effort */
  }
  process.exit(exitCode);
}
