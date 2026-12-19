# AIGAMERIA — Universal Console Stores Test Evidence

Date: 2026-12-18 (reconciled 2026-12-19)
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only` (PR source) → `main` at `18d604c4eebb50cd50ff964b5d0d251cc5a93799` (PR target)
Tested code/config commit: `d0ee1683bd9affe9ddbef82b45874e20f56283f7` — `test: prove the console deploy gate fails without the HTTP header`
Product code is unchanged since `d646167e5ae74f88a438b2227eefa47f1693d9d9` — `ci: run the console gate on the shared test fixes`
Reports-only HEAD: the current reports commit (docs-only; no product code, test or workflow change)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623>
CI job: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/job/155716365076>
Environment: GitHub Actions Ubuntu 26.04 runner, Node `v22.24.0`, npm `10.9.9`, Playwright `1.66.0`, Chromium `160.0.8195.19` headless.
Final result: **success — all steps passed** (168/168 unit/integration, 23/23 targeted console tests, 12/12 browser checks, 48/48 acceptance, 12/12 data, 34/34 browser gate).

## 0. Baseline provenance

- Initial failing tree: `b34b8e4` (docs commit adding the implementation report; product code `b35390e`…`6fa535c`); acceptance probe run `50318228490`, job `155213866896` — 12 surface-visible, 3 no-surface, 1 frame-blocked (Hextris TLS blank stage).
- Acceptance fix: `cb340c8`; probe run `50321550050`, job `155225443768` — 16 surface-visible.
- Acceptance-tested baseline: `28df5e2`, run `50326636872`, job `155243165222` — 48/48 acceptance, 12/12 existing browser, 10/10 unit. The report added after it (`fb327a7`) is docs-only and not a product-code test baseline.
- Original branch final product code: `0a61a62` on `feat/universal-console-stores` (54 commits after `main`: 16 Venture OS + 38 Console Stores); run `50357127567` succeeded (220/220). Its final head `fb610f3` is docs-only, with no separate CI run observed and no product-code change.
- Isolated branch `feat/console-stores-only` (based on `main` at `18d604c`): tested product code `d646167` passed 162/162 in run `50400281461` (job `155500674018`); `c524d1c` was an earlier docs-only head (run `50401580491`, job `155505158661`, same product code). Tested code/config `d0ee168` adds only the deploy-preflight gate tests and workflow path/test wiring; product code is unchanged since `d646167`. Docs-only commits were not product-code changes and are not new product-code test baselines.

## 1. Test and check results

| Step | Command | Result | Evidence |
| --- | --- | --- | --- |
| Parse every module | `node --check` on 4 site modules, 5 scripts, `server/console-launch-check.js`, `server/index.js`; `node scripts/console-deploy-preflight.js --source` | **PASS** | job `155716365076` log |
| Console unit tests | `node --test tests/console-store.test.js tests/console-security.test.js tests/console-deploy-preflight.test.js` | **PASS 23/23** (including 6/6 deploy-preflight gate tests) | job `155716365076` log |
| Full unit/integration suite | `timeout 300 npm test` | **PASS 168/168, 0 failed, 0 skipped** | `npm-test.log` summary printed at end of job log: `# tests 168`, `# pass 168`, `# fail 0` |
| Existing console browser check | `node scripts/console-store-check.js evidence/console-stores` | **PASS 12/12** | step 7, artifact `console-store-evidence` |
| Console acceptance audit | `node scripts/console-store-acceptance.js evidence/console-store-acceptance` | **PASS 48/48** | step 8, `summary.md` / artifact `console-store-acceptance-evidence` |
| Data integrity and Hextris audit | `node scripts/production-readiness-data.js evidence/production-readiness-gate` | **PASS 12/12** | step 9, `data-gate-summary.md` / artifact `production-readiness-gate-evidence` |
| Production browser gate | `node scripts/production-readiness-browser.js evidence/production-readiness-gate` | **PASS 34/34** | step 10, `browser-gate-summary.md` / artifact `production-readiness-gate-evidence` |

## 2. Full `npm test` detail

