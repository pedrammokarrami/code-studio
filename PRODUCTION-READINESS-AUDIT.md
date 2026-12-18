# AIGAMERIA — Universal Console Stores Production Readiness Audit

Date: 2026-12-18
Repository: `pedrammokarrami/code-studio`
Branch: `feat/universal-console-stores`
Tested code commit: `0a61a62102eddec977fe122906c32e0ba783f3a4` — `fix: keep the mobile sort select a 46px target in WebKit`
Branch backup before this gate: `backup/production-readiness-gate-fb327a7` at `fb327a7` (local only)
Previous accepted baseline: product `b34b8e4`, docs `fb327a7`, green CI `28df5e2` (run `50326636872`)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50357127567>
CI job: <https://github.com/pedrammokarrami/code-studio/actions/runs/50357127567/job/155349312084>
Final job result: **success** (all steps passed, 18:14:20Z)
Preview published from the tested files: <https://code-studio-yuvo--preview.freemilk.app/console/> (preview is not production)

**Decision: GO for merge review.** All production-readiness gates are green on `0a61a62`: 220/220 unit and integration tests, 12/12 console browser checks, 48/48 acceptance checks, 12/12 data-integrity checks and 34/34 production-readiness browser checks. No unresolved critical or high security finding remains. The branch was not merged, `main` was not moved, no production deploy was executed and the production nginx host was not modified.

## 1. Environment and exact commands

- Runner: GitHub Actions `ubuntu-latest`, Ubuntu 26.04 runner image, Node `v22.24.0`, npm `10.9.9`.
- Browser: Playwright `1.66.0`, Chromium `160.0.8195.19` headless.
- Archive API: `https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1` (live, read at gate time).
- Commands executed in the green job:

```bash
node --check site/console/archive-api.js
node --check site/console/console-logos.js
node --check site/console/runtime-player.js
node --check site/console/console-store.js
node --check scripts/console-store-check.js
node --check scripts/console-store-acceptance.js
node --check scripts/production-readiness-data.js
node --check scripts/production-readiness-browser.js
node --check server/console-launch-check.js
node --check server/index.js
node --test tests/console-store.test.js tests/console-security.test.js   # 17 tests
timeout 300 npm test                                                       # 220 tests
node scripts/console-store-check.js evidence/console-stores
CONSOLE_ARCHIVE_API=... node scripts/console-store-acceptance.js evidence/console-store-acceptance
CONSOLE_ARCHIVE_API=... node scripts/production-readiness-data.js evidence/production-readiness-gate
CONSOLE_ARCHIVE_API=... node scripts/production-readiness-browser.js evidence/production-readiness-gate
```

## 2. Gate verdicts on `0a61a62`

| Gate | Result | Evidence / detail |
| --- | --- | --- |
| Unit and integration tests | **PASS 220/220** | `npm test`, 0 failed; console-only step 17/17; no test was skipped |
| Existing console browser check | **PASS 12/12** | 60 stores, all 16 playable games, unavailable states, search/sort/filter, navigation, API failure/Retry, responsive layouts, console health |
| Acceptance audit | **PASS 48/48** | 60 stores, 1,540 DOM cards, 16/16 playable launches, 6/6 representative mobile launches, 60/60 mobile stores, 0 desktop/mobile console or page errors |
| Data integrity and Hextris audit | **PASS 12/12** | 53 catalog consoles, 47 archive platforms, 60 stores, 1,344 unique games, 1,540 store cards, 0 invalid raw URLs, 36 Hextris assets matched |
| Production browser gate | **PASS 34/34** | Security, CSP/header, iframe sandbox, metadata escaping, normal/slow/offline/interrupted/timeout/failure launches, 6 failure modes, repeated launches, 60-store performance, Hextris mirror, 6 device profiles |
| Preview smoke check (iPhone/WebKit) | **PASS** | Header `frame-ancestors 'self'`; meta CSP has no invalid directive; NES store overflow 0; search/sort/Play 46px; 62 visible controls min 45×44px; Hextris opaque fallback loaded |

## 3. Stores verified

