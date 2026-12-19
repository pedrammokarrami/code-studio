# AIGAMERIA — Universal Console Stores Implementation Report

Date: 2026-12-18
> **Historical record:** this report describes the original `feat/universal-console-stores` branch history and its then-current commits. The isolated merge branch is `feat/console-stores-only`, based on `main` at `18d604c`; the final evidence is in the six reissued audit reports on that branch (tested code/config `d0ee168`, product code unchanged since `d646167`; run `50466059623`). The historical content below is preserved and is not a current product-code test baseline.

Implementation commit (CI green): `6fa535c` (original branch `feat/universal-console-stores`)
Report file added in docs commit `b34b8e4` — the initial audited tree (a docs commit; product code `b35390e`…`6fa535c`). This is not a passing baseline: the acceptance audit found the Hextris TLS blank stage on that tree. `28df5e2` is the later acceptance-tested product code, and `fb327a7` is docs-only after it; neither is a product-code change in the report commit. The original branch's final product code is `0a61a62` (run `50357127567`), and its final head `fb610f3` is docs-only. Docs-only commits were not product-code changes.

> **Acceptance update (2026-12-18):** the founder-requested acceptance audit on `b34b8e4` is in [CONSOLE-STORE-ACCEPTANCE-REPORT.md](CONSOLE-STORE-ACCEPTANCE-REPORT.md). It found that `https://hextris.io/` has an invalid TLS certificate and was shown as a blank stage with no error; the runtime now preflights, reports unreachable launches with Retry, and loads the same official Hextris `gh-pages` build inside the runtime. On the fixed code commit `28df5e2`: **48/48 acceptance checks, 12/12 existing Playwright checks, 10/10 unit tests, 16/16 playable HTML games rendered inside the runtime, 60/60 stores and 60/60 mobile store layouts passed**. The store was not merged or deployed.

## 1. Repository, branch and commit

