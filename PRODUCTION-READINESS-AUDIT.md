# AIGAMERIA — Universal Console Stores Production Readiness Audit

Date: 2026-12-18 (reconciled 2026-12-19)
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only` (PR source) → `main` at `18d604c4eebb50cd50ff964b5d0d251cc5a93799` (PR target)
Tested code/config commit: `d0ee1683bd9affe9ddbef82b45874e20f56283f7` — `test: prove the console deploy gate fails without the HTTP header`
Product code is unchanged since `d646167e5ae74f88a438b2227eefa47f1693d9d9` — `ci: run the console gate on the shared test fixes`
Reports-only HEAD: the current reports commit (docs-only; no product code, test or workflow change)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623>
CI job: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/job/155716365076>
Final job result: **success** (all steps passed)
Preview published from the product code at `d646167`: <https://code-studio-yuvo--preview.freemilk.app/console/> (preview is not production; product files are unchanged since)
PR: opened from `feat/console-stores-only` into `main` — not merged

## 0. Provenance and baselines

| Stage | Commit | Tree / nature | Evidence |
| --- | --- | --- | --- |
| Initial audited baseline (failing) | `b34b8e4` | Docs commit adding the first implementation report; product code is `b35390e`…`6fa535c`. The Hextris blank-stage blocker was real. | Acceptance probe run `50318228490`, job `155213866896`: 12 surface-visible, 3 no-surface, 1 frame-blocked |
| Acceptance fix | `cb340c8` | Product code: runtime preflight, honest network error and official Hextris mirror | Probe run `50321550050`, job `155225443768`: 16 surface-visible |
| Acceptance-tested baseline | `28df5e2` | Product code, CI green; the report added after it (`fb327a7`) is docs-only and is not a product-code test baseline | Run `50326636872`, job `155243165222`: 48/48 acceptance, 12/12 existing browser, 10/10 unit |
| Original branch final product code | `0a61a62` | Last product-code commit of `feat/universal-console-stores` (54 commits after `main`: 16 Venture OS + 38 Console Stores) | Run `50357127567`: success |
| Original branch final head | `fb610f3` | Docs-only (six audit reports); no product-code change | No separate CI run observed on `fb610f3` |
| Isolated branch, tested product code | `d646167` | `feat/console-stores-only` based on `main` at `18d604c`; 162/162 tests on the main-based 27-file suite | Run `50400281461`, job `155500674018`: 162/162 unit, 12/12 console browser, 48/48 acceptance, 12/12 data, 34/34 browser gate |
| Isolated branch, earlier docs-only head | `c524d1c` | Docs-only over `d646167`; product code unchanged | Run `50401580491`, job `155505158661`: same 162/162 and all gates |
| Isolated branch, tested code/config commit | `d0ee168` | Tests and CI workflow only: adds `tests/console-deploy-preflight.test.js` (6 tests) and its workflow path filters; product code is unchanged since `d646167` | Run `50466059623`, job `155716365076`: 168/168 unit/integration, 23/23 targeted console tests, 12/12 browser, 48/48 acceptance, 12/12 data, 34/34 browser gate |
| Final reports-only HEAD | current reports commit | Docs-only over `d0ee168`; no product code, test or workflow change | The same console workflow reruns on this HEAD; no new product-code test baseline |

> **Merge-scope correction:** the original branch `feat/universal-console-stores` has 54 commits after `main` (`18d604c`): 16 Venture OS commits ending at local `feature/venture-os` (`d74d132`, never pushed to origin) followed by 38 Console Stores commits (`b35390e`…`fb610f3`; `fb610f3` is docs-only, `0a61a62` is the last product-code commit). The corrected branch `feat/console-stores-only` is based on `main` at `18d604c` and contains the Console Stores deliverables plus the console route, the hub link, the deploy gate, the console CI workflow, four pre-existing test-harness fixes, one minimal pre-existing `server/planner.js` name-parsing fix required by an existing main test, and the new deploy-gate tests and workflow filters in `d0ee168`. No Venture OS feature file is in the diff. The original branch and `backup/production-readiness-gate-fb327a7` are unchanged.

**Status: READY FOR HUMAN PR REVIEW — PR opened, not merged and not deployed.** All production-readiness gates are green on the tested code/config `d0ee168`: 168/168 unit and integration tests, 23/23 targeted console tests (including 6/6 deploy-preflight gate tests), 12/12 console browser checks, 48/48 acceptance checks, 12/12 data-integrity checks and 34/34 production-readiness browser checks. The product code is unchanged since `d646167`. No unresolved critical or high security finding remains. `main` was not moved, no production deploy was executed and the production nginx host was not modified.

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
node --check scripts/console-deploy-preflight.js
node scripts/console-deploy-preflight.js --source
node --test tests/console-store.test.js tests/console-security.test.js tests/console-deploy-preflight.test.js   # 23 tests
timeout 300 npm test                                                                                           # 168 tests
node scripts/console-store-check.js evidence/console-stores
CONSOLE_ARCHIVE_API=... node scripts/console-store-acceptance.js evidence/console-store-acceptance
CONSOLE_ARCHIVE_API=... node scripts/production-readiness-data.js evidence/production-readiness-gate
CONSOLE_ARCHIVE_API=... node scripts/production-readiness-browser.js evidence/production-readiness-gate
```

