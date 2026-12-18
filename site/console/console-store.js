// AIGAMERIA — Universal Console Stores.
//
// One page: pick a console, and its own store opens with the games that
// console actually has in the AIGAMERIA HTML5 Game Archive and Universal
// Gaming Runtime catalog. The archive is read live; no game list lives here.
// A verified HTML port gets a Play button that launches the real game in the
// runtime; an unavailable port says why and never pretends.

import {
  loadConsoleIndex,
  loadConsoleStore,
  configureArchive,
  retryArchive,
  archiveLinks,
  archiveBase,
  findConsoleEntry,
  storeTitle,
  entryMeta,
  platformMetaLine,
  browserTrackLabel,
  statusMeta,
  gameArtwork,
  formatCount,
  prettyGenre,
  normalize,
} from './archive-api.js?v=1';
import { esc, consoleWordmark, consoleBannerStyle, coverStyle } from './console-logos.js?v=1';
import { createRuntimePlayer, runtimeLog } from './runtime-player.js?v=1';

const SORTS = [
  { value: 'featured', label: 'Featured first' },
  { value: 'title-asc', label: 'Title A to Z' },
  { value: 'title-desc', label: 'Title Z to A' },
  { value: 'year-desc', label: 'Newest first' },
  { value: 'year-asc', label: 'Oldest first' },
];

const AVAILABILITY = [
  { value: 'all', label: 'All games' },
  { value: 'playable', label: 'Playable now' },
  { value: 'pending', label: 'Needs files or testing' },
  { value: 'unavailable', label: 'Research or unavailable' },
];

const state = {
  index: null,
  indexLoading: true,
  indexError: '',
  route: { view: 'wall', kind: '', id: '', gameId: '' },
  store: null,
  shownGames: [],
  filters: { query: '', genre: 'All', sort: 'featured', availability: 'all' },
  detailGame: null,
  detailFocus: null,
  requestToken: 0,
  player: null,
  lastLaunch: null,
};

let root = null;
let detailRoot = null;
let playerRoot = null;
let toastRoot = null;
let toastTimer = 0;

function hasDom() {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

function toast(text) {
  if (!toastRoot) return;
  toastRoot.textContent = text;
  toastRoot.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastRoot.hidden = true;
  }, 2800);
}

function lockScroll(locked) {
  if (!document || !document.documentElement) return;
  document.documentElement.classList.toggle('cs-locked', locked);
}

function parseRoute() {
  const raw = String(window.location.hash || '').replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch (error) {
      return part;
    }
  });
  if (parts[0] === 'console' && parts[1]) {
    return { view: 'store', kind: 'console', id: parts[1], gameId: parts[2] === 'game' && parts[3] ? parts[3] : '' };
  }
  if (parts[0] === 'archive' && parts[1]) {
    return { view: 'store', kind: 'archive', id: parts[1], gameId: parts[2] === 'game' && parts[3] ? parts[3] : '' };
  }
  return { view: 'wall', kind: '', id: '', gameId: '' };
}

function storeHash(kind, id) {
  // The full path, not only a fragment: a link opened in a new tab keeps its
  // trailing slash and its route on every host, and in the page it is the
  // same document, so the store opens without a reload.
  return `/console/#/${kind === 'archive' ? 'archive' : 'console'}/${encodeURIComponent(id)}`;
}

function detailHash(kind, id, gameId) {
  return `${storeHash(kind, id)}/game/${encodeURIComponent(gameId)}`;
}

function currentStoreEntry(route) {
  if (!state.index || !route || route.view !== 'store') return null;
  if (route.kind === 'archive') {
    return state.index.archiveOnly.find((entry) => entry.archivePlatformId === route.id) || null;
  }
  return findConsoleEntry(state.index, route.id);
}

function pill(status) {
  return `<span class="cs-pill cs-pill--${esc(status.tone || 'pending')}">${esc(status.short || status.label || 'Not verified')}</span>`;
}

function titleYear(game) {
  if (game.year != null) return String(game.year);
  return 'Year not stated';
}

function yearForSort(game) {
  const year = Number(game.year);
  return Number.isFinite(year) && year > 0 ? year : 0;
}

function searchable(game) {
  return game.searchText || '';
}

function filteredGames(result, filters = state.filters) {
  const query = filters.query.trim().toLowerCase();
  const list = result.games.filter((game) => {
    if (filters.genre !== 'All' && game.category !== filters.genre) return false;
    if (filters.availability !== 'all' && game.availability !== filters.availability) return false;
    if (query && !searchable(game).includes(query)) return false;
    return true;
  });
  const sorted = list.slice();
  const sort = filters.sort;
  if (sort === 'title-asc') {
    sorted.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sort === 'title-desc') {
    sorted.sort((a, b) => b.title.localeCompare(a.title));
  } else if (sort === 'year-desc') {
    sorted.sort((a, b) => yearForSort(b) - yearForSort(a) || a.title.localeCompare(b.title));
  } else if (sort === 'year-asc') {
    sorted.sort((a, b) => {
      const ya = yearForSort(a);
      const yb = yearForSort(b);
      if (!ya && !yb) return a.title.localeCompare(b.title);
      if (!ya) return 1;
      if (!yb) return -1;
      return ya - yb || a.title.localeCompare(b.title);
    });
  } else {
    sorted.sort((a, b) => Number(b.canPlay) - Number(a.canPlay) || yearForSort(b) - yearForSort(a) || a.title.localeCompare(b.title));
  }
  return sorted;
}

function categoryCounts(result) {
  const counts = new Map();
  for (const game of result.games) counts.set(game.category, (counts.get(game.category) || 0) + 1);
  return counts;
}

function availabilityCounts(result) {
  const counts = { all: result.games.length, playable: 0, pending: 0, unavailable: 0 };
  for (const game of result.games) {
    if (counts[game.availability] !== undefined) counts[game.availability] += 1;
    else counts.pending += 1;
  }
  return counts;
}

// ------------------------------------------------------------------ views

function renderBoot(message) {
  if (!root) return;
  root.innerHTML = `
    <div class="cs-boot" role="status">
      <span class="cs-wordmark">AIGAMERIA</span>
      <span class="cs-boot-line">${esc(message || 'Reading the console catalog\u2026')}</span>
      <span class="cs-spinner cs-spinner--large" aria-hidden="true"></span>
    </div>`;
}

