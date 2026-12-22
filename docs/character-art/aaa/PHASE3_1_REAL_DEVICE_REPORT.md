# ONE ROOM — Phase 3.1 real-device validation

- Status: **PARTIAL**
- Branch: `phase3/real-device-performance` (no code changed in Phase 3.1; only this report, the results JSON, screenshots and the 10-minute log were added)
- Head before this Phase 3.1 commit: `6b70a4a` (on top of the Phase 3 code `d80ed24`/`12e9179`; `main` `18d604c` untouched; no merge, no deploy)
- Preview tested on the real phone: https://code-studio-p3-84oq--preview.freemilk.app/ (built from the working tree of `code-studio-p3` at `6b70a4a`, the Phase 3 code: `window.oneRoom` has `profileReset`, `profile`, `overdraw`, `benchmark`)
- Results file: `evidence/room-aaa/phase3-1/real-device-results.json`
- Full 10-minute log: `evidence/room-aaa/phase3-1/sustained-10min.log`
- Actions (branch): https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Aphase3%2Freal-device-performance

## What was tested and on what

A **physical iPhone** ran ONE ROOM end to end in **FreeMilk's in-app browser** (WKWebView, WebKit 605.1.15, iPhone OS 18.6, 393×852, DPR 2, touch true). It is real hardware with a real GPU:

- WebGL renderer: **`Apple GPU`** (vendor `Apple Inc.`, WebGL 2.0, GLSL ES 3.00, `software: false`)
- Limits reported by the context: maxTextureSize 16384, textureUnits 16, vertexTextureUnits 16, maxSamples 4
- Reported hardwareConcurrency 4; `navigator.deviceMemory` absent
- The browser is **WKWebView, not Safari.app**; Safari.app itself was not opened and that item stays BLOCKED.

**Full mission on the device.** The founder typed the request in the room's own composer (in the WKWebView), the room showed the approval card "What should the app be called?" and **"Reps" was clicked in the room's own HUD card**; the remaining server-side questions were answered through the mission API. The mission **`msn_d24ca846db5e` reached `COMPLETED`** with **11 actors** (staff-male, staff-female and the founder; 114 meshes, 36 skinned, 8 sprites) in the 13-room, 13-room-state world at the low/phone tier, founder activity `completed`. Every measurement below is from that running room after the mission completed.

## Low / Medium / High on the real iPhone (cinematic camera, same fixed state)

Each tier was set with the room's own `setQuality` and measured with the room's own `profile`; an independent `requestAnimationFrame` sampler ran beside it (percentiles matched; its sample counts are not used because a leftover sampler chain from the first measurement call doubled them).

| Tier | Target | Profile window | Median | P95 | P99 | FPS median / low | Inside target | Work median (JS + draw) | Render scale | Pixel ratio / buffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low (**default**) | 30 fps / 33.3 ms | 240 frames / ~4.0 s (7 runs) | **17 ms** | **18–21 ms** | 22–25 ms | **58.8 / 40–45.5** | **100%** | 2 ms (1 + 1) | **1** | 1 / 393×852 |
| Medium (optional) | 45 fps / 22.2 ms | 148 frames / 4.93 s | 33 ms | 48 ms | 72 ms | 30.3 / 13.9 | 0% | 3 ms (1 + 2), work P99 31 ms | 0.85 (1 → 0.85) | 1.275 / 501×1086 |
| High (optional) | 55 fps / 18.2 ms | 71 frames / 4.84 s | 67 ms | 85 ms | 108 ms | 14.9 / 9.3 | 0% | 5 ms (1 + 3), work P99 7 ms | 0.85 (1 → 0.85) | 1.7 / 668×1448 |

