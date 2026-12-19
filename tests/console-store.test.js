import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const dir = path.join(root, 'site', 'console');
const persian = /[\u0600-\u06ff]/;

const api = await import('../site/console/archive-api.js');
const logos = await import('../site/console/console-logos.js');
await import('../site/console/runtime-player.js');
const store = await import('../site/console/console-store.js');

const catalog = JSON.parse(await fsp.readFile(path.join(dir, 'console-catalog.json'), 'utf8'));
const byId = new Map(catalog.consoles.map((entry) => [entry.id, entry]));

function platform(id, name, aliases = [], family = 'Test', year = null, generation = null, extra = {}) {
  return {
    id,
    name,
    aliases,
    family,
    manufacturer: family,
    release_year: year,
    generation,
    handheld: false,
    browser_track: 'browser_candidate',
    notes: '',
    stats: {
      game_count: 1,
      web_port_count: 1,
      browser_playable_games: 0,
      browser_playable_web_ports: 0,
      browser_playable_with_user_files_games: 0,
      browser_partial_games: 0,
      needs_user_assets_games: 0,
      external_only_games: 0,
      research_only_games: 0,
      playability_classes: {},
      execution_status: {},
      ...(extra.stats || {}),
    },
    ...extra,
  };
}

const platforms = [
  platform('playstation', 'PlayStation (PS1)', ['PS1', 'PSX'], 'Sony', 1994, 5),
  platform('playstation-2', 'PlayStation 2', ['PS2'], 'Sony', 2000, 6),
  platform('playstation-3', 'PlayStation 3', ['PS3'], 'Sony', 2006, 7),
  platform('playstation-4', 'PlayStation 4', ['PS4'], 'Sony', 2013, 8),
  platform('playstation-vita', 'PlayStation Vita', ['PS Vita', 'Vita'], 'Sony', 2011, 8),
  platform('psp', 'PlayStation Portable', ['PSP'], 'Sony', 2004, 7),
  platform('nes', 'Nintendo Entertainment System (NES)', ['Famicom'], 'Nintendo', 1983, 3),
  platform('snes', 'Super Nintendo Entertainment System (SNES)', ['Super Famicom'], 'Nintendo', 1990, 4),
  platform('nintendo-64', 'Nintendo 64', ['N64'], 'Nintendo', 1996, 5),
  platform('gamecube', 'Nintendo GameCube', ['GameCube', 'GC'], 'Nintendo', 2001, 6),
  platform('wii', 'Nintendo Wii', ['Wii'], 'Nintendo', 2006, 7),
  platform('wii-u', 'Nintendo Wii U', ['Wii U'], 'Nintendo', 2012, 8),
  platform('nintendo-switch', 'Nintendo Switch', ['Switch'], 'Nintendo', 2017, '8/9'),
  platform('nintendo-ds', 'Nintendo DS', ['DS', 'NDS'], 'Nintendo', 2004, 7),
  platform('nintendo-3ds', 'Nintendo 3DS', ['3DS'], 'Nintendo', 2011, 8),
  platform('game-boy', 'Game Boy', [], 'Nintendo', 1989, 4),
  platform('game-boy-color', 'Game Boy Color', ['GBC'], 'Nintendo', 1998, 5),
  platform('game-boy-advance', 'Game Boy Advance', ['GBA'], 'Nintendo', 2001, 6),
  platform('xbox-classic', 'Xbox (Classic)', ['Original Xbox', 'Xbox'], 'Microsoft', 2001, 6),
  platform('xbox-360', 'Xbox 360', ['X360'], 'Microsoft', 2005, 7),
  platform('xbox-one', 'Xbox One', ['XONE'], 'Microsoft', 2013, 8),
  platform('xbox-series', 'Xbox Series X/S', ['Xbox Series'], 'Microsoft', 2020, 9),
  platform('mega-drive', 'Mega Drive / Genesis', ['Sega Mega Drive', 'Sega Genesis', 'Genesis'], 'Sega', 1988, 4),
  platform('master-system', 'Master System', ['Sega Master System', 'SMS'], 'Sega', 1985, 3),
  platform('pc-engine', 'PC Engine / TurboGrafx-16', ['PC Engine', 'TurboGrafx-16', 'TurboGrafx', 'PCE'], 'Other', 1987, 4),
  platform('neo-geo', 'Neo Geo', ['Neo Geo AES', 'Neo Geo MVS'], 'Arcade', 1990, 4),
  platform('windows-classic', 'Windows Classic Games', ['Windows 9x/XP era', 'Win32'], 'Microsoft', 1995, 'OS/PC'),
  platform('ms-dos', 'MS-DOS', ['DOS'], 'Microsoft', 1981, 'OS/PC'),
  platform('browser-html5', 'Browser (HTML5) Native', ['Web native', 'Browser game'], 'PC & Browser Native', 2014, 'Web'),
  platform('arcade', 'Arcade (Classic)', ['Coin-op arcade'], 'Arcade', null, null),
];