- **60/60 stores** opened in the acceptance audit: 53 catalog consoles + 7 archive-only platforms.
- **1,540** store cards were checked against the live archive; **1,344** unique games; **7** multi-platform repeats; **0** duplicate records within a store or platform file; **0** store-to-platform mapping mismatches.
- **16** playable HTML games; **1,328** unavailable games; **0** invalid launch, source or repository URLs in the raw archive.
- Family rows (store cards): PlayStation 447, Sony Handhelds 1, Nintendo 475, Nintendo Handhelds 300, Xbox 2, Sega 4, Atari 1, Other Historical 80, Steam 76, Steam Deck 38, PC Gaming 114, Archive-only Nintendo 0, Archive-only Arcade 2.
- Status counts: `PLAYABLE` 16, `NEEDS_USER_FILES` 744, `EXTERNAL_ONLY` 19, `NEEDS_COMPATIBILITY_TEST` 5, `BROKEN` 1, `RESEARCH_ONLY` 559 = 1,344.
- 0 archive cover images exist; all 1,344 covers are generated metadata covers and 0 cover/screenshot requests failed.

## 4. Games actually tested and confirmed playable

All 16 previously supported playable games were launched in the real Console Store runtime during the acceptance audit and rendered a visible game surface; the data gate independently confirmed 16/16 remain playable:

Battle City (NES), River Raid (Atari 2600), SkiFree (PC Gaming), 2048 (PC Gaming), A Dark Room (PC Gaming), Astray (PC Gaming), Blockly Games: Bird, Blockly Games: Maze, Chrome Dino (T-Rex Runner), Clumsy Bird, Floppy Bird, Formula 1 (WASM-4), HexGL, Hextris, Sapper (WASM-4) and Pac-Man (Arcade Classic).

- **Hextris** is confirmed separately: official `Hextris/hextris@gh-pages` is the default branch of the official repository, the raw HTML is 11,710 bytes (`sha256 6b4a50382dfeddd3…`), 36 local assets match the raw.githack mirror byte for byte, the fallback rendered a real canvas in an opaque sandbox, Start moved `gameState 0 → 1`, the mirror-failure state showed Retry and the source page, and Retry recovered the real canvas. The direct `https://hextris.io/` certificate failure is real and recorded.
- **HexGL** was confirmed through Start + Continue to a WebGL canvas (`canvas 2`).
- Mobile representative launches passed for 2048, Battle City, River Raid, Pac-Man, Hextris and HexGL.
- Repeated-launch measurement used the real Battle City site in a fresh context: 6 repeats after the initial launch.

## 5. Desktop and mobile results

- Desktop wall: 60 console cards, 0px horizontal overflow; every store opens its own archive-only game list.
- Desktop runtime: normal Battle City launch reached running in **1,630ms** with canvas 1; slow-network launch kept the loading state visible at 1s and loaded in **13,389ms**; offline, interruption, 6 failure modes and timeout all recovered.
- Device profiles in the production browser gate (all **0px** wall/store/detail/player overflow, **0** broken controls, 0 local errors):

| Profile | Viewport | Runtime frame | Resize / result |
| --- | --- | --- | --- |
| Desktop 1440 | 1440×900 | 1440×804 | — |
| iPhone 15 Pro Max | 430×932 | 430×783 | resized to 932×430: overflow 0, frame 334px; back to portrait frame 783px |
| iPhone SE | 375×667 | 375×491 | — |
| Tablet | 820×1180 | 820×1084 | — |
| iPhone 15 Pro Max landscape | 932×430 | 932×334 | — |
| Tablet landscape | 1180×820 | 1180×724 | — |

- Acceptance mobile (390×844): wall overflow 0px, 60 cards, first card 180px; 60/60 stores overflow 0px with primary controls ≥44px; detail sheet 390px with Close 46px and Play 46px; multi-platform detail releases 2/2 without overflow; mobile store session 0 console/page/HTTP errors.
- Real iPhone WebKit preview check: search 46px, sort 46px, Play 46px, overflow 0px, 62 visible controls on the NES store with minimum 45×44px. This check found and verified the fix for the iOS native select height (previously 27px before `height:46px` was added).
- PS1 store scrolled 442 cards to the last card (`ZZZ_Unknown Japanese Title`), scrollY 104,809px, overflow 0px; Escape closes both the detail and the runtime overlay.

## 6. Runtime resilience and no false positives