- Test files: all 28 files matched by `tests/*.test.js` on the isolated branch, including the console store, console security, console deploy preflight, site-auth, arena-adapter, mission, preview, wallet, routing, planning and assembly suites. The 12 Venture OS-only test files are not in this branch and are not part of the merge.
- Node test runner summary in the final green job (run `50466059623`):

```
# tests 168
# pass 168
# fail 0
```

- The targeted console run before it (23 tests, including the 6 new deploy-preflight gate tests) also passed.
- The 6 new gate tests in `tests/console-deploy-preflight.test.js`: live mode accepts `frame-ancestors 'self'` (including mixed case and other CSP directives alongside it) and rejects a missing header even when the HTML meta tag says `frame-ancestors 'self'`, wrong values (`'none'`, `*`, another origin, an extra origin, unquoted `self`, no directive), HTTP 404/500 and an unreachable host; source mode passes the real repository and a 2-header temporary tree and rejects one header or a meta `frame-ancestors`; workflow assertions require the source gate before publishing, the live gate after read-back and no `continue-on-error`.
- The workflow redirects the full TAP output to `npm-test.log` and prints a short summary in the job log; the per-file and failure details remain in the runner log for the step.
- The first isolated run (`d3de067`) had 154/162: eight wallet-service assertions returned 401 because the test helper sent the session token only in the query while the service reads it from the body on a write. The fix in `f97986a` is test-only and follows the original branch's wallet test fix. Two further pre-existing main failures remained (planner name parsing and clarify wording); `9cde254` ports only the minimal planner name fix and updates the stale clarify assertion. `d646167` is green at 162/162 (run `50400281461`). The new commit `d0ee168` adds only `tests/console-deploy-preflight.test.js` and its workflow path/test wiring; product code is unchanged, and the suite is green at 168/168 in run `50466059623`.
- The original branch's earlier 219/220 flake on `3899aa2` is not in the isolated branch; its final product code `0a61a62` passed 220/220 in run `50357127567`, and its head `fb610f3` is docs-only (no separate CI run observed). The isolated branch's 28-file suite passes 168/168 here.

## 3. Acceptance audit detail (`48/48`)

- 53 catalog consoles + 7 archive-only platforms = **60 stores**; 53 console cards + 7 archive-only cards.
- 1,540 DOM cards checked against live archive metadata; 1,344 unique games; 16 playable HTML games.
- 16/16 desktop launches passed and rendered a visible surface: Battle City, River Raid, SkiFree, 2048, A Dark Room, Astray, Blockly Games: Bird, Blockly Games: Maze, Chrome Dino, Clumsy Bird, Floppy Bird, Formula 1 (WASM-4), HexGL, Hextris, Sapper (WASM-4), Pac-Man.
- 6/6 representative mobile launches passed: 2048, Battle City, River Raid, Pac-Man, Hextris, HexGL.
- 60/60 mobile stores passed with 0 overflow and primary controls ≥44px.
- Unavailable status checks all passed (NEEDS_USER_FILES, EXTERNAL_ONLY, BROKEN, NEEDS_COMPATIBILITY_TEST, RESEARCH_ONLY).
- Multi-platform Tomb Raider detail passed (stores ps1, saturn; releases 2/2).
- Runtime error + Retry passed; desktop and mobile sessions had 0 console errors, 0 page errors, 0 failed local requests, 0 local HTTP errors.
- Artwork: 0 archive cover images, 1,344 generated covers, 0 failed covers, 0 failed screenshots.

## 4. Data gate detail (`12/12`)

- 53 catalog consoles, 47 archive platforms.
- 60 stores, 0 mapping mismatches; 0 duplicates inside stores or platform files.
- 16 playable games, 0 without a safe launch URL; 0 invalid launch/source/repository raw URLs.
- 16/16 previously supported playable games remain playable.
- 1,344 unique games, 1,540 store cards, 1,328 unavailable, 7 multi-platform repeats.
- Hextris: official `Hextris/hextris` gh-pages repository; raw HTML HTTP 200 11,710 bytes (`sha256 6b4a50382dfeddd3…`); mirror HTML HTTP 200 11,706 bytes; 36 assets matched byte-for-byte, 0 failed, 0 mismatched; direct hextris.io TLS failure recorded; raw.githack mirror HTTP 200.

