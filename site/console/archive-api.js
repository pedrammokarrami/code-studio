// The archive adapter: the one place the Console Stores read real games from.
//
// Single source of truth: the AIGAMERIA HTML5 Game Archive's public static
// API (platforms.json, platforms/<id>.json) and the Universal Gaming Runtime
// catalog (runtime/compatibility.json). No game list is written in this
// repository: every store fetches the archive, filters by the verified
// platform metadata (id, name, aliases, family and generation), and shows
// every matching HTML record it found.
//
// A console whose platform the archive does not register is honestly empty;
// a read that fails is an error with its reason and a Retry, never fixtures.

export const ARCHIVE_REPO = 'https://github.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive';
export const ARCHIVE_BRANCH = 'runtime/universal-gaming-v4';
export const DEFAULT_ARCHIVE_API = `https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/${ARCHIVE_BRANCH}/api/v1`;

// The PC storefronts of the console catalog are desktop stores, not original
// consoles. They map to the archive's three desktop/browser platforms: every
// game in them is a Windows, MS-DOS or browser-native game.
export const PC_STORE_IDS = ['steam', 'steambigpicture', 'steamdeck', 'pcdesktop', 'gog', 'epicgames'];
export const PC_PLATFORM_IDS = ['windows-classic', 'ms-dos', 'browser-html5'];

const COMMON_OS_TOKENS = new Set([
  'pc', 'windows', 'linux', 'macos', 'android', 'ios', 'browser', 'webassembly', 'wasm',
  'crossplatform', 'desktop', 'mobile', 'web', 'win32', 'x86', 'x8664', 'arm', 'arm64',
]);

const STATUS = {
  PLAYABLE: { label: 'Playable now', short: 'Verified in the HTML runtime', tone: 'playable', playable: true, group: 'playable' },
  PARTIALLY_PLAYABLE: { label: 'Partially verified', short: 'Partially verified in the HTML runtime', tone: 'partial', playable: true, group: 'playable' },
  PLAYABLE_WITH_USER_FILES: { label: 'Playable with your files', short: 'Needs legally owned game files', tone: 'files', playable: false, group: 'pending' },
  NEEDS_USER_FILES: { label: 'Requires user files', short: 'Needs legally owned game files', tone: 'files', playable: false, group: 'pending' },
  NEEDS_USER_ASSETS: { label: 'Requires user files', short: 'Needs legally owned game files', tone: 'files', playable: false, group: 'pending' },
  NEEDS_ASSETS: { label: 'Requires user files', short: 'Needs legally owned game files', tone: 'files', playable: false, group: 'pending' },
  EXTERNAL_ONLY: { label: 'Source page only', short: 'Not verified in the AIGAMERIA runtime', tone: 'external', playable: false, group: 'pending' },
  NEEDS_COMPATIBILITY_TEST: { label: 'Compatibility not tested', short: 'Not browser-verified yet', tone: 'pending', playable: false, group: 'pending' },
  UNVERIFIED: { label: 'Not verified', short: 'Not verified yet', tone: 'pending', playable: false, group: 'pending' },
  RESEARCH_ONLY: { label: 'Research only', short: 'No verified browser route', tone: 'research', playable: false, group: 'unavailable' },
  BROKEN: { label: 'Browser build broken', short: 'The last browser test failed', tone: 'broken', playable: false, group: 'unavailable' },
  UNAVAILABLE: { label: 'Source unavailable', short: 'The source page is unavailable', tone: 'broken', playable: false, group: 'unavailable' },
};

const FAMILY_ACCENTS = {
  Nintendo: '#e3352b',
  Sony: '#3d7dff',
  Sega: '#2f7bff',
  Atari: '#ff7a1a',
  Microsoft: '#59b947',
  Arcade: '#c9a6ff',
  'PC & Browser Native': '#66c0f4',
  Other: '#c9a6ff',
};

const GENRE_ACRONYMS = new Set(['fps', 'rpg', 'jrpg', 'mmorpg', 'moba', 'rts', 'crpg', '4x', '2d', '3d', 'nba', 'nfl', 'wwe', 'mlb', 'nhl', 'pga', 'f1', 'fmv', 'dos']);