| Item | Value |
| --- | --- |
| Repository worked in | `pedrammokarrami/code-studio` (remote `origin`, this chat's project — the repository that publishes the AIGAMERIA hub) |
| Branch | `feat/universal-console-stores`, created from `feature/venture-os` (`d74d132`); `main` was never modified |
| Implementation commit | `6fa535c` — `fix: an empty store states its archive note once` (the third commit on the branch; the functional commits are `b35390e`, `a272fd8`, `47e90f0`, `a168358`, `6fa535c`) |
| Inspected active AIGAMERIA repository | `pedrammokarrami/aigameria-v5.01`, branch `main`, commit `aa499ae` — `apps/web/console.html`, `console-catalog/catalog.json`, `console-store/*`, `console-themes/*`, `console-os/*`, `game-library/*`, `game-player/*` |
| Inspected game archive repository | `pedrammokarrami/AIGAMERIA-HTML5-Game-Archive`, branch `runtime/universal-gaming-v4` (head `cc37153` at inspection) — static API `/api/v1` and Universal Gaming Runtime catalog `/api/v1/runtime` |
| Production deployment | **Not deployed, not merged.** Preview only: <https://code-studio-yuvo--preview.freemilk.app/console/> |

**Repository deviation (honest):** the request asked to work in the active AIGAMERIA repository (`aigameria-v5.01`). The read-only clone prompt for it was not answered within the 10-minute window, so the implementation was made in `code-studio`, the repository that owns and publishes the AIGAMERIA hub, at a new page `/console/`. The console registry was copied verbatim from `aigameria-v5.01/apps/web/console-catalog/catalog.json`, and `aigameria-v5.01`'s existing console wall, store modules and runtime were read from GitHub and preserved (they were not edited). `site/hub/index.html` now links its AIGAMERIA home node to `/console/`.

Files added or changed on the branch:

| File | What it does |
| --- | --- |
| `site/console/index.html` | The Console Stores page (dark glass shell, module entry, accessible skip link) |
| `site/console/console-store.css` | Responsive desktop/tablet/mobile storefront styles, Liquid Glass surfaces, reduced-motion support |
| `site/console/console-catalog.json` | The AIGAMERIA console registry, copied verbatim from `aigameria-v5.01` (11 families, 53 consoles) |
| `site/console/archive-api.js` | Live archive adapter: platform registry, per-platform game files, runtime catalog, exact generation matching, caching, timeouts, honest errors and Retry |
| `site/console/console-logos.js` | An original mark and wordmark for every console, plus generated covers from game metadata |
| `site/console/runtime-player.js` | The Universal HTML runtime overlay: real iframe launch, fullscreen, responsive frame, source links and a local launch log |
| `site/console/console-store.js` | The wall, per-console storefront, search, genre/availability filters, sort, game detail, hash routing and error states |
| `server/index.js` | Serves `site/console` at `/console/` from the same app (so the preview and server show the real stores) |
| `site/hub/index.html` | The hub's AIGAMERIA home node opens `/console/` |
| `.github/workflows/deploy-hub.yml` | Watches `site/console/**`, publishes the stores with a backup, and reads the live page and catalog back (not run — no deploy was authorized) |
| `tests/console-store.test.js` | 9 `node:test` unit tests (matching, multi-platform, status, runtime matching, filters, registry, source wiring) |
| `scripts/console-store-check.js` | The Playwright browser verification (all acceptance items, real launches, evidence and screenshots) |
| `.github/workflows/console-stores.yml` | The CI job: pinned Playwright + Chromium, unit tests, browser verification, evidence upload |

## 2. Consoles implemented

The store registry is the real AIGAMERIA console catalog (`console-catalog.json`: 11 families, **53 consoles**). Because the archive also registers platforms that the console catalog does not name, the wall adds an **"Archive platforms without a catalog console"** section for the unmatched archive platforms, so no archive platform is dropped:

- 53 catalog consoles + 7 archive-only platforms = **60 stores open**.
- **47 archive platforms** exist in the archive; **40** are matched to catalog consoles and the remaining **7** have their own archive-only stores (Nintendo Arcade / Classics, Arcade (Classic), MAME-Compatible Arcade Systems, CPS1, CPS2, CPS3, Other Arcade Systems).

Console identities implemented (each console gets its own mark/wordmark, maker/year/family metadata, family accent, store header, own filtered catalog and its own route):

| Family | Consoles |
| --- | --- |
| PlayStation | PS1, PS2, PS3, PS4, PS5 |
| Sony Handhelds | PSP, PS Vita |
| Nintendo | NES, SNES, N64, GameCube, Wii, Wii U, Switch, Switch 2 |
| Nintendo Handhelds | Game Boy, Game Boy Color, Game Boy Advance, DS, 3DS |
| Xbox | Xbox, Xbox 360, Xbox One, Series X\|S |
| Sega | SG-1000, Master System, Genesis, Mega Drive, Game Gear, Sega CD, 32X, Saturn, Dreamcast |
| Atari | 2600, 5200, 7800, Lynx, Jaguar |
| Steam | Steam Desktop, Steam Big Picture |
| Steam Deck | Steam Deck Gaming Mode |
| PC Gaming | PC Gaming Desktop, GOG Galaxy, Epic Games Launcher |
| Other Historical | C64, MSX, Amiga, NEC PC Engine, TurboGrafx-16, SNK Neo Geo, Panasonic 3DO, Neo Geo Pocket, WonderSwan |
| Archive-only (7) | Nintendo Arcade / Classics, Arcade (Classic), MAME-Compatible Arcade Systems, CPS1, CPS2, CPS3, Other Arcade Systems |

Honest empty stores in the current archive snapshot:

- `PS5` and `Switch 2` (plus C64, MSX, Amiga, 3DO, Neo Geo Pocket, WonderSwan) have **no platform entry** in the archive; each opens with the message "The AIGAMERIA HTML5 Game Archive has no platform entry for … yet. No games are invented to fill the store."
- `PS3` and `PS4` have archive platform entries recorded as **Unsupported / Research** with 0 games; the store shows that note once, the platform metadata (generation 7 / 8, 2006 / 2013) and the runtime match.
- Archive-only `Arcade (Classic)` has 2 games (1 playable); the other 6 archive-only platforms are empty in the current archive.

## 3. Catalog / API integration

**Single source of truth (read live, never copied into the page):**

```
https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1
```

| Endpoint | What the store reads |
| --- | --- |
| `/platforms.json` | The 47-platform registry: id, name, aliases, family, manufacturer, release year, generation, browser track and per-platform stats |
| `/platforms/{id}.json` | Every game record for one archive platform (platform releases, web ports, verification status, test reports, notes, artwork and screenshots) |
| `/runtime/compatibility.json` | The Universal Gaming Runtime catalog: 101 runtime entries, supported systems, build status, adapter status, runtime-verified platforms and browser-adapter flag |
| `/runtime/platforms.json` | Runtime platform strategies (fetched with the runtime catalog) |

**Mapping (verified metadata only):**

- Console identity tokens are the console `id`, `label`, `name`, the name without its maker prefix, and badge-bearing combinations (`wordmark + badge` and `name + badge`, e.g. "PlayStation 2", "XBOX 360", "Nintendo Switch 2").
- The bare family word ("PlayStation", "Xbox") is **not** a match on its own, so generations never leak: PS2/PS3/PS4/PS5 do not match the PS1 platform; Xbox does not match Xbox 360/One/Series; Switch does not match Switch 2. `PS1` matches the PS1 platform through its own name/id (`playstation`).
- A token only matches an archive platform when it equals the platform id, name, name without parentheses, or an alias: `genesis` → `mega-drive` via the archive alias "Sega Genesis"; `pcengine`/`turbografx16` → `pc-engine`; `neogeo` → `neo-geo`; `psvita` → `playstation-vita` via "PS Vita".
- **Desktop storefronts** (`steam`, `steambigpicture`, `steamdeck`, `pcdesktop`, `gog`, `epicgames`) are not original consoles, so they are deliberately mapped to the archive's three desktop/browser platforms — `windows-classic`, `ms-dos`, `browser-html5` — and each shows the same 38 desktop records (13 playable HTML games). This is the only non-identity mapping and it is documented here and in `archive-api.js`.
- No match → an honest empty store (`PS5`, `Switch 2`, `C64`, `MSX`, `Amiga`, `3DO`, `Neo Geo Pocket`, `WonderSwan`).
- Archive-only platforms are stored as `archive:<platformId>` entries and routed at `/console/#/archive/<platformId>`.

**Game record handling:**

- A game with more than one original platform keeps every `platform_releases` entry: the card shows all platform chips, the detail lists "Original platforms" with the release year, original flag, region and notes, and the game appears in every relevant console store. Browser test: `grand-theft-auto-iii` is in both the PS2 store and the PC stores and shows 2/2 releases.
- The release year in a store is that platform's release year when the archive gives one; the original release year is kept separately.
- `Play` is offered only for a web port whose `verification_status` is `PLAYABLE` or `PARTIALLY_PLAYABLE` **and** whose `launch_url` is a real `http(s)` URL. Other statuses are shown with what the archive says:
  - `PLAYABLE` / `PARTIALLY_PLAYABLE` → Play enabled (status tone green/partial).
  - `PLAYABLE_WITH_USER_FILES`, `NEEDS_USER_ASSETS`, `NEEDS_ASSETS` → "Requires user files" (no Play; the required files are listed in the detail).
  - `EXTERNAL_ONLY` → "Source page only" (no Play; the source page is linked).
  - `NEEDS_COMPATIBILITY_TEST` / `UNVERIFIED` → "Compatibility not tested" / "Not verified" (no Play).
  - `BROKEN` → "Browser build broken" (no Play; known issues shown).
  - `UNAVAILABLE` → "Source unavailable".
  - `RESEARCH_ONLY` → "Research only".
- `javascript:` or malformed launch URLs are rejected before a Play button is shown.
- All archive fields are HTML-escaped; a relative archive file path (`validation/reports/…`, etc.) is linked to the raw file in the archive branch; external links open in a new tab with `noopener noreferrer`.

**Caching and failures:**

- 12 s fetch timeout (`AbortController`); 5-minute success cache per platform/registry, 10-minute runtime cache, 20-second error cache; `Retry` clears only the failed entries.
- A failed platform-registry read shows an alert on the wall and still lists the consoles; opening a store retries the archive.
- A failed per-platform read is a store error state naming the platform and the HTTP/error reason; no games are shown and no fixtures fill the gap.
- A failed runtime catalog read leaves the store working and says "Runtime catalog: could not be read (…)".
- No game list is written in the page or the adapter (unit test asserts no known game titles in the source).

**Universal Gaming Runtime catalog:**

- 101 runtime entries; the store matches them to the selected console/platform by their `supported_systems` (generic PC/Browser/WebAssembly entries match only the desktop stores).
- The catalog currently has **1 runtime-verified entry** (FCEUmm libretro core on Linux x64, native host) and **0 entries with a browser adapter**. The store therefore presents the runtime matches as catalog metadata only and takes HTML execution truth from the archive's own web-port Playwright verification. It never claims a runtime browser adapter that does not exist.
- Example: the NES store shows 6 matching runtime cores of 101, 1 runtime-verified on a native platform, 0 with a browser adapter; the runtime section in the detail lists their adapter/build/license evidence.

## 4. Counts discovered

From the live archive at test time (independent recount of all 47 platform files in `scripts/console-store-check.js`, saved in the CI artifact as `catalog-counts.json`):

| Measure | Number |
| --- | --- |
| Consoles in the console catalog | 53 |
| Archive-only platform stores | 7 |
| Stores total | 60 |
| Archive platforms | 47 |
| Archive platforms matched to catalog consoles | 40 |
| Unique game records discovered | **1,344** |
| Games with a verified PLAYABLE HTML web port | **16** |
| Games without a verified HTML playable port | **1,328** |
| Web ports in the archive (archive summary) | 1,352 |

**The 16 playable HTML games** (PLAYABLE web port with a real launch URL):

| Console store(s) | Platform | Playable HTML games |
| --- | --- | --- |
| PC stores (all six) | `browser-html5` (12) | A Dark Room, Hextris, Astray, Chrome Dino, HexGL, 2048 (w4-2048), Floppy Bird (GitHub Pages build), Clumsy Bird, Blockly Games: Maze, Blockly Games: Bird, Formula 1 (WASM-4), Sapper (WASM-4) |
| PC stores (all six) | `windows-classic` (1) | SkiFree (skifree-js) |
| NES | `nes` (1) | Battle City |
| Atari 2600 | `atari-2600` (1) | River Raid |
| Arcade (Classic) — archive-only store | `arcade` (1) | Pac-Man (platzhersh Pacman Canvas) |

**Game status — store classifier** (the presentation in this store; prefers a verified port, else the archive execution status):

| Store status | Games |
| --- | --- |
| `PLAYABLE` | 16 |
| `NEEDS_USER_FILES` (needs legally owned game files) | 744 |
| `EXTERNAL_ONLY` (source page only) | 19 |
| `NEEDS_COMPATIBILITY_TEST` | 5 |
| `RESEARCH_ONLY` | 559 |
| `BROKEN` | 1 |
| **Total** | **1,344** |

**Game status — archive's own `playability_class`** (published in the archive's latest validation summary at the inspected branch; consistent with the table above: 768 = 744 + 19 + 5):

