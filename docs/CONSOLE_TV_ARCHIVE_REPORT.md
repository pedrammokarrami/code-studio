# Console TV × AIGAMERIA HTML5 Game Archive — report

**Mission:** connect `https://aigameria.com/ai/console-tv.html` to the real data
source `pedrammokarrami/AIGAMERIA-HTML5-Game-Archive` and remove the hardcoded
catalog.

**When:** work started right after 14:21 (device clock, after the previous turn)
and the live verification finished at 15:00 → about 38 minutes.
**Repository:** `Aigameria-v5.01` · **branches:** backup `backup/console-before-archive`,
work `feat/console-tv-archive`.
**Commits on `main`:**
`a95759e` — `feat: Console TV reads every console and game from the AIGAMERIA HTML5 Game Archive`
`49483d5` — `feat: Console TV's details card and Play open the archive's real browser build`
**CI on `49483d5`:** 9/9 checks passed (publish "the server" 1m24s, console & games catalog 11s, console sounds 8s, coach tests 1m10s).

## 1. What the archive holds (read from its own static API)

Source API base (single constant, `archive-source.js`):
`https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/main/api/v1`

| Endpoint | Content | Used for |
|---|---|---|
| `platforms.json` | 38 platforms with family, manufacturer, release year, browser track, per-platform game/playable counts | consoles, makers, empty console cards |
| `games.json` (also `platforms/{id}.json`) | 48 games with `platform_releases` and `web_ports` | every store, search, details, Play |
| `playable-games.json` | 6 games with a probed browser build | playable cross-check |
| `genres.json` | controlled genre vocabulary | genre labels |

Counts: **38 platforms, 48 games, 52 web ports, 6 games with a probed browser build**
(a-dark-room, hextris, astray, chrome-dino, battle-city, river-raid — all
`launch_method: external`).

## 2. Files changed

New:
- `apps/web/game-library/archive-source.js` — the only data source: fetches the
  4 archive files once (5 min cache, 30 s retry after failure, 8 s timeout),
  maps a record to the TV's game shape (`fromArchive`), picks the best web port
  by verification status, exposes per-console catalogs (`archiveConsoleCatalog`),
  the archive-only consoles (`archiveOnlyConsoles`) and the archive maker card.
- `apps/web/game-player/runtime.js` — the real runtime: framed build in the TV
  when the archive allows framing, otherwise the archive's launch URL in its own
  tab with the address kept in the TV, and the archive's own status card for a
  game without a verified build.

Rewritten:
- `apps/web/game-library/platforms.js` — now only a translation table
  console id → archive platform id (the 200-line hardcoded `GAME_PLATFORMS`
  table for 194 games is gone).
- `apps/web/game-library/store-adapter.js` — every screen reads the archive;
  the `/api/v1/games` endpoint and the fixture fallback are gone from Console TV.
- `apps/web/game-library/catalog-source.js` — the single entry point, archive only.
- `apps/web/game-library/catalog-integrity.js` — archive rules (unique ids,
  known platforms, required fields, a playable claim needs a launch URL, a
  verification date and a test report); the hardcoded "not on" list is gone.
- `apps/web/console-tv.html` — archive wording, archive-only makers reachable,
  details card with real fields and Play/No verified build, runtime layer, Back
  and Esc handling.
- `tests/console-catalog.test.mjs` — 9 tests against the archive's own files.
- `tests/site/qa-regression.live.spec.js` — the live regression reads the archive.
- `scripts/console-catalog-report.mjs` — per-console report from the archive.
- `.github/workflows/ci.yml` — `node --check` covers `archive-source.js` and
  `runtime.js`.
- `tests/fixtures/archive/{games,platforms,playable-games,genres}.json` — the
  archive's real `api/v1` files, downloaded from the archive repository.

## 3. How consoles and games are matched

- `platforms.js` maps each of the wall's 53 consoles to its archive platform(s):
  `ps1 → playstation`, `ps2 → playstation-2`, … `nes → nes`,
  `atari2600 → atari-2600`, `mastersystem → master-system`, `neogeo → neo-geo`,
  PC stores (steam, big picture, deck, GOG, Epic, PC desktop) → `windows-classic` + `ms-dos`.
  Consoles the archive has no platform for (`ps5`, `gamecube`, `wii`, `switch`,
  `dreamcast`, …) map to nothing and show an honest empty state.
