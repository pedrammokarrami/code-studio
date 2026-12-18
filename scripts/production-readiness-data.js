import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildConsoleIndex,
  configureArchive,
  DEFAULT_ARCHIVE_API,
  fetchArchivePlatform,
  fetchArchivePlatforms,
  loadConsoleStore,
  safeLaunchUrl,
  safeUrl,
} from '../site/console/archive-api.js';

// Production readiness — data integrity and external source integrity.
// This script reads the real archive, recalculates every count, scans every
// raw source URL, and hashes the official Hextris gh-pages assets against the
// mirror that the runtime uses. It never writes the game catalog anywhere.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const evidenceDir = path.resolve(process.argv[2] || process.env.GATE_EVIDENCE_DIR || path.join(root, 'evidence', 'production-readiness-gate'));
const apiBase = process.env.CONSOLE_ARCHIVE_API || DEFAULT_ARCHIVE_API;
await fsp.mkdir(evidenceDir, { recursive: true });
configureArchive({ apiBase });

const checks = [];
function record(area, name, passed, detail = '') {
  const item = { area, name, status: passed ? 'PASS' : 'FAIL', detail };
  checks.push(item);
  console.log(`[gate-data] ${item.status} [${area}] ${name}${detail ? ` - ${detail}` : ''}`);
  return passed;
}

function text(value) {
  return value == null ? '' : String(value).trim();
}