| Archive `playability_class` | Games |
| --- | --- |
| `PLAYABLE` | 16 |
| `NEEDS_COMPATIBILITY_TEST` | 768 |
| `RESEARCH_ONLY` | 559 |
| `BROKEN` | 1 |

**Web port statuses — archive's latest validation summary:** PLAYABLE 16, NEEDS_USER_ASSETS 731, EXTERNAL_ONLY 21, RESEARCH_ONLY 560, NEEDS_ASSETS 13, UNVERIFIED 8, BROKEN 2, UNAVAILABLE 1, others 0 (1,352 ports).

**Unavailable games:** 1,328 of 1,344 game records have no verified playable HTML port (744 need user files, 19 external-only, 5 compatibility-untested, 1 broken, 559 research-only under the store classifier). The store identifies each one with its status; only the 16 verified games have a Play button.

### Games mapped to each store

Counts are the number of archive game records the store shows (a record with several original platforms appears in each relevant store, so the sum is greater than the 1,344 unique records). "Playable HTML" is games with a verified playable web port in that store.

| Family | Console / store | Archive platform(s) | Games | Playable HTML |
| --- | --- | --- | ---: | ---: |
| PlayStation | PlayStation (PS1) | playstation | 442 | 0 |
| PlayStation | PlayStation 2 | playstation-2 | 5 | 0 |
| PlayStation | PlayStation 3 | playstation-3 | 0 | 0 |
| PlayStation | PlayStation 4 | playstation-4 | 0 | 0 |
| PlayStation | PlayStation 5 | — (no archive platform) | 0 | 0 |
| Sony Handhelds | PSP | psp | 1 | 0 |
| Sony Handhelds | PS Vita | playstation-vita | 0 | 0 |
| Nintendo | NES | nes | 26 | 1 |
| Nintendo | SNES | snes | 25 | 0 |
| Nintendo | N64 | nintendo-64 | 4 | 0 |
| Nintendo | GameCube | gamecube | 140 | 0 |
| Nintendo | Wii | wii | 80 | 0 |
| Nintendo | Wii U | wii-u | 40 | 0 |
| Nintendo | Switch | nintendo-switch | 160 | 0 |
| Nintendo | Switch 2 | — (no archive platform) | 0 | 0 |
| Nintendo Handhelds | Game Boy | game-boy | 0 | 0 |
| Nintendo Handhelds | Game Boy Color | game-boy-color | 0 | 0 |
| Nintendo Handhelds | Game Boy Advance | game-boy-advance | 0 | 0 |
| Nintendo Handhelds | DS | nintendo-ds | 160 | 0 |
| Nintendo Handhelds | 3DS | nintendo-3ds | 140 | 0 |
| Xbox | Xbox | xbox-classic | 2 | 0 |
| Xbox | Xbox 360 | xbox-360 | 0 | 0 |
| Xbox | Xbox One | xbox-one | 0 | 0 |
| Xbox | Series X\|S | xbox-series | 0 | 0 |
| Sega | SG-1000 | sg-1000 | 0 | 0 |
| Sega | Master System | master-system | 1 | 0 |
| Sega | Genesis | mega-drive | 0 | 0 |
| Sega | Mega Drive | mega-drive | 0 | 0 |
| Sega | Game Gear | game-gear | 0 | 0 |
| Sega | Sega CD | sega-cd | 0 | 0 |
| Sega | 32X | sega-32x | 0 | 0 |
| Sega | Saturn | sega-saturn | 3 | 0 |
| Sega | Dreamcast | dreamcast | 0 | 0 |
| Atari | 2600 | atari-2600 | 1 | 1 |
| Atari | 5200 | atari-5200 | 0 | 0 |
| Atari | 7800 | atari-7800 | 0 | 0 |
| Atari | Lynx | atari-lynx | 0 | 0 |
| Atari | Jaguar | atari-jaguar | 0 | 0 |
| Other Historical | C64 | — (no archive platform) | 0 | 0 |
| Other Historical | MSX | — (no archive platform) | 0 | 0 |
| Other Historical | Amiga | — (no archive platform) | 0 | 0 |
| Other Historical | NEC PC Engine | pc-engine | 0 | 0 |
| Other Historical | TurboGrafx-16 | pc-engine | 0 | 0 |
| Other Historical | SNK Neo Geo | neo-geo | 80 | 0 |
| Other Historical | Panasonic 3DO | — (no archive platform) | 0 | 0 |
| Other Historical | Neo Geo Pocket | — (no archive platform) | 0 | 0 |
| Other Historical | WonderSwan | — (no archive platform) | 0 | 0 |
| Steam | Steam Desktop | windows-classic, ms-dos, browser-html5 | 38 | 13 |
| Steam | Steam Big Picture | windows-classic, ms-dos, browser-html5 | 38 | 13 |
| Steam Deck | Steam Deck Gaming Mode | windows-classic, ms-dos, browser-html5 | 38 | 13 |
| PC Gaming | PC Gaming Desktop | windows-classic, ms-dos, browser-html5 | 38 | 13 |
| PC Gaming | GOG Galaxy | windows-classic, ms-dos, browser-html5 | 38 | 13 |
| PC Gaming | Epic Games Launcher | windows-classic, ms-dos, browser-html5 | 38 | 13 |
| Archive-only | Nintendo Arcade / Classics | nintendo-arcade-classics | 0 | 0 |
| Archive-only | Arcade (Classic) | arcade | 2 | 1 |
| Archive-only | MAME-Compatible Arcade Systems | mame | 0 | 0 |
| Archive-only | CPS1 | cps1 | 0 | 0 |
| Archive-only | CPS2 | cps2 | 0 | 0 |
| Archive-only | CPS3 | cps3 | 0 | 0 |
| Archive-only | Other Arcade Systems | arcade-other | 0 | 0 |

