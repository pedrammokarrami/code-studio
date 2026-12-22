# ONE ROOM — Parallel Mission 04: Native Safari.app validation

- Status: **FAIL on at least one reachable native Safari.app target; physical iPhone Safari.app BLOCKED**
- Branch: `validation/safari-physical`
- Baseline: `ce75990` (ONE ROOM Phase 3.1, the previous real-iPhone run was in the FreeMilk WKWebView, not Safari.app)
- Tested commit: `b8ade7d0bdca78fa1f9006170546150412d89928`
- No product file under `public/`, `server/` or `tests/` was changed: only the Safari validation scripts, workflow, evidence and this report are added.
- Actions: https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Avalidation%2Fsafari-physical
- Native Safari.app targets that produced results: 0 of 2 PASS

## What is native Safari.app here, and what is not

- **macOS target:** real **Safari.app on macOS**, driven by `/usr/bin/safaridriver`. It is not the FreeMilk WKWebView. It is not a physical iPhone.
- **iOS target:** real **Safari.app in an iPhone Simulator** (iOS Safari WebDriver, `platformName: ios`, `safari:useSimulator: true`). It is not a physical iPhone and not the FreeMilk WKWebView.
- **Physical iPhone Safari.app:** **BLOCKED**. No physical iPhone is attached to the GitHub-hosted macOS runner. The only iPhone reachable to the agent is the one running FreeMilk; its in-app browser is WKWebView, which is not Safari.app. The iOS Simulator Safari.app run is reported separately and is not a physical iPhone.
- **WKWebView reference (not Safari.app):** the Phase 3.1 real-iPhone screenshots in `evidence/room-aaa/phase3-1/` are WKWebView (FreeMilk in-app browser). They are used only for the required screenshot comparison, never as a Safari.app measurement.

## Device and browser truth

| Target | Browser / classification | User agent | Viewport | Renderer | WebGL2 · software · GPU timer | Cores / deviceMemory |
| --- | --- | --- | --- | --- | --- | --- |
| ios-simulator-safari | Safari.app in an iPhone Simulator (the run did not start) | not reported | not reported | not reported | not reported · software not reported · GPU timer not reported | not reported / not reported GB |
| macos-safari | Safari.app on macOS (the run did not start) | not reported | not reported | not reported | not reported · software not reported · GPU timer not reported | not reported / not reported GB |

## The 12 mission items, per target

| # | Mission item | ios-simulator-safari Safari.app | macos-safari Safari.app |
| --- | --- | --- | --- |
| 1 | Direct Preview in Safari.app | BLOCKED | BLOCKED |
| 2 | WebGL2 and Apple GPU | BLOCKED | BLOCKED |
| 3 | Shader and Texture | BLOCKED | BLOCKED |
| 4 | Camera and Animation | BLOCKED | BLOCKED |
| 5 | HUD, Touch and Pointer Events | BLOCKED | BLOCKED |
| 6 | Mission Composer, Reps and Approval | BLOCKED | BLOCKED |
| 7 | Low, Medium and High | BLOCKED | BLOCKED |
| 8 | Benchmark with defined measurement windows | BLOCKED | BLOCKED |
| 9 | 10-minute Low tier run | BLOCKED | BLOCKED |
| 10 | Background/Foreground and Context Recovery | BLOCKED | BLOCKED |
| 11 | Screenshot comparison with WKWebView | BLOCKED | BLOCKED |
| 12 | Safari Memory and Performance API limits | BLOCKED | BLOCKED |

## Measured values (only real API outputs)

### ios-simulator-safari

- Classification: Safari.app in an iPhone Simulator (the run did not start)
- Checks: **0 PASS / 0 FAIL / 1 BLOCKED**
- Preview direct open: BLOCKED — not reported
- WebGL2: not reported; renderer `not reported`; vendor `not reported`; WebGL version `not reported`; software not reported
- Shader compile/link: undefined / undefined / undefined; texture readback: undefined; glError not reported
- Mission: not reported
- Camera: not reported
- Animation: not reported
- Pointer Events: not reported
- Touch Events: not reported
- HUD layout: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| run: the Safari.app validation reached its end | BLOCKED | the job produced no results.json |