function renderFatal() {
  if (!root) return;
  const links = archiveLinks();
  root.innerHTML = `
    <section class="cs-fatal" role="alert">
      <span class="cs-wordmark">AIGAMERIA</span>
      <h1>The console catalog could not be read</h1>
      <p>${esc(state.indexError || 'The console catalog did not answer.')}</p>
      <p>This page needs <code>console-catalog.json</code> beside it. No console is listed until it answers.</p>
      <div class="cs-actions">
        <button class="cs-btn cs-btn--primary" type="button" data-retry="index">Try again</button>
        <a class="cs-btn" href="${esc(links.repoUrl)}" target="_blank" rel="noopener noreferrer">Game archive on GitHub</a>
      </div>
    </section>`;
}

function summaryStats(index) {
  const covered = new Set(index.consoles.flatMap((entry) => entry.archivePlatformIds || []));
  const platforms = (index.archivePlatforms || []).filter((platform) => covered.has(platform.id));
  let gameEntries = 0;
  let htmlEntries = 0;
  let playableEntries = 0;
  for (const platform of platforms) {
    const stats = platform.stats || {};
    gameEntries += Number(stats.game_count) || 0;
    htmlEntries += Number(stats.web_port_count) || 0;
    playableEntries += Number(stats.browser_playable_web_ports) || 0;
  }
  return {
    consoles: index.consoles.length,
    archiveOnly: index.archiveOnly.length,
    stores: index.consoles.length + index.archiveOnly.length,
    platforms: (index.archivePlatforms || []).length,
    coveredPlatforms: platforms.length,
    gameEntries,
    htmlEntries,
    playableEntries,
  };
}

function consoleCard(entry) {
  const platforms = entry.archivePlatforms || [];
  const names = platforms.map((platform) => platform.name || platform.id);
  const meta = [entry.maker, entry.year, entry.familyLabel].filter(Boolean).join(' \u00b7 ');
  const archiveLine = platforms.length
    ? `Archive: ${names.join(' / ')}`
    : 'Not in the archive platform registry yet';
  const counts = platforms.length
    ? `${formatCount(entry.archiveGameCount)} game records \u00b7 ${formatCount(entry.archivePlayableCount)} verified HTML`
    : 'Opens an honest empty store';
  return `<a class="cs-console-card" data-console-id="${esc(entry.id)}" href="${esc(storeHash('console', entry.id))}" style="--accent:${esc(entry.accent || '#5c8dff')}" aria-label="${esc(entry.name)} store">
    <span class="cs-console-glow" aria-hidden="true"></span>
    <span class="cs-console-top">${consoleWordmark(entry)}</span>
    <strong class="cs-console-name">${esc(entry.name)}</strong>
    <span class="cs-console-meta">${esc(meta)}</span>
    <span class="cs-console-archive">${esc(archiveLine)}</span>
    <span class="cs-console-counts${platforms.length ? '' : ' is-empty'}">${esc(counts)}</span>
  </a>`;
}

function archiveOnlyCard(entry) {
  const platform = (entry.archivePlatforms || [])[0] || {};
  const stats = platform.stats || {};
  const meta = [platform.manufacturer, platform.release_year, platform.generation != null ? `Generation ${platform.generation}` : ''].filter(Boolean).join(' \u00b7 ');
  return `<a class="cs-console-card cs-console-card--archive" data-archive-id="${esc(platform.id)}" href="${esc(storeHash('archive', platform.id))}" style="--accent:${esc(entry.accent || '#c9a6ff')}">
    <span class="cs-console-glow" aria-hidden="true"></span>
    <span class="cs-console-top">${consoleWordmark(entry)}<span class="cs-tag">Platform</span></span>
    <strong class="cs-console-name">${esc(platform.name || entry.name)}</strong>
    <span class="cs-console-meta">${esc(meta || 'Archive platform')}</span>
    <span class="cs-console-archive">${esc(browserTrackLabel(platform.browser_track))}</span>
    <span class="cs-console-counts">${esc(formatCount(stats.game_count))} game records \u00b7 ${esc(formatCount(stats.browser_playable_web_ports))} verified HTML</span>
  </a>`;
}

function renderWall() {
  const index = state.index;
  if (!index) {
    renderBoot();
    return;
  }
  const links = archiveLinks();
  const stats = summaryStats(index);
  const platformError = index.platformError
    ? `<div class="cs-alert" role="alert">
        <p><strong>The archive platform registry did not answer.</strong> ${esc(index.platformError)} The consoles below still open, and each store asks the archive again.</p>
        <button class="cs-btn" type="button" data-retry="index">Retry the archive</button>
      </div>`
    : '';
  const sections = index.families
    .map(({ family, consoles }) => `<section class="cs-family" style="--accent:${esc(family.accent || '#5c8dff')}" aria-labelledby="cs-family-${esc(family.id)}">
        <header class="cs-family-head">
          <h2 id="cs-family-${esc(family.id)}">${esc(family.label)}</h2>
          <span>${esc(consoles.length)} ${consoles.length === 1 ? 'console' : 'consoles'}</span>
        </header>
        <div class="cs-console-grid">${consoles.map(consoleCard).join('')}</div>
      </section>`)
    .join('');
  const archiveSection = index.archiveOnly.length
    ? `<section class="cs-family cs-family--archive" aria-labelledby="cs-family-archive">
        <header class="cs-family-head">
          <h2 id="cs-family-archive">Archive platforms without a catalog console</h2>
          <span>${esc(index.archiveOnly.length)} ${index.archiveOnly.length === 1 ? 'platform' : 'platforms'}</span>
        </header>
        <p class="cs-family-note">These platforms are registered in the AIGAMERIA HTML5 Game Archive, not in the console catalog, so no game is dropped: every one has its own store too.</p>
        <div class="cs-console-grid">${index.archiveOnly.map(archiveOnlyCard).join('')}</div>
      </section>`
    : '';
  root.innerHTML = `
    <header class="cs-top">
      <a class="cs-brand" href="/" aria-label="AIGAMERIA hub"><span class="cs-wordmark">AIGAMERIA</span></a>
      <span class="cs-top-tag">Universal Console Stores</span>
      <a class="cs-top-link" href="/">Hub</a>
    </header>
    <main class="cs-main">
      <section class="cs-intro">
        <p class="cs-kicker">One store for every console</p>
        <h1>Pick a console.<br><span>Its own store is already the archive.</span></h1>
        <p class="cs-lead">Every console in the AIGAMERIA console catalog opens its own storefront. Each store is read live from the AIGAMERIA HTML5 Game Archive and mapped to the Universal Gaming Runtime catalog: only that console's games appear, every HTML port says whether it is verified, and Play launches the real game.</p>
        <div class="cs-summary" aria-label="Catalog summary">
          <div class="cs-stat"><strong>${formatCount(stats.stores)}</strong><span>stores open</span></div>
          <div class="cs-stat"><strong>${formatCount(stats.platforms)}</strong><span>archive platforms</span></div>
          <div class="cs-stat"><strong>${formatCount(stats.coveredPlatforms)}</strong><span>matched to consoles</span></div>
          <div class="cs-stat"><strong>${formatCount(stats.gameEntries)}</strong><span>platform game records</span></div>
          <div class="cs-stat cs-stat--accent"><strong>${formatCount(stats.playableEntries)}</strong><span>verified HTML entries</span></div>
        </div>
        <p class="cs-source-line">Read live at ${esc(new Date().toLocaleString())} from <a href="${esc(links.repoUrl)}" target="_blank" rel="noopener noreferrer">the AIGAMERIA HTML5 Game Archive</a> · <a href="${esc(links.runtimeDocs)}" target="_blank" rel="noopener noreferrer">Universal Gaming Runtime catalog</a>. No game list is stored in this page.</p>
      </section>
      ${platformError}
      <section class="cs-console-wall" aria-label="Consoles">
        ${sections}
        ${archiveSection}
      </section>
      <footer class="cs-foot">
        <p><strong>AIGAMERIA Universal Console Stores</strong> · ${formatCount(stats.consoles)} catalog consoles and ${formatCount(stats.archiveOnly)} archive-only platforms.</p>
        <p>Catalog API <code>${esc(archiveBase())}</code> · nothing is invented to fill an empty store.</p>
      </footer>
    </main>`;
}