function idsFor(consoleId, list = platforms) {
  return api.matchArchivePlatforms(byId.get(consoleId), list).map((item) => item.id);
}

test('the console catalog is the registry and every console has its identity', () => {
  assert.equal(catalog.families.length, 11);
  assert.equal(catalog.consoles.length, 53);
  const ids = new Set();
  for (const entry of catalog.consoles) {
    assert.ok(!ids.has(entry.id), `console id '${entry.id}' is unique`);
    ids.add(entry.id);
    for (const field of ['id', 'name', 'label', 'wordmark', 'family', 'year', 'maker', 'os', 'boot']) {
      assert.ok(entry[field] !== undefined && entry[field] !== null && String(entry[field]).trim() !== '', `${entry.id} carries ${field}`);
    }
    assert.ok(catalog.families.some((family) => family.id === entry.family), `${entry.id} belongs to a registered family`);
  }
});

test('every console opens its own store, mapped only by verified platform metadata', () => {
  // Generations never match an older console: PS5 is not the PS1 platform.
  assert.deepEqual(idsFor('ps1'), ['playstation']);
  assert.deepEqual(idsFor('ps2'), ['playstation-2']);
  assert.deepEqual(idsFor('ps3'), ['playstation-3']);
  assert.deepEqual(idsFor('ps4'), ['playstation-4']);
  assert.deepEqual(idsFor('ps5'), []);
  assert.deepEqual(idsFor('psp'), ['psp']);
  assert.deepEqual(idsFor('psvita'), ['playstation-vita']);

  assert.deepEqual(idsFor('nes'), ['nes']);
  assert.deepEqual(idsFor('snes'), ['snes']);
  assert.deepEqual(idsFor('n64'), ['nintendo-64']);
  assert.deepEqual(idsFor('gamecube'), ['gamecube']);
  assert.deepEqual(idsFor('wii'), ['wii']);
  assert.deepEqual(idsFor('wiiu'), ['wii-u']);
  assert.deepEqual(idsFor('switch'), ['nintendo-switch']);
  assert.deepEqual(idsFor('switch2'), []);
  assert.deepEqual(idsFor('gameboy'), ['game-boy']);
  assert.deepEqual(idsFor('gbc'), ['game-boy-color']);
  assert.deepEqual(idsFor('gba'), ['game-boy-advance']);
  assert.deepEqual(idsFor('ds'), ['nintendo-ds']);
  assert.deepEqual(idsFor('3ds'), ['nintendo-3ds']);

  // A bare 'Xbox' never grabs the 360, One or Series: aliases are exact tokens.
  assert.deepEqual(idsFor('xbox'), ['xbox-classic']);
  assert.deepEqual(idsFor('xbox360'), ['xbox-360']);
  assert.deepEqual(idsFor('xboxone'), ['xbox-one']);
  assert.deepEqual(idsFor('xboxseries'), ['xbox-series']);

  assert.deepEqual(idsFor('genesis'), ['mega-drive']);
  assert.deepEqual(idsFor('megadrive'), ['mega-drive']);
  assert.deepEqual(idsFor('mastersystem'), ['master-system']);
  assert.deepEqual(idsFor('pcengine'), ['pc-engine']);
  assert.deepEqual(idsFor('turbografx16'), ['pc-engine']);
  assert.deepEqual(idsFor('neogeo'), ['neo-geo']);

  // Consoles the archive does not register are honestly empty, not mixed.
  assert.deepEqual(idsFor('c64'), []);
  assert.deepEqual(idsFor('msx'), []);
  assert.deepEqual(idsFor('amiga'), []);
  assert.deepEqual(idsFor('3do'), []);
  assert.deepEqual(idsFor('neogeopocket'), []);
  assert.deepEqual(idsFor('wonderswan'), []);

  // The PC storefronts are desktop stores: Windows, MS-DOS and browser native.
  for (const id of ['pcdesktop', 'steam', 'steambigpicture', 'steamdeck', 'gog', 'epicgames']) {
    assert.deepEqual(idsFor(id), ['windows-classic', 'ms-dos', 'browser-html5'], `${id} is a desktop store`);
  }
});