let configuration = { apiBase: DEFAULT_ARCHIVE_API };
const cache = { platforms: null, platform: new Map(), runtime: null };
const CACHE_MS = 5 * 60 * 1000;
const RUNTIME_CACHE_MS = 10 * 60 * 1000;
const ERROR_MS = 20 * 1000;
const FETCH_TIMEOUT_MS = 12000;

export function configureArchive(options = {}) {
  if (typeof options.apiBase === 'string' && options.apiBase.trim()) {
    const value = options.apiBase.trim().replace(/\/+$/, '');
    if (!/[\u0000-\u001f\u007f]/.test(value) && value.length <= 2048) {
      if (/^https?:\/\//i.test(value)) {
        const checked = safeUrl(value);
        if (checked) configuration = { apiBase: checked.replace(/\/+$/, '') };
      } else if (value.startsWith('/') && !value.startsWith('//')) {
        configuration = { apiBase: value };
      }
    }
  }
  cache.platforms = null;
  cache.platform.clear();
  cache.runtime = null;
  return configuration.apiBase;
}

export function archiveBase() {
  return configuration.apiBase;
}

export function archiveLinks() {
  const apiBase = configuration.apiBase;
  let rawRoot = `${ARCHIVE_REPO.replace('github.com', 'raw.githubusercontent.com')}/${ARCHIVE_BRANCH}/`;
  let treeRoot = `${ARCHIVE_REPO}/tree/${ARCHIVE_BRANCH}/`;
  const raw = apiBase.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/api\/v1$/);
  if (raw) {
    rawRoot = `https://raw.githubusercontent.com/${raw[1]}/${raw[2]}/${raw[3]}/`;
    treeRoot = `https://github.com/${raw[1]}/${raw[2]}/tree/${raw[3]}/`;
  }
  const blobRoot = treeRoot.replace('/tree/', '/blob/');
  return { apiBase, rawRoot, treeRoot, blobRoot, repoUrl: treeRoot.replace(/\/+$/, ''), runtimeDocs: `${blobRoot}UNIVERSAL-RUNTIME-ARCHITECTURE.md` };
}

// ------------------------------------------------------------------ text

export function normalize(value) {
  return String(value == null ? '' : value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}

function stripParens(value) {
  return String(value == null ? '' : value).replace(/\([^)]*\)/g, ' ').trim();
}

function addToken(set, value) {
  const token = normalize(value);
  if (token) set.add(token);
}