## 5. Browser gate detail (`34/34`)

- Security (5): restrictive meta CSP + header frame-ancestors + 0 inline handlers; Battle City tight sandbox/allow/referrerpolicy; security session 0 console/page/failed requests; poisoned NES metadata escaped with no XSS; poisoned session 0 errors.
- Resilience (11): normal launch 1,406ms; slow network loading visible at 1s / loaded 13,376ms; offline launch + Retry; interruption/reconnection with canvas 1 before/during/after; DNS/TLS/HTTP 404/HTTP 500/blocked/empty failures with Retry recovery; timeout distinguished and recovered.
- Performance (3): six repeated launches heap +0.16MB, CPU 9.2% (task 0.92s, script 0.32s), wall 10,048ms, log 35/35, 0 DOM nodes; 60-store loading wall 136ms, average 46ms, max 150ms, 48/48 unique platform requests, 0 image requests; 16 desktop launch latencies median 1,549ms, max 3,858ms.
- Hextris (6): opaque mirror canvas/fallback log (56 mirror requests, 0 failures); Start 0 → 1; surface origin/source/game validation 1 → 2 → 2 → 3; 0 console/page errors; mirror-failure error state; Retry recovery canvas 1.
- Mobile (9): safe-area CSS present; six profiles all 0 overflow and 0 broken controls; 442-card scroll; Escape closes detail and runtime.
- Total: **34 passed, 0 failed**.

## 6. Artifacts (run `50466059623`)

| Artifact | ID | Size | Files / digest | Link |
| --- | ---: | ---: | --- | --- |
| `console-store-evidence` | `17301486100` | 8,081,848 bytes | sha256 `6f85a7a16e2b81c73ae3ea2c09bf8e77bfb6ee555c8c3fcf43ecb0a65a441850` | <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/artifacts/17301486100> |
| `console-store-acceptance-evidence` | `17300734624` | 49,632,919 bytes | sha256 `2fbf8b43e311a801c7cbcc517d0ddb3615b97320df432812312e11c0a1da60f7` | <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/artifacts/17300734624> |
| `production-readiness-gate-evidence` | `17301650538` | 14,047,493 bytes | sha256 `7f0046ee51a25f1314a2418f55593aeba16632b7acd6680307de238014158f99` | <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623/artifacts/17301650538> |

Artifact contents include the acceptance `summary.md`, `stores.json`, `launch-logs.json`, `details.json`, `mobile.json`, `images.json`, `page-logs.json`, and the production gate's `data-integrity.json`, `hextris-audit.json`, `data-gate-summary.md`, `browser-gate-evidence.json`, `browser-gate-summary.md`, `launch-logs.json`, `page-logs.json`, `mobile.json`, `runtime-resource.json` and screenshots.

## 7. Tests and harness changes in this gate