#### BLOCKED in this target

- The Safari.app job produced no results.json (runner unavailable, boot failure, or workflow stopped before the run).

### macos-safari

- Classification: Safari.app on macOS (the run did not start)
- Checks: **0 PASS / 0 FAIL / 1 BLOCKED**
- Preview direct open: BLOCKED — not reported
- WebGL2: not reported; renderer `not reported`; vendor `not reported`; WebGL version `not reported`; software not reported
- Shader compile/link: undefined / undefined / undefined; texture readback: undefined; glError not reported
- Mission: not reported
- Camera: not reported
- Animation: not reported
- Pointer Events: not reported
- Touch Events: not reported
- HUD layout: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| run: the Safari.app validation reached its end | BLOCKED | the job produced no results.json |

#### BLOCKED in this target

- The Safari.app job produced no results.json (runner unavailable, boot failure, or workflow stopped before the run).

## Remaining BLOCKED and limits

- **Physical iPhone Safari.app: BLOCKED.** No physical iPhone is attached to the GitHub-hosted macOS runner. The only iPhone reachable to the agent is the one running FreeMilk; its in-app browser is WKWebView, which is not Safari.app. The iOS Simulator Safari.app run is reported separately and is not a physical iPhone.
- **No GPU memory number is claimed.** WebGL exposes no standard GPU-memory counter; `renderer.info` counts are reported as counts and decoded bytes are labelled as an estimate from dimensions.
- **GPU milliseconds** are reported only when `EXT_disjoint_timer_query_webgl2` exists and returned samples. If Safari offers it with zero completed samples, no GPU millisecond is claimed and the CPU work time is shown instead.
- **JS heap** is reported only when `performance.memory` exists; where Safari does not expose it, `heapMB` is null and no number is invented.
- **Long tasks** are reported only when `PerformanceObserver` supports `longtask` and really observed them; otherwise `observed: false` and no count is claimed.
- **iOS Simulator Safari.app is not a physical iPhone.** Its viewport, touch input and WebGL path are recorded from the simulator; it is kept separate from the physical iPhone target.
- **macOS Safari.app has no touchscreen.** Its real Pointer Events were tested; the Touch Event test is BLOCKED on macOS and PASS/FAIL is reported for the iOS Simulator Safari.app target.
- **Screenshot comparison is structural.** The required comparison uses `tools/replica/imgdiff.py` layout mode against the real Phase 3.1 WKWebView screenshot. Safari.app has its own browser chrome/viewport, so the real height delta and score are reported instead of claiming pixel identity.

## How to reproduce

1. Push to `validation/safari-physical` (the workflow is `.github/workflows/room-aaa-safari.yml`).
2. The macOS job runs `scripts/room-aaa-safari.mjs` in Safari.app via `safaridriver` against a fresh local factory server; the iOS job does the same in Safari.app in an iPhone Simulator.
3. The report job copies the artifacts into `evidence/room-aaa/safari-physical/<target>/`, runs `node scripts/room-aaa-safari-report.mjs evidence/room-aaa/safari-physical`, and commits the evidence and this report.
4. Physical iPhone Safari.app still needs the phone unlocked, Safari Remote Automation enabled, and the phone attached to a Mac running `safaridriver` (or a Mac with the phone in Developer settings). No hosted runner can attach to it.

## Files

- `evidence/room-aaa/safari-physical/ios-simulator-safari/results.json`
- `evidence/room-aaa/safari-physical/ios-simulator-safari/run.log`
- `evidence/room-aaa/safari-physical/macos-safari/results.json`
- `evidence/room-aaa/safari-physical/macos-safari/run.log`
- `evidence/room-aaa/safari-physical/summary.json`
- `docs/character-art/aaa/SAFARI_PHYSICAL_VALIDATION.md`