## 2. Gate verdicts on `d0ee168` (product code unchanged since `d646167`)

| Gate | Result | Evidence / detail |
| --- | --- | --- |
| Unit and integration tests | **PASS 168/168** | `npm test` across 28 files, 0 failed; targeted console step 23/23 (including 6/6 deploy-preflight gate tests); no test was skipped |
| Deploy preflight gate tests | **PASS 6/6** | `tests/console-deploy-preflight.test.js`: live mode accepts `frame-ancestors 'self'` (including other CSP directives and mixed case) and rejects a missing header even when the HTML meta tag has `frame-ancestors 'self'`, wrong values (`'none'`, `*`, another origin, an extra origin, unquoted `self`, no directive), HTTP 404/500 and an unreachable host; source mode passes the current repository shape and rejects one header or a meta `frame-ancestors`; workflow order is source gate before publish and live gate after read-back, with no `continue-on-error` |
| Existing console browser check | **PASS 12/12** | 60 stores, all 16 playable games, unavailable states, search/sort/filter, navigation, API failure/Retry, responsive layouts, console health |
| Acceptance audit | **PASS 48/48** | 60 stores, 1,540 DOM cards, 16/16 playable launches, 6/6 representative mobile launches, 60/60 mobile stores, 0 desktop/mobile console or page errors |
| Data integrity and Hextris audit | **PASS 12/12** | 53 catalog consoles, 47 archive platforms, 60 stores, 1,344 unique games, 1,540 store cards, 0 invalid raw URLs, 36 Hextris assets matched |
| Production browser gate | **PASS 34/34** | Security, CSP/header, iframe sandbox, metadata escaping, normal/slow/offline/interrupted/timeout/failure launches, 6 failure modes, repeated launches, 60-store performance, Hextris mirror, 6 device profiles |
| Preview smoke check (manual iPhone/WebKit preview, not a CI step) | **PASS** | Performed earlier from product code `d646167` (product files unchanged since): 393×852 iPhone/WebKit; exact response header `frame-ancestors 'self'`; 60 store links; wall/NES/Steam overflow 0; NES search/sort/Play 46px, chips 44px; Hextris opaque sandbox, real canvas, `fallback`+`surface`+`ready`+`loaded` log, 0 page/console errors |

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
- Desktop runtime: normal Battle City launch reached running in **1,406ms** with canvas 1; slow-network launch kept the loading state visible at 1s and loaded in **13,376ms**; offline, interruption, 6 failure modes and timeout all recovered.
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
- Real iPhone WebKit preview check: exact header `frame-ancestors 'self'`, 60 store links, wall/NES/Steam overflow 0, NES search 46px, sort 46px, Play 46px, chips 44px, Hextris opaque sandbox with a real canvas and `fallback`/`surface`/`ready`/`loaded` events; 0 page/console errors. This check verified the iOS native select height (previously 27px before `height:46px` was added).
- PS1 store scrolled 442 cards to the last card (`ZZZ_Unknown Japanese Title`), scrollY 104,809px, overflow 0px; Escape closes both the detail and the runtime overlay.

