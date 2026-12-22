# ONE ROOM — Mission 03: Android physical device validation

- Status: **BLOCKED** (no physical Android device with a real Chrome was reachable in this session)
- Branch: `validation/android-real-device`, created at the baseline commit `ce75990a02f2fbf743349f0053ced8a151593e6d`
- Product code changed: **no**. This branch only adds this report, `android-real-device-results.json`, `session.txt` and the on-device harness `harness/android-one-room-validation.js`, all inside `evidence/room-aaa/phase3-2-android/`
- Preview: https://code-studio-p3-84oq--preview.freemilk.app/ (republished from the baseline tree, see below)
- Results JSON: `evidence/room-aaa/phase3-2-android/android-real-device-results.json`
- Session log: `evidence/room-aaa/phase3-2-android/session.txt`
- Actions (branch): https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Avalidation%2Fandroid-real-device

## The result in one paragraph

The 12 mandatory tests ask for ONE ROOM running on a **physical Android phone in a real Chrome for Android**. No such device was reachable in this session: the only browser this chat can drive reports itself as an **iPhone** (iPhone OS 18_6, WebKit 605.1.15, 393×852), there is no shell or ADB here, the repository's own Chromium acceptance run is a Linux runner with Playwright Chromium on **SwiftShader software WebGL** and an Android user-agent string (emulation), and no device-farm key is registered. So **every test is BLOCKED**: nothing is reported as PASS and nothing as FAIL, and no frame time, FPS, GPU or screenshot is claimed for Android. What was done instead: the checks that prove no Android was reachable (below), the preview republished so a real Android can open it, a static reading of the code facts that the Android run has to measure (including one that will change the result: a modern touch phone starts on **medium**, not low), and a console harness ready for the device run.

## What was checked (and what it proves)