- **Low meets the mobile acceptance target on the real iPhone**: 60 fps in `measuredFps`, median 16–17 ms, P95 18–21 ms ≤ 33.3 ms, 100% of frames inside the 30 fps budget, and no feature removed.
- **Medium and high are heavier optional tiers on this iPhone**: they do not meet P95 ≤ 33.3 ms without hiding features, so they are reported as measured, not as passes. The tier never became the default on this touch phone (the adaptive tier only steps up on a fine pointer).
- **Adaptive resolution**: at medium and high `setQuality` reset `renderScale` to 1 and the adaptive step lowered it to 0.85 within the first seconds; at low it stayed 1 for the whole session.
- **Real-device shadow evidence for the Phase 3 optimisation**: medium draws `shadowMap: true` with `shadowCasters: 18` but **113 calls / 162,980 triangles — the same as low** (shadow map drawn once); high draws **131 calls / 223,168 triangles (+18 calls = the 18 shadow casters, +60,188 shadow-pass triangles)** per frame. The medium static shadow map works on the real iPhone.

## Draw calls, triangles, programs, lights

| Tier | Calls | Triangles | Programs | Geometries | Textures | Meshes | Skinned | Sprites | Lights visible | Shadow casters | Shadow map |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low | 113 | 162,980 | 129 | 59 | 49 | 114 | 36 | 8 | 4 | 0 | false |
| Medium | 113 | 162,980 | 126 | 59 | 51 | 114 | 36 | 8 | 15 | 18 | true |
| High | 131 | 223,168 | 129 | 59 | 51 | 114 | 36 | 8 | 15 | 18 | true |

## GPU timing and the GPU timer

- **`EXT_disjoint_timer_query_webgl2` is not offered in WKWebView** (`gpuTimer: false`), so **no GPU millisecond is claimed**.
- What is measured is the page's own CPU side: **`workMedianMs` 2 ms (low) / 3 ms (medium) / 5 ms (high), of which `drawMedianMs` 1 / 2 / 3 ms** is the `render()` submission, and work P99 7 ms at high (31 ms at medium, from an adaptive-scale and GPU-timer step).
- JS heap is not exposed (`performance.memory` absent); `heapMB` is `null` and no JS heap number is claimed.

## Overdraw probe on the real GPU

The real 160×90 additive probe (no depth test, sprites hidden, shadows and renderer state restored) read back:

| Tier | Probe time | Covered | Layers/screen | Average | Max | ≥2 layers | ≥3 layers | ≥5 layers |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low | 3 ms | 100% | 3.93 | 3.93 | 20 | 77% | 55% | 34% |
| Medium | 2,757 ms (first call: probe target and override material created) | 100% | 3.93 | 3.93 | 20 | 77% | 56% | 34% |
| High | 5 ms | 100% | 3.93 | 3.93 | 20 | 77% | 55% | 35% |

The 3.93 layers/screen matches the CI SwiftShader low run (3.93), and the probe counts rasterised layers, not GPU hidden-fragment rejection.

## 10-minute sustained run (low, default)

The low-tier room ran **without interruption for 630.3 s (10 min 30 s)** while the independent rAF sampler and context listeners recorded continuously; six profile windows (two 30 s, four 60 s waits) were taken:

| Window | At | Frames / window | Median | P95 | P99 | FPS median / low | Inside target | Work / draw | Render scale | Programs / geometries / textures | Calls / triangles | Context lost | rAF median / P95 / P99 / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 83.3 s | 240 / 3,978 ms | 17 | 19 | 24 | 58.8 / 41.7 | 100% | 2 / 1 ms | 1 | 129 / 59 / 49 | 113 / 162,980 | 0 | 17 / 21 / 22 / 100 ms |
| 2 | 170.4 s | 240 / 3,982 ms | 17 | 19 | 25 | 58.8 / 40 | 100% | 2 / 1 ms | 1 | 129 / 59 / 49 | 113 / 162,980 | 0 | 17 / 21 / 23 / 38 ms |
| 3 | 280.7 s | 240 / 3,982 ms | 17 | 19 | 24 | 58.8 / 41.7 | 100% | 2 / 1 ms | 1 | 129 / 59 / 49 | 113 / 162,980 | 0 | 17 / 20 / 24 / 56 ms |
| 4 | 411.6 s | 240 / 3,981 ms | 17 | 19 | 24 | 58.8 / 41.7 | 100% | 2 / 1 ms | 1 | 129 / 59 / 49 | 113 / 162,980 | 0 | 17 / 21 / 28 / 54 ms |
| 5 | 522.4 s | 240 / 3,985 ms | 17 | 21 | 24 | 58.8 / 41.7 | 100% | 2 / 1 ms | 1 | 129 / 59 / 49 | 113 / 162,980 | 0 | 17 / 21 / 24 / 66 ms |
| 6 | 630.3 s | 240 / 3,982 ms | 17 | 18 | 23 | 58.8 / 43.5 | 100% | 2 / 1 ms | 1 | 129 / 59 / 49 | 113 / 162,980 | 0 | 17 / 19 / 24 / 26 ms |