test('a game keeps every platform and only a verified port can be played', () => {
  const names = new Map(platforms.map((item) => [item.id, item.name]));
  const multi = {
    id: 'multi-platform',
    title: 'Multi Platform',
    aliases: ['MP'],
    developer: 'Dev',
    publisher: 'Pub',
    original_release_year: 2001,
    genre: ['action_adventure'],
    original_platform: 'windows-classic',
    platform_releases: [
      { platform: 'windows-classic', release_year: 2001, is_original: true, region: null, notes: null },
      { platform: 'playstation-2', release_year: 2002, is_original: false, region: null, notes: null },
    ],
    web_ports: [
      { name: 'Broken port', verification_status: 'BROKEN', launch_url: 'https://broken.example/game' },
      {
        name: 'Verified port',
        verification_status: 'PLAYABLE',
        launch_url: 'https://verified.example/game',
        source_url: 'https://source.example/game',
        source_repository: 'https://github.com/example/game',
        test_report: 'validation/reports/playwright-results.json',
        technology: ['HTML5', 'Canvas'],
        controller_support: ['keyboard', 'touch'],
        last_verified: '2026-12-17',
        engine: 'canvas',
      },
      { name: 'Needs files', verification_status: 'NEEDS_USER_ASSETS', launch_url: 'https://files.example/game' },
    ],
    artwork: [],
    legal_status: 'OPEN_LICENSE',
    verification_date: '2026-12-17',
    metadata_source: 'unit test',
  };
  const normalized = api.normalizeGame(multi, byId.get('ps2'), ['playstation-2'], names);
  assert.equal(normalized.id, 'multi-platform');
  assert.equal(normalized.year, 2002, 'the year in this store is the PlayStation 2 release year');
  assert.equal(normalized.originalReleaseYear, 2001);
  assert.deepEqual(normalized.storePlatforms, ['playstation-2']);
  assert.equal(normalized.platformReleases.length, 2, 'both original platforms are kept');
  assert.equal(normalized.platformReleases.find((release) => release.isOriginal).platform, 'windows-classic');
  assert.deepEqual(normalized.platformNames, ['Windows Classic Games', 'PlayStation 2']);
  assert.equal(normalized.statusKey, 'PLAYABLE');
  assert.equal(normalized.canPlay, true);
  assert.equal(normalized.playablePort.name, 'Verified port');
  assert.equal(normalized.playablePort.launchUrl, 'https://verified.example/game');
  assert.equal(normalized.playablePort.testReport, `${api.archiveLinks().rawRoot}validation/reports/playwright-results.json`);
  assert.match(normalized.searchText, /multi platform/);
  assert.match(normalized.searchText, /action adventure/);
  assert.equal(normalized.genres[0], 'Action Adventure');

  const blocked = api.normalizeGame(
    {
      id: 'blocked',
      title: 'Blocked',
      execution_status: 'NEEDS_USER_ASSETS',
      genre: ['strategy'],
      platform_releases: [{ platform: 'playstation-2', release_year: 2001, is_original: true }],
      web_ports: [{ name: 'Files', verification_status: 'NEEDS_USER_ASSETS', launch_url: 'https://files.example/', asset_requirements: ['GAME.BIN'] }],
    },
    byId.get('ps2'),
    ['playstation-2'],
    names,
  );
  assert.equal(blocked.statusKey, 'NEEDS_USER_FILES');
  assert.equal(blocked.canPlay, false);
  assert.deepEqual(blocked.requiredUserAssets, ['GAME.BIN']);

  const broken = api.normalizeGame(
    {
      id: 'broken',
      title: 'Broken',
      execution_status: 'BROKEN',
      platform_releases: [{ platform: 'playstation', release_year: 1995, is_original: true }],
      web_ports: [{ name: 'Broken', verification_status: 'BROKEN', launch_url: 'https://broken.example/' }],
    },
    byId.get('ps1'),
    ['playstation'],
    names,
  );
  assert.equal(broken.statusKey, 'BROKEN');
  assert.equal(broken.canPlay, false);
  assert.equal(broken.status.tone, 'broken');

  const partial = api.normalizeGame(
    {
      id: 'partial',
      title: 'Partial',
      platform_releases: [{ platform: 'nes', release_year: 1985, is_original: true }],
      web_ports: [{ name: 'Partial', verification_status: 'PARTIALLY_PLAYABLE', launch_url: 'https://partial.example/' }],
    },
    byId.get('nes'),
    ['nes'],
    names,
  );
  assert.equal(partial.statusKey, 'PARTIALLY_PLAYABLE');
  assert.equal(partial.canPlay, true);

  const unsafe = api.normalizeGame(
    {
      id: 'unsafe',
      title: 'Unsafe',
      platform_releases: [{ platform: 'nes', release_year: 1985, is_original: true }],
      web_ports: [{ name: 'Unsafe', verification_status: 'PLAYABLE', launch_url: 'javascript:alert(1)' }],
    },
    byId.get('nes'),
    ['nes'],
    names,
  );
  assert.equal(unsafe.playablePort, null, 'a javascript URL is never launched');
  assert.equal(unsafe.canPlay, false);

  const research = api.normalizeGame(
    {
      id: 'research',
      title: 'Research',
      execution_status: 'RESEARCH_ONLY',
      platform_releases: [{ platform: 'gamecube', release_year: 2001, is_original: true }],
      web_ports: [],
    },
    byId.get('gamecube'),
    ['gamecube'],
    names,
  );
  assert.equal(research.statusKey, 'RESEARCH_ONLY');
  assert.equal(research.canPlay, false);
});