| File | Change | Why |
| --- | --- | --- |
| `tests/console-store.test.js` | Unchanged | Still expects the workflow's explicit `node --test tests/console-store.test.js` line; the workflow now runs that line before `npm test`. |
| `tests/console-security.test.js` | Added CSP header / no meta frame-ancestors / fallback opaque sandbox / null-origin fallback assertions; URL `.password` accessor is not treated as a secret value | Prevent regression of the security fixes and remove a false positive in the secret scan. |
| `tests/console-deploy-preflight.test.js` | New 6-test gate suite: live header accept/reject matrix (including meta-only HTML, wrong directives, HTTP failures and unreachable host), source pass/fail checks and workflow ordering | Proves the mandatory deploy gate fails on a missing or wrong HTTP header, never accepts an HTML meta tag, and runs before publish and after read-back. |
| `tests/site-auth.test.js` | Updated three stale assertions to match the current deploy sed escaping, profile branch block and API-prefixed social calls | The full-suite requirement exposed pre-existing test/source mismatches; the behaviour/security intent of the assertions is preserved. |
| `tests/arena-adapter.test.js` | `stop()` now treats `signalCode !== null` as exited | The first test stopped an already-SIGTERMed child twice and waited forever; this was the long-standing full-suite hang. |
| `tests/wallet-service.test.js` | The helper sends the session token in the write body as the service reads it | The isolated main-based suite exposed eight pre-existing 401s; this is the same test-only fix as the original branch and no wallet product file changed. |
| `tests/clarify.test.js` | The stale welcome assertion now expects the actual `briefMessage` wording (`ممنون`) | The full-suite requirement exposed a pre-existing stale assertion; the answers-in-brief assertions are unchanged. |
| `server/planner.js` | Minimal `appNameFrom` fix: the name is read from an English answer line such as `1. What should its name be? → Workboard` | An existing main test requires this name parsing; no Venture OS feature code is included. |
| `scripts/console-deploy-preflight.js` | New source and live `frame-ancestors 'self'` preflight | Makes the production deployment gate mandatory and fail when the header is absent or wrong. |
| `scripts/production-readiness-data.js` | New data integrity / Hextris audit gate | Required data/Hextris evidence. |
| `scripts/production-readiness-browser.js` | New browser gate | Required security, resilience, performance and device-profile evidence. |
| `.github/workflows/console-stores.yml` | Runs the deploy-preflight tests with the console unit tests, runs all tests, browser check, acceptance, data gate, browser gate, source preflight, uploads three artifacts and prints verdicts; watches the new test file | Required gate orchestration. |

One unrelated product file is modified: `server/planner.js` (24-line minimal pre-existing `appNameFrom` fix required by an existing main test). This is a disclosed scope exception; no Venture OS feature file is in the diff. `server/arena-adapter.js` is byte-identical to the baseline. The `server/index.js` change is limited to serving `/console/` with its `content-security-policy: frame-ancestors 'self'` header and the launch-check route. Four pre-existing test-only files were fixed (`tests/site-auth.test.js`, `tests/arena-adapter.test.js`, `tests/wallet-service.test.js`, `tests/clarify.test.js`); no other unrelated product file is modified. Docs-only commits (`fb327a7`, `c524d1c`, the final reports commit) were not product-code changes or product-code test baselines.

## 8. Reproduce

```bash
npm install --no-save --no-package-lock --ignore-scripts playwright@1.66.0
npx playwright install --with-deps chromium
node scripts/console-deploy-preflight.js --source
node --test tests/console-store.test.js tests/console-security.test.js tests/console-deploy-preflight.test.js
npm test
node scripts/console-store-check.js evidence/console-stores
CONSOLE_ARCHIVE_API=https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1 \
  node scripts/console-store-acceptance.js evidence/console-store-acceptance
CONSOLE_ARCHIVE_API=https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1 \
  node scripts/production-readiness-data.js evidence/production-readiness-gate
CONSOLE_ARCHIVE_API=https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/runtime/universal-gaming-v4/api/v1 \
ACCEPTANCE_EVIDENCE_DIR=evidence/console-store-acceptance \
  node scripts/production-readiness-browser.js evidence/production-readiness-gate
```

Or run the `Console stores` GitHub Actions workflow on `feat/console-stores-only` and download the three artifacts above.

## 9. Evidence limitations

- The tests ran in CI on Linux Chromium, not on the phone; the free-form preview check on the actual iPhone WebKit browser is separately noted in the production and mobile reports.
- The live archive and external launch hosts are third-party services; counts and launch results are a point-in-time snapshot.
- Playwright route/context emulation is used for failures, timeout, slow network and offline; these are not physical network outages.
- The original branch's 219/220 intermediate flake is not reproduced on the isolated branch; its final product code `0a61a62` passed 220/220 (run `50357127567`). The tested code/config `d0ee168` passes 168/168 on the main-based 28-file suite; product code is unchanged since `d646167` (162/162 on 27 files), and the six added tests are the deploy-preflight gate tests. Docs-only commits were not product-code changes.