- **No crash, no context lost (0 lost, 0 restored), no sustained growth** in renderer counts over 10.5 minutes; the one-time shader compile right after the mission completed took programs from 68 to 129 before window 1, then stayed flat for the rest of the run.
- Long tasks: `PerformanceObserver` `longtask` is not supported in this browser (`observed: false`), so no long-task count is claimed.

## Acceptance criteria on real hardware

| Target | Criterion | Real-device result |
| --- | --- | --- |
| Mobile (iPhone, default low) | 30–60 FPS, P95 ≤ 33.3 ms | **PASS** — 58.8 fps median (60 in `measuredFps`), P95 18–21 ms, 100% inside budget |
| Mobile (optional medium) | 30–60 FPS, P95 ≤ 33.3 ms | **FAIL (P95)** — 30.3 fps median, P95 48 ms |
| Mobile (optional high) | 30–60 FPS, P95 ≤ 33.3 ms | **FAIL** — 14.9 fps median, P95 85 ms |
| Desktop (hardware GPU) | 60 FPS, P95 ≤ 16.7 ms | **BLOCKED** — no desktop hardware GPU reachable |
| No crash / no context lost | — | **PASS** on the iPhone |
| No sustained memory leak | — | **PASS for renderer counts** (stable 10 min); JS heap not exposed on iOS |
| No removed character, light, shadow or feature | — | **PASS** at low, medium and high |
| No unacceptable quality loss | — | **PASS at low (default)**; medium/high are heavier optional tiers |

## Visual regression (real GPU vs CI SwiftShader)

Real-device screenshots: `evidence/room-aaa/phase3-1/iphone-wkwebview-low.jpg`, `iphone-wkwebview-low-settled.jpg`, `iphone-wkwebview-medium.jpg`, `iphone-wkwebview-high.jpg` (mission completed, cinematic camera, 393×852). They were compared with the Phase 3 CI after screenshots in `evidence/room-aaa/phase3/after/*.png` (SwiftShader) at the same fixed state and HUD.

- **Same**: corridor and 13 rooms with glass fronts, signs, ceiling panels, lights, plants, desk, monitors, chair, lounge sofa and night city; the 13 room monitors and founder's monitors; the HUD (bar with Quality · 3/2/1, rail, composer, approval card "The project is built. Open its preview?"). No character, light, shadow or feature was removed; medium/high enable the 15 lights and the 18 shadow casters.
- **Different, as required by hardware and tier**: the real iPhone draws at full pixel ratio (393×852 low, 501×1086 medium at 1.275, 668×1448 high at 1.7) while the SwiftShader phones drew at 0.45 (176×383) and desktop-1280 at 0.45 (576×360); medium/high draw shadows (`shadowMap: true`) while low does not.
- **Founder pose**: the screenshot phase differs because the completed wave clip is time-based; the room, lights and HUD are the same.
- **Observed UI issue**: the approval card for opening the preview stayed in the HUD after the server mission was `COMPLETED`; the page did not refetch the world after the approval was answered outside its button.

## BLOCKED tests (no hardware reachable)

- **Android Chrome (physical)**: all 14 mandatory tests (full mission, characters, textures, cinematic, low/medium/high, 10 minutes, render scale, frame drops/long tasks, memory growth, context loss, visual regression, GPU renderer/device) are **BLOCKED**; no physical Android was reachable.
- **Desktop Chromium on a hardware GPU**: all 14 mandatory tests are **BLOCKED**; the CI Chromium is SwiftShader software and is kept only as the separate SwiftShader reference.
- **iPhone Safari.app**: tested in FreeMilk's in-app browser (WKWebView) on the physical iPhone, not in Safari.app itself, so Safari.app's own run is **BLOCKED**.

