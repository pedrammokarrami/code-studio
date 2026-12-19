# AIGAMERIA — Universal Console Stores Acceptance Audit Report

Date: 2026-12-18
> **Historical record:** this report describes the original `feat/universal-console-stores` branch history and its then-current commits. The isolated merge branch is `feat/console-stores-only`, based on `main` at `18d604c`; the final evidence is in the six reissued audit reports on that branch (tested code/config `d0ee168`, product code unchanged since `d646167`; run `50466059623`). The historical content below is preserved and is not a current product-code test baseline.

Repository: `pedrammokarrami/code-studio`
Branch: `feat/universal-console-stores`
Initial audited baseline tree: `b34b8e4` — docs commit adding the implementation report; product code is `b35390e`…`6fa535c` (the tree the founder asked to audit; failing)
Acceptance fix commit: `cb340c8` — runtime preflight, honest network error and the official Hextris mirror
Acceptance-tested product commit: `28df5e2` — CI green in run `50326636872` (48/48 acceptance, 12/12 existing browser, 10/10 unit)
Report commit: `fb327a7` — docs-only, added after `28df5e2`; no product-code change, not a product-code test baseline
Original branch final product code: `0a61a62` — last product-code commit of the branch (run `50357127567`); its final head `fb610f3` is docs-only
Workflow run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872>
Job: <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872/job/155243165222>

**Decision: GO for merge review — production deployment not executed.** The acceptance audit found one real production blocker on `b34b8e4` (Hextris showed a blank black stage with no error when `hextris.io` had an invalid TLS certificate). It was fixed and the complete audit was re-run on `28df5e2`: **48 acceptance checks passed, 0 failed; 12 existing Playwright checks passed; 10 unit tests passed; 16/16 playable games rendered inside the actual Console Store runtime**. No merge and no production deployment was made (no explicit authorization).

## 1. Scope and method

- Inspected the real AIGAMERIA Console Stores page (`site/console/`), its catalog (`console-catalog.json`), its archive adapter, runtime player, server route and existing tests before changing anything.
- Read the live AIGAMERIA HTML5 Game Archive static API and Universal Gaming Runtime catalog. No game list is copied into the page.
- Audited the published preview manually in the app browser (Formula 1 and Sapper WASM-4 inside the runtime; Hextris inside the runtime after the mirror fix; HexGL direct page after Start + Continue) and ran the full automated audit in GitHub Actions Chromium.
- Browser: Playwright `1.66.0`, Chromium `160.0.8195.19`, Node 22, in a fresh browser context for every store and launch.
- No fixture, placeholder or simulated gameplay is used. Every launch opens the real archive `launch_url` inside the real runtime overlay.

## 2. Initial audit on `b34b8e4`: what was actually wrong

The first audit ran against the product code at `b34b8e4` (diagnostic probe branch `3b4030f`):

- 53 catalog consoles + 7 archive-only platforms = 60 stores opened.
- 16 playable HTML games were discovered from the live archive.
- 12 games rendered a real game surface inside the console runtime.
- 3 games looked like "no surface" to the first probe because of the probe, not the store:
  - Formula 1 (WASM-4) and Sapper (WASM-4) draw their canvas inside the open shadow root of the `<wasm4-app>` custom element. The first probe only searched the light DOM. The actual runtime and preview showed the canvas.
  - HexGL shows its real START / CONTROLS menu before the WebGL canvas; after START + "Click/Touch to continue" two canvases are visible.
- **One real blocker:** `https://hextris.io/` has an invalid TLS certificate. In Chromium the frame navigated to `chrome-error://chromewebdata/` (fetch failed in 116 ms). The iframe still fired a `load` event, so the old runtime called it loaded and showed the "Verified in the HTML runtime" label over a blank black stage. No error, no reason, no retry.

Fix implemented in `cb340c8`:

1. `runtime-player.js` preflights the archive launch URL with a no-cors request before trusting the frame load. A certificate/DNS/network failure now shows the real runtime error panel with "Open source page" and "Try again", and the launch log records an `error` event. A retry re-runs the preflight and recovers.
2. For the one verified invalid-certificate site, the runtime shows the **official `gh-pages` build of the same game** inside the same runtime frame: the HTML is read from `Hextris/hextris` (`gh-pages/index.html`) and its own scripts/styles/images load with a base pointing at raw.githack. The overlay says `Official mirror (direct site TLS error)` and the new-window link points at the mirror. This is launch compatibility data, not a copied game list or a fixture. The launch log records `fallback` and `loaded` with `via: "mirror"`.
3. The new unit test `the runtime detects an unreachable launch and keeps the official mirror inside its frame` checks the preflight, the honest error copy, the fallback and the launch log.