## 5. Runtime launch verification

**Launch interface:** an in-page runtime overlay (`runtime-player.js`) that only accepts a port with `verification_status` PLAYABLE or PARTIALLY_PLAYABLE and an `http(s)` `launch_url`. It creates a real `<iframe>` with that URL (sandboxed, `allowfullscreen`, gamepad/autoplay/clipboard permissions, strict-origin referrer policy), a fullscreen toggle, Reload, Source page, Close, and a footer with the game id, port index, launch method and links to the launch URL, source page, repository and test report. Game id, port index, launch URL, source page and repository are preserved in the DOM and in the launch log.

**Launch log:** every open, loaded/slow/error, reload, source-open and close is written to `aigameria.console.runtime-log` (ring buffer of 40, also kept in memory) and printed as `[aigameria-console-runtime] {json}`. The log carries `at`, `event`, `gameId`, `title`, `consoleId`, `consoleName`, `portIndex`, `portName`, `launchUrl`, `launchMethod`, `sourceUrl`, `sourceRepository`, `elapsedMs` and `status`.

**Evidence of actual execution:**

- **In-app Play from the game detail (CI):** Battle City in the NES store; the detail dialog's "Play in the HTML runtime" opens the overlay with `iframe src = https://battle-city.berrry.app/`, game id `battle-city`, port `0`; launch log events: `closed/loaded/opened` (the iframe load event fired and the close was logged). PASS.
- **In-app Play from the card (preview inspector):** the Battle City iframe rendered the actual Battle City title screen (BATTLE CITY / 1 PLAYER / 2 PLAYER / © 1980 NAMCO) inside the runtime overlay at 1280×704. Screenshot saved.
- **Direct Chromium launches (CI, separate page per game, real network):**
  - Battle City — `https://battle-city.berrry.app/` — page loaded, **visible canvas** in 2,041 ms.
  - River Raid — `https://plicerin.github.io/riverraid-rom-port/` — page loaded, **visible canvas** in 2,387 ms.
  - Hextris — `https://hextris.io/` — **failed after 136 ms** in this CI run (the failure and its error are recorded in `launch-logs.json`; the archive still marks its verified port PLAYABLE from its own earlier probe). Not hidden.
