# AIGAMERIA — Universal Console Stores Test Evidence

Date: 2026-12-18
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only`
Tested code commit: `d646167e5ae74f88a438b2227eefa47f1693d9d9`
Reports-only HEAD: the current reports commit (no product code changed; the same workflow runs on it)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50400281461>
CI job: <https://github.com/pedrammokarrami/code-studio/actions/runs/50400281461/job/155500674018>
Environment: GitHub Actions Ubuntu 26.04 runner, Node `v22.24.0`, npm `10.9.9`, Playwright `1.66.0`, Chromium `160.0.8195.19` headless.
Final result: **success — all steps passed.**

## 1. Test and check results

| Step | Command | Result | Evidence |
| --- | --- | --- | --- |
| Parse every module | `node --check` on 4 site modules, 5 scripts, `server/console-launch-check.js`, `server/index.js`; `node scripts/console-deploy-preflight.js --source` | **PASS** | step 6 of job `155500674018` |
| Console unit tests | `node --test tests/console-store.test.js tests/console-security.test.js` | **PASS 17/17** | step 6, output in job log |
| Full unit/integration suite | `timeout 300 npm test` | **PASS 162/162, 0 failed, 0 skipped** | `npm-test.log` summary printed at end of job log: `# tests 162`, `# pass 162`, `# fail 0` |
| Existing console browser check | `node scripts/console-store-check.js evidence/console-stores` | **PASS 12/12** | step 7, artifact `console-store-evidence` |
| Console acceptance audit | `node scripts/console-store-acceptance.js evidence/console-store-acceptance` | **PASS 48/48** | step 8, `summary.md` / artifact `console-store-acceptance-evidence` |
| Data integrity and Hextris audit | `node scripts/production-readiness-data.js evidence/production-readiness-gate` | **PASS 12/12** | step 9, `data-gate-summary.md` / artifact `production-readiness-gate-evidence` |
| Production browser gate | `node scripts/production-readiness-browser.js evidence/production-readiness-gate` | **PASS 34/34** | step 10, `browser-gate-summary.md` / artifact `production-readiness-gate-evidence` |

## 2. Full `npm test` detail

- Test files: all 27 files matched by `tests/*.test.js` on the isolated branch, including the console store, console security, site-auth, arena-adapter, mission, preview, wallet, routing, planning and assembly suites. The 12 Venture OS-only test files are not in this branch and are not part of the merge.
- Node test runner summary in the final green job:

```
# tests 162
# pass 162
# fail 0
```

- The targeted console run before it (17 tests) also passed.
- The workflow redirects the full TAP output to `npm-test.log` and prints a short summary in the job log; the per-file and failure details remain in the runner log for the step.
- The first isolated run (`d3de067`) had 154/162: eight wallet-service assertions returned 401 because the test helper sent the session token only in the query while the service reads it from the body on a write. The fix in `f97986a` is test-only and follows the original branch's wallet test fix. Two further pre-existing main failures remained (planner name parsing and clarify wording); `9cde254` ports only the minimal planner name fix and updates the stale clarify assertion. `d646167` is green at 162/162.
- The original branch's earlier 219/220 flake on `3899aa2` is not in the isolated branch; its 27-file suite passed 162/162 here.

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
- Resilience (11): normal launch 1,630ms; slow network loading visible at 1s / loaded 13,389ms; offline launch + Retry; interruption/reconnection with canvas 1 before/during/after; DNS/TLS/HTTP 404/HTTP 500/blocked/empty failures with Retry recovery; timeout distinguished and recovered.
- Performance (3): six repeated launches heap +0.16MB, CPU 5.5%, log 35/35, 0 DOM nodes; 60-store loading wall 201ms, average 40ms, max 148ms, 48/48 unique platform requests, 0 image requests; 16 desktop launch latencies median 1,724ms, max 4,068ms.
- Hextris (6): opaque mirror canvas/fallback log (55 mirror requests, 0 failures); Start 0 → 1; surface origin/source/game validation 1 → 2 → 2 → 3; 0 console/page errors; mirror-failure error state; Retry recovery canvas 1.
- Mobile (9): safe-area CSS present; six profiles all 0 overflow and 0 broken controls; 442-card scroll; Escape closes detail and runtime.
- Total: **34 passed, 0 failed**.

## 6. Artifacts (run `50400281461`)