## 6. Runtime resilience and no false positives

- `loaded` is only emitted after the preflight probe is done (`probe` is `ok` or `timeout`), the frame has fired its own load event, `acceptLoad` is still valid, and a fallback frame has posted a validated surface message. An iframe `load` alone is never treated as success.
- Honest failure states passed for **DNS, TLS, HTTP 404, HTTP 500, blocked framing and empty page**; each showed the correct message and Retry recovered the real Battle City canvas in 1,433–1,506ms.
- Timeout was distinguished from an error; the slow state appeared and the game recovered when the frame document arrived.
- Offline launch showed a recoverable error and recovered after reconnection; an interruption during gameplay logged `interrupted` and `reconnected` while the game stayed visible (canvas 1 before/during/after).
- Six repeated launches left 0 player DOM nodes, 35/35 bounded log entries, heap **2.71MB → 2.87MB (+0.16MB)**, CPU **9.2%** (task 0.92s, script 0.32s), wall **10,048ms**.
- Full details: [RUNTIME-RESILIENCE-REPORT.md](RUNTIME-RESILIENCE-REPORT.md).

## 7. Performance measurements

- Initial store page: wall **136ms**; 60 stores sequentially opened with average **46ms**, max **150ms**; **48 platform requests / 48 unique** (no duplicate fetches); **0 image requests** (generated covers are CSS, no external cover art).
- Acceptance launch latency across 16 desktop launches: median **1,549ms**, max **3,858ms** (from `launch-logs.json`).
- The store uses cache reuse for platform files; the 60-store pass generated 48 unique platform requests.
- Measurements are from one CI run in headless Chromium on a shared GitHub-hosted runner; they are evidence of behaviour, not a production benchmark.

## 8. Security summary

One high-severity issue was found and fixed in `987bb23` (present in tested product code `d646167` and code/config `d0ee168`): the Hextris `srcdoc` mirror fallback previously inherited the console page's origin through `allow-same-origin`, so third-party mirror code could read the parent DOM and `localStorage` (including `aigameria.token` used by the account page). It now runs in an opaque sandbox with an in-memory storage shim; the parent accepts an opaque-origin surface message only while the fallback is active and still checks `event.source`, game id and message type. The browser gate verified the opaque sandbox, the real Hextris canvas and Start.

The CSP `frame-ancestors` warning was also fixed in `30daae2`: it was invalid in a meta tag and is now sent as an HTTP header on the console response. The production nginx requirement is a mandatory pre-deployment gate in the deploy workflow (`scripts/console-deploy-preflight.js --source` before publishing and `--live` after read-back). The live gate reads the HTTP response header only; a meta `frame-ancestors` tag in HTML never satisfies it, and the job fails closed if the header is absent or wrong. The production nginx host still lacks the line, so the residual production clickjacking risk remains until the operator adds it; this is a production-deploy prerequisite, not a merge-code blocker. No unresolved critical or high finding remains. The full follow-up register is in [SECURITY-AUDIT.md](SECURITY-AUDIT.md): S-01 fixed in `987bb23`, S-02 fixed in `30daae2` with the production Nginx risk tracked by the gate, S-03/S-04 open Low, S-05/S-06 accepted Low, and S-07–S-09 verified informational.

## 9. External dependencies

- `raw.githubusercontent.com` — live AIGAMERIA HTML5 Game Archive API and the raw Hextris gh-pages HTML.
- `raw.githack.com` — mirror of the official Hextris `gh-pages` build for the TLS-broken `hextris.io` fallback; 56 mirror requests, 0 failures; this is an availability and supply-chain dependency.
- `fonts.googleapis.com` / `fonts.gstatic.com` — page typography; not required for the stores' data or gameplay.
- `api.github.com` — one unauthenticated repository authenticity check for Hextris; rate limits apply.
- Game launch hosts (for example `battle-city.berrry.app`, `peter.tilde.team`, `adarkroom.doublespeakgames.com`, `blockly.games`, `chromedino.com`, `hexgl.bkcore.com`, `hextris.io`, `pacman.platzh1rsch.ch`) are external origins framed with a tight sandbox.

## 10. Limitations and unresolved risks