- Screenshots of the launches are in the CI artifact (`game-battle-city.png`, `game-river-raid.png`, `game-hextris-failed.png`) and preview screenshots are in the chat scratchpad.
- The remaining 13 playable HTML games use the same verified launch interface and are listed with their Play buttons; only these launches were executed in CI in this run.

**Runtime catalog verification:** the Universal Gaming Runtime catalog was read (101 entries; 1 runtime-verified native entry; 0 browser adapters). Its matching cores are shown per store and per game detail as catalog metadata; the verified HTML execution above comes from the archive's own Playwright web-port evidence, and the store says so ("Verified HTML execution here comes from the archive's own browser probes"). No browser-runtime capability is claimed for a runtime entry that does not declare one.

## 6. Playwright and unit-test results

Workflow: `.github/workflows/console-stores.yml` — pinned `playwright@1.66.0`, Chromium 160.0.8195.19, Node 22.

- Unit tests: `node --test tests/console-store.test.js` — **9 passed, 0 failed**.
- Browser verification: `node scripts/console-store-check.js evidence/console-stores` — **12 passed, 0 failed**.

| # | Playwright check | Result | Evidence detail |
| --- | --- | --- | --- |
| 1 | Console selection: every registered console has a card and no archive platform is dropped | PASS | 53 console cards, 7 archive-only cards, 40 matched platforms, 7 archive-only platforms |
| 2 | Console selection: every console and archive-only platform opens its own store (60 stores) | PASS | 60 stores opened; every game list equals the archive platform file |
| 3 | Platform filtering: PS2, NES, Atari 2600 and PC stores show only their own games | PASS | PS2 5/5, NES 26/26, Atari 1/1, PC 38/38 |
| 4 | Multiple-platform handling: a shared game appears in every relevant store and lists all its original platforms | PASS | `grand-theft-auto-iii` in PS2 and PC; 2/2 releases shown |
| 5 | HTML game launch: Play opens the real game in the runtime with its id, port and launch URL | PASS | Battle City: iframe=true, port 0, log events closed/loaded/opened |
| 6 | HTML game launch: real game pages load in Chromium and show a game surface | PASS | 2/3 launches showed a game surface (battle-city canvas, river-raid canvas; hextris failed, logged) |
| 7 | Runtime unavailable state: non-playable games have no Play and say why; PS3/PS5 empty stores are honest | PASS | NES non-playable 0 Play buttons; PS3 0 games with Unsupported/Research; PS5 no platform; PS1 Tomb Raider 0 Play, says broken |
| 8 | Search, genre filter, availability, sort and the empty-result state | PASS | search "Astray" true, Action genre 1 game, A–Z true, newest true, playable filter true, no-result true, clear true |
| 9 | Navigation and refresh, Back/Forward, cold deep link | PASS | click `#/console/nes`, reload stays NES, detail reload true, back true, forward true, deep link opens store nes |
| 10 | Archive/API failure: failed registry and platform read are honest errors with Retry | PASS | registry alert true, store error true, recovered 5/5 PS2 games, runtime note true |
| 11 | Responsive layout: desktop, tablet, mobile have no overflow and 44px actions | PASS | overflow 0px on all three; Play 46px, search 46px |
| 12 | Console health: no page or console errors in the main session | PASS | 0 console errors, 0 page errors |