function storeHeader(entry, backHash) {
  const meta = entryMeta(entry);
  return `<header class="cs-top cs-top--store" style="--accent:${esc(entry.accent || '#5c8dff')}">
    <a class="cs-back" href="${esc(backHash)}" aria-label="Back to all consoles">\u2190 <span>Consoles</span></a>
    <span class="cs-top-identity">${consoleWordmark(entry)}<span class="cs-top-meta">${esc(meta)}</span></span>
    <button class="cs-top-link cs-top-btn" type="button" data-retry="store">Refresh</button>
  </header>`;
}

function runtimeSummary(runtime) {
  if (!runtime) return '';
  if (runtime.error) {
    return `<p class="cs-runtime-line is-warn"><strong>Runtime catalog:</strong> could not be read (${esc(runtime.error)}). The archive's own HTML status below is still real.</p>`;
  }
  if (!runtime.entries.length) {
    return `<p class="cs-runtime-line"><strong>Runtime catalog:</strong> no matching core is recorded for this console yet.</p>`;
  }
  const verified = runtime.verified;
  const adapters = runtime.browserAdapters;
  return `<p class="cs-runtime-line"><strong>Runtime catalog:</strong> ${esc(formatCount(runtime.entries.length))} matching ${runtime.entries.length === 1 ? 'core' : 'cores'} of ${esc(formatCount(runtime.total))} · ${esc(formatCount(verified))} runtime-verified on a native platform · ${esc(formatCount(adapters))} with a browser adapter. Verified HTML execution here comes from the archive's own browser probes.</p>`;
}

function platformSourceLinks(result) {
  const links = archiveLinks();
  const files = (result.archivePlatforms || [])
    .map((platform) => `<a href="${esc(links.blobRoot)}api/v1/platforms/${encodeURIComponent(platform.id)}.json" target="_blank" rel="noopener noreferrer">${esc(platform.name || platform.id)}</a>`)
    .join(' \u00b7 ');
  return `<span>${files ? `Archive files: ${files}` : 'Archive platform: none'} \u00b7 <a href="${esc(links.runtimeDocs)}" target="_blank" rel="noopener noreferrer">Runtime catalog</a></span>`;
}

function renderStoreShell(entry, result, body, extraHead = '') {
  const platforms = result ? result.archivePlatforms || [] : [];
  const stats = result ? result.platformStats : null;
  const statChips = [];
  if (result) {
    statChips.push(`${formatCount(result.games.length)} games`);
    statChips.push(`${formatCount(result.games.filter((game) => game.canPlay).length)} playable HTML games`);
    if (stats) statChips.push(`${formatCount(stats.web_port_count)} HTML entries`);
    statChips.push(`${formatCount(result.categories.length)} genres`);
  }
  const platformLine = platforms.length
    ? platforms.map((platform) => `${platform.name} (${browserTrackLabel(platform.browser_track)})`).join(' \u00b7 ')
    : 'No archive platform entry yet';
  const platformNotes = platforms.map((platform) => String(platform.notes || '').trim()).filter(Boolean);
  return `${storeHeader(entry, '/console/#/')}
    <main class="cs-main cs-main--store">
      <section class="cs-hero" style="${esc(consoleBannerStyle(entry))}" aria-label="${esc(entry.name)} store">
        <div class="cs-hero-glow" aria-hidden="true"></div>
        <div class="cs-hero-copy">
          <p class="cs-kicker">${esc(entry.familyLabel || 'Console')} store</p>
          <h1>${esc(entry.name)}<span>Store</span></h1>
          <p class="cs-hero-meta">${esc(entryMeta(entry))}</p>
          <p class="cs-hero-platform">${esc(platformLine)}</p>
          <div class="cs-chips">${statChips.map((chip) => `<span class="cs-chip cs-chip--stat">${esc(chip)}</span>`).join('')}</div>
          ${platformNotes.length ? `<p class="cs-hero-note">${esc(platformNotes.join(' '))}</p>` : ''}
          ${result ? runtimeSummary(result.runtime) : ''}
          <p class="cs-source-line">${platformSourceLinks(result || { archivePlatforms: [] })}</p>
        </div>
        <div class="cs-hero-mark" aria-hidden="true">${consoleWordmark(entry)}</div>
      </section>
      ${extraHead}
      ${body}
      <footer class="cs-foot">
        <p><strong>${esc(storeTitle(entry))}</strong> · read live from the AIGAMERIA archive at ${esc(new Date().toLocaleString())}.</p>
        <p>Catalog API <code>${esc(archiveBase())}</code> · no fixture, no invented game.</p>
      </footer>
    </main>`;
}

function renderStoreLoading(entry) {
  const body = `<section class="cs-state" role="status" aria-live="polite">
      <span class="cs-spinner cs-spinner--large" aria-hidden="true"></span>
      <h2>Reading the ${esc(entry.name)} archive</h2>
      <p>Asking the AIGAMERIA HTML5 Game Archive for this console's platform and every matching HTML port.</p>
      <div class="cs-skeleton-grid" aria-hidden="true">${Array.from({ length: 8 }).map(() => '<span class="cs-skeleton"></span>').join('')}</div>
    </section>`;
  root.innerHTML = renderStoreShell(entry, null, body);
}

