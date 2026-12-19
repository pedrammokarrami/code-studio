# AIGAMERIA — Universal Console Stores Data Integrity Report

Date: 2026-12-18 (reconciled 2026-12-19)
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only` (PR source) → `main` at `18d604c4eebb50cd50ff964b5d0d251cc5a93799` (PR target)
Tested code/config commit: `d0ee1683bd9affe9ddbef82b45874e20f56283f7` — `test: prove the console deploy gate fails without the HTTP header`
Product code is unchanged since `d646167e5ae74f88a438b2227eefa47f1693d9d9` — `ci: run the console gate on the shared test fixes`
Reports-only HEAD: the current reports commit (docs-only; no product code, test or workflow change)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623> (job `155716365076`, success)
Archive API: `https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1` (read live at gate time)
Data gate result: **PASS 12/12** (final run `50466059623`; product code unchanged since `d646167`).

**Verdict: PASS.** Every count was recalculated from the live archive; no metadata was invented and no game list was copied into the page.

## 0. Baseline provenance

- Initial failing tree `b34b8e4` (docs commit adding the implementation report; product code `b35390e`…`6fa535c`); acceptance probe run `50318228490`, job `155213866896` — 12 surface-visible, 3 no-surface, 1 frame-blocked.
- Acceptance fix `cb340c8`; probe run `50321550050`, job `155225443768` — 16 surface-visible.
- Acceptance-tested baseline `28df5e2`, run `50326636872`, job `155243165222` — 48/48 acceptance, 12/12 existing browser, 10/10 unit; `fb327a7` is a docs-only report commit after it, not a product-code test baseline.
- Original branch final product code `0a61a62`; run `50357127567` succeeded. Its final head `fb610f3` is docs-only, with no separate CI run observed.
- Isolated branch: tested product code `d646167` passed 162/162 in run `50400281461` (job `155500674018`); `c524d1c` was an earlier docs-only head (run `50401580491`, job `155505158661`). Tested code/config `d0ee168` adds only the deploy-gate tests and workflow wiring; product code is unchanged. Final reports commit is docs-only; docs-only commits were not product-code changes.

## 1. Method

`scripts/production-readiness-data.js` read the live archive with `configureArchive`:

1. `fetchArchivePlatforms()` read `/platforms.json` and returned the archive platform registry.
2. Every per-platform file (`/platforms/<id>.json`) was fetched and scanned for duplicate ids and for URL validity of every non-empty `launch_url`, `source_url`, `source_repository` and game-level `source_repositories` value.
3. `loadConsoleStore(entry)` was called for all 60 stores (53 catalog consoles + 7 archive-only platforms) to get the normalized store game lists.
4. Unique games were recalculated across all stores; store cards, multi-platform repeats, duplicates, mapping mismatches, playable games and unavailable games were derived from those lists.
5. The 16 previously supported playable ids were checked against the live snapshot.
6. The official Hextris repository, raw gh-pages HTML, mirror HTML, direct site TLS state and 36 direct asset hashes were checked in the same run.
7. The acceptance audit independently opened all 60 stores in Chromium and checked every card against the live archive metadata; the existing browser check independently counted the archive files and statuses.

## 2. Recalculated counts (final run)

| Measure | Count |
| --- | ---: |
| Console catalog consoles | 53 |
| Archive platform registry entries | 47 |
| Archive-only stores | 7 |
| Total stores open | **60** |
| Store cards across all stores | **1,540** |
| Unique games | **1,344** |
| Multi-platform repeats (`1,540 − 1,344`) | 7 |
| Duplicate game records inside a store | 0 |
| Duplicate game ids inside a platform file | 0 |
| Store-to-archive mapping mismatches | 0 |
| Playable HTML games | **16** |
| Unavailable games | **1,328** |
| Playable games without a safe launch URL | 0 |
| Invalid launch URLs in raw archive | 0 |
| Invalid source URLs in raw archive | 0 |
| Invalid repository URLs in raw archive | 0 |
| Previously supported playable games still playable | **16/16** |

Status counts from the live snapshot (from the independent browser check):

| Status | Count |
| --- | ---: |
| `PLAYABLE` | 16 |
| `NEEDS_USER_FILES` | 744 |
| `EXTERNAL_ONLY` | 19 |
| `NEEDS_COMPATIBILITY_TEST` | 5 |
| `BROKEN` | 1 |
| `RESEARCH_ONLY` | 559 |
| **Total** | **1,344** |

## 3. Stores and family counts (acceptance audit)

The acceptance audit opened every store and checked every card's title, year, genre, description, status, Play/port, detail route, original-platform chips and archive metadata. It recorded 1,540 cards and 0 problems; 0 unrelated games appeared in a store.

| Family / row | Stores | Store cards |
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

Playable counts shown per family in the acceptance summary are store-level HTML entries (for example Steam 26, Steam Deck 13, PC Gaming 39); they include the same playable game across PC storefronts and are not the 16 unique playable games.

## 4. Archive URL and duplicate integrity

- `0` duplicate game records inside any store; `0` duplicate game ids inside any platform file.
- `0` store-to-platform mapping mismatches: each store's game ids exactly equal the union of its mapped archive platform files.
- `0` invalid launch, source or repository URLs in the raw archive (all non-empty values pass `safeUrl`/`safeLaunchUrl`: http(s), no credentials, no control characters, host present, ≤2,048 characters).
- All 16 playable games have a clean `http(s)` launch URL.
- All 16 previously supported playable ids remain playable: 2048, A Dark Room, Astray, Battle City, Blockly Games: Bird, Blockly Games: Maze, Chrome Dino, Clumsy Bird, Floppy Bird, Formula 1 (WASM-4), HexGL, Hextris, Pac-Man, River Raid, Sapper (WASM-4), SkiFree.
- Search, genre, availability and sort filter only the current store; the existing browser check independently confirmed 60 stores, 1,344 games and 16 playable, and the acceptance audit confirmed 16/16 launches.

## 5. Artwork and metadata

- Archive cover images in the snapshot: **0**.
- Generated metadata covers: **1,344**.
- Failed cover image requests: **0**; failed game screenshot requests: **0**.
- Every card's text is escaped as text; the browser gate's poisoned NES metadata route proved `<img onerror…>` title text cannot create an image, script or event handler.
- No game list is hardcoded in the page; the source test confirms the console page reads the archive at runtime.

## 6. Hextris source and asset integrity

| Check | Result |
| --- | --- |
| Source repository | `Hextris/hextris`, owner `Hextris`, default branch `gh-pages`, archived `false`, homepage `https://hextris.io` — official repository |
| Raw HTML | HTTP 200, 11,710 bytes, `sha256 6b4a50382dfeddd3…`; contains the real `<canvas id="canvas">` entry and `js/main.js` |
| Mirror HTML | `https://raw.githack.com/Hextris/hextris/gh-pages/index.html` — HTTP 200, 11,706 bytes |
| Direct site | `https://hextris.io/` — TLS failure recorded (`fetch failed`) |
| Local assets | **36** direct assets fetched from raw.githubusercontent.com and raw.githack.com; **0 failed**, **0 mismatched** byte-for-byte |
| Browser mirror load | **56** mirror requests, **0 failures**; real Hextris canvas 1; Start `gameState 0 → 1`; fallback/ready/surface/loaded events recorded |
| Mirror failure and Retry | Error panel named "The official Hextris mirror is unavailable…", Retry recovered the real canvas |