| Artifact | ID | Size | Files / digest | Link |
| --- | ---: | ---: | --- | --- |
| `console-store-evidence` | `17272027866` | 8,080,377 bytes | sha256 `033d247a024eaf37ef688ba0acf342dfd668122194dfbb85d7ba1b85d3126b41` | <https://github.com/pedrammokarrami/code-studio/actions/runs/50400281461/artifacts/17272027866> |
| `console-store-acceptance-evidence` | `17271553686` | 49,594,139 bytes | sha256 `85527fb06b945ab5bb83e0e6396e87591c339f38ad0e1cc6ee9dab04a2281bb1` | <https://github.com/pedrammokarrami/code-studio/actions/runs/50400281461/artifacts/17271553686> |
| `production-readiness-gate-evidence` | `17272407456` | 14,115,663 bytes | sha256 `28085afa54d0fa026bd3a3ae1c6f97d7013bfdf8bb74bf07fb3c114da452995e` | <https://github.com/pedrammokarrami/code-studio/actions/runs/50400281461/artifacts/17272407456> |

Artifact contents include the acceptance `summary.md`, `stores.json`, `launch-logs.json`, `details.json`, `mobile.json`, `images.json`, `page-logs.json`, and the production gate's `data-integrity.json`, `hextris-audit.json`, `data-gate-summary.md`, `browser-gate-evidence.json`, `browser-gate-summary.md`, `launch-logs.json`, `page-logs.json`, `mobile.json`, `runtime-resource.json` and screenshots.

## 7. Tests and harness changes in this gate

| File | Change | Why |
| --- | --- | --- |
| `tests/console-store.test.js` | Unchanged | Still expects the workflow's explicit `node --test tests/console-store.test.js` line; the workflow now runs that line before `npm test`. |
| `tests/console-security.test.js` | Added CSP header / no meta frame-ancestors / fallback opaque sandbox / null-origin fallback assertions; URL `.password` accessor is not treated as a secret value | Prevent regression of the security fixes and remove a false positive in the secret scan. |
| `tests/site-auth.test.js` | Updated three stale assertions to match the current deploy sed escaping, profile branch block and API-prefixed social calls | The full-suite requirement exposed pre-existing test/source mismatches; the behaviour/security intent of the assertions is preserved. |
| `tests/arena-adapter.test.js` | `stop()` now treats `signalCode !== null` as exited | The first test stopped an already-SIGTERMed child twice and waited forever; this was the long-standing full-suite hang. |
| `tests/wallet-service.test.js` | The helper sends the session token in the write body as the service reads it | The isolated main-based suite exposed eight pre-existing 401s; this is the same test-only fix as the original branch and no wallet product file changed. |
| `tests/clarify.test.js` | The stale welcome assertion now expects the actual `briefMessage` wording (`ممنون`) | The full-suite requirement exposed a pre-existing stale assertion; the answers-in-brief assertions are unchanged. |
| `server/planner.js` | Minimal `appNameFrom` fix: the name is read from an English answer line such as `1. What should its name be? → Workboard` | An existing main test requires this name parsing; no Venture OS feature code is included. |
| `scripts/console-deploy-preflight.js` | New source and live `frame-ancestors 'self'` preflight | Makes the production deployment gate mandatory and fail when the header is absent or wrong. |
| `scripts/production-readiness-data.js` | New data integrity / Hextris audit gate | Required data/Hextris evidence. |
| `scripts/production-readiness-browser.js` | New browser gate | Required security, resilience, performance and device-profile evidence. |
| `.github/workflows/console-stores.yml` | Runs all tests, browser check, acceptance, data gate, browser gate, source preflight, uploads three artifacts and prints verdicts | Required gate orchestration. |

The only product file outside the Console Stores change set is the minimal pre-existing `server/planner.js` `appNameFrom` fix required by an existing test; no Venture OS feature file is in the diff. `server/arena-adapter.js` is byte-identical to the baseline. The `server/index.js` change is limited to serving `/console/` and its `content-security-policy: frame-ancestors 'self'` header.

## 8. Reproduce

```bash
npm install --no-save --no-package-lock --ignore-scripts playwright@1.66.0
npx playwright install --with-deps chromium
node scripts/console-deploy-preflight.js --source
node --test tests/console-store.test.js tests/console-security.test.js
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
- The original branch's 219/220 intermediate flake is not reproduced on the isolated branch; the tested code commit `d646167` passes 162/162 on the main-based 27-file suite.