Evidence of the investigation (before the final audit):

- Initial probe on `b34b8e4`: `12 surface-visible, 3 no-surface, 1 frame-blocked` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50318228490/job/155213866896>
- Probe after the runtime fix (`cb340c8`): `16 surface-visible` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50321550050/job/155225443768>
- Preview browser after the fix: Hextris shows its real title screen with the "Official mirror (direct site TLS error)" header. Screenshot: `/scratchpad/screenshots/hextris-loads-from-its-official-gh-pages-mirror-inside-the-p.jpg`
- Preview browser: Formula 1 (WASM-4) and Sapper (WASM-4) render their canvas inside the runtime. Screenshots: `/scratchpad/screenshots/formula-1-wasm-4-inside-the-preview-console-runtime.jpg`, `/scratchpad/screenshots/sapper-wasm-4-inside-the-preview-console-runtime.jpg`

## 3. Acceptance results on `28df5e2`

All checks below are from the green CI run <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872>:

| Area | Result | Browser evidence |
| --- | --- | --- |
| Console selection | **PASS** | 53 console cards + 7 archive-only cards = 60 stores; every catalog console and every archive platform has a card; mapping equals the live archive registry |
| Store experience | **PASS** | 60/60 stores opened; 1,540 store card records checked against live archive metadata; 1,344 unique games; no unrelated game or platform chip in any store |
| Dedicated store identity | **PASS** | every store has its own header, mark/wordmark, family accent, platform line and dedicated `#/console/<id>` or `#/archive/<id>` route |
| Live archive metadata on cards | **PASS** | each card matched its exact title, year, genre, description, status pill, Play/port, detail route, original-platform chips and archive platform metadata |
| Links | **PASS** | every `a[href]` on all store pages is a safe `#`, `/` or `http(s)` link; every new-tab link carries `noopener noreferrer`; no `javascript:` link |
| Artwork | **PASS** | 0 archive cover images existed at audit time; all 1,344 cards use generated metadata covers; 0 broken cover images and 0 failed archive screenshot requests |
| Unavailable games | **PASS** | 1,328 non-playable games have no Play button; the five present non-playable status classes (NEEDS_USER_FILES, EXTERNAL_ONLY, BROKEN, NEEDS_COMPATIBILITY_TEST, RESEARCH_ONLY) state their reason, supply files and known issues correctly |
| Empty stores | **PASS** | every empty store shows its archive note once and no invented games, including PS3, PS4, PS5, Switch 2, C64/MSX/Amiga family and the empty archive-only platforms |
| Multi-platform handling | **PASS** | Tomb Raider appears in both the PlayStation and Sega Saturn stores and lists 2/2 original releases; no unrelated store receives it |
| HTML game launches — desktop | **PASS** | **16/16** playable games launched through the actual runtime and showed a visible game surface (canvas, SVG or game container) |
| HTML game launches — mobile | **PASS** | **6/6** representative launches (2048, Battle City, River Raid, Pac-Man, Hextris, HexGL) rendered inside the mobile runtime |
| Runtime error state | **PASS** | aborting the real launch domain shows the honest error panel with Retry; Retry reloads the same game and logs `loaded` again |
| Mobile store layouts | **PASS** | **60/60** stores have 0px horizontal overflow; search, sort, Play, back and empty-store actions are at least 44px |
| Mobile wall and details | **PASS** | mobile wall has 60 cards and 0px overflow; Battle City detail and Tomb Raider multi-platform detail fit 390px with 46px Close/Play actions |
| App health | **PASS** | 0 page errors, 0 local script errors, 0 failed local requests and 0 local HTTP errors in the desktop and mobile store sessions |
| Existing Playwright checks | **PASS** | **12/12** checks passed (search, genre, availability, sort, no-result, navigation/refresh, cold deep link, archive/API failure and Retry, 3 responsive viewports) |
| Unit tests | **PASS** | **10/10** `node:test` tests passed, including the new unreachable-launch/mirror test |
| Acceptance audit | **PASS** | **48/48** checks passed, 0 failed |

### Games mapped to each store family (from the acceptance run)

These are store display records; a multi-platform game appears in each relevant store, so this sum is greater than the 1,344 unique game records.