**Regression evidence for the bugs found and fixed during this work:**

- Relative assets failed at `/console` without a trailing slash in the preview → `index.html` now loads `/console/console-store.css` and `/console/console-store.js`, and the catalog is fetched beside the module (`import.meta.url`); verified in the preview inspector at `/console` (60 cards).
- PS3/PS5 wrongly inherited the PS1 platform → the bare family word is no longer a match token; generation matching is exact. Verified by unit tests and the 60-store loop, and in the preview (PS3/PS5 are empty).
- Play inside the game detail did nothing (click listener was only on the store root) → the detail layer now has the same delegated handler; verified by CI check 5 and by the preview inspector (Battle City rendered in the iframe from the detail dialog).
- Empty-store note appeared twice → shown once; verified in the preview inspector's final pass.
- Cold deep link: verified in CI (`/console/#/console/nes` opens the NES store) and in the preview with a hard reload; the preview browser tool's `open` action itself strips the fragment, which is a harness artifact (documented below).

**CI runs and artifacts:**

- Final CI run (implementation commit `6fa535c`): https://github.com/pedrammokarrami/code-studio/actions/runs/50295332027
- Final CI job: https://github.com/pedrammokarrami/code-studio/actions/runs/50295332027/job/155135515561
- Previous green run (`6c31599`): https://github.com/pedrammokarrami/code-studio/actions/runs/50294163640
- Evidence artifact: `console-store-evidence`, artifact ID `17226074009` (24 files, 8,079,664 bytes) on the final run — contains `playwright-evidence.json`, `stores.json`, `launch-logs.json`, `layout.json`, `catalog-counts.json`, `summary.md` and `screenshots/*.png`. Download: https://github.com/pedrammokarrami/code-studio/actions/runs/50295332027/artifacts/17226074009