function renderStoreError(entry, message) {
  const links = archiveLinks();
  const body = `<section class="cs-state cs-state--error" role="alert">
      <p class="cs-kicker">Archive read failed</p>
      <h2>This store could not be read</h2>
      <p>${esc(message)}</p>
      <p>The store shows no games until the archive answers. Retry reads it again; a failed read is never filled with fixtures.</p>
      <div class="cs-actions">
        <button class="cs-btn cs-btn--primary" type="button" data-retry="store">Retry the archive</button>
        <a class="cs-btn" href="${esc(links.repoUrl)}" target="_blank" rel="noopener noreferrer">Open the game archive</a>
      </div>
    </section>`;
  root.innerHTML = renderStoreShell(entry, null, body);
}

function emptyStoreBody(entry, result) {
  const links = archiveLinks();
  const platforms = result.archivePlatforms || [];
  const notes = platforms.map((platform) => String(platform.notes || '').trim()).filter(Boolean);
  const platformList = platforms.length
    ? `<dl class="cs-facts">
        ${platforms.map((platform) => `<div><dt>${esc(platform.name)}</dt><dd>${esc(platformMetaLine(platform) || browserTrackLabel(platform.browser_track))}</dd></div>`).join('')}
      </dl>`
    : '';
  return `<section class="cs-state cs-state--empty" role="status">
      <p class="cs-kicker">${platforms.length ? '0 matching games' : 'Not in the archive yet'}</p>
      <h2>${esc(entry.name)} has no games in the archive yet</h2>
      <p>${esc(result.note)}</p>
      ${notes.length ? `<p class="cs-empty-note">${esc(notes.join(' '))}</p>` : ''}
      ${platformList}
      <div class="cs-actions">
        <button class="cs-btn" type="button" data-retry="store">Read the archive again</button>
        <a class="cs-btn" href="${esc(links.repoUrl)}" target="_blank" rel="noopener noreferrer">Game archive on GitHub</a>
      </div>
    </section>`;
}

function renderStoreEmpty(entry, result) {
  root.innerHTML = renderStoreShell(entry, result, emptyStoreBody(entry, result));
}

function gameCard(game, entry, kind, id) {
  const art = gameArtwork(game);
  const cover = coverStyle(game, entry);
  const coverMarkup = art.cover
    ? `<img class="cs-card-art" src="${esc(art.cover)}" alt="${esc(art.alt)}" loading="lazy" decoding="async">`
    : `<div class="cs-card-art cs-card-art--gen cs-motif--${esc(cover.motif)}" style="${esc(cover.style)}" role="img" aria-label="${esc(art.alt)}">
        <span class="cs-card-gen-initials" aria-hidden="true">${esc((game.title || '?').slice(0, 2).toUpperCase())}</span>
      </div>`;
  const platforms = game.platformNames || [];
  const shownPlatforms = platforms.slice(0, 3).map((name) => `<span class="cs-chip cs-chip--platform">${esc(name)}</span>`).join('');
  const more = platforms.length > 3 ? `<span class="cs-chip cs-chip--more">+${platforms.length - 3}</span>` : '';
  const original = (game.platformReleases || []).find((release) => release.isOriginal);
  const originalChip = original ? `<span class="cs-chip cs-chip--original">Original: ${esc(original.platformName)}</span>` : '';
  const play = game.canPlay
    ? `<button class="cs-play" type="button" data-play="${esc(game.id)}" data-port="${esc(String(game.playablePort.index))}" aria-label="Play ${esc(game.title)} in the HTML runtime">Play</button>`
    : `<span class="cs-play cs-play--off" aria-label="${esc(game.status.short)}">${esc(game.status.label)}</span>`;
  const desc = game.description
    ? `<p class="cs-card-desc">${esc(game.description)}</p>`
    : `<p class="cs-card-desc is-muted">No description in the archive yet.</p>`;
  const detailLink = detailHash(kind, id, game.id);
  return `<article class="cs-card" data-game-id="${esc(game.id)}" data-status="${esc(game.statusKey)}" data-playable="${game.canPlay ? 'yes' : 'no'}" data-platforms="${esc((game.storePlatforms || []).join(','))}">
    <div class="cs-card-art-wrap">${coverMarkup}<span class="cs-card-pill">${pill(game.status)}</span></div>
    <div class="cs-card-body">
      <h3 class="cs-card-title"><a href="${esc(detailLink)}" data-detail="${esc(game.id)}">${esc(game.title)}</a></h3>
      <p class="cs-card-meta">${esc(titleYear(game))} \u00b7 ${esc(game.genre || 'Genre not stated')}</p>
      ${desc}
      <div class="cs-card-chips">${originalChip}${shownPlatforms}${more}</div>
      <div class="cs-card-actions">${play}<a class="cs-detail-link" href="${esc(detailLink)}" data-detail="${esc(game.id)}">Details</a></div>
    </div>
  </article>`;
}

function storeBody(result) {
  const genres = ['All', ...result.categories];
  const genreChips = genres
    .map((name) => `<button class="cs-chip-btn" type="button" role="tab" data-genre="${esc(name)}" aria-selected="${name === state.filters.genre}">${esc(name)}</button>`)
    .join('');
  const availability = availabilityCounts(result);
  const availabilityHtml = AVAILABILITY
    .map((option) => `<button class="cs-chip-btn cs-chip-btn--avail" type="button" data-availability="${esc(option.value)}" aria-pressed="${option.value === state.filters.availability}">${esc(option.label)} <span>${esc(formatCount(availability[option.value] || 0))}</span></button>`)
    .join('');
  const sortOptions = SORTS.map((option) => `<option value="${esc(option.value)}"${option.value === state.filters.sort ? ' selected' : ''}>${esc(option.label)}</option>`).join('');
  const genreCounts = categoryCounts(result);
  const total = result.games.length;
  return `<section class="cs-controls" aria-label="Search, filter and sort">
      <div class="cs-controls-row">
        <label class="cs-search">
          <span class="cs-search-label">Search this store</span>
          <input class="cs-search-input" type="search" data-search placeholder="Search ${esc(result.entry.name)} games" value="${esc(state.filters.query)}" autocomplete="off" spellcheck="false" aria-label="Search games in this store">
        </label>
        <label class="cs-sort">
          <span class="cs-sort-label">Sort</span>
          <select class="cs-sort-select" data-sort aria-label="Sort games">${sortOptions}</select>
        </label>
      </div>
      <div class="cs-controls-row cs-controls-row--chips">
        <div class="cs-chip-scroll" role="tablist" aria-label="Filter by genre">${genreChips}</div>
        <div class="cs-chip-scroll" role="group" aria-label="Filter by availability">${availabilityHtml}</div>
      </div>
      <p class="cs-count" role="status" aria-live="polite">Showing <strong>${esc(formatCount(total))}</strong> of <strong>${esc(formatCount(total))}</strong> games in ${esc(result.entry.name)} \u00b7 ${esc(result.archivePlatforms.map((platform) => platform.name).join(' / '))}</p>
    </section>
    <section class="cs-results" aria-label="${esc(result.entry.name)} games">
      <div class="cs-grid" data-grid></div>
    </section>`;
}