test('the runtime catalog only matches the console it actually supports', () => {
  const runtimes = [
    { runtime_id: 'fceumm', display_name: 'FCEUmm', supported_systems: ['NES', 'Famicom'], browser_adapter_implemented: false },
    { runtime_id: 'gambatte', display_name: 'Gambatte', supported_systems: ['Game Boy', 'Game Boy Color'], browser_adapter_implemented: false },
    { runtime_id: 'genesis-plus', display_name: 'Genesis Plus GX', supported_systems: ['Sega Master System', 'Sega Genesis / Mega Drive', 'Sega CD'], browser_adapter_implemented: false },
    { runtime_id: 'emulatorjs', display_name: 'EmulatorJS', supported_systems: ['Browser', 'WebAssembly'], browser_adapter_implemented: false },
    { runtime_id: 'ps-web', display_name: 'PlayStation Web', supported_systems: ['PlayStation 1', 'PlayStation 2', 'PlayStation 3', 'Browser'], browser_adapter_implemented: false },
    { runtime_id: 'windows-native', display_name: 'Windows Native', supported_systems: ['Windows', 'Linux', 'macOS'], browser_adapter_implemented: false },
  ];
  const ids = (consoleId) => api.matchRuntimeEntries(runtimes, byId.get(consoleId), platforms.filter((item) => idsFor(consoleId).includes(item.id))).map((item) => item.runtime_id);
  assert.deepEqual(ids('nes'), ['fceumm']);
  assert.deepEqual(ids('genesis'), ['genesis-plus']);
  assert.deepEqual(ids('ps2'), ['ps-web']);
  assert.ok(!ids('nes').includes('gambatte'));
  assert.ok(!ids('ps2').includes('fceumm'));
  assert.deepEqual(ids('pcdesktop'), ['emulatorjs', 'ps-web', 'windows-native']);
  assert.deepEqual(ids('c64'), []);
});