1. **Mandatory production framing gate**: the preview/app server sends `content-security-policy: frame-ancestors 'self'`; the production `aigameria.com` nginx host was not modified or deployed in this task. The deploy workflow now runs `node scripts/console-deploy-preflight.js --source` before publishing and `node scripts/console-deploy-preflight.js --live` after read-back; the job fails if the production host omits or misstates the header. Exact requirement: in the nginx `server`/`location` block serving `/console/`, add `add_header Content-Security-Policy "frame-ancestors 'self'" always;` (and in the child location when it defines its own `add_header`, because nginx then does not inherit the parent). Until added, the production page could be framed by another site; severity medium/low clickjacking risk.
2. **Hextris fallback storage is in-memory**: the opaque sandbox shim keeps Hextris save/high-score data for the open fallback only; it does not persist across closing the fallback. Gameplay, canvas, Start and scoring work. This is the security trade-off for removing parent-origin access.
3. **`hextris.io` TLS failure**: the direct site has an invalid certificate at audit time. If upstream fixes it, the runtime will load it directly and the gate's Hextris mirror-specific checks must be revisited. This is recorded in the data gate as an explicit upstream condition.
4. **Hextris mirror HTML sizes differ by 4 bytes** (raw 11,710 bytes, raw.githack mirror 11,706 bytes). The runtime uses the raw HTML from the official repository with assets based at raw.githack; all 36 direct assets matched byte for byte and 56 browser mirror requests succeeded. The mirror HTML bytes are not compared by the data gate.
5. **Unlisted future launch hosts**: the runtime launches an archive launch URL after `safeUrl` validation even when the server-side allowlist probe returns `skipped` (it falls back to a browser `no-cors` probe). Current playable hosts are allowlisted and all raw archive URLs are valid; a future untrusted host would rely on the browser probe and iframe sandbox.
6. **Chromium headless, not real devices**: the 60-store and profile matrix ran in Chromium emulation on Ubuntu. The real iPhone/WebKit preview check covered the NES store, CSP header and Hextris fallback at 393×852, not every profile or a physical notch/safe-area environment. The new `height:46px` select rule was verified in WebKit on the preview.
7. **Failure simulation**: DNS/TLS/HTTP/blocked/empty/timeout/offline/slow-network cases are injected with Playwright routing/emulation, not a real ISP outage.
8. **Test flake history, not present on the isolated branch**: the original `feat/universal-console-stores` branch had an intermediate 219/220 run on `3899aa2`; its final product code `0a61a62` passed 220/220 in run `50357127567` (its head `fb610f3` is docs-only). The isolated branch's first run at `d3de067` had 154/162; after the test-only wallet fix `f97986a` and the minimal planner/clarify fix `9cde254`, the 27-file suite passed 162/162 on tested product code `d646167` (run `50400281461`). The final 28-file suite passes 168/168 on tested code/config `d0ee168` (run `50466059623`): the product code is unchanged since `d646167`, and the 6 added tests are the deploy-preflight gate tests. No flake was observed on the isolated branch.
9. **Unrelated product file and test-harness maintenance**: one unrelated product file is modified: `server/planner.js` (24-line minimal `appNameFrom` name-parsing fix required by an existing main test). This is a disclosed scope exception, not a Venture OS feature file. To satisfy “all existing tests pass”, four pre-existing test-only defects were fixed: `tests/arena-adapter.test.js` `stop()` now detects a child already exited by signal; stale assertions in `tests/site-auth.test.js` and `tests/clarify.test.js` now match the current deploy/account/social/clarify source; and the `tests/wallet-service.test.js` helper now sends the session token in the write body that the service reads. They assert the same security/behaviour intent. No other unrelated product file is modified; `server/arena-adapter.js` is byte-identical to the baseline. The new `tests/console-deploy-preflight.test.js` is new gate coverage, not a pre-existing fix.
10. **Live archive snapshot**: counts (1,344 unique games, 16 playable, 1,540 cards, status counts) are the archive state at the final gate time. A later archive update can change them; the page reads live data and never hardcodes them.
11. **Documentation artifacts**: the six supporting reports are reconciled in a reports-only commit after tested code/config `d0ee168`; `c524d1c` was an earlier reports-only head over `d646167`. Docs-only commits changed no product code, test or workflow and are not product-code test baselines; the console workflow reruns on the reports-only HEAD. The two historical implementation/acceptance reports carry their historical notes and state that `fb327a7` and other docs-only commits were not product-code changes. No merge, no deploy and no push to `main` were performed.