function paintStore() {
  if (!state.store || state.store.status !== 'ready' || !root) return;
  const result = state.store.result;
  const entry = state.store.entry;
  const shown = filteredGames(result);
  state.shownGames = shown;
  const grid = root.querySelector('[data-grid]');
  const count = root.querySelector('.cs-count');
  const query = state.filters.query.trim();
  const genreOn = state.filters.genre !== 'All';
  const availabilityOn = state.filters.availability !== 'all';
  if (count) {
    const filters = [query ? `search \u201c${query}\u201d` : '', genreOn ? `genre ${state.filters.genre}` : '', availabilityOn ? `availability ${state.filters.availability}` : ''].filter(Boolean);
    count.innerHTML = `Showing <strong>${esc(formatCount(shown.length))}</strong> of <strong>${esc(formatCount(result.games.length))}</strong> games in ${esc(entry.name)}${filters.length ? ` \u00b7 ${esc(filters.join(' \u00b7 '))}` : ''} \u00b7 ${esc(result.archivePlatforms.map((platform) => platform.name).join(' / '))}`;
  }
  if (grid) {
    if (!shown.length) {
      grid.innerHTML = `<div class="cs-noresult" role="status">
        <p class="cs-noresult-title">No games match these filters</p>
        <p class="cs-noresult-text">${esc(result.games.length)} games are in this store; none match ${esc([query ? `\u201c${query}\u201d` : '', genreOn ? state.filters.genre : '', availabilityOn ? state.filters.availability : ''].filter(Boolean).join(' \u00b7 ') || 'the current filters')}.</p>
        <button class="cs-btn cs-btn--primary" type="button" data-clear-filters>Clear filters</button>
      </div>`;
    } else {
      const kind = state.route.kind === 'archive' ? 'archive' : 'console';
      const id = state.route.kind === 'archive' ? state.route.id : entry.id;
      grid.innerHTML = shown.map((game) => gameCard(game, entry, kind, id)).join('');
    }
  }
  root.querySelectorAll('[data-genre]').forEach((button) => {
    const on = button.dataset.genre === state.filters.genre;
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-selected', String(on));
  });
  root.querySelectorAll('[data-availability]').forEach((button) => {
    const on = button.dataset.availability === state.filters.availability;
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', String(on));
  });
  const sort = root.querySelector('[data-sort]');
  if (sort && sort.value !== state.filters.sort) sort.value = state.filters.sort;
  const search = root.querySelector('[data-search]');
  if (search && document.activeElement !== search && search.value !== state.filters.query) search.value = state.filters.query;
  window.__consoleStoreSnapshot = snapshot();
}

function renderStore() {
  if (!state.store || !root) return;
  const { entry, result } = state.store;
  if (state.store.status === 'empty') {
    renderStoreEmpty(entry, result);
    return;
  }
  root.innerHTML = renderStoreShell(entry, result, storeBody(result));
  paintStore();
  const search = root.querySelector('[data-search]');
  if (search) search.focus({ preventScroll: true });
}

// ----------------------------------------------------------------- detail

function runtimeDetailList(game, entry, result) {
  if (!result.runtime) return '';
  if (result.runtime.error) {
    return `<p class="cs-note">The Universal Gaming Runtime catalog could not be read (${esc(result.runtime.error)}). No runtime core is claimed for this game.</p>`;
  }
  if (!result.runtime.entries.length) {
    return `<p class="cs-note">No matching core is recorded in the Universal Gaming Runtime catalog for ${esc(entry.name)}. Its HTML availability comes only from the archive's web-port evidence above.</p>`;
  }
  const rows = result.runtime.entries
    .slice(0, 24)
    .map((runtime) => {
      const systems = (runtime.supported_systems || []).map((system) => `<span class="cs-chip cs-chip--platform">${esc(system)}</span>`).join('');
      const verified = (runtime.runtime_verified_platforms || []).length
        ? runtime.runtime_verified_platforms.join(', ')
        : 'none';
      return `<li class="cs-runtime-item">
        <div class="cs-runtime-head"><strong>${esc(runtime.display_name || runtime.runtime_id)}</strong><span class="cs-tag">${esc(runtime.adapter_status || 'NOT_IMPLEMENTED')}</span></div>
        <p class="cs-runtime-meta">Build: ${esc(runtime.build_status || 'NOT_PROBED')} \u00b7 Runtime verified on: ${esc(verified)} \u00b7 Browser adapter: ${runtime.browser_adapter_implemented ? 'implemented' : 'not implemented'}</p>
        <p class="cs-runtime-meta">License: ${esc(runtime.license_identifier || 'UNVERIFIED')} (${esc(runtime.license_classification || 'REVIEW_REQUIRED')})</p>
        ${systems ? `<div class="cs-chips">${systems}</div>` : ''}
      </li>`;
    })
    .join('');
  const more = result.runtime.entries.length > 24 ? `<p class="cs-note">Showing the first 24 of ${esc(formatCount(result.runtime.entries.length))} matching runtime catalog entries.</p>` : '';
  return `<details class="cs-fold">
    <summary>Universal Gaming Runtime catalog \u00b7 ${esc(formatCount(result.runtime.entries.length))} matching ${result.runtime.entries.length === 1 ? 'core' : 'cores'} \u00b7 ${esc(formatCount(result.runtime.browserAdapters))} with a browser adapter</summary>
    <p class="cs-note">The runtime catalog records emulator and source-port engines for this console. Its browser adapters are not implemented in this build; verified HTML execution is the archive's own web-port status below.</p>
    <ul class="cs-runtime-list">${rows}</ul>
    ${more}
  </details>`;
}