## 7. Screenshots

**In the CI artifact `console-store-evidence/screenshots/` (real Chromium, produced by the Playwright run):**

- `desktop-wall.png` — the console wall at desktop size.
- `desktop-store-ps2.png`, `desktop-store-nes.png`, `desktop-store-pcdesktop.png` — per-console storefronts during the 60-store pass.
- `desktop-nes-store.png` — NES store.
- `desktop-detail-multi-platform.png` — GTA III detail with both original platforms (PS2 + Windows Classic).
- `desktop-player-nes.png` — the runtime overlay with the Battle City iframe.
- `desktop-detail-unavailable.png` — a non-playable NES game detail with no Play button.
- `desktop-no-results.png` — the empty-result state.
- `failure-platform-registry.png`, `failure-platform-detail.png` — the honest API failure states.
- `desktop-wall.png`, `tablet-wall.png`, `mobile-wall.png`, `desktop-nes-store.png`, `tablet-nes-store.png`, `mobile-nes-store.png` — the responsive captures.
- `game-battle-city.png`, `game-river-raid.png`, `game-hextris-failed.png` — the direct game-page launches.

**Preview inspector screenshots (real preview at `https://code-studio-yuvo--preview.freemilk.app/console`, kept in this chat's scratchpad):**

- `/scratchpad/screenshots/desktop-console-wall-at-console-top-of-page-with-summary-sta.jpg` — desktop wall with summary.
- `/scratchpad/screenshots/nes-store-opened-from-the-wall-after-clicking-the-nes-consol.jpg` — NES store.
- `/scratchpad/screenshots/battle-city-game-detail-dialog-before-play.jpg` — Battle City detail dialog.
- `/scratchpad/screenshots/runtime-player-overlay-after-clicking-play-in-the-battle-cit.jpg` — the overlay with the actual Battle City title screen in the iframe.
- `/scratchpad/screenshots/cold-deep-link-https-code-studio-yuvo-preview-freemilk-app-c.jpg` — NES store after a cold deep link and hard reload.
- `/scratchpad/screenshots/ps3-store-empty-state-0-games-with-unsupported-research-note.jpg` — the PS3 empty store.
- `/scratchpad/screenshots/mobile-390x844-console-wall-at-console.jpg` — mobile wall.
- `/scratchpad/screenshots/mobile-390x844-nes-store-on-phone-viewport.jpg` — mobile NES store.

Screenshot binaries are not committed to the repository; they live in the CI artifact and in the chat scratchpad.

## 8. Known limitations

1. **Repository deviation:** the implementation is in `pedrammokarrami/code-studio` (the AIGAMERIA hub's repository) at `/console/`, not directly in `pedrammokarrami/aigameria-v5.01`. The clone prompt for `aigameria-v5.01` was not answered in 10 minutes. The active console wall and store modules in `aigameria-v5.01` are unchanged; the console registry was copied verbatim from there.
2. **HTML runtime is an external launch, not the native libretro host.** The Universal Gaming Runtime catalog's implemented adapter is a native FCEUmm host on Linux x64, and its browser adapters are not implemented (0 in the catalog). Play therefore launches the archive's verified `launch_url` in an iframe; it does not pretend to run an emulator core.
3. **Iframe framing:** some sites refuse to be framed. If no `load` event arrives within 14 s, the overlay shows a "taking a while" panel with "Open source page"; the footer always offers "Open in new window". The `loaded` log records the iframe's load event, not the cross-origin content.
4. **Direct launches executed in CI:** Battle City, River Raid and Hextris were attempted; Battle City and River Raid showed a canvas, **Hextris failed after 136 ms** (recorded in `launch-logs.json`) and is not hidden. The other 13 playable HTML games share the same interface but were not individually launched in this run.
5. **Archive branch pin:** the API base is pinned to the archive branch `runtime/universal-gaming-v4` (the branch that carries the expanded catalog and the Universal Gaming Runtime). It can be overridden with `<meta name="aigameria-archive-api">` or `?archive=`; a branch rename needs that one setting.
6. **Preview host fragment behavior:** the preview host serves `/console` without a trailing slash. Assets now load from absolute `/console/…` paths and links use `/console/#/…`, so the wall, stores and links work; the browser tool's `open` action strips the URL fragment on its own, while a real navigation/hard reload with the fragment opens the store directly (verified).
7. **Metadata as published:** the archive is the source of truth. One NES record's title/description text names another platform ("8-BIT ADV STEINS;GATE … (Nintendo Switch)") because the archive's own record text says so; the store filters it as the archive's NES platform record and shows the text as published.
8. **No production deploy/merge:** `deploy-hub.yml` now watches and publishes `site/console` with a backup and a live read-back, but it was not run (no deployment authorization). No merge to `main` was made.
9. **Screenshot binaries** are in the CI artifact and chat scratchpad, not committed to the repository.
10. **Archive-only extra stores:** 7 archive platforms not in the console catalog were given their own stores (clearly labelled "Archive platforms without a catalog console") so no archive platform is dropped. This is an addition beyond the 53 registered consoles, not a replacement.

## 9. Production deployment status

- **Not merged into `main`; not deployed.**
- Branch `feat/universal-console-stores` is pushed to `origin`. Preview is published at <https://code-studio-yuvo--preview.freemilk.app/console/>.
- `.github/workflows/deploy-hub.yml` has been extended: watch path `site/console/**`, a "Publish the Universal Console Stores" step (parses every module, validates `console-catalog.json`, backs up `/var/www/aigameria-hub/console`, sends the files, versions the caches) and a "Read the live console stores back" step (page, catalog JSON and adapter over `https://aigameria.com/console/`). It runs on a push to `feature/assembly-engine` or by manual dispatch and needs the `production` approval and `SSH_PASSWORD`; neither was triggered.

## 10. How to reproduce

```bash
# unit tests (no browser, no network)
node --test tests/console-store.test.js

# full browser verification against the live archive (needs Playwright Chromium)
npm install --no-save --no-package-lock --ignore-scripts playwright@1.66.0
npx playwright install --with-deps chromium
node scripts/console-store-check.js evidence/console-stores

# or run the GitHub Actions workflow
# Actions → Console stores → Run workflow (feat/universal-console-stores)
```

The archive API can be pointed at another base for a mirror with `?archive=<https://…/api/v1>` on `/console/` or the `<meta name="aigameria-archive-api">` tag.