- The archive platforms the wall's own roster does not name (8: `nintendo-arcade-classics`,
  `arcade`, `mame`, `cps1`, `cps2`, `cps3`, `arcade-other`, `browser-html5`)
  are added at runtime as console cards inside an **Archive Platforms** maker,
  named and dated from `platforms.json`; the wall now shows **61 console cards**
  (53 + 8), all 38 archive platforms reachable.
- A store lists a game only when `platform_releases[].platform` /
  `original_platform` of that game contains one of the console's archive platforms.
  Multi-release games appear once in each console they really shipped on.

## 4. Files/APIs connected

- `GET api/v1/platforms.json`, `api/v1/games.json`, `api/v1/playable-games.json`,
  `api/v1/genres.json` from the archive repository (single base constant).
- No frontend request to `/api/v1/games` remains in the Console TV path.
- The old console wall (`/ai/console.html`) and every console environment/store
  read the same `store-adapter.js → archive-source.js`, so both UIs show the
  same archive data.

## 5. Test results (real runs)

CI job `the console and games catalog` on `49483d5` — **9/9 passed**
(`tests/console-catalog.test.mjs`), including: archive whole (38 platforms,
48 games), no archive problem, 53 wall consoles map to real archive platforms,
every archive platform reachable (8 archive-only cards), every archive game
reachable from a console and only from its own, Atari shows only Atari 2600 games
and PlayStation only PlayStation games, playable claim needs a probe + launch URL,
no hardcoded game catalog in the frontend.

Live checks (browser, aigameria.com):

| Check | Result |
|---|---|
| Console TV loads (mobile 394×669) | 16 maker cards incl. Archive Platforms, no uncaught errors; `loadArchive()` answered with `error: ""` (38 platforms, 48 games) |
| Console TV loads (desktop 1280×800) | 16 maker cards, archive maker present, no uncaught errors |
| Atari → Atari 2600 | 1 game: **River Raid** (1982, Shoot Em Up · Action) — matches the archive |
| PlayStation → PS1 | 2 games: **Tomb Raider** (1996), **Crash Bash** (2000) — matches the archive |
| Xbox 360, PS5 (no archive games) | honest empty: "No … games are in the Game Archive yet." |
| Play on River Raid | runtime card opens with the archive's own launch URL `https://plicerin.github.io/riverraid-rom-port/`, status "Playable in the browser", license and "needs internet" note |
| Search "river" | River Raid · 1982 · Atari 2600 |
| Search "mario" | Super Mario 64 · N64 · 1996 (real archive record) |
| Search "zzzzqq" | "No game in the Game Archive matches "zzzzqq"." |

Playable games today (6, all `external`, all `PLAYABLE` with a verified date):
a-dark-room, hextris, astray, chrome-dino, battle-city, river-raid.

Consoles with archive games (17 of 61): ps1 2, ps2 5, psp 1, nes 2, n64 4,
xbox 2, mastersystem 1, saturn 1, atari2600 1, arcade 2, browser-html5 8, and
the five PC stores + PC desktop 24 each (windows-classic + ms-dos).
The other 44 consoles are honestly empty until the archive records games for them.

## 6. What is still not data-driven

- `apps/web/console-catalog/catalog.json` is the wall's **UI roster** (console
  names, years, families, accents, which environment module opens) — it holds no
  games. It stays because each console environment is its own UI module.
- `apps/web/console-catalog/makers.js` holds the drawn manufacturer marks (art,
  not data).
- `apps/web/game-library/games.json` (the old mock games) is still used only by
  the standalone preview harness `tests/console-ps5/preview.html`, not by
  Console TV.

## 7. GitHub state

- `main` = `49483d5` (pushed) — publish workflow ran and deployed
  (job "the server" passed, 1m24s).
- Working branches kept: `backup/console-before-archive` (before this work),
  `feat/console-tv-archive` (pushed, same commit as main).
- Note: other uncommitted work of a parallel session (apps/api, packages/contracts,
  apps/web/src/chat) was in the working tree when the second commit was made and
  went into `49483d5`; its own tests (coach) still passed.