function portCard(port) {
  const chips = [];
  if (port.engine) chips.push(`Engine: ${port.engine}`);
  if (port.technology.length) chips.push(`Tech: ${port.technology.join(', ')}`);
  if (port.controllerSupport.length) chips.push(`Input: ${port.controllerSupport.join(', ')}`);
  if (port.license) chips.push(`License: ${port.license}`);
  if (port.lastVerified) chips.push(`Last verified: ${port.lastVerified}`);
  if (port.launchMethod) chips.push(`Launch: ${port.launchMethod}`);
  const links = [];
  if (port.launchUrl) links.push(`<a href="${esc(port.launchUrl)}" target="_blank" rel="noopener noreferrer">Launch page</a>`);
  if (port.sourceUrl && port.sourceUrl !== port.launchUrl) links.push(`<a href="${esc(port.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source page</a>`);
  if (port.sourceRepository) links.push(`<a href="${esc(port.sourceRepository)}" target="_blank" rel="noopener noreferrer">Repository</a>`);
  if (port.testReport) links.push(`<a href="${esc(port.testReport)}" target="_blank" rel="noopener noreferrer">Test evidence</a>`);
  const play = port.canPlay
    ? `<button class="cs-btn cs-btn--primary" type="button" data-play="${esc(port.gameId || '')}" data-port="${esc(String(port.index))}">Play this port</button>`
    : '';
  const issues = port.knownIssues.length
    ? `<ul class="cs-issues">${port.knownIssues.map((issue) => `<li>${esc(issue)}</li>`).join('')}</ul>`
    : '';
  const assets = port.assetRequirements.length
    ? `<p class="cs-note"><strong>User files:</strong> ${esc(port.assetRequirements.join('; '))}</p>`
    : '';
  const notes = port.notes.length
    ? `<ul class="cs-notes">${port.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>`
    : '';
  return `<li class="cs-port">
    <div class="cs-port-head"><strong>${esc(port.name)}</strong>${pill(port.status)}</div>
    ${chips.length ? `<p class="cs-port-meta">${esc(chips.join(' \u00b7 '))}</p>` : ''}
    ${links.length ? `<p class="cs-port-links">${links.join(' \u00b7 ')}</p>` : ''}
    ${assets}${issues}${notes}
    ${play ? `<div class="cs-port-actions">${play}</div>` : ''}
  </li>`;
}