| Family | Stores | Store game records |
| --- | ---: | ---: |
| PlayStation | 5 | 447 |
| Sony Handhelds | 2 | 1 |
| Nintendo | 8 | 475 |
| Nintendo Handhelds | 5 | 300 |
| Xbox | 4 | 2 |
| Sega | 9 | 4 |
| Atari | 5 | 1 |
| Other Historical | 9 | 80 |
| Steam | 2 | 76 |
| Steam Deck | 1 | 38 |
| PC Gaming | 3 | 114 |
| Archive-only Nintendo platform | 1 | 0 |
| Archive-only Arcade platforms | 6 | 2 |
| **Total** | **60** | **1,540** |

Unique counts from the live archive at audit time:

| Measure | Count |
| --- | ---: |
| Console catalog consoles | 53 |
| Archive platforms | 47 |
| Archive-only platform stores | 7 |
| Stores open | 60 |
| Unique game records | 1,344 |
| Verified playable HTML games | 16 |
| Games without a verified playable HTML port | 1,328 |
| Archive cover images | 0 |
| Generated metadata covers | 1,344 |

Status counts from the live archive (independently recounted by the existing Playwright check): `PLAYABLE` 16, `NEEDS_USER_FILES` 744, `RESEARCH_ONLY` 559, `EXTERNAL_ONLY` 19, `NEEDS_COMPATIBILITY_TEST` 5, `BROKEN` 1 = 1,344.

## 4. Runtime launch evidence — all 16 playable games

Every launch below was opened from its game detail in its dedicated console store, clicked through the real Play button, and rendered inside the runtime `<iframe>`. The runtime log recorded `opened`, `loaded` (or the fallback `loaded` mirror event) and `closed` with the game id, port index, launch URL and source references.

| # | Game | Store | Visible game surface inside the runtime | Log / screenshot |
| ---: | --- | --- | --- | --- |
| 1 | Battle City | NES | canvas 1, SVG 3, game container 1 | loaded; `desktop-runtime-battle-city.png` |
| 2 | River Raid | Atari 2600 | canvas 1, SVG 5 | loaded; `desktop-runtime-river-raid.png` |
| 3 | SkiFree | PC Gaming Desktop | canvas 1 | loaded; `desktop-runtime-skifree-js.png` |
| 4 | 2048 (w4-2048) | PC Gaming Desktop | canvas 1 | loaded; `desktop-runtime-2048.png` |
| 5 | A Dark Room | PC Gaming Desktop | SVG 1, game container 1 | loaded; `desktop-runtime-a-dark-room.png` |
| 6 | Astray | PC Gaming Desktop | canvas 1 | loaded; `desktop-runtime-astray.png` |
| 7 | Blockly Games: Bird | PC Gaming Desktop | SVG 4 | loaded; `desktop-runtime-blockly-games-bird.png` |
| 8 | Blockly Games: Maze | PC Gaming Desktop | SVG 4 | loaded; `desktop-runtime-blockly-games-maze.png` |
| 9 | Chrome Dino (T-Rex Runner) | PC Gaming Desktop | canvas 1 | loaded; `desktop-runtime-chrome-dino.png` |
| 10 | Clumsy Bird | PC Gaming Desktop | canvas 1 | loaded; `desktop-runtime-clumsy-bird.png` |
| 11 | Floppy Bird | PC Gaming Desktop | game container 2 | loaded; `desktop-runtime-floppy-bird.png` |
| 12 | Formula 1 (WASM-4) | PC Gaming Desktop | canvas 1, WASM-4 app 1 | loaded; `desktop-runtime-formula-1-wasm4.png` |
| 13 | HexGL | PC Gaming Desktop | **canvas 2 after Start + Continue** | loaded; `desktop-runtime-hexgl.png` |
| 14 | Hextris | PC Gaming Desktop | canvas 1, SVG 2 **via official gh-pages mirror** | fallback + loaded via mirror; `desktop-runtime-hextris.png` |
| 15 | Sapper (WASM-4) | PC Gaming Desktop | canvas 1, WASM-4 app 1 | loaded; `desktop-runtime-sapper-wasm4.png` |
| 16 | Pac-Man | Arcade (Classic) | canvas 1, game container 1 | loaded; `desktop-runtime-pac-man.png` |

Each launch also produced a clipped game-frame screenshot (`desktop-runtime-frame-<game>.png`) in the CI artifact. The acceptance summary records **16/16 playable HTML games rendered inside the runtime**.