The official raw HTML is what the runtime executes in `srcdoc`; assets are loaded through the raw.githack base. The mirror HTML is 4 bytes smaller than the raw HTML (11,706 vs 11,710); the data gate hashes the 36 direct assets, not the two HTML byte streams. This is documented as a limitation.

## 7. Evidence files and commands

- Command: `CONSOLE_ARCHIVE_API=... node scripts/production-readiness-data.js evidence/production-readiness-gate`
- Summary: `evidence/production-readiness-gate/data-gate-summary.md` — 12 passed, 0 failed.
- Raw data: `evidence/production-readiness-gate/data-integrity.json`, `hextris-audit.json`, `data-gate-evidence.json` in artifact `17301650538` (14,047,493 bytes, sha256 `7f0046ee51a25f1314a2418f55593aeba16632b7acd6680307de238014158f99`).
- Acceptance store evidence: `console-store-acceptance-evidence` artifact `17300734624` (49,632,919 bytes, sha256 `2fbf8b43e311a801c7cbcc517d0ddb3615b97320df432812312e11c0a1da60f7`).
- Existing check evidence: `console-store-evidence` artifact `17301486100` (8,081,848 bytes, sha256 `6f85a7a16e2b81c73ae3ea2c09bf8e77bfb6ee555c8c3fcf43ecb0a65a441850`).

## 8. Limitations

1. Live archive counts are a snapshot (re-confirmed 2026-12-19 08:40Z in run `50466059623`; first measured 2026-12-18 18:02–18:14Z); a later archive update may change 1,344/16/1,540 or status counts.
2. The GitHub repository authenticity call is unauthenticated and subject to the 60-request-per-hour API rate limit.
3. The archive has no cover artwork yet; generated covers are clearly metadata-generated.
4. The data gate compares direct HTML assets (36) byte-for-byte; CSS-referenced assets are exercised by the browser mirror load (56 requests, 0 failures in the final run) but are not individually hashed in `hextris-audit.json`.
5. The mirror HTML byte stream differs by 4 bytes from raw; neither gate treats the mirror HTML as the source of truth.
6. The direct `hextris.io` TLS failure is an upstream condition at audit time, not a product failure.

CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623> (tested code/config `d0ee168`; product code unchanged since `d646167`).