const PREVIOUS_PLAYABLE = [
  '2048',
  'a-dark-room',
  'astray',
  'battle-city',
  'blockly-games-bird',
  'blockly-games-maze',
  'chrome-dino',
  'clumsy-bird',
  'floppy-bird',
  'formula-1-wasm4',
  'hexgl',
  'hextris',
  'pac-man',
  'river-raid',
  'sapper-wasm4',
  'skifree-js',
];

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function getBuffer(url, timeout = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      headers: {
        Accept: '*/*',
        'User-Agent': 'Mozilla/5.0 (compatible; AIGAMERIA-ReadinessGate/1.0)',
      },
      signal: controller.signal,
    });
    const body = Buffer.from(await response.arrayBuffer());
    return {
      ok: response.ok,
      status: response.status,
      url: response.url || url,
      type: response.headers.get('content-type') || '',
      bytes: body.length,
      sha256: sha256(body),
      body,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      url,
      type: '',
      bytes: 0,
      sha256: '',
      error: String((error && error.message) || error),
      code: String((error && error.cause && error.cause.code) || (error && error.code) || ''),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log(`[gate-data] archive API ${apiBase}`);
  const catalog = JSON.parse(await fsp.readFile(path.join(root, 'site', 'console', 'console-catalog.json'), 'utf8'));
  const registry = await fetchArchivePlatforms();
  const index = buildConsoleIndex(catalog, registry.platforms);
  const stores = [
    ...index.consoles.map((entry) => ({ entry, kind: 'console', id: entry.id })),
    ...index.archiveOnly.map((entry) => ({ entry, kind: 'archive', id: entry.archivePlatformId })),
  ];
  const storeLoads = new Map();
  for (const store of stores) storeLoads.set(store.id, await loadConsoleStore(store.entry));

  const rawPlatforms = new Map();
  const rawPlatformIdsByPlatform = new Map();
  const invalidLaunchUrls = [];
  const invalidSourceUrls = [];
  const invalidRepositoryUrls = [];
  const duplicateIdsWithinPlatform = [];
  let rawRecords = 0;
  for (const platform of registry.platforms) {
    if (!platform || !platform.id) continue;
    const payload = await fetchArchivePlatform(platform.id);
    rawPlatforms.set(platform.id, payload);
    const ids = new Set();
    const platformIds = [];
    for (const game of payload.games || []) {
      const id = text(game && (game.id || game.game_id));
      if (!id) continue;
      if (ids.has(id)) duplicateIdsWithinPlatform.push({ platform: platform.id, gameId: id });
      ids.add(id);
      platformIds.push(id);
      rawRecords += 1;
      for (const port of Array.isArray(game.web_ports) ? game.web_ports : []) {
        if (text(port && port.launch_url) && !safeLaunchUrl(port.launch_url)) {
          invalidLaunchUrls.push({ platform: platform.id, gameId: id, field: 'launch_url', value: text(port.launch_url) });
        }
        if (text(port && port.source_url) && !safeUrl(port.source_url)) {
          invalidSourceUrls.push({ platform: platform.id, gameId: id, field: 'source_url', value: text(port.source_url) });
        }
        if (text(port && port.source_repository) && !safeUrl(port.source_repository)) {
          invalidRepositoryUrls.push({ platform: platform.id, gameId: id, field: 'source_repository', value: text(port.source_repository) });
        }
      }
      for (const repo of Array.isArray(game.source_repositories) ? game.source_repositories : []) {
        if (text(repo) && !safeUrl(repo)) {
          invalidRepositoryUrls.push({ platform: platform.id, gameId: id, field: 'source_repositories', value: text(repo) });
        }
      }
    }
    rawPlatformIdsByPlatform.set(platform.id, platformIds);
  }

  let storeCards = 0;
  let storeMappingMismatches = 0;
  let duplicateStoreRecords = 0;
  const storeDetails = [];
  for (const store of stores) {
    const result = storeLoads.get(store.id);
    const actual = result.games.map((game) => game.id).sort();
    const expectedSet = new Set();
    for (const platformId of store.entry.archivePlatformIds || []) {
      for (const id of rawPlatformIdsByPlatform.get(platformId) || []) expectedSet.add(id);
    }
    const expected = [...expectedSet].sort();
    const matches = JSON.stringify(actual) === JSON.stringify(expected);
    if (!matches) storeMappingMismatches += 1;
    if (new Set(actual).size !== actual.length) duplicateStoreRecords += 1;
    storeCards += actual.length;
    storeDetails.push({
      id: store.id,
      kind: store.kind,
      name: store.entry.name,
      status: result.state,
      archivePlatformIds: store.entry.archivePlatformIds || [],
      cards: actual.length,
      playable: result.games.filter((game) => game.canPlay).length,
      matchesArchivePlatformFiles: matches,
    });
  }

  const uniqueGames = new Map();
  for (const store of stores) {
    for (const game of storeLoads.get(store.id).games) {
      if (!uniqueGames.has(game.id)) uniqueGames.set(game.id, game);
    }
  }
  const statusCounts = {};
  let playableGames = 0;
  let playableWithoutLaunch = 0;
  for (const game of uniqueGames.values()) {
    statusCounts[game.statusKey] = (statusCounts[game.statusKey] || 0) + 1;
    if (game.canPlay) {
      playableGames += 1;
      if (!game.playablePort || !safeLaunchUrl(game.playablePort.launchUrl)) playableWithoutLaunch += 1;
    }
  }
  const uniqueCount = uniqueGames.size;
  const unavailableGames = uniqueCount - playableGames;
  const multiPlatformRepeats = rawRecords - uniqueCount;
  const missingPreviousPlayable = PREVIOUS_PLAYABLE.filter((id) => {
    const game = uniqueGames.get(id);
    return !game || !game.canPlay;
  });

  record('integrity', 'the console catalog and archive registry load', catalog.consoles.length === 53 && registry.platforms.length === 47, `${catalog.consoles.length} catalog consoles, ${registry.platforms.length} archive platforms`);
  record('integrity', 'all 60 stores have an exact archive platform mapping', stores.length === 60 && storeMappingMismatches === 0, `${stores.length} stores, ${storeMappingMismatches} mapping mismatches`);
  record('integrity', 'no duplicate game record exists inside a store or platform file', duplicateStoreRecords === 0 && duplicateIdsWithinPlatform.length === 0, `${duplicateStoreRecords} stores with duplicates, ${duplicateIdsWithinPlatform.length} platform-file duplicates`);
  record('integrity', 'every playable game has a clean http(s) launch URL', playableWithoutLaunch === 0, `${playableGames} playable, ${playableWithoutLaunch} without a safe launch URL`);
  record('integrity', 'every source, launch and repository URL in the raw archive is valid', invalidLaunchUrls.length === 0 && invalidSourceUrls.length === 0 && invalidRepositoryUrls.length === 0, `${invalidLaunchUrls.length} launch, ${invalidSourceUrls.length} source, ${invalidRepositoryUrls.length} repository invalid URLs`);
  record('integrity', 'all 16 previously supported playable games remain playable', missingPreviousPlayable.length === 0, `${PREVIOUS_PLAYABLE.length - missingPreviousPlayable.length}/${PREVIOUS_PLAYABLE.length} remain playable${missingPreviousPlayable.length ? ` — missing ${missingPreviousPlayable.join(', ')}` : ''}`);
  record('integrity', 'the recalculated totals are consistent', storeCards >= uniqueCount && uniqueCount > 0 && playableGames >= PREVIOUS_PLAYABLE.length, `${uniqueCount} unique, ${storeCards} store cards, ${playableGames} playable, ${unavailableGames} unavailable, ${multiPlatformRepeats} multi-platform repeats`);

  const dataReport = {
    generatedAt: new Date().toISOString(),
    archiveApi: apiBase,
    catalogConsoles: catalog.consoles.length,
    archivePlatforms: registry.platforms.length,
    archiveOnlyPlatforms: index.archiveOnly.length,
    stores: stores.length,
    rawPlatformRecords: rawRecords,
    uniqueGames: uniqueCount,
    storeCards,
    duplicateStoreRecords,
    duplicateIdsWithinPlatform,
    multiPlatformRepeats,
    playableGames,
    playableWithoutLaunch,
    unavailableGames,
    statusCounts,
    storeMappingMismatches,
    invalidLaunchUrls,
    invalidSourceUrls,
    invalidRepositoryUrls,
    storeDetails,
  };
  await fsp.writeFile(path.join(evidenceDir, 'data-integrity.json'), JSON.stringify(dataReport, null, 2));

  // ------------------------------------------------------- Hextris source
  const repoApi = await getBuffer('https://api.github.com/repos/Hextris/hextris');
  let repo = null;
  try {
    repo = repoApi.ok ? JSON.parse(repoApi.body.toString('utf8')) : null;
  } catch (error) {
    repo = null;
  }
  const repoAuthOk = Boolean(
    repo
    && repo.full_name === 'Hextris/hextris'
    && repo.owner
    && repo.owner.login === 'Hextris'
    && repo.default_branch === 'gh-pages'
    && repo.archived === false
  );
  record('hextris', 'the source repository is the official Hextris/hextris gh-pages repository', repoAuthOk, repo ? `${repo.full_name}, branch ${repo.default_branch}, homepage ${repo.homepage || 'not stated'}, archived ${repo.archived}` : `GitHub API HTTP ${repoApi.status}${repoApi.error ? ` ${repoApi.error}` : ''}`);

  const rawHtmlUrl = 'https://raw.githubusercontent.com/Hextris/hextris/gh-pages/index.html';
  const distHtmlUrl = 'https://raw.githack.com/Hextris/hextris/gh-pages/';
  const mirrorHtmlUrl = `${distHtmlUrl}index.html`;
  const rawHtml = await getBuffer(rawHtmlUrl);
  const mirrorHtml = await getBuffer(mirrorHtmlUrl);
  const htmlOk = rawHtml.ok && /<canvas[^>]*id=["']canvas["']/i.test(rawHtml.body.toString('utf8')) && /js\/main\.js/i.test(rawHtml.body.toString('utf8'));
  record('hextris', 'the official gh-pages HTML and its canvas entry load over HTTPS', htmlOk, `raw ${rawHtml.status} ${rawHtml.bytes} bytes sha256 ${rawHtml.sha256.slice(0, 16)}; mirror HTML ${mirrorHtml.status} ${mirrorHtml.bytes} bytes${mirrorHtml.error ? ` ${mirrorHtml.error}` : ''}`);

  const htmlText = rawHtml.body.toString('utf8');
  const assetPaths = new Set();
  for (const match of htmlText.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
    const value = text(match[1]);
    if (!value || /^(?:https?:)?\/\//i.test(value) || value.startsWith('data:') || value.startsWith('#') || value.startsWith('mailto:')) continue;
    const relative = value.replace(/^\.?\//, '').split(/[?#]/)[0];
    if (!relative) continue;
    assetPaths.add(relative);
  }
  const assetResults = [];
  let next = 0;
  const list = [...assetPaths];
  async function worker() {
    while (next < list.length) {
      const index = next;
      next += 1;
      const relative = list[index];
      const rawUrl = `https://raw.githubusercontent.com/Hextris/hextris/gh-pages/${relative}`;
      const mirrorUrl = `https://raw.githack.com/Hextris/hextris/gh-pages/${relative}`;
      const [rawAsset, mirrorAsset] = await Promise.all([getBuffer(rawUrl), getBuffer(mirrorUrl)]);
      assetResults[index] = {
        asset: relative,
        raw: { ok: rawAsset.ok, status: rawAsset.status, bytes: rawAsset.bytes, sha256: rawAsset.sha256, error: rawAsset.error || '' },
        mirror: { ok: mirrorAsset.ok, status: mirrorAsset.status, bytes: mirrorAsset.bytes, sha256: mirrorAsset.sha256, error: mirrorAsset.error || '' },
        match: rawAsset.ok && mirrorAsset.ok && rawAsset.sha256 === mirrorAsset.sha256,
      };
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, list.length)) }, worker));
  const assetFailures = assetResults.filter((item) => !item.raw.ok || !item.mirror.ok);
  const assetMismatches = assetResults.filter((item) => item.raw.ok && item.mirror.ok && !item.match);
  record('hextris', 'every official local game asset loads over HTTPS and matches the raw.githack mirror byte for byte', assetFailures.length === 0 && assetMismatches.length === 0, `${assetResults.length} assets, ${assetFailures.length} failed, ${assetMismatches.length} mismatched`);
  if (assetFailures.length || assetMismatches.length) {
    console.log(`[gate-data] asset failures: ${JSON.stringify([...assetFailures, ...assetMismatches].slice(0, 6))}`);
  }

  const directSite = await getBuffer('https://hextris.io/');
  const directTlsFailed = !directSite.ok;
  record('hextris', 'the direct hextris.io TLS failure is real and recorded, not hidden', directTlsFailed, directSite.ok ? `direct site answered HTTP ${directSite.status}` : `direct site failed: ${directSite.error || directSite.code || directSite.status}`);
  record('hextris', 'the raw.githack mirror is reachable over valid HTTPS', mirrorHtml.ok, `mirror HTML HTTP ${mirrorHtml.status}${mirrorHtml.error ? ` ${mirrorHtml.error}` : ''}`);

  const hextrisReport = {
    generatedAt: new Date().toISOString(),
    repository: repo ? {
      fullName: repo.full_name,
      owner: repo.owner && repo.owner.login,
      defaultBranch: repo.default_branch,
      homepage: repo.homepage,
      archived: repo.archived,
      hasPages: repo.has_pages,
      pushedAt: repo.pushed_at,
    } : null,
    rawHtml: { url: rawHtmlUrl, status: rawHtml.status, type: rawHtml.type, bytes: rawHtml.bytes, sha256: rawHtml.sha256, ok: htmlOk },
    mirrorHtml: { url: mirrorHtmlUrl, status: mirrorHtml.status, type: mirrorHtml.type, bytes: mirrorHtml.bytes, sha256: mirrorHtml.sha256, ok: mirrorHtml.ok, error: mirrorHtml.error || '' },
    directSite: { url: 'https://hextris.io/', status: directSite.status, ok: directSite.ok, error: directSite.error || '', code: directSite.code || '' },
    assets: assetResults,
    assetFailures,
    assetMismatches,
  };
  await fsp.writeFile(path.join(evidenceDir, 'hextris-audit.json'), JSON.stringify(hextrisReport, null, 2));

  const summary = {
    generatedAt: new Date().toISOString(),
    archiveApi: apiBase,
    checks,
    passed: checks.filter((item) => item.status === 'PASS').length,
    failed: checks.filter((item) => item.status === 'FAIL').length,
    data: dataReport,
    hextris: hextrisReport,
  };
  await fsp.writeFile(path.join(evidenceDir, 'data-gate-evidence.json'), JSON.stringify(summary, null, 2));
  await fsp.writeFile(path.join(evidenceDir, 'data-gate-summary.md'), `# Production Readiness Data Gate\n\n- ${summary.passed} passed, ${summary.failed} failed\n- ${new Date().toISOString()}\n\n${checks.map((item) => `- ${item.status} [${item.area}] ${item.name}${item.detail ? ` — ${item.detail}` : ''}`).join('\n')}\n`);
  console.log(`[gate-data] ${summary.passed} passed, ${summary.failed} failed`);
  process.exitCode = summary.failed === 0 ? 0 : 1;
}

let exitCode = 1;
try {
  await main();
  exitCode = checks.some((item) => item.status === 'FAIL') ? 1 : 0;
} catch (error) {
  record('data-gate', 'the data gate ran to its end', false, String((error && error.stack) || error).slice(0, 1200));
  exitCode = 1;
} finally {
  process.exit(exitCode);
}