- `loaded` is only emitted after the preflight probe is done (`probe` is `ok` or `timeout`), the frame has fired its own load event, `acceptLoad` is still valid, and a fallback frame has posted a validated surface message. An iframe `load` alone is never treated as success.
- Honest failure states passed for **DNS, TLS, HTTP 404, HTTP 500, blocked framing and empty page**; each showed the correct message and Retry recovered the real Battle City canvas in 1,463–1,627ms.
- Timeout was distinguished from an error; the slow state appeared and the game recovered when the frame document arrived.
- Offline launch showed a recoverable error and recovered after reconnection; an interruption during gameplay logged `interrupted` and `reconnected` while the game stayed visible (canvas 1 before/during/after).
- Six repeated launches left 0 player DOM nodes, 35/35 bounded log entries, heap **2.71MB → 2.87MB (+0.16MB)**, CPU **5.5%** (task 0.54s, script 0.19s), wall **9,905ms**.
- Full details: [RUNTIME-RESILIENCE-REPORT.md](RUNTIME-RESILIENCE-REPORT.md).

## 7. Performance measurements

- Initial store page: wall **201ms**; 60 stores sequentially opened with average **40ms**, max **148ms**; **48 platform requests / 48 unique** (no duplicate fetches); **0 image requests** (generated covers are CSS, no external cover art).
- Acceptance launch latency across 16 desktop launches: median **1,724ms**, max **4,068ms** (from `launch-logs.json`).
- The store uses cache reuse for platform files; the 60-store pass generated 48 unique platform requests.
- Measurements are from one CI run in headless Chromium on a shared GitHub-hosted runner; they are evidence of behaviour, not a production benchmark.

## 8. Security summary

One high-severity issue was found and fixed in the tested commit: the Hextris `srcdoc` mirror fallback previously inherited the console page's origin through `allow-same-origin`, so third-party mirror code could read the parent DOM and `localStorage` (including `aigameria.token` used by the account page). It now runs in an opaque sandbox with an in-memory storage shim; the parent accepts an opaque-origin surface message only while the fallback is active and still checks `event.source`, game id and message type. The browser gate verified the opaque sandbox, the real Hextris canvas and Start.

The CSP `frame-ancestors` warning was also fixed: it was invalid in a meta tag and is now sent as an HTTP header on the console response. No unresolved critical or high finding remains. Residual medium/low notes and the production nginx follow-up are in [SECURITY-AUDIT.md](SECURITY-AUDIT.md).

## 9. External dependencies

- `raw.githubusercontent.com` — live AIGAMERIA HTML5 Game Archive API and the raw Hextris gh-pages HTML.
- `raw.githack.com` — mirror of the official Hextris `gh-pages` build for the TLS-broken `hextris.io` fallback; 55 mirror requests, 0 failures; this is an availability and supply-chain dependency.
- `fonts.googleapis.com` / `fonts.gstatic.com` — page typography; not required for the stores' data or gameplay.
- `api.github.com` — one unauthenticated repository authenticity check for Hextris; rate limits apply.
- Game launch hosts (for example `battle-city.berrry.app`, `peter.tilde.team`, `adarkroom.doublespeakgames.com`, `blockly.games`, `chromedino.com`, `hexgl.bkcore.com`, `hextris.io`, `pacman.platzh1rsch.ch`) are external origins framed with a tight sandbox.

## 10. Limitations and unresolved risks

1. **Production framing header**: the preview/app server sends `content-security-policy: frame-ancestors 'self'`; the production `aigameria.com` nginx host was not modified or deployed in this gate. Until that header is added in production, the meta CSP no longer carries `frame-ancestors` (browsers ignore it in meta) and the production page could be framed by another site. Severity: medium/low clickjacking risk; no state-changing actions beyond launching games/opening details.
2. **Hextris fallback storage is in-memory**: the opaque sandbox shim keeps Hextris save/high-score data for the open fallback only; it does not persist across closing the fallback. Gameplay, canvas, Start and scoring work. This is the security trade-off for removing parent-origin access.
3. **`hextris.io` TLS failure**: the direct site has an invalid certificate at audit time. If upstream fixes it, the runtime will load it directly and the gate's Hextris mirror-specific checks must be revisited. This is recorded in the data gate as an explicit upstream condition.
4. **Hextris mirror HTML sizes differ by 4 bytes** (raw 11,710 bytes, raw.githack mirror 11,706 bytes). The runtime uses the raw HTML from the official repository with assets based at raw.githack; all 36 direct assets matched byte for byte and 55 browser mirror requests succeeded. The mirror HTML bytes are not compared by the data gate.
5. **Unlisted future launch hosts**: the runtime launches an archive launch URL after `safeUrl` validation even when the server-side allowlist probe returns `skipped` (it falls back to a browser `no-cors` probe). Current playable hosts are allowlisted and all raw archive URLs are valid; a future untrusted host would rely on the browser probe and iframe sandbox.
6. **Chromium headless, not real devices**: the 60-store and profile matrix ran in Chromium emulation on Ubuntu. The real iPhone/WebKit preview check covered the NES store, CSP header and Hextris fallback at 393×852, not every profile or a physical notch/safe-area environment. The new `height:46px` select rule was verified in WebKit on the preview.
7. **Failure simulation**: DNS/TLS/HTTP/blocked/empty/timeout/offline/slow-network cases are injected with Playwright routing/emulation, not a real ISP outage.
8. **One observed test flake**: an intermediate full-suite run on `3899aa2` reported 219/220; the same suite then passed 220/220 in the diagnostic run (`7d0cea7`) and in the final run (`0a61a62`). The single failure was not reproduced or captured by name. Treat the suite as having a low-rate flake until monitored.
9. **Unrelated test-harness maintenance**: to satisfy “all existing tests pass”, two pre-existing test-only defects were fixed: `tests/arena-adapter.test.js` `stop()` now detects a child already exited by signal (it previously waited forever), and three stale assertions in `tests/site-auth.test.js` now match the current deploy/account/social source (they still assert the same security/behaviour intent). No unrelated product code was changed; `server/arena-adapter.js` is byte-identical to the baseline.
10. **Live archive snapshot**: counts (1,344 unique games, 16 playable, 1,540 cards, status counts) are the archive state at 2026-12-18 18:02–18:14Z. A later archive update can change them; the page reads live data and never hardcodes them.
11. **Documentation artifacts**: the six reports are added in a docs-only commit after the tested code commit; no code is changed by that commit. No merge, no deploy and no push to `main` were performed.