## 11. GO criteria

| Criterion | Result |
| --- | --- |
| No unresolved critical/high security issues | **PASS** — high srcdoc same-origin issue fixed in `987bb23`; CSP header fixed in `30daae2`; only low and deployment-gate items remain documented |
| No false-positive runtime success | **PASS** — preflight + frame load + probe + surface validation; failure/retry/timeout states verified |
| No critical gameplay regression | **PASS** — 16/16 playable, 6/6 mobile representatives, Hextris Start and HexGL Start/Continue verified |
| All 60 stores pass | **PASS** — 60/60 acceptance, 0 mapping mismatches, 0 page/console errors |
| All 16 previously supported playable games remain playable | **PASS** — 16/16 data-integrity + 16/16 acceptance launches |
| Mobile passes | **PASS** — 6 profile matrix + 60/60 mobile stores + real WebKit preview check; no physical-device test |
| Existing and new tests pass | **PASS** — 168/168 npm tests across 28 files, 23/23 targeted console tests (including 6/6 deploy preflight), 12/12 browser checks, 48/48 acceptance, 12/12 data, 34/34 browser gate, all on tested code/config `d0ee168` |
| Mandatory Nginx deployment gate | **PASS** — source gate before publish, live gate reads only the HTTP response header after read-back, fails closed on missing/wrong/meta-only header; the production nginx host is not yet configured (residual production risk, not a merge-code blocker) |
| Unrelated product files | **DISCLOSED EXCEPTION** — one unrelated product file modified: `server/planner.js` (24-line pre-existing `appNameFrom` fix required by an existing main test); four pre-existing test-only files fixed; no other unrelated product file is modified; `server/arena-adapter.js` is byte-identical; no Venture OS feature file is in the diff |

## 12. Merge recommendation and artifacts

**READY FOR HUMAN PR REVIEW — PR opened, not merged, not deployed.** Merge action: review the PR from `feat/console-stores-only` into `main`; the isolated diff contains only the Console Stores deliverables, the disclosed `server/planner.js` fix and the four pre-existing test-harness fixes. Do not fast-forward production deploy as part of this gate. The production Nginx header is a mandatory pre-deployment gate in the deploy workflow; before a production deploy add `add_header Content-Security-Policy "frame-ancestors 'self'" always;` for `/console/` in the production nginx config and let the workflow's `--source` and `--live` preflight pass. The final reports HEAD is docs-only; the console workflow reruns on it and does not change the tested product code.

Evidence artifacts from run `50466059623` (tested code/config `d0ee168`; 168/168 tests, 23/23 targeted console tests, 12/12 browser checks, 48/48 acceptance, 12/12 data, 34/34 browser gate):

- `console-store-evidence` — ID `17301486100`, 8,081,848 bytes, sha256 `6f85a7a16e2b81c73ae3ea2c09bf8e77bfb6ee555c8c3fcf43ecb0a65a441850` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/artifacts/17301486100>
- `console-store-acceptance-evidence` — ID `17300734624`, 49,632,919 bytes, sha256 `2fbf8b43e311a801c7cbcc517d0ddb3615b97320df432812312e11c0a1da60f7` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/artifacts/17300734624>
- `production-readiness-gate-evidence` — ID `17301650538`, 14,047,493 bytes, sha256 `7f0046ee51a25f1314a2418f55593aeba16632b7acd6680307de238014158f99` — <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/artifacts/17301650538>

Supporting reports: [SECURITY-AUDIT.md](SECURITY-AUDIT.md), [RUNTIME-RESILIENCE-REPORT.md](RUNTIME-RESILIENCE-REPORT.md), [CONSOLE-DATA-INTEGRITY-REPORT.md](CONSOLE-DATA-INTEGRITY-REPORT.md), [MOBILE-CROSS-DEVICE-REPORT.md](MOBILE-CROSS-DEVICE-REPORT.md), [TEST-EVIDENCE.md](TEST-EVIDENCE.md).