function text(value) {
  return value == null ? '' : String(value).trim();
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function uniq(values) {
  return [...new Set(values.filter(Boolean))];
}

export function safeUrl(value) {
  const raw = text(value);
  if (!raw || raw.length > 2048) return '';
  if (/[\u0000-\u001f\u007f]/.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (!url.hostname || url.username || url.password) return '';
    return url.toString();
  } catch (error) {
    /* not an absolute URL */
  }
  return '';
}

export function safeLaunchUrl(value) {
  return safeUrl(value);
}

function archiveFileUrl(value) {
  const raw = text(value);
  if (!raw) return '';
  const absolute = safeUrl(raw);
  if (absolute) return absolute;
  // A path inside the archive branch (validation/reports/…, api/v1/…) is
  // linked to the raw file in that branch. A non-http scheme is not a link.
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return '';
  const relative = raw.replace(/^\.?\//, '');
  return `${archiveLinks().rawRoot}${relative}`;
}

export function prettyGenre(value) {
  const raw = text(value);
  if (!raw) return '';
  return raw
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (GENRE_ACRONYMS.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function prettyPlatform(value) {
  return prettyGenre(value);
}

export function formatCount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('en-US') : '0';
}

// --------------------------------------------------------------- statuses

export function statusMeta(key) {
  const found = STATUS[String(key || '').toUpperCase()];
  if (found) return { key: String(key || '').toUpperCase(), ...found };
  return { key: 'UNVERIFIED', ...STATUS.UNVERIFIED };
}

export function availabilityGroup(key) {
  return statusMeta(key).group;
}

function portStatus(port) {
  const raw = String((port && (port.verification_status || port.playability_class)) || '').toUpperCase();
  return STATUS[raw] ? raw : 'UNVERIFIED';
}

function computeGameStatus(game) {
  const ports = list(game.web_ports);
  const statuses = ports.map(portStatus);
  if (statuses.includes('PLAYABLE')) return 'PLAYABLE';
  if (statuses.includes('PARTIALLY_PLAYABLE')) return 'PARTIALLY_PLAYABLE';
  const execution = String(game.execution_status || '').toUpperCase();
  if (statuses.includes('PLAYABLE_WITH_USER_FILES') || execution === 'PLAYABLE_WITH_USER_FILES') return 'PLAYABLE_WITH_USER_FILES';
  if (execution === 'NEEDS_USER_ASSETS' || statuses.includes('NEEDS_USER_ASSETS') || statuses.includes('NEEDS_ASSETS')) return 'NEEDS_USER_FILES';
  if (execution === 'EXTERNAL_ONLY' || statuses.includes('EXTERNAL_ONLY')) return 'EXTERNAL_ONLY';
  if (statuses.includes('BROKEN') || execution === 'BROKEN') return 'BROKEN';
  if (statuses.includes('UNAVAILABLE') || execution === 'UNAVAILABLE') return 'UNAVAILABLE';
  if (execution === 'RESEARCH_ONLY' || statuses.includes('RESEARCH_ONLY')) return 'RESEARCH_ONLY';
  if (execution === 'NEEDS_COMPATIBILITY_TEST' || statuses.includes('NEEDS_COMPATIBILITY_TEST')) return 'NEEDS_COMPATIBILITY_TEST';
  if (execution === 'UNVERIFIED' || statuses.includes('UNVERIFIED')) return 'UNVERIFIED';
  const fallback = String(game.playability_class || execution || 'UNVERIFIED').toUpperCase();
  return STATUS[fallback] ? fallback : 'UNVERIFIED';
}

// ------------------------------------------------------------- identities

export function identityTokens(entry) {
  const tokens = new Set();
  addToken(tokens, entry.id);
  addToken(tokens, entry.label);
  addToken(tokens, entry.name);
  const maker = text(entry.maker);
  const name = text(entry.name);
  if (maker && name.toLowerCase().startsWith(maker.toLowerCase())) addToken(tokens, name.slice(maker.length).trim());
  if (entry.badge) {
    // A badge is what tells PS2 from PS1, or Xbox 360 from the original Xbox.
    // The bare family word ("PlayStation", "Xbox") is never a match on its own.
    addToken(tokens, `${entry.wordmark || ''} ${entry.badge}`);
    addToken(tokens, `${entry.name || ''} ${entry.badge}`);
  } else if (entry.wordmark) {
    // With no badge the wordmark is the whole name (Switch, Game Boy, Neo Geo).
    addToken(tokens, entry.wordmark);
  }
  const numbered = /^ps\s*(\d)$/i.exec(text(entry.label) || text(entry.id));
  if (numbered) addToken(tokens, `${entry.wordmark || 'PlayStation'} ${numbered[1]}`);
  const xbox = /^xbox\s*(\d+)$/i.exec(text(entry.name));
  if (xbox) addToken(tokens, `${entry.wordmark || 'XBOX'} ${xbox[1]}`);
  return tokens;
}

export function platformTokens(platform) {
  const tokens = new Set();
  addToken(tokens, platform.id);
  addToken(tokens, platform.name);
  addToken(tokens, stripParens(platform.name));
  list(platform.aliases).forEach((alias) => addToken(tokens, alias));
  return tokens;
}

export function matchArchivePlatforms(entry, platforms) {
  if (!entry || !Array.isArray(platforms)) return [];
  if (entry.archiveOnly) {
    return platforms.filter((platform) => platform && platform.id === entry.archivePlatformId);
  }
  if (PC_STORE_IDS.includes(entry.id)) {
    return PC_PLATFORM_IDS.map((id) => platforms.find((platform) => platform && platform.id === id)).filter(Boolean);
  }
  const tokens = identityTokens(entry);
  if (!tokens.size) return [];
  return platforms.filter((platform) => {
    if (!platform) return false;
    for (const token of platformTokens(platform)) {
      if (tokens.has(token)) return true;
    }
    return false;
  });
}

function familyAccent(platform) {
  const family = text(platform && platform.family);
  if (FAMILY_ACCENTS[family]) return FAMILY_ACCENTS[family];
  if (family.startsWith('PC')) return FAMILY_ACCENTS['PC & Browser Native'];
  return FAMILY_ACCENTS.Other;
}

export function archiveEntry(platform) {
  const accent = familyAccent(platform);
  return {
    id: `archive:${platform.id}`,
    archiveOnly: true,
    archivePlatformId: platform.id,
    name: platform.name || prettyPlatform(platform.id),
    label: platform.name || prettyPlatform(platform.id),
    wordmark: platform.name || prettyPlatform(platform.id),
    badge: '',
    family: `archive-${normalize(platform.family || 'other')}`,
    familyLabel: `${text(platform.family) || 'Archive'} platform`,
    year: platform.release_year ?? null,
    maker: platform.manufacturer || platform.family || '',
    style: 'other',
    accent,
    brand: normalize(platform.family || 'other'),
    side: 'right',
  };
}

// -------------------------------------------------------------- runtimes

function runtimeTokensFor(entry, archivePlatforms) {
  const tokens = new Set();
  for (const value of identityTokens(entry)) tokens.add(value);
  for (const platform of archivePlatforms) {
    for (const value of platformTokens(platform)) tokens.add(value);
  }
  return tokens;
}

function splitSystems(value) {
  return String(value == null ? '' : value)
    .split(/[\/&,|+]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function matchRuntimeEntries(runtimes, entry, archivePlatforms) {
  if (!Array.isArray(runtimes)) return [];
  const tokens = runtimeTokensFor(entry, archivePlatforms);
  const allowGeneric = PC_STORE_IDS.includes(entry && entry.id) || (entry && entry.archivePlatformId === 'browser-html5');
  return runtimes.filter((runtime) => {
    const systems = list(runtime && runtime.supported_systems);
    return systems.some((system) => {
      const parts = [system, ...splitSystems(system)];
      return parts.some((part) => {
        const token = normalize(part);
        if (!token) return false;
        if (COMMON_OS_TOKENS.has(token)) return allowGeneric;
        return tokens.has(token);
      });
    });
  });
}

// ------------------------------------------------------------ the records

function platformNameMap(platforms) {
  const names = new Map();
  for (const platform of list(platforms)) {
    if (platform && platform.id) names.set(platform.id, platform.name || prettyPlatform(platform.id));
  }
  return names;
}

function normalizePort(port, index) {
  const raw = port && typeof port === 'object' ? port : {};
  const statusKey = portStatus(raw);
  const launchUrl = safeLaunchUrl(raw.launch_url);
  const meta = statusMeta(statusKey);
  return {
    index,
    name: text(raw.name) || `Web port ${index + 1}`,
    statusKey,
    status: meta,
    playabilityClass: text(raw.playability_class),
    launchUrl,
    launchMethod: text(raw.launch_method) || 'external',
    iframeSupported: raw.iframe_supported,
    sourceUrl: safeUrl(raw.source_url),
    sourceRepository: safeUrl(raw.source_repository),
    technology: list(raw.technology).map(text).filter(Boolean),
    engine: text(raw.engine),
    controllerSupport: list(raw.controller_support).map(text).filter(Boolean),
    keyboardSupport: raw.keyboard_support,
    gamepadSupport: raw.gamepad_support,
    touchSupport: raw.touch_support,
    fullscreenSupported: raw.fullscreen_supported,
    mobileSupport: raw.mobile_support,
    desktopSupport: raw.desktop_support,
    requiresInternet: raw.requires_internet,
    license: text(raw.license),
    legalStatus: text(raw.legal_status),
    assetRequirements: list(raw.asset_requirements).map(text).filter(Boolean),
    knownIssues: list(raw.known_issues).map(text).filter(Boolean),
    notes: list(raw.notes).map(text).filter(Boolean),
    lastVerified: text(raw.last_verified),
    testReport: archiveFileUrl(raw.test_report),
    releaseYear: raw.web_port_release_year ?? null,
    playable: meta.playable,
    canPlay: meta.playable && Boolean(launchUrl),
  };
}

function platformReleasesOf(game, names) {
  const releases = list(game.platform_releases)
    .filter((release) => release && typeof release === 'object' && text(release.platform))
    .map((release) => {
      const id = text(release.platform).toLowerCase();
      return {
        platform: id,
        platformName: names.get(id) || prettyPlatform(id),
        releaseYear: release.release_year ?? null,
        isOriginal: Boolean(release.is_original),
        region: text(release.region),
        notes: list(release.notes).length ? list(release.notes) : (release.notes ? [text(release.notes)] : []),
      };
    });
  if (!releases.length && text(game.original_platform)) {
    const id = text(game.original_platform).toLowerCase();
    releases.push({
      platform: id,
      platformName: names.get(id) || prettyPlatform(id),
      releaseYear: game.original_release_year ?? null,
      isOriginal: true,
      region: '',
      notes: [],
    });
  }
  return releases;
}

export function normalizeGame(game, entry, matchedPlatformIds, platformNames) {
  const raw = game && typeof game === 'object' ? game : {};
  const id = text(raw.id) || text(raw.game_id);
  if (!id) return null;
  const names = platformNames instanceof Map ? platformNames : new Map();
  const releases = platformReleasesOf(raw, names);
  const storeIds = list(matchedPlatformIds).map((value) => text(value).toLowerCase()).filter(Boolean);
  const storeReleases = releases.filter((release) => storeIds.includes(release.platform));
  const originalRelease = releases.find((release) => release.isOriginal);
  const rawGenres = list(raw.genre).map(text).filter(Boolean);
  const genres = uniq(rawGenres.map(prettyGenre));
  const ports = list(raw.web_ports).map((port, index) => normalizePort(port, index));
  const playablePort = ports.find((port) => port.canPlay && port.statusKey === 'PLAYABLE')
    || ports.find((port) => port.canPlay && port.statusKey === 'PARTIALLY_PLAYABLE')
    || null;
  const statusKey = computeGameStatus(raw);
  const status = statusMeta(statusKey);
  const releaseYear = (storeReleases.find((release) => release.releaseYear != null) || {}).releaseYear
    ?? (originalRelease && originalRelease.releaseYear)
    ?? (raw.original_release_year ?? null);
  const coverSource = archiveFileUrl(raw.cover_image_source);
  const shots = [];
  for (const shot of list(raw.gameplay_screenshot_sources)) {
    const url = typeof shot === 'string' ? archiveFileUrl(shot) : archiveFileUrl(shot && (shot.url || shot.src));
    if (url) shots.push(url);
  }
  for (const art of list(raw.artwork)) {
    const url = typeof art === 'string' ? archiveFileUrl(art) : archiveFileUrl(art && (art.url || art.src || art.source));
    if (url && url !== coverSource && !shots.includes(url)) shots.push(url);
  }
  const platformNamesShown = uniq(releases.map((release) => release.platformName));
  const searchText = [raw.title, ...(list(raw.aliases)), raw.developer, raw.publisher, ...genres, ...platformNamesShown, releaseYear, raw.original_release_year, ...ports.map((port) => port.name)]
    .join(' ')
    .toLowerCase();

  return {
    id,
    title: text(raw.title) || id,
    aliases: list(raw.aliases).map(text).filter(Boolean),
    description: text(raw.description),
    developer: text(raw.developer),
    publisher: text(raw.publisher),
    genres,
    genre: genres[0] || '',
    category: genres[0] || 'Other',
    graphicsType: text(raw.graphics_type),
    originalPlatform: text(raw.original_platform).toLowerCase(),
    originalReleaseYear: raw.original_release_year ?? null,
    year: releaseYear,
    yearFromStore: Boolean(storeReleases.some((release) => release.releaseYear != null)),
    platformReleases: releases,
    storePlatforms: storeIds,
    platformsInStore: uniq(storeReleases.map((release) => release.platformName)),
    platformNames: platformNamesShown,
    webPorts: ports,
    playablePort,
    canPlay: Boolean(playablePort),
    statusKey,
    status,
    statusLabel: status.label,
    availability: status.group,
    playabilityClass: text(raw.playability_class),
    executionStatus: text(raw.execution_status),
    coverSource,
    screenshots: shots,
    legalStatus: text(raw.legal_status),
    notes: list(raw.notes).map(text).filter(Boolean),
    knownIssues: uniq([...list(raw.known_issues).map(text).filter(Boolean), ...ports.flatMap((port) => port.knownIssues)]),
    requiredUserAssets: uniq([...list(raw.required_user_assets).map(text), ...ports.flatMap((port) => port.assetRequirements)]),
    emulatorRequirements: list(raw.emulator_requirements).filter((item) => item && typeof item === 'object'),
    sourceRepositories: uniq(list(raw.source_repositories).map(safeUrl).filter(Boolean)),
    verificationDate: text(raw.verification_date),
    verificationEvidence: list(raw.verification_evidence).map(archiveFileUrl).filter(Boolean),
    metadataSource: text(raw.metadata_source),
    searchText,
  };
}

function sumStats(platforms) {
  const total = {
    game_count: 0,
    web_port_count: 0,
    browser_playable_games: 0,
    browser_playable_web_ports: 0,
    browser_playable_with_user_files_games: 0,
    browser_partial_games: 0,
    needs_user_assets_games: 0,
    external_only_games: 0,
    research_only_games: 0,
    playability_classes: {},
    execution_status: {},
  };
  for (const platform of platforms) {
    const stats = (platform && platform.stats) || {};
    for (const key of Object.keys(total)) {
      if (key === 'playability_classes' || key === 'execution_status') continue;
      total[key] += Number(stats[key]) || 0;
    }
    for (const bucket of ['playability_classes', 'execution_status']) {
      const source = stats[bucket] && typeof stats[bucket] === 'object' ? stats[bucket] : {};
      for (const [key, value] of Object.entries(source)) {
        total[bucket][key] = (total[bucket][key] || 0) + (Number(value) || 0);
      }
    }
  }
  return total;
}

// ------------------------------------------------------------------ fetch

function cacheRead(slot, ttl, errorTtl) {
  if (!slot) return null;
  if (slot.error) return Date.now() - slot.at < errorTtl ? slot : null;
  return Date.now() - slot.at < ttl ? slot : null;
}

function remember(slotKey, value, error) {
  const record = { at: Date.now(), value, error: error ? String(error.message || error) : '' };
  if (slotKey === 'platforms') cache.platforms = record;
  else if (slotKey === 'runtime') cache.runtime = record;
  else cache.platform.set(slotKey, record);
  return record;
}

async function fetchJson(pathname) {
  const url = `${configuration.apiBase}${pathname}`;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : 0;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('the request timed out');
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchArchivePlatforms() {
  const cached = cacheRead(cache.platforms, CACHE_MS, ERROR_MS);
  if (cached) {
    if (cached.error) throw new Error(cached.error);
    return cached.value;
  }
  try {
    const body = await fetchJson('/platforms.json');
    if (!body || !Array.isArray(body.platforms)) throw new Error('the answer held no platform registry');
    const value = { count: body.platforms.length, platforms: body.platforms };
    remember('platforms', value, null);
    return value;
  } catch (error) {
    remember('platforms', null, error);
    throw error;
  }
}

export async function fetchArchivePlatform(platformId) {
  const id = text(platformId).toLowerCase();
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`the platform id '${platformId}' is not valid`);
  const cached = cacheRead(cache.platform.get(id), CACHE_MS, ERROR_MS);
  if (cached) {
    if (cached.error) throw new Error(cached.error);
    return cached.value;
  }
  try {
    const body = await fetchJson(`/platforms/${encodeURIComponent(id)}.json`);
    if (!body || !Array.isArray(body.games)) throw new Error('the answer held no game list');
    const value = {
      platform: body.platform && typeof body.platform === 'object' ? body.platform : { id },
      count: Number(body.count) || body.games.length,
      stats: body.platform && body.platform.stats ? body.platform.stats : null,
      games: body.games,
      browserPlayableGames: list(body.browser_playable_games),
      browserPartialGames: list(body.browser_partial_games),
    };
    remember(id, value, null);
    return value;
  } catch (error) {
    remember(id, null, error);
    throw error;
  }
}

export async function fetchRuntimeCatalog() {
  const cached = cacheRead(cache.runtime, RUNTIME_CACHE_MS, ERROR_MS);
  if (cached) {
    if (cached.error) throw new Error(cached.error);
    return cached.value;
  }
  try {
    const [compatibility, platforms] = await Promise.all([
      fetchJson('/runtime/compatibility.json'),
      fetchJson('/runtime/platforms.json').catch(() => null),
    ]);
    if (!compatibility || !Array.isArray(compatibility.runtimes)) throw new Error('the runtime catalog held no runtime list');
    const value = {
      generatedAt: text(compatibility.generated_at),
      counts: compatibility.counts && typeof compatibility.counts === 'object' ? compatibility.counts : {},
      runtimes: compatibility.runtimes,
      platformStrategies: platforms && platforms.platform_strategies ? list(platforms.platform_strategies.platforms) : [],
    };
    remember('runtime', value, null);
    return value;
  } catch (error) {
    remember('runtime', null, error);
    throw error;
  }
}

export function retryArchive() {
  if (cache.platforms && cache.platforms.error) cache.platforms = null;
  for (const [id, slot] of cache.platform) {
    if (slot && slot.error) cache.platform.delete(id);
  }
  if (cache.runtime && cache.runtime.error) cache.runtime = null;
}

function emptyResult(entry, matched, reason, note, source) {
  return {
    state: 'empty',
    reason,
    entry,
    archivePlatforms: matched,
    platformStats: matched.length ? sumStats(matched) : null,
    games: [],
    categories: [],
    runtime: { entries: [], total: 0, error: '', verified: 0, browserAdapters: 0, generatedAt: '' },
    note,
    source,
    fetchedAt: Date.now(),
  };
}

export async function loadConsoleStore(entry) {
  const source = archiveLinks();
  const registry = await fetchArchivePlatforms();
  const matched = matchArchivePlatforms(entry, registry.platforms);
  if (!matched.length) {
    const note = entry && entry.archiveOnly
      ? `The archive platform '${entry.archivePlatformId || entry.id}' is not in the platform registry.`
      : `The AIGAMERIA HTML5 Game Archive has no platform entry for ${entry && entry.name ? entry.name : 'this console'} yet. No games are invented to fill the store.`;
    return emptyResult(entry, [], 'no-platform', note, source);
  }
  const names = platformNameMap(registry.platforms);
  const bundles = [];
  for (const platform of matched) {
    try {
      const bundle = await fetchArchivePlatform(platform.id);
      bundles.push({ platform, bundle });
    } catch (error) {
      const message = String((error && error.message) || error);
      throw new Error(`The archive's ${platform.name || platform.id} platform could not be read (${message}).`);
    }
  }

  let runtime = { entries: [], total: 0, error: '', verified: 0, browserAdapters: 0, generatedAt: '' };
  try {
    const catalog = await fetchRuntimeCatalog();
    const entries = matchRuntimeEntries(catalog.runtimes, entry, matched);
    runtime = {
      entries,
      total: catalog.runtimes.length,
      verified: entries.filter((item) => list(item.runtime_verified_platforms).length > 0).length,
      browserAdapters: entries.filter((item) => item.browser_adapter_implemented === true).length,
      generatedAt: catalog.generatedAt,
      error: '',
    };
  } catch (error) {
    runtime = {
      entries: [],
      total: 0,
      verified: 0,
      browserAdapters: 0,
      generatedAt: '',
      error: String((error && error.message) || error),
    };
  }

  const matchedIds = matched.map((platform) => platform.id);
  const byId = new Map();
  for (const { bundle } of bundles) {
    for (const rawGame of bundle.games) {
      const game = normalizeGame(rawGame, entry, matchedIds, names);
      if (!game) continue;
      if (!byId.has(game.id)) byId.set(game.id, game);
    }
  }
  const games = [...byId.values()];

  if (!games.length) {
    const notes = uniq(matched.map((platform) => text(platform.notes)).filter(Boolean));
    const note = notes.length
      ? notes.join(' ')
      : `The archive lists ${matched.map((platform) => platform.name || platform.id).join(' / ')} with no game records yet.`;
    return {
      ...emptyResult(entry, matched, 'no-games', note, source),
      runtime,
    };
  }

  const categories = uniq(games.map((game) => game.category)).sort((a, b) => a.localeCompare(b));
  const platformStats = sumStats(matched);
  const playableGames = games.filter((game) => game.canPlay).length;
  return {
    state: 'ready',
    reason: '',
    entry,
    archivePlatforms: matched,
    platformStats,
    games,
    categories,
    playableGames,
    runtime,
    note: '',
    source,
    fetchedAt: Date.now(),
  };
}

// --------------------------------------------------------- console index

export async function fetchConsoleCatalog() {
  // Beside this module, never beside the page: /console and /console/ both
  // reach the same catalog even when a host drops the trailing slash.
  const url = new URL('./console-catalog.json', import.meta.url);
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`the console catalog answered HTTP ${response.status}`);
  const body = await response.json();
  if (!body || !Array.isArray(body.families) || !Array.isArray(body.consoles)) {
    throw new Error('the console catalog has no families or consoles');
  }
  return body;
}

export function buildConsoleIndex(catalog, archivePlatforms) {
  const families = new Map(list(catalog.families).map((family) => [family.id, family]));
  const platforms = list(archivePlatforms);
  const matchedIds = new Set();
  const consoles = list(catalog.consoles).map((entry) => {
    const family = families.get(entry.family) || {};
    const enriched = {
      ...entry,
      badge: entry.badge || '',
      brand: family.brand || 'other',
      accent: family.accent || '#8fdcff',
      side: family.side || 'right',
      familyLabel: family.label || 'Other',
      archiveOnly: false,
    };
    const matched = matchArchivePlatforms(enriched, platforms);
    matched.forEach((platform) => matchedIds.add(platform.id));
    const stats = sumStats(matched);
    return {
      ...enriched,
      archivePlatforms: matched,
      archivePlatformIds: matched.map((platform) => platform.id),
      archiveGameCount: stats.game_count,
      archivePlayableCount: stats.browser_playable_games,
    };
  });
  const archiveOnly = platforms
    .filter((platform) => platform && platform.id && !matchedIds.has(platform.id))
    .map((platform) => {
      const entry = archiveEntry(platform);
      const stats = sumStats([platform]);
      return {
        ...entry,
        archivePlatforms: [platform],
        archivePlatformIds: [platform.id],
        archiveGameCount: stats.game_count,
        archivePlayableCount: stats.browser_playable_games,
      };
    });
  return {
    families: list(catalog.families).map((family) => ({
      family,
      consoles: consoles.filter((entry) => entry.family === family.id),
    })).filter((group) => group.consoles.length > 0),
    consoles,
    archiveOnly,
  };
}

export async function loadConsoleIndex() {
  const catalog = await fetchConsoleCatalog();
  let archivePlatforms = [];
  let platformError = '';
  try {
    const registry = await fetchArchivePlatforms();
    archivePlatforms = registry.platforms;
  } catch (error) {
    platformError = String((error && error.message) || error);
  }
  const index = buildConsoleIndex(catalog, archivePlatforms);
  return { ...index, archivePlatforms, platformError, source: archiveLinks() };
}

export function findConsoleEntry(index, consoleId) {
  if (!index) return null;
  return (
    index.consoles.find((entry) => entry.id === consoleId)
    || index.archiveOnly.find((entry) => entry.archivePlatformId === consoleId)
    || null
  );
}

export function storeTitle(entry) {
  if (!entry) return 'Console Store';
  return `${entry.name} Store`;
}

export function entryMeta(entry) {
  if (!entry) return '';
  return [entry.maker, entry.year, entry.familyLabel].filter(Boolean).join(' \u00b7 ');
}

export function platformMetaLine(platform) {
  if (!platform) return '';
  const generation = platform.generation != null && String(platform.generation).trim() !== ''
    ? `Generation ${platform.generation}`
    : '';
  return [platform.manufacturer, platform.release_year, generation].filter(Boolean).join(' \u00b7 ');
}

export function browserTrackLabel(value) {
  const raw = text(value).toLowerCase();
  if (raw === 'browser_candidate') return 'Browser candidate';
  if (raw === 'research_only') return 'Research only';
  if (raw === 'unsupported_research') return 'Unsupported / research';
  return raw ? prettyGenre(raw) : 'Not stated';
}

export function gameArtwork(game) {
  if (!game) return { cover: '', generated: true, alt: '' };
  if (game.coverSource) return { cover: game.coverSource, generated: false, alt: `${game.title} cover from the archive` };
  return { cover: '', generated: true, alt: `${game.title} generated cover` };
}