| Check | Result | Real output |
| --- | --- | --- |
| The browser this chat can drive | **iPhone, not Android** | `https://httpbin.org/user-agent` → `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1`, viewport 393×852 |
| Shell, ADB, a USB Android device | **None** | This chat runs on the user's iPhone/iPad; there is no shell and no ADB, so no Android device could be driven or read |
| GitHub Actions | **Linux VM, emulation** | `.github/workflows/room-aaa-acceptance.yml` runs on `ubuntu-latest`, installs `playwright@1.66.0` + Chromium (SwiftShader); its `android-360x800` device is a 360×800 viewport with an Android 14 / Chrome 131 UA (`scripts/room-aaa-acceptance.mjs:302-310`) |
| A cloud real-device service | **No key** | No API key is registered for `code-studio-p3`, so BrowserStack / Firebase Test Lab / LambdaTest / Sauce Labs could not be called |
| The Phase 3.1 preview link | **404 before this mission** | `https://code-studio-p3-84oq--preview.freemilk.app/` answered "Nothing is published at …"; the preview had been unpublished since the Phase 3.1 run |
| Preview publish | **FAILED at 104.9 MB, then SUCCESS** | First attempt: "This web app is 104.9 MB; a published site can be at most 100 MB." The Phase 3 instrumented PNG folder (a duplicate checkpoint, 6.28 MB) was then held out of the repository only while the publish ran and moved back unchanged; the publish succeeded and the working tree is clean |
| Preview health (this chat's browser) | **ok** | `{"status":"ok","service":"autonomous-software-factory","missions":0,"recovered":0,"uptimeSeconds":75}` |
| Preview health (plain web fetcher) | **404** | FreeMilk's 404 page for the same URL: the private preview answers the app's signed-in browser, not an anonymous fetch |
| ONE ROOM page loads at `/` | **PASS (preflight only)** | Title "ONE ROOM", buttons camera / labels / plan / quality / feed, composer «چه کاری برایت انجام دهم؟», Startup HQ and chat links, 393×852. No mission was created, so the server stays at missions 0 for the Android run |

Nothing in that table is an Android measurement. They are preflight facts: the preview serves the room an Android would open, and no Android was there to open it.

## The 12 mandatory tests

Every test is **BLOCKED** for the same reason (no physical Android, no real Chrome for Android). The last column is the exact measurement that turns it into PASS or FAIL on the device.

| # | Test | Status | What the device run must read |
| --- | --- | --- | --- |
| 1 | Exact device, Android and Chrome model and version | **BLOCKED** | `oneRoom.benchmark()` plus `navigator.userAgentData.getHighEntropyValues(['model','platformVersion','uaFullVersion'])`: model, Android version, Chrome version, viewport, DPR, cores, `deviceMemory` |
| 2 | WebGL 2 and a real GPU | **BLOCKED** | `benchmark()`: `webgl2: true`, `software: false`, real renderer/vendor (Adreno, Mali, Xclipse…), GL version, context limits |
| 3 | Software rendering vs hardware rendering | **BLOCKED** | Hardware GPU: `software: false` with `profile()` at each tier. Software path (Chrome with GPU disabled): `software: true` and the room starting low by its own detection, reported separately as software |
| 4 | The full room and all 13 interior rooms | **BLOCKED** | Mission created in the room's own composer, reaching COMPLETED; `stats()`/`profile()`: rooms 13, roomStates 13, world level, tier, characters, actors |
| 5 | Mission Composer and Reps | **BLOCKED** | The Reps request typed in the room's own composer on the phone and sent; the mission id the room shows matches `/api/missions` |
| 6 | Approval and COMPLETED | **BLOCKED** | Approval card "What should the app be called?" → **Reps** tapped in the HUD; remaining questions answered; status COMPLETED, founder activity `completed`; note whether the approval card leaves the HUD after COMPLETED (open issue from Phase 3.1) |
| 7 | Low, Medium, High | **BLOCKED** | `setQuality('low' | 'medium' | 'high')` held, `profile()` + `stats()` per tier (calls, triangles, programs, lightsVisible, shadowCasters, shadowMap, renderScale, pixelRatio, drawingBuffer). **Record the tier the room started on** (see below) |
| 8 | Frame time, median, P95, FPS | **BLOCKED** | `profileReset()` → `profile()` after the room's own window fills (~240 frames): median, P95, P99, max, fps median/low, share inside the tier budget, work median (JS + `render()`) |
| 9 | Touch, pointer, camera, HUD | **BLOCKED** | Real taps on the rail, in 3D on a room / an employee / the CEO; Follow; the camera button cycle Cinematic / Wide / Third person; Quality; opening and closing a sheet; `stats()` (`camera`, `cameraState`, `selected`, `inspector`, `screenOf`) and the HUD's share of the screen |
| 10 | 10 continuous minutes in low | **BLOCKED** | `setQuality('low')`, `profileReset()`, six windows (2 × 30 s, 4 × 60 s ≈ 10.5 min) of `profile()`/`stats()` plus an independent `requestAnimationFrame` sampler |
| 11 | Context lost, crash, memory | **BLOCKED** | `webglcontextlost` / `webglcontextrestored` counters on the canvas; `heapMB` (`performance.memory`), `renderer.info` memory; long tasks when `PerformanceObserver('longtask')` exists; a crash is the page reloading |
| 12 | Visual regression against the iPhone reference | **BLOCKED** | Device screenshots at the completed state and HUD at low, medium and high, compared with `evidence/room-aaa/phase3-1/iphone-wkwebview-*.jpg` |

## What the Android run will actually see (static reading, not a measurement)

These are read from the baseline code. They are the reasons the Android run cannot simply copy the iPhone numbers.

| File, lines | What the code does | Why it matters for the Android run |
| --- | --- | --- |
| `public/room/room.js:3176-3178` | The start tier is chosen from the pointer and the core count: coarse pointer and `hardwareConcurrency ≤ 4` → **low**; coarse pointer with more cores → **medium**; fine pointer → **high** | The Phase 3.1 iPhone reported 4 cores and started **low**. A modern Android phone (coarse pointer, 8 cores) will start on **medium**: target 45 fps / 22.2 ms, shadow map on, 15 lights, 18 shadow casters. Test 7 and test 8 must record the tier the room started on, not assume low |
| `public/room/room.js:1416-1431` | Per-tier targets (55 / 45 / 30 fps), render scale step down 15 % (floor 0.6, held 6 s), tier step down when fps < 42 after the hold, step **up** from low to medium only on a fine pointer | On a phone the tier can only fall, never rise: a slow Android phone will sit at low and lower its render scale instead |
| `public/room/room.js:452-457` | With no `THREE`, no WebGL 2 or `?flat=1`, the page shows the **flat plan**, not the 3D room | A visual check must first prove the 3D room is showing (`stats().flat === false`), otherwise the screenshots are the flat plan |
| `public/room/room.js:3089-3090` | A software renderer is detected from the renderer string (`swiftshader`, `llvmpipe`, `software`, `basic render`) | A phone forced onto software rendering reports `software: true` and starts low. It must be labelled software, not the hardware result |
| `public/room/room.js:2755-3152` | `window.oneRoom` exposes `stats`, `perf`, `profileReset`, `profile`, `overdraw`, `benchmark`, `setQuality`, `setCamera`, `focus`, `select`, `follow`, `screens`, `screenOf`, `cameraState`, `overview` | This is the whole instrumentation the harness uses; it only reads the room |
| `public/room/room.js:2760-2766, 2947-2949, 3113-3115` | The JS heap (`performance.memory`), `PerformanceObserver('longtask')` and `navigator.deviceMemory` are read when the browser has them | The iPhone WKWebView exposes none of the three. Chrome for Android normally does, so the Android run can fill test 11's memory rows where the iPhone wrote "not exposed" |

## Not counted as a real device (kept as references)

- **CI Chromium, software WebGL (ANGLE SwiftShader), Phase 3 after run `12e9179`**: `android-360x800` at low — 12 frames / 1450 ms, median 100.1 ms, P95 350 ms, 113 calls / 162,980 triangles, 71 programs, pixel ratio 0.45, buffer 162×360. It is an emulated viewport on a Linux runner.
- **The Phase 3.1 physical iPhone (Apple GPU, WKWebView)**: low median 17 ms / P95 18–21 ms / 58.8 fps; medium median 33 ms / P95 48 ms; high median 67 ms / P95 85 ms with 131 calls and 223,168 triangles. Real hardware, but not Android.
- **This session's preflight**: the preview health and the room page load in this chat's browser. No mission, no measurement.

## How to turn BLOCKED into PASS on a real Android

1. Open https://code-studio-p3-84oq--preview.freemilk.app/ in **Chrome on the physical Android phone** (the preview is private: it answers the FreeMilk app's signed-in browser and returns FreeMilk's 404 page to an anonymous fetch).
2. In the room's own composer type the Reps request («Reps — a workout app for gym members with a training plan, progress charts and monthly membership payments, on iPhone and Android»), send it, tap **Reps** in the HUD approval card, answer the remaining questions and wait for the mission to reach **COMPLETED**.
3. Connect the phone to a computer with USB debugging and open `chrome://inspect` → inspect the ONE ROOM page, or run the harness in the page's console another way. Paste `evidence/room-aaa/phase3-2-android/harness/android-one-room-validation.js`.
4. The harness records, in one JSON on the clipboard: the device, Android version, Chrome version and WebGL renderer; `setQuality` low / medium / high with `profile()` and `stats()` and the overdraw probe; then six windows of a ~10.5-minute run at low with an independent `requestAnimationFrame` sampler and the context-lost counters. Save that JSON as a new evidence file next to this report, add the three device screenshots (low, medium, high) taken on the phone, and change only the statuses those files prove.

## Limitations

- No physical Android device and no real Chrome for Android were reachable: all 12 tests are BLOCKED.
- The only real browser here is the iPhone's WKWebView; using it as the Android result would be a false claim, so it appears only as preflight.
- No cloud real-device service could be called (no API key registered).
- The repository is 104.9 MB against a 100 MB publish limit, so the Phase 3 instrumented PNG folder (a duplicate checkpoint, 6.28 MB) is held out of the repository only during a publish and moved back; no file in it is changed and the working tree is clean. `.dockerignore` excludes `evidence/`, so the built app is the same either way.
- The preview answers this chat's browser but not the plain web fetcher (private preview).
- No Android screenshot exists, so test 12 stays BLOCKED.
- The harness has never been executed on a real Android; no number in this report comes from it.