**Note on Hextris:** the direct `https://hextris.io/` TLS certificate is invalid at audit time. The runtime preflight detects the failure, switches to the same game's official `gh-pages` build through raw.githack inside the iframe, and labels the overlay `Official mirror (direct site TLS error)`. The preview browser screenshot of the actual Hextris title screen inside the runtime is `/scratchpad/screenshots/hextris-loads-from-its-official-gh-pages-mirror-inside-the-p.jpg`.

## 5. Release-readiness checks

| Requirement | Result | Evidence |
| --- | --- | --- |
| Unavailable games clearly identified | **PASS** | 1,328 games have no Play; all five non-playable status classes show the reason, required files and known issues; broken Tomb Raider has no Play and says "Browser build broken" |
| Cards use real archive metadata | **PASS** | every card checked against title, release year, genre, description, status, platforms and Play port; 0 mismatches |
| Links safe | **PASS** | all store links checked for scheme and `noopener noreferrer`; 0 problems |
| Images | **PASS** | 0 archive cover images, 1,344 generated metadata covers, 0 broken image requests; the archive currently has no cover artwork to fetch |
| Runtime errors | **PASS** | a blocked launch domain shows the honest error panel; Retry recovers; the runtime log records `error` then `loaded` |
| Mobile store performance | **PASS** | 60/60 stores fit 390×844 with 0px overflow; primary controls are at least 44px |
| Mobile runtime | **PASS** | 6/6 representative games rendered inside the mobile runtime with 0px player overflow and controls at least 44px |
| Search, filters and sort | **PASS** | existing Chromium check: search "Astray", Action genre 1 game, A–Z, newest, playable filter, no-result and clear all pass |
| Navigation and refresh | **PASS** | existing Chromium check: store and detail survive reload, Back/Forward keep the route, cold deep link opens the NES store |
| Archive/API failure | **PASS** | existing Chromium check: failed registry and platform reads are honest errors with Retry, recovery returns 5/5 PS2 games and the runtime note is shown |
| Desktop/tablet/mobile layouts | **PASS** | existing check: 0px overflow, 46px Play and 46px search on all three; acceptance extends mobile store checks to all 60 stores |

## 6. CI, tests and artifacts

- Workflow: `.github/workflows/console-stores.yml`
- Final run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872>
- Final job: <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872/job/155243165222>
- Unit tests: **10 passed, 0 failed** (`node --test tests/console-store.test.js`)
- Existing browser check: **12 passed, 0 failed** (`node scripts/console-store-check.js evidence/console-stores`)
- Acceptance audit: **48 passed, 0 failed** (`node scripts/console-store-acceptance.js evidence/console-store-acceptance`)
- Evidence artifact `console-store-evidence`: artifact ID `17241120512`, 24 files, 8,079,972 bytes — <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872/artifacts/17241120512>
- Evidence artifact `console-store-acceptance-evidence`: artifact ID `17239039797`, 134 files, 49,663,651 bytes — <https://github.com/pedrammokarrami/code-studio/actions/runs/50326636872/artifacts/17239039797>

The existing direct-page check still reports `hextris failed 293ms` for its direct page launch because it opens `https://hextris.io/` directly and does not use the runtime mirror. The check still passes (2/3 direct launches showed a surface), and the runtime launch audit separately proves Hextris renders inside the console runtime through the official mirror.

## 7. Screenshots

All CI screenshots are in the `console-store-acceptance-evidence` artifact (`screenshots/`):

- `desktop-wall.png` — wall at desktop size.
- `store-console-<id>.png` for all 53 catalog consoles and `store-archive-<platform>.png` for the 7 archive-only platforms — every store is opened and recorded.
- `desktop-runtime-<game>.png` and `desktop-runtime-frame-<game>.png` for all 16 playable games — the actual game inside its console runtime and the clipped game frame.
- `desktop-runtime-error-state.png` — the honest error panel when the launch domain cannot be reached.
- `detail-status-<status>.png` — one real non-playable game for each of the five unavailable statuses.
- `desktop-detail-multi-platform.png` — the Tomb Raider detail with both original platforms.
- `mobile-wall.png`, `mobile-store-<id>.png` (representative stores including PS1, NES, Xbox, Genesis, Atari, PC, Steam, Steam Deck, PS5, Switch 2 and archive-only Arcade), `mobile-detail-battle-city.png`, `mobile-detail-multi-platform.png`.
- `mobile-runtime-<game>.png` and `mobile-runtime-frame-<game>.png` for 2048, Battle City, River Raid, Pac-Man, Hextris and HexGL.