test('the wall indexes all consoles and catches archive-only platforms', () => {
  const index = api.buildConsoleIndex(catalog, platforms);
  assert.equal(index.consoles.length, 53);
  assert.equal(index.archiveOnly.length, 1, 'only the arcade platform has no catalog console');
  assert.equal(index.archiveOnly[0].id, 'archive:arcade');
  assert.equal(index.archiveOnly[0].archivePlatformId, 'arcade');
  assert.equal(index.archiveOnly[0].archiveOnly, true);
  assert.ok(index.archiveOnly[0].accent);
  assert.deepEqual(byId.get('ps2') && index.consoles.find((entry) => entry.id === 'ps2').archivePlatformIds, ['playstation-2']);
  assert.deepEqual(index.consoles.find((entry) => entry.id === 'ps5').archivePlatformIds, []);
  assert.ok(index.consoles.find((entry) => entry.id === 'ps2').archiveGameCount >= 1);
});

test('search, genre, availability and sort filter only the current store', () => {
  const games = [
    { id: 'b', title: 'Beta Quest', category: 'Action', availability: 'playable', searchText: 'beta quest action 2002', canPlay: true, year: 2002, genre: 'Action' },
    { id: 'a', title: 'Alpha Racer', category: 'Racing', availability: 'pending', searchText: 'alpha racer racing 1998', canPlay: false, year: 1998, genre: 'Racing' },
    { id: 'c', title: 'Gamma Story', category: 'Adventure', availability: 'unavailable', searchText: 'gamma story adventure', canPlay: false, year: null, genre: 'Adventure' },
  ];
  const result = { games };
  const all = { query: '', genre: 'All', availability: 'all', sort: 'featured' };
  assert.deepEqual(store.filteredGames(result, all).map((game) => game.id), ['b', 'a', 'c']);
  assert.deepEqual(store.filteredGames(result, { ...all, query: 'alpha' }).map((game) => game.id), ['a']);
  assert.deepEqual(store.filteredGames(result, { ...all, query: 'nothing' }), []);
  assert.deepEqual(store.filteredGames(result, { ...all, genre: 'Action' }).map((game) => game.id), ['b']);
  assert.deepEqual(store.filteredGames(result, { ...all, availability: 'unavailable' }).map((game) => game.id), ['c']);
  assert.deepEqual(store.filteredGames(result, { ...all, sort: 'title-asc' }).map((game) => game.id), ['a', 'b', 'c']);
  assert.deepEqual(store.filteredGames(result, { ...all, sort: 'title-desc' }).map((game) => game.id), ['c', 'b', 'a']);
  assert.deepEqual(store.filteredGames(result, { ...all, sort: 'year-desc' }).map((game) => game.id), ['b', 'a', 'c']);
  assert.deepEqual(store.filteredGames(result, { ...all, sort: 'year-asc' }).map((game) => game.id), ['a', 'b', 'c']);
});