function detailMarkup(game, entry, result) {
  const art = gameArtwork(game);
  const cover = coverStyle(game, entry);
  const coverMarkup = art.cover
    ? `<img class="cs-detail-art" src="${esc(art.cover)}" alt="${esc(art.alt)}" decoding="async">`
    : `<div class="cs-detail-art cs-card-art--gen cs-motif--${esc(cover.motif)}" style="${esc(cover.style)}" role="img" aria-label="${esc(art.alt)}">
        <span class="cs-card-gen-initials" aria-hidden="true">${esc((game.title || '?').slice(0, 2).toUpperCase())}</span>
      </div>`;
  const releases = game.platformReleases
    .map((release) => `<li class="cs-release">
      <div><strong>${esc(release.platformName)}</strong>${release.isOriginal ? '<span class="cs-tag cs-tag--original">Original</span>' : ''}</div>
      <span>${esc([release.releaseYear, release.region, release.notes.join(' ')].filter(Boolean).join(' \u00b7 ') || 'Year not stated')}</span>
    </li>`)
    .join('');
  const facts = [
    ['Game ID', game.id],
    ['Original console', (game.platformReleases.find((release) => release.isOriginal) || {}).platformName || 'Not stated'],
    ['Release year', game.year != null ? String(game.year) : 'Not stated'],
    ['Original release year', game.originalReleaseYear != null ? String(game.originalReleaseYear) : 'Not stated'],
    ['Genres', game.genres.join(', ') || 'Not stated'],
    ['Developer', game.developer || 'Not stated'],
    ['Publisher', game.publisher || 'Not stated'],
    ['Graphics', game.graphicsType || 'Not stated'],
    ['Legal status', game.legalStatus || 'Not stated'],
    ['Metadata source', game.metadataSource || 'Archive record'],
    ['Verified', game.verificationDate || 'Not dated'],
    ['Playability class', game.playabilityClass || 'Not stated'],
  ];
  const factsMarkup = facts
    .map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`)
    .join('');
  const shots = game.screenshots.length
    ? `<section class="cs-detail-section"><h3>Archive screenshots</h3><div class="cs-shots">${game.screenshots.slice(0, 8).map((shot) => `<img src="${esc(shot)}" alt="" loading="lazy" decoding="async">`).join('')}</div></section>`
    : '';
  const ports = game.webPorts.length
    ? game.webPorts.map((port) => portCard({ ...port, gameId: game.id })).join('')
    : '<li class="cs-note">The archive records no web port for this game yet.</li>';
  const issues = game.knownIssues.length
    ? `<section class="cs-detail-section"><h3>Known issues</h3><ul class="cs-issues">${game.knownIssues.map((issue) => `<li>${esc(issue)}</li>`).join('')}</ul></section>`
    : '';
  const notes = game.notes.length
    ? `<section class="cs-detail-section"><h3>Archive notes</h3><ul class="cs-notes">${game.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul></section>`
    : '';
  const assets = game.requiredUserAssets.length
    ? `<section class="cs-detail-section"><h3>Files you must supply</h3><ul class="cs-notes">${game.requiredUserAssets.map((asset) => `<li>${esc(asset)}</li>`).join('')}</ul></section>`
    : '';
  const links = archiveLinks();
  const play = game.canPlay
    ? `<button class="cs-btn cs-btn--primary cs-btn--play" type="button" data-play="${esc(game.id)}" data-port="${esc(String(game.playablePort.index))}">Play in the HTML runtime</button>`
    : `<span class="cs-btn cs-btn--off" aria-label="${esc(game.status.label)}">${esc(game.status.label)}</span>`;
  const sourceLink = game.playablePort && game.playablePort.sourceUrl
    ? `<a class="cs-btn" href="${esc(game.playablePort.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source page</a>`
    : '';
  const repoLink = game.sourceRepositories.length
    ? `<a class="cs-btn" href="${esc(game.sourceRepositories[0])}" target="_blank" rel="noopener noreferrer">Repository</a>`
    : '';
  const evidence = game.verificationEvidence.length
    ? `<p class="cs-note">Evidence: ${game.verificationEvidence.map((url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url.includes('github.com') ? 'probe run' : 'report')}</a>`).join(' \u00b7 ')}</p>`
    : '';
  return `<div class="cs-detail-backdrop" data-close-detail></div>
    <section class="cs-detail-sheet" role="dialog" aria-modal="true" aria-labelledby="cs-detail-title">
      <header class="cs-detail-head" style="--accent:${esc(entry.accent || '#5c8dff')}">
        <div>
          <p class="cs-kicker">${esc(entry.name)} \u00b7 ${esc(game.status.label)}</p>
          <h2 id="cs-detail-title">${esc(game.title)}</h2>
          <p class="cs-detail-sub">${esc(titleYear(game))} \u00b7 ${esc(game.genre || 'Genre not stated')} \u00b7 ${esc((game.platformReleases.find((release) => release.isOriginal) || {}).platformName || 'Console not stated')}</p>
        </div>
        <button class="cs-close" type="button" data-close-detail aria-label="Close game details">\u2715</button>
      </header>
      <div class="cs-detail-body">
        <div class="cs-detail-hero">
          ${coverMarkup}
          <div class="cs-detail-copy">
            <div class="cs-chips">${pill(game.status)}${game.platformNames.map((name) => `<span class="cs-chip cs-chip--platform">${esc(name)}</span>`).join('')}</div>
            <p class="cs-detail-desc">${esc(game.description || 'No description in the archive yet.')}</p>
            <div class="cs-detail-actions">
              ${play}
              ${sourceLink}
              ${repoLink}
              <a class="cs-btn" href="${esc(links.blobRoot)}api/v1/games.json" target="_blank" rel="noopener noreferrer">Archive record source</a>
              <button class="cs-btn" type="button" data-close-detail>Back to the store</button>
            </div>
            ${evidence}
          </div>
        </div>
        <section class="cs-detail-section">
          <h3>Archive facts</h3>
          <dl class="cs-facts">${factsMarkup}</dl>
        </section>
        <section class="cs-detail-section">
          <h3>Original platforms</h3>
          <p class="cs-note">A game with more than one original platform is one record; it appears in every matching console store.</p>
          <ul class="cs-releases">${releases || '<li class="cs-note">No platform release is recorded.</li>'}</ul>
        </section>
        <section class="cs-detail-section">
          <h3>HTML web ports \u00b7 ${esc(formatCount(game.webPorts.length))}</h3>
          <p class="cs-note">Only a port whose verification is PLAYABLE or PARTIALLY_PLAYABLE gets Play. The others say exactly what the archive knows.</p>
          <ul class="cs-ports">${ports}</ul>
        </section>
        <section class="cs-detail-section">
          <h3>Universal Gaming Runtime</h3>
          ${runtimeDetailList(game, entry, result)}
        </section>
        ${issues}${notes}${assets}${shots}
      </div>
    </section>`;
}

function detailFocusables() {
  if (!detailRoot) return [];
  return Array.from(detailRoot.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter((element) => element.offsetParent !== null || element === document.activeElement);
}

function openDetail(game) {
  if (!game || !state.store || !detailRoot) return;
  state.detailFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.detailGame = game;
  detailRoot.innerHTML = detailMarkup(game, state.store.entry, state.store.result);
  detailRoot.hidden = false;
  lockScroll(true);
  const close = detailRoot.querySelector('.cs-close');
  if (close) close.focus({ preventScroll: true });
  window.__consoleStoreSnapshot = snapshot();
}

function closeDetail(updateHistory = true) {
  if (!state.detailGame || !detailRoot) {
    if (detailRoot) detailRoot.hidden = true;
    return;
  }
  state.detailGame = null;
  detailRoot.hidden = true;
  detailRoot.innerHTML = '';
  lockScroll(false);
  if (updateHistory && state.route.view === 'store' && state.route.gameId) {
    const route = { ...state.route, gameId: '' };
    state.route = route;
    history.replaceState(null, '', storeHash(route.kind, route.id));
  }
  if (state.detailFocus && state.detailFocus.isConnected) state.detailFocus.focus({ preventScroll: true });
  state.detailFocus = null;
  window.__consoleStoreSnapshot = snapshot();
}

// ----------------------------------------------------------------- router

function snapshot() {
  const store = state.store;
  const result = store && store.result;
  return {
    route: { ...state.route },
    indexReady: Boolean(state.index),
    indexError: state.indexError,
    index: state.index
      ? {
          consoles: state.index.consoles.length,
          archiveOnly: state.index.archiveOnly.length,
          archivePlatforms: state.index.archivePlatforms.length,
          platformError: state.index.platformError || '',
          consoleIds: state.index.consoles.map((entry) => entry.id),
          archiveOnlyIds: state.index.archiveOnly.map((entry) => entry.archivePlatformId),
          mappings: Object.fromEntries(state.index.consoles.map((entry) => [entry.id, entry.archivePlatformIds || []])),
          archivePlatformIdsAll: state.index.archivePlatforms.map((platform) => platform.id),
        }
      : null,
    store: store
      ? {
          id: store.entry.id,
          archivePlatformId: store.entry.archivePlatformId || '',
          archiveOnly: Boolean(store.entry.archiveOnly),
          name: store.entry.name,
          status: store.status,
          error: store.error || '',
          archivePlatformIds: result ? result.archivePlatforms.map((platform) => platform.id) : [],
          note: result ? result.note : '',
          gameCount: result ? result.games.length : 0,
          playableGames: result ? result.games.filter((game) => game.canPlay).length : 0,
          gameIds: result ? result.games.map((game) => game.id) : [],
          shownGameIds: (state.shownGames || []).map((game) => game.id),
          categories: result ? result.categories : [],
          runtimeEntries: result && result.runtime ? result.runtime.entries.length : 0,
          browserAdapters: result && result.runtime ? result.runtime.browserAdapters : 0,
          runtimeError: result && result.runtime ? result.runtime.error : '',
          runtimeNames: result && result.runtime ? result.runtime.entries.map((item) => item.runtime_id) : [],
        }
      : null,
    filters: { ...state.filters },
    detailGameId: state.detailGame ? state.detailGame.id : null,
    playerOpen: Boolean(state.player && state.player.isOpen),
    player: state.player && state.player.isOpen && state.player.current
      ? {
          gameId: state.player.current.game.id,
          portIndex: state.player.current.port.index,
          launchUrl: state.player.current.port.launchUrl,
          consoleId: state.player.current.entry.id,
        }
      : null,
    lastLaunch: state.lastLaunch,
    runtimeLog: runtimeLog(),
    source: archiveLinks(),
  };
}

function resetFilters() {
  state.filters = { query: '', genre: 'All', sort: 'featured', availability: 'all' };
}

async function handleRoute(options = {}) {
  if (!root || !state.index) return;
  const route = parseRoute();
  const previous = state.route;
  state.route = route;
  window.__consoleStoreSnapshot = snapshot();
  if (route.view === 'wall') {
    if (state.detailGame) closeDetail(false);
    state.requestToken += 1;
    state.store = null;
    state.shownGames = [];
    renderWall();
    if (!options.keepScroll) window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }
  const entry = currentStoreEntry(route);
  if (!entry) {
    if (state.detailGame) closeDetail(false);
    renderNotFound(route);
    return;
  }
  const sameStore = Boolean(
    state.store
    && state.store.entry
    && state.store.entry.id === entry.id
    && (state.store.status === 'ready' || state.store.status === 'empty')
    && !options.force
  );
  if (sameStore) {
    if (route.gameId) {
      const game = state.store.result.games.find((item) => item.id === route.gameId);
      if (game) openDetail(game);
      else {
        closeDetail(false);
        toast(`${entry.name} does not have a game '${route.gameId}' in the archive store.`);
      }
    } else if (state.detailGame) {
      closeDetail(false);
    }
    window.__consoleStoreSnapshot = snapshot();
    return;
  }
  if (state.detailGame) closeDetail(false);
  resetFilters();
  const token = ++state.requestToken;
  state.store = { entry, status: 'loading', result: null, error: '' };
  renderStoreLoading(entry);
  if (!options.keepScroll) window.scrollTo({ top: 0, behavior: 'auto' });
  try {
    const result = await loadConsoleStore(entry);
    if (token !== state.requestToken) return;
    state.store = { entry, status: result.state === 'ready' ? 'ready' : 'empty', result, error: '' };
    renderStore();
    if (state.route.view === 'store' && state.route.gameId && result.state === 'ready') {
      const game = result.games.find((item) => item.id === state.route.gameId);
      if (game) openDetail(game);
      else toast(`${entry.name} does not have a game '${state.route.gameId}' in the archive store.`);
    }
    window.__consoleStoreSnapshot = snapshot();
  } catch (error) {
    if (token !== state.requestToken) return;
    const message = String((error && error.message) || error || 'the archive read failed');
    state.store = { entry, status: 'error', result: null, error: message };
    renderStoreError(entry, message);
    window.__consoleStoreSnapshot = snapshot();
  }
}

function renderNotFound(route) {
  root.innerHTML = `${storeHeader({ id: route.id, name: route.id, label: route.id, wordmark: route.id, accent: '#5c8dff', familyLabel: 'Console' }, '/console/#/')}
    <main class="cs-main">
      <section class="cs-state cs-state--error" role="alert">
        <p class="cs-kicker">No such console</p>
        <h2>The console '${esc(route.id)}' is not in the catalog</h2>
        <p>The console catalog lists every registered console and every archive-only platform. Nothing is opened for a name it does not contain.</p>
        <div class="cs-actions"><a class="cs-btn cs-btn--primary" href="/console/#/">Back to all consoles</a></div>
      </section>
    </main>`;
}

async function loadIndex() {
  if (!root) return;
  state.indexLoading = true;
  state.indexError = '';
  renderBoot();
  try {
    const index = await loadConsoleIndex();
    state.index = index;
    state.indexLoading = false;
    window.__consoleStoreSnapshot = snapshot();
    await handleRoute();
  } catch (error) {
    state.indexLoading = false;
    state.index = null;
    state.indexError = String((error && error.message) || error || 'the console catalog failed');
    renderFatal();
    window.__consoleStoreSnapshot = snapshot();
  }
}

// ----------------------------------------------------------------- events

function onRootClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const retry = target.closest('[data-retry]');
  if (retry) {
    event.preventDefault();
    if (retry.dataset.retry === 'index') {
      retryArchive();
      loadIndex();
    } else {
      retryArchive();
      handleRoute({ force: true });
    }
    return;
  }
  const play = target.closest('[data-play]');
  if (play) {
    event.preventDefault();
    event.stopPropagation();
    launch(play.dataset.play, play.dataset.port);
    return;
  }
  const close = target.closest('[data-close-detail]');
  if (close) {
    event.preventDefault();
    closeDetail(true);
    return;
  }
  const genre = target.closest('[data-genre]');
  if (genre) {
    state.filters.genre = genre.dataset.genre;
    paintStore();
    return;
  }
  const availability = target.closest('[data-availability]');
  if (availability) {
    state.filters.availability = availability.dataset.availability;
    paintStore();
    return;
  }
  const clear = target.closest('[data-clear-filters]');
  if (clear) {
    resetFilters();
    paintStore();
  }
}

function onRootInput(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!target.matches('[data-search]')) return;
  state.filters.query = target.value;
  paintStore();
}

function onRootChange(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!target.matches('[data-sort]')) return;
  state.filters.sort = target.value;
  paintStore();
}

function onKeyDown(event) {
  if (!hasDom()) return;
  if (state.player && state.player.isOpen) return;
  if (!state.detailGame) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeDetail(true);
    return;
  }
  if (event.key === 'Tab') {
    const items = detailFocusables();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}

function launch(gameId, portIndex) {
  if (!state.store || state.store.status !== 'ready' || !state.store.result) return;
  const game = state.store.result.games.find((item) => item.id === gameId);
  if (!game) {
    toast('That game is not in this store.');
    return;
  }
  let port = game.playablePort;
  if (portIndex !== undefined && portIndex !== null && portIndex !== '') {
    const asked = game.webPorts.find((item) => String(item.index) === String(portIndex) && item.canPlay);
    if (asked) port = asked;
  }
  if (!port) {
    toast(`${game.title} has no verified HTML launch in the archive.`);
    return;
  }
  const opened = state.player.open({ entry: state.store.entry, game, port });
  if (!opened) {
    toast(`${game.title} could not be launched.`);
    return;
  }
  state.lastLaunch = {
    at: new Date().toISOString(),
    consoleId: state.store.entry.id,
    gameId: game.id,
    title: game.title,
    portIndex: port.index,
    portName: port.name,
    launchUrl: port.launchUrl,
    launchMethod: port.launchMethod,
    sourceUrl: port.sourceUrl,
    sourceRepository: port.sourceRepository,
    status: 'opened',
  };
  window.__consoleStoreSnapshot = snapshot();
}

function expose() {
  window.__consoleStore = {
    snapshot,
    runtimeLog,
    refresh: () => {
      retryArchive();
      return loadIndex();
    },
    setArchive: (base) => {
      configureArchive({ apiBase: base });
      return loadIndex();
    },
    launch,
  };
  window.__consoleStoreSnapshot = snapshot();
}

function init() {
  root = document.getElementById('store');
  detailRoot = document.getElementById('detail');
  playerRoot = document.getElementById('player');
  toastRoot = document.getElementById('toast');
  if (!root || !detailRoot || !playerRoot || !toastRoot) return;
  const params = new URLSearchParams(window.location.search);
  const meta = document.querySelector('meta[name="aigameria-archive-api"]');
  const override = params.get('archive') || (meta && meta.getAttribute('content')) || '';
  if (override) configureArchive({ apiBase: override });
  state.player = createRuntimePlayer({
    root: playerRoot,
    onOpen: () => lockScroll(true),
    onClosed: () => {
      lockScroll(Boolean(state.detailGame));
      window.__consoleStoreSnapshot = snapshot();
    },
  });
  expose();
  root.addEventListener('click', onRootClick);
  detailRoot.addEventListener('click', onRootClick);
  root.addEventListener('input', onRootInput);
  root.addEventListener('change', onRootChange);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('hashchange', () => handleRoute());
  loadIndex();
}

if (hasDom()) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}

export { init, parseRoute, filteredGames, snapshot };