## 11. GO criteria

| Criterion | Result |
| --- | --- |
| No unresolved critical/high security issues | **PASS** — high srcdoc same-origin issue fixed and verified; medium/low follow-ups documented |
| No false-positive runtime success | **PASS** — preflight + frame load + probe + surface validation; failure/retry/timeout states verified |
| No critical gameplay regression | **PASS** — 16/16 playable, 6/6 mobile representatives, Hextris Start and HexGL Start/Continue verified |
| All 60 stores pass | **PASS** — 60/60 acceptance, 0 mapping mismatches, 0 page/console errors |
| All 16 previously supported playable games remain playable | **PASS** — 16/16 data-integrity + 16/16 acceptance launches |
| Mobile passes | **PASS** — 6 profile matrix + 60/60 mobile stores + real WebKit preview check; no physical-device test |
| Existing and new tests pass | **PASS** — 220/220 npm tests, 12/12 browser checks, 48/48 acceptance, 12/12 data, 34/34 browser gate |
| Unrelated product files not modified | **PASS** — product changes are confined to `site/console/**`, the console route header in `server/index.js`, gate scripts and the console workflow; unrelated test files were adjusted only to fix pre-existing harness defects |

## 12. Merge recommendation and artifacts

**GO — merge-ready.** Recommended merge action after review: merge `feat/universal-console-stores` into `main` via the normal PR process; do not fast-forward production deploy as part of this gate. Before a production deploy, add `add_header Content-Security-Policy "frame-ancestors 'self'" always;` for `/console/` in the production nginx config and re-run the preview/production read-back.

Evidence artifacts from run `50357127567`:

- `console-store-evidence` — ID `17253723871`, 8,080,377 bytes, sha256 `a624190cda3acf2a618e14c103b6f98cd770d33687d94690e8cbfdca7d856c82` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50357127567/artifacts/17253723871>
- `console-store-acceptance-evidence` — ID `17254860809`, 49,590,939 bytes, sha256 `cdd0433f8083815079b7aa1581aeb9c7fdf9ae8a82f3ca0986e8c3156bf0cf35` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50357127567/artifacts/17254860809>
- `production-readiness-gate-evidence` — ID `17253208502`, 14,046,028 bytes, 41 files, sha256 `6f2ffada3e4d71e80554cfd0e07f52ca70b3ec4094c8babf8269c05d6c71ceb2` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50357127567/artifacts/17253208502>

Supporting reports: [SECURITY-AUDIT.md](SECURITY-AUDIT.md), [RUNTIME-RESILIENCE-REPORT.md](RUNTIME-RESILIENCE-REPORT.md), [CONSOLE-DATA-INTEGRITY-REPORT.md](CONSOLE-DATA-INTEGRITY-REPORT.md), [MOBILE-CROSS-DEVICE-REPORT.md](MOBILE-CROSS-DEVICE-REPORT.md), [TEST-EVIDENCE.md](TEST-EVIDENCE.md).