test('every console has its own mark and generated covers carry no official claim', () => {
  const marks = new Set();
  for (const entry of catalog.consoles) {
    const mark = logos.consoleMark(entry);
    assert.match(mark, /^<svg /);
    assert.match(mark, /aria-label="/);
    marks.add(mark);
    const word = logos.consoleWordmark(entry);
    assert.match(word, /cs-logo-wordmark/);
  }
  assert.ok(marks.size >= 30, `the marks differ per console (${marks.size} distinct marks)`);
  const cover = logos.coverStyle({ id: 'example', genre: 'Racing' }, byId.get('ps2'));
  assert.equal(cover.motif, 'grid');
  assert.match(cover.style, /--c1:/);
  assert.equal(logos.esc('<script>'), '&lt;script&gt;');
});

test('the page reads the archive and never hardcodes a game list', async () => {
  const page = await fsp.readFile(path.join(dir, 'index.html'), 'utf8');
  const script = await fsp.readFile(path.join(dir, 'console-store.js'), 'utf8');
  const adapter = await fsp.readFile(path.join(dir, 'archive-api.js'), 'utf8');
  const player = await fsp.readFile(path.join(dir, 'runtime-player.js'), 'utf8');
  const looks = await fsp.readFile(path.join(dir, 'console-store.css'), 'utf8');
  for (const [name, source] of [['page', page], ['script', script], ['adapter', adapter], ['player', player], ['styles', looks]]) {
    assert.doesNotMatch(source, persian, `${name} speaks English only`);
  }
  assert.match(page, /console-store\.js\?v=1/, 'the page starts its own module');
  assert.match(page, /aigameria-archive-api/, 'the archive API is a setting');
  assert.match(page, /id="detail"/, 'the detail layer exists');
  assert.match(page, /id="player"/, 'the runtime layer exists');
  assert.match(adapter, /\/platforms\.json/, 'the archive platform registry is read');
  assert.match(adapter, /\/platforms\/\$\{encodeURIComponent\(id\)\}\.json/, 'each platform is read from the archive');
  assert.match(adapter, /\/runtime\/compatibility\.json/, 'the Universal Gaming Runtime catalog is read');
  assert.doesNotMatch(script, /Battle City|River Raid|Hextris|A Dark Room|Grand Theft Auto/, 'no game list is written in the page');
  assert.match(script, /data-play=/, 'Play is driven by archive status');
  assert.match(player, /class="cs-player-frame"/, 'the game runs in a real frame');
  assert.match(player, /launchUrl/, 'the launch URL is the archive web port');
  assert.match(player, /aigameria-console-runtime/, 'every launch is logged');
  assert.match(looks, /prefers-reduced-motion: reduce/, 'reduced motion is respected');
  assert.match(looks, /backdrop-filter: blur/, 'the glass surface is real');
});

test('the runtime detects an unreachable launch and keeps the official mirror inside its frame', async () => {
  const player = await fsp.readFile(path.join(dir, 'runtime-player.js'), 'utf8');
  assert.match(player, /mode: 'no-cors'/, 'the launch site is preflighted for a TLS or network failure');
  assert.match(player, /FRAME_FALLBACKS/, 'a verified launch fallback is named as compatibility data');
  assert.match(player, /https:\/\/raw\.githack\.com\/Hextris\/hextris\/gh-pages\//, 'the fallback is the official gh-pages build of Hextris');
  assert.match(player, /raw\.githubusercontent\.com\/Hextris\/hextris\/gh-pages\/index\.html/, 'the fallback reads the source HTML from the game repository');
  assert.match(player, /srcdoc/, 'the fallback stays inside the console runtime frame');
  assert.match(player, /could not reach/, 'an unreachable launch states why it could not load');
  assert.match(player, /via: state\.fallbackUsed \? 'mirror' : 'direct'/, 'the launch log records whether the direct page or the mirror ran');
});

test('the server, the hub and the deploy all carry the console stores', async () => {
  const server = await fsp.readFile(path.join(root, 'server', 'index.js'), 'utf8');
  assert.match(server, /const consoleDir = path\.join\(appRoot, 'site', 'console'\)/);
  assert.match(server, /url\.pathname\.startsWith\('\/console\/'\)/);
  const hub = await fsp.readFile(path.join(root, 'site', 'hub', 'index.html'), 'utf8');
  assert.match(hub, /href="\/console\/"/, 'the hub links to the console stores');
  const deploy = await fsp.readFile(path.join(root, '.github', 'workflows', 'deploy-hub.yml'), 'utf8');
  assert.match(deploy, /- 'site\/console\/\*\*'/, 'a change of the stores starts the deploy');
  assert.match(deploy, /Publish the Universal Console Stores/);
  assert.match(deploy, /Read the live console stores back/);
  const workflow = await fsp.readFile(path.join(root, '.github', 'workflows', 'console-stores.yml'), 'utf8');
  assert.match(workflow, /playwright@1\.66\.0/);
  assert.match(workflow, /node --test tests\/console-store\.test\.js/);
  assert.match(workflow, /node scripts\/console-store-check\.js evidence\/console-stores/);
});