## Limitations

- One physical device only: a real iPhone with `Apple GPU`, WebKit 605.1.15, iOS 18.6, 393×852, DPR 2; `hardwareConcurrency` 4, `deviceMemory` absent.
- No GPU timer in WKWebView: `EXT_disjoint_timer_query_webgl2` is not offered; CPU submission is measured and no GPU millisecond is claimed.
- No JS heap or long-task observer in WKWebView; renderer.info counts and the room's own profile were used instead.
- Medium and high did not meet the phone P95 target without hiding features; the default low tier did.
- The preview publish size (104.9 MB because the evidence PNGs are counted) was met by moving the duplicated phase3/before and phase3/instrumented PNGs out only during the publish and moving them back; the working tree is clean and no code changed.
- The screenshots were taken at a later animation phase of the completed wave clip than the CI run's.
- The approval card was still on screen after the mission completed on the server (the page did not refetch after the out-of-page approval).

## SwiftShader and browser-emulation reference (not real hardware)

Kept separate, from the Phase 3 CI runs (software WebGL, ANGLE SwiftShader):

- Phase 3 after run `12e9179`: 148 PASS / 0 FAIL. Low desktop-1280: median 150 ms, P95 1,266.7 ms, 176 calls / 267,258 triangles / 133 programs. Medium desktop-1280: median 16.8 ms, P95 400 ms, 180 calls / 273,682 triangles / 169 programs. iPhone-393 low: median 100.1 ms, P95 400 ms, 114 calls / 162,982 triangles / 73 programs. `EXT_disjoint_timer_query_webgl2` was offered but all reads were disjoint (0 samples); no GPU ms claimed.
- Sustained 10 min on the same application code as the after run (`37bb572` vs `12e9179`, only test/evidence/workflow changed): heap 24.8 MB flat, no thermal drift > 10%.
- Browser emulation (Playwright viewports and UA) was used only for those CI runs and is not reported as a real device.

## Tests and repository state

- Phase 3 acceptance on the Phase 3 code: **148 PASS / 0 FAIL** (CI run on `12e9179`); Phase 2 baseline 105 PASS preserved.
- Node suites (`tests/room.test.js`, `tests/performance.test.js`) passed in that CI run; **no code changed in Phase 3.1**, so no new test run was needed; this Phase 3.1 commit only adds this report, `evidence/room-aaa/phase3-1/real-device-results.json`, `evidence/room-aaa/phase3-1/sustained-10min.log` and the four real-device screenshots.
- Git status before this commit: on `phase3/real-device-performance`, working tree clean, up to date with `origin/phase3/real-device-performance` at `6b70a4a`; `main` is `18d604c`, untouched; no merge, no deploy.
- Phase 3.1 commit: this docs/evidence commit on top of `6b70a4a` (see `git log` for its hash).
- Actions: https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Aphase3%2Freal-device-performance

## How to reproduce on a real device

1. Open https://code-studio-p3-84oq--preview.freemilk.app/ on the physical iPhone (it opens in FreeMilk's in-app browser WKWebView).
2. In the room's own composer, send a request; answer the HUD approval card; answer the remaining questions. Wait for the mission to reach COMPLETED with the 11 actors in the room.
3. In the WebView console, run `window.oneRoom.benchmark()` to record the renderer and device, `window.oneRoom.setQuality('low' | 'medium' | 'high')`, `window.oneRoom.profileReset()`, wait, then `window.oneRoom.profile()` and `window.oneRoom.overdraw()`.
4. For the 10-minute run: at low, `window.oneRoom.profileReset()`, run normally for 10 minutes sampling `profile()` every ~30 s, and monitor `canvas` `webglcontextlost`/`webglcontextrestored` and `window.oneRoom.stats()`.