**Browser inspection screenshots kept in this chat's scratchpad (preview runtime and direct HexGL page):**

- `/scratchpad/screenshots/hextris-loads-from-its-official-gh-pages-mirror-inside-the-p.jpg` — Hextris inside the preview console runtime, with the official-mirror notice and the actual title screen.
- `/scratchpad/screenshots/formula-1-wasm-4-inside-the-preview-console-runtime.jpg` — Formula 1 (WASM-4) inside the preview runtime.
- `/scratchpad/screenshots/sapper-wasm-4-inside-the-preview-console-runtime.jpg` — Sapper (WASM-4) inside the preview runtime.
- `/scratchpad/screenshots/hexgl-after-continue.jpg` — direct Chromium inspection of HexGL's WebGL canvas after Start + Continue.

Screenshot binaries are not committed to the repository; they live in the CI artifacts and the chat scratchpad.

## 8. Known limitations and residual risks

1. **Hextris depends on the official mirror.** `https://hextris.io/` has an invalid TLS certificate at audit time. The runtime now shows the official `Hextris/hextris` `gh-pages` build inside the frame through raw.githack. This is the same game source from its own repository, but raw.githack is a third-party network dependency. If raw.githack fails, the runtime shows an honest error with Retry. The footer "Source" link still points to the original `hextris.io`, which may show a certificate warning; "Open mirror in new window" points at the mirror.
2. **Preflight is an extra no-cors GET.** All 15 direct launch URLs pass the preflight; Hextris fails the direct TLS preflight and uses the official mirror fallback. A future archive game whose site sends a restrictive `Cross-Origin-Resource-Policy` could fail the preflight even if it could be framed; retest when the archive adds playable games.
3. **Live archive counts can change.** 1,344 unique games, 16 playable HTML games and the status counts were true at audit time. The page reads the live archive; it never hardcodes these counts.
4. **Mobile launch coverage is representative, not all 16.** All 60 stores were tested at 390×844 mobile size; 6 representative games were launched inside the mobile runtime (2048, Battle City, River Raid, Pac-Man, Hextris, HexGL). The remaining 10 use the same frame and responsive overlay but were not individually launched at mobile size in this run.
5. **No archive cover artwork exists yet.** The archive records 0 `cover_image_source` values at audit time; all 1,344 cards use generated metadata covers (clearly labelled as generated). When the archive publishes cover images, the card image path and image validation run automatically.
6. **External game console messages.** The external game pages (for example SkiFree, Chrome Dino and the Hextris mirror) can log their own browser console messages (analytics/ads/mixed content). They did not block the rendered game surface or the runtime `loaded` log. The page's own console and page errors were 0.
7. **Repository deviation.** As in the implementation report, the work is in `pedrammokarrami/code-studio` at `/console/`, not directly in `aigameria-v5.01`; the console registry was copied verbatim from `aigameria-v5.01` and its modules were read and preserved.
8. **Screenshot binaries** are in the CI artifacts and chat scratchpad, not committed.
9. **No production merge or deploy** was performed; production deployment needs explicit authorization.

## 9. Production deployment status

- **Not merged into `main`; not deployed.**
- Branch `feat/universal-console-stores` is pushed to `origin`.
- Final audited product code `28df5e2` is green in CI (run `50326636872`); the report itself is added in the docs-only commit `fb327a7`, which changed no product code and is not a product-code test baseline.
- Preview is published from the runtime-fixed files at <https://code-studio-yuvo--preview.freemilk.app/console/>; the preview browser was used to confirm Hextris' official-mirror title screen and the WASM-4 games. Preview is not production.
- `.github/workflows/deploy-hub.yml` was not run; no production approval was requested.

## 10. How to reproduce

```bash
# unit tests (no browser, no network)
node --test tests/console-store.test.js

# existing 12 browser checks (live archive, real Chromium)
npm install --no-save --no-package-lock --ignore-scripts playwright@1.66.0
npx playwright install --with-deps chromium
node scripts/console-store-check.js evidence/console-stores

# full acceptance audit: 60 stores, 16 launches, error state, unavailable states,
# multi-platform and mobile
CONSOLE_ARCHIVE_API=https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1 \
  node scripts/console-store-acceptance.js evidence/console-store-acceptance
```

Or run the `Console stores` GitHub Actions workflow on `feat/universal-console-stores` and download `console-store-acceptance-evidence`.
