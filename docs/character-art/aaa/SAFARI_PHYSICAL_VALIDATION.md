# ONE ROOM — Parallel Mission 04: Native Safari.app validation

- Status: **FAIL on ios-simulator-intel-safari, ios-simulator-safari, macos-intel-safari, macos-safari; PASS on none; BLOCKED on physical iPhone Safari.app**
- Branch: `validation/safari-physical`
- Baseline: `ce75990` (ONE ROOM Phase 3.1, the previous real-iPhone run was in the FreeMilk WKWebView, not Safari.app)
- Tested commit: `82d0d1641c39d2ca6321fe26256b8154392f9717`
- No product file under `public/`, `server/` or `tests/` was changed: only the Safari validation scripts, workflow, evidence and this report are added.
- Actions: https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Avalidation%2Fsafari-physical
- Native Safari.app targets that produced results: 0 PASS / 4 FAIL / 0 BLOCKED of 4

## What is native Safari.app here, and what is not

- **macOS arm64 target (`macos-safari`):** real **Safari.app on macOS arm64**, driven by `/usr/bin/safaridriver`. It is not the FreeMilk WKWebView. It is not a physical iPhone.
- **macOS Intel fallback target (`macos-intel-safari`):** real **Safari.app on macOS Intel**, driven by `/usr/bin/safaridriver` on the available `macos-15-intel` runner. Its WebGL renderer is reported exactly as Safari gives it; it is never presented as an Apple GPU when the Intel host does not report one.
- **iOS target (`ios-simulator-safari` / `ios-simulator-intel-safari`):** real **Safari.app in an iPhone Simulator** (iOS Safari WebDriver, `platformName: ios`, `safari:useSimulator: true`), on arm64 or Intel respectively. It is not a physical iPhone and not the FreeMilk WKWebView.
- **Physical iPhone Safari.app:** **BLOCKED**. No physical iPhone is attached to the GitHub-hosted macOS runner. The only iPhone reachable to the agent is the one running FreeMilk; its in-app browser is WKWebView, which is not Safari.app. The iOS Simulator Safari.app run is reported separately and is not a physical iPhone.
- **WKWebView reference (not Safari.app):** the Phase 3.1 real-iPhone screenshots in `evidence/room-aaa/phase3-1/` are WKWebView (FreeMilk in-app browser). They are used only for the required screenshot comparison, never as a Safari.app measurement.

## Device and browser truth

| Target | Browser / classification | User agent | Viewport | Renderer | WebGL2 · software · GPU timer | Cores / deviceMemory |
| --- | --- | --- | --- | --- | --- | --- |
| ios-simulator-intel-safari | not reported | not reported | not reported | not reported | not reported · software not reported · GPU timer not reported | not reported / not reported GB |
| ios-simulator-safari | Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone) | Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1 | 980×1741 at DPR 3 | Apple GPU | true · software false · GPU timer false | 4 / not reported GB |
| macos-intel-safari | Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone) | Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15 | 430×880 at DPR 1 | not reported | false · software false · GPU timer false | 4 / not reported GB |
| macos-safari | Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone) | Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15 | 430×880 at DPR 1 | Apple GPU | true · software false · GPU timer false | 4 / not reported GB |

## The 12 mission items, per target

| # | Mission item | ios-simulator-intel-safari Safari.app | ios-simulator-safari Safari.app | macos-intel-safari Safari.app | macos-safari Safari.app |
| --- | --- | --- | --- | --- | --- |
| 1 | Direct Preview in Safari.app | BLOCKED | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) |
| 2 | WebGL2 and Apple GPU | BLOCKED | PASS (PASS: webgl2: the page draws in a real WebGL2 context; PASS: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) | FAIL (FAIL: webgl2: the page draws in a real WebGL2 context; FAIL: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) | PASS (PASS: webgl2: the page draws in a real WebGL2 context; PASS: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) |
| 3 | Shader and Texture | BLOCKED | PASS (PASS: shader: a real WebGL2 vertex/fragment shader compiles and links in Safari; PASS: texture: the live room scene holds real textures and shader programs) | BLOCKED | PASS (PASS: shader: a real WebGL2 vertex/fragment shader compiles and links in Safari; PASS: texture: the live room scene holds real textures and shader programs) |
| 4 | Camera and Animation | BLOCKED | BLOCKED | BLOCKED | FAIL (BLOCKED: camera: Cinematic / Wide / Third-person modes change the real camera; FAIL: animation: the real room and characters animate between two Safari screenshots) |
| 5 | HUD, Touch and Pointer Events | BLOCKED | BLOCKED | BLOCKED | FAIL (BLOCKED: hud: a real pointer press on the Camera control reaches the HUD; BLOCKED: hud: a real pointer press on the Quality control reaches the HUD; PASS: hud: no overflow and the world fills the Safari viewport; PASS: hud: the HUD fr |
| 6 | Mission Composer, Reps and Approval | BLOCKED | BLOCKED | BLOCKED | FAIL (BLOCKED: composer: the founder typed the request in the room Composer in Safari; PASS: composer: submitting the Composer created a real mission with that request; PASS: approval: the Reps question was answered by a real press on the H |
| 7 | Low, Medium and High | BLOCKED | BLOCKED | BLOCKED | PASS (PASS: tier low: the low tier is measured in a fixed window at the completed state; PASS: tier low: the overdraw probe measures the fixed low view; PASS: tier medium: the medium tier is measured in a fixed window at the completed state |
| 8 | Benchmark with defined measurement windows | BLOCKED | BLOCKED | BLOCKED | FAIL (FAIL: benchmark: every frame number came from the page in a declared measurement window) |
| 9 | 10-minute Low tier run | BLOCKED | BLOCKED | BLOCKED | FAIL (FAIL: sustained: the low tier ran for 2 minutes in fixed windows without a crash or a growing scene) |
| 10 | Background/Foreground and Context Recovery | BLOCKED | BLOCKED | BLOCKED | FAIL (FAIL: context: a forced WebGL context loss is restored and the room draws again; FAIL: background: a real Background/Foreground transition fires visibilitychange and the room recovers) |
| 11 | Screenshot comparison with WKWebView | BLOCKED | BLOCKED | BLOCKED | PASS (PASS: screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot) |
| 12 | Safari Memory and Performance API limits | BLOCKED | BLOCKED | BLOCKED | PASS (PASS: memory: Safari APIs are reported as measured or absent, never invented; PASS: performance: Safari long tasks and the GPU timer are reported as measured or unavailable) |

## Measured values (only real API outputs)

### ios-simulator-intel-safari

- Classification: not reported
- Checks: **0 PASS / 1 FAIL / 0 BLOCKED**
- Preview direct open: BLOCKED — not reported
- WebGL2: not reported; renderer `not reported`; vendor `not reported`; WebGL version `not reported`; software not reported
- Shader compile/link: undefined / undefined / undefined; texture readback: undefined; glError not reported
- Mission: `undefined` · undefined · title “not reported” · composer undefined · HUD approval undefined · server answers undefined · actors undefined · rooms undefined
- Camera: not reported
- Animation: not reported
- Pointer Events: not reported
- Touch Events: not reported
- HUD layout: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| run: the Safari.app validation reached its end | FAIL | Error: POST /session → HTTP 500 session not created Could not create a session: The session timed out while connecting to a Safari instance. The following asynchronous operation timed out: Finding or launching a compatible remote Safari and |

### ios-simulator-safari

- Classification: Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone)
- Checks: **6 PASS / 2 FAIL / 0 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: true; renderer `Apple GPU`; vendor `Apple Inc.`; WebGL version `WebGL 2.0`; software false
- Shader compile/link: true / true / true; texture readback: true; glError 0
- Mission: `undefined` · undefined · title “not reported” · composer undefined · HUD approval undefined · server answers undefined · actors undefined · rooms undefined
- Camera: not reported
- Animation: not reported
- Pointer Events: not reported
- Touch Events: not reported
- HUD layout: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| safari: the session is native Safari.app driven by safaridriver, not WKWebView | PASS | capabilities {"safari:deviceName":"iPhone 17 Pro","safari:platformVersion":"26.4.1","safari:automaticInspection":false,"webkit:WebRTC":{"DisableICECandidateFiltering":false,"DisableInsecureMediaCapture":false},"webkit:alwaysAllowAutoplay":f |
| preview: the Preview URL opened directly in Safari.app | FAIL | https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version |
| checkout: the ONE ROOM page loaded in Safari.app on the mission baseline | PASS | ONE ROOM · http://127.0.0.1:8099/ |
| webgl2: the page draws in a real WebGL2 context | PASS | WebGL2 true · WebGL 2.0 · GLSL WebGL GLSL ES 3.00 |
| gpu: the WebGL renderer reports Apple GPU (not a software renderer) | PASS | Apple GPU · vendor Apple Inc. · software false · touch true · cores 4 · deviceMemory not reported |
| shader: a real WebGL2 vertex/fragment shader compiles and links in Safari | PASS | vertex true · fragment true · link true · readback true · glError 0 |
| texture: the live room scene holds real textures and shader programs | PASS | textures 27 · programs 29 · geometries 52 · decoded estimate 105.9 MB RGBA |
| run: the Safari.app validation reached its end | FAIL | Error: POST /session/89405E5E-4066-47E5-A11A-0BD276F25589/execute/sync → HTTP 500 javascript error A JavaScript exception occured: Can't find variable: args     at wd (file:///Users/runner/work/code-studio/code-studio/scripts/room-aaa-safar |

### macos-intel-safari

- Classification: Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone)
- Checks: **2 PASS / 4 FAIL / 0 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: false; renderer `not reported`; vendor `not reported`; WebGL version `not reported`; software false
- Shader compile/link: undefined / undefined / undefined; texture readback: undefined; glError not reported
- Mission: `undefined` · undefined · title “not reported” · composer undefined · HUD approval undefined · server answers undefined · actors undefined · rooms undefined
- Camera: not reported
- Animation: not reported
- Pointer Events: not reported
- Touch Events: not reported
- HUD layout: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| safari: the session is native Safari.app driven by safaridriver, not WKWebView | PASS | capabilities {"safari:platformVersion":"15.8.3","safari:automaticInspection":false,"webkit:WebRTC":{"DisableICECandidateFiltering":false,"DisableInsecureMediaCapture":false},"webkit:alwaysAllowAutoplay":false,"browserVersion":"27.2","strict |
| preview: the Preview URL opened directly in Safari.app | FAIL | https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version |
| checkout: the ONE ROOM page loaded in Safari.app on the mission baseline | PASS | ONE ROOM · http://127.0.0.1:8099/ |
| webgl2: the page draws in a real WebGL2 context | FAIL | WebGL2 false · no version · GLSL not reported |
| gpu: the WebGL renderer reports Apple GPU (not a software renderer) | FAIL | no renderer · vendor no vendor · software false · touch false · cores 4 · deviceMemory not reported |
| run: the Safari.app validation reached its end | FAIL | Error: POST /session/E30D8D59-55A9-4CD1-9B64-34BD475BEF7D/execute/sync → HTTP 200 37442 {"value":{"ok":false,"linked":null,"linkLog":null,"pixels":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"vsCompiled":null,"fsCompiled":null,"vsLog":null,"fsLog":nu |

### macos-safari

- Classification: Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone)
- Checks: **21 PASS / 8 FAIL / 1 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: true; renderer `Apple GPU`; vendor `Apple Inc.`; WebGL version `WebGL 2.0`; software false
- Shader compile/link: true / true / true; texture readback: true; glError 0
- Mission: `msn_282a9a5aa77c` · COMPLETED · title “Reps — Build a workout app with a training plan, progress charts and monthly…” · composer true · HUD approval true · server answers 0 · actors 11 · rooms 13
- HUD approval detail: What should the app be called? → Reps · options Reps / Workout / Workouts / I don’t know — suggest one · hit button · pointerdown 3 → 4 · mission moved on true
- Camera: wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945]
- Animation: two real screenshots 900 ms apart differ in 0 pixels (unchanged 100%, tolerance 8); screen paints 1 → 1
- Pointer Events: not reported
- Touch Events: not reported
- HUD layout: viewport 430×880, scroll 430×880, bar 68, rail 41, composer 44, approvals 70

| Tier | Frames / window | Median / P95 / P99 ms | FPS median / low | Inside target | Work median / P95 (JS + draw) | Calls / triangles | Programs / geometries / textures | Shadow map / casters / lights | Render scale · ratio · buffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | 123 / 2036 ms | 17 / 19 / 21 | 58.8 / 47.6 | 100% (target 30 fps) | 4 / 5 ms (1 + 3) | 119 / 313412 | 83 / 77 / 85 | false / 36 / 4 | 1 · 1 · 430×880 |
| medium | 122 / 2013 ms | 17 / 19 / 19 | 58.8 / 52.6 | 100% (target 45 fps) | 2 / 7 ms (1 + 2) | 119 / 313412 | 86 / 77 / 88 | true / 54 / 15 | 1 · 1 · 430×880 |
| high | 123 / 2034 ms | 17 / 19 / 20 | 58.8 / 50 | 94% (target 55 fps) | 3 / 7 ms (1 + 2) | 173 / 533443 | 89 / 77 / 88 | true / 54 / 15 | 1 · 1 · 430×880 |

| Tier | Overdraw covered | Layers/screen · average · max | ≥2 / ≥3 / ≥5 layers | Probe time |
| --- | --- | --- | --- | --- |
| low | 100% | 3.99 · 3.99 · 20 | 77% / 55% / 35% | 500 ms |
| medium | 100% | 3.99 · 3.99 · 20 | 77% / 56% / 35% | 525 ms |
| high | 100% | 3.99 · 3.99 · 20 | 77% / 56% / 35% | 12 ms |

- Screenshot comparison (low): layout **0.3%** (different); WKWebView 430×880 vs Safari 786×1704; height delta 5.9%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low.jpg`
- Screenshot comparison (lowSettled): layout **0.3%** (different); WKWebView 430×880 vs Safari 786×1704; height delta 5.9%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low-settled.jpg`

- Forced context loss/restore: FAIL — contextLost 0, contextRestored 0, drawCalls 119, frames 240
- Background/Foreground: method Safari window/new tab then back; visibility events []; context lost +0 / restored +0

- Safari Memory API: performance.memory absent (no heap number claimed); navigator.deviceMemory not reported; hardwareConcurrency 4; renderer.info 77 geometries / 88 textures / 89 programs
- Decoded texture/geometry estimate: 45 textures / 405.9 MB RGBA, 77 geometries / 17.64 MB attribute buffers (estimate from dimensions, not GPU memory)
- Safari Performance API: longtask supported false; observed false; count not claimed; measureUserAgentSpecificMemory false; EXT_disjoint_timer_query_webgl2 false; samples 0; GPU ms none claimed

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| safari: the session is native Safari.app driven by safaridriver, not WKWebView | PASS | capabilities {"safari:platformVersion":"26.7.3","safari:automaticInspection":false,"webkit:WebRTC":{"DisableICECandidateFiltering":false,"DisableInsecureMediaCapture":false},"webkit:alwaysAllowAutoplay":false,"browserVersion":"27.2","strict |
| preview: the Preview URL opened directly in Safari.app | FAIL | https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version |
| checkout: the ONE ROOM page loaded in Safari.app on the mission baseline | PASS | ONE ROOM · http://127.0.0.1:8099/ |
| webgl2: the page draws in a real WebGL2 context | PASS | WebGL2 true · WebGL 2.0 · GLSL WebGL GLSL ES 3.00 |
| gpu: the WebGL renderer reports Apple GPU (not a software renderer) | PASS | Apple GPU · vendor Apple Inc. · software false · touch false · cores 4 · deviceMemory not reported |
| shader: a real WebGL2 vertex/fragment shader compiles and links in Safari | PASS | vertex true · fragment true · link true · readback true · glError 0 |
| texture: the live room scene holds real textures and shader programs | PASS | textures 29 · programs 30 · geometries 52 · decoded estimate 177.9 MB RGBA |
| hud: a real pointer press on the Camera control reaches the HUD | true | button#camera-toggle at [373,40,43,27] · camera wide · title نمای کامل |
| hud: a real pointer press on the Quality control reaches the HUD | true | button#quality at [248,40,43,27] · quality high → medium |
| composer: the founder typed the request in the room Composer in Safari | true | sent 126 characters with real WebDriver keys · send hit path · composer [8,789,414,83] |
| composer: submitting the Composer created a real mission with that request | PASS | msn_282a9a5aa77c · Build a workout app with a training plan, progress charts and monthly  · user messages 1 · first “Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Andro |
| approval: the Reps question was answered by a real press on the HUD approval card | PASS | What should the app be called? → Reps · options Reps / Workout / Workouts / I don’t know — suggest one · hit button · pointerdown 3 → 4 · mission moved on true |
| mission: the Reps mission reached COMPLETED with its real actors and rooms | PASS | status COMPLETED · actors 11 · rooms 13 · tasks 5 · server answers 0 |
| mission: the live room followed the mission to COMPLETED with the world built | FAIL | founder completed · actors 11 · rooms 13 · camera cinematic · world built true |
| camera: Cinematic / Wide / Third-person modes change the real camera | true | wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945] |
| animation: the real room and characters animate between two Safari screenshots | FAIL | two screenshots 900 ms apart differ in 0 pixels (pixel mode tolerance 8, unchanged 100%) · screen paints 1 → 1 · screenAnimating false |
| hud: no overflow and the world fills the Safari viewport | PASS | scroll 430×880 · viewport 430×880 · stage 430×880 |
| hud: the HUD frames the world instead of covering it | PASS | 24% of the screen (bar 68, rail 41, composer 44, approvals 70) |
| hud: every HUD control stays inside the Safari viewport | PASS | bar {"left":6,"top":6,"width":418,"height":68,"hidden":false} · rail {"left":8,"top":777,"width":414,"height":41,"hidden":false} · composer {"left":8,"top":828,"width":414,"height":44,"hidden":false} · approvals {"left":8,"top":709,"width": |
| hud: a real press on a department in the rail selects that department | true | hit svg · selected {"kind":"room","id":"strategy"} |
| pointer: Safari delivered real Pointer Events to the page | FAIL | pointerdown 0 · pointerup 0 · pointermove 0 · mousedown 0 · click 0 · last none (no pointerType) |
| touch: Safari on iOS delivered real Touch Events | BLOCKED | macOS Safari in this run has no touchscreen; its real pointer events were tested, and the touch test is reported for the iOS Simulator target |
| tier low: the low tier is measured in a fixed window at the completed state | PASS | 123 frames / 2036 ms · median 17 ms (58.8 fps) · P95 19 ms · P99 21 ms · inside target 100% · work median 4 ms (JS 1 + draw 3) · 119 calls / 313412 tris / 83 programs · shadowMap false · shadowCasters 36 · scale 1 · ratio 1 · buffer 430×880 |
| tier low: the overdraw probe measures the fixed low view | PASS | 100% covered · 3.99 layers/screen · average 3.99 · max 20 · ≥2 77% · ≥3 55% · ≥5 35% · probe 500 ms (all rasterised layers, additive 160×90 probe) |
| tier medium: the medium tier is measured in a fixed window at the completed state | PASS | 122 frames / 2013 ms · median 17 ms (58.8 fps) · P95 19 ms · P99 19 ms · inside target 100% · work median 2 ms (JS 1 + draw 2) · 119 calls / 313412 tris / 86 programs · shadowMap true · shadowCasters 54 · scale 1 · ratio 1 · buffer 430×880 |
| tier medium: the overdraw probe measures the fixed medium view | PASS | 100% covered · 3.99 layers/screen · average 3.99 · max 20 · ≥2 77% · ≥3 56% · ≥5 35% · probe 525 ms (all rasterised layers, additive 160×90 probe) |
| tier high: the high tier is measured in a fixed window at the completed state | PASS | 123 frames / 2034 ms · median 17 ms (58.8 fps) · P95 19 ms · P99 20 ms · inside target 94% · work median 3 ms (JS 1 + draw 2) · 173 calls / 533443 tris / 89 programs · shadowMap true · shadowCasters 54 · scale 1 · ratio 1 · buffer 430×880 |
| tier high: the overdraw probe measures the fixed high view | PASS | 100% covered · 3.99 layers/screen · average 3.99 · max 20 · ≥2 77% · ≥3 56% · ≥5 35% · probe 12 ms (all rasterised layers, additive 160×90 probe) |
| benchmark: every frame number came from the page in a declared measurement window | FAIL | tier window: reset, at least 2 s, at least 30 frames, at most 15 s; actual windows low:123f/—ms medium:122f/—ms high:123f/—ms |
| screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot | PASS | vs WKWebView low: layout 0.3% (different) · height delta 5.9% · WKWebView 430×880 vs Safari 786×1704 · vs settled: 0.3% (different) |
| sustained: the low tier ran for 2 minutes in fixed windows without a crash or a growing scene | FAIL | POST /session/E79A06C9-97AE-4BF2-925E-E995FB90BB1B/execute/sync → HTTP 500 javascript error A JavaScript exception occured: undefined is not an object (evaluating 'window.__safariPhysical.contextLost') |
| context: a forced WebGL context loss is restored and the room draws again | FAIL | contextLost 0 · contextRestored 0 · drawCalls 119 · frames 240 |
| background: a real Background/Foreground transition fires visibilitychange and the room recovers | FAIL | method Safari window/new tab then back · events [] · context lost +0 / restored +0 · drawCalls after 119 |
| memory: Safari APIs are reported as measured or absent, never invented | PASS | performance.memory absent (no heap MB claimed) · navigator.deviceMemory absent · hardwareConcurrency 4 · renderer.info 77 geometries / 88 textures / 89 programs · decoded texture estimate 405.9 MB RGBA (estimate, not GPU memory) |
| performance: Safari long tasks and the GPU timer are reported as measured or unavailable | PASS | longtask supported false · observed false · count not claimed · measureUserAgentSpecificMemory false · EXT_disjoint_timer_query_webgl2 false · samples 0 · GPU ms none claimed |

#### BLOCKED in this target

- Touch Events on macOS Safari: BLOCKED (no touchscreen; tested in the iOS Simulator Safari target)
- Physical iPhone Safari.app: BLOCKED — no physical iPhone is attached to this GitHub-hosted macOS runner; the only iPhone reachable to the agent is the FreeMilk in-app WKWebView, which is not Safari.app.

#### Limitations recorded by this target

- Safari WebGL has no standard GPU-memory counter: renderer.info gives counts, and decoded texture/geometry bytes are an estimate from dimensions, not a GPU memory measurement.
- The GPU timer is reported only when EXT_disjoint_timer_query_webgl2 exists and returned samples; otherwise no GPU millisecond is claimed.
- performance.memory, navigator.deviceMemory and PerformanceObserver longtask are reported exactly as Safari exposes them; an absent API leaves the value null instead of a number.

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

1. Push to `validation/safari-physical`. The arm64 workflow is `.github/workflows/room-aaa-safari.yml`; the available Intel fallback is `.github/workflows/room-aaa-safari-intel.yml`.
2. Each job runs `scripts/room-aaa-safari.mjs` in Safari.app via `safaridriver` against a fresh local factory server: macOS Safari.app and Safari.app in an iPhone Simulator. The physical iPhone is not attached to any hosted runner.
3. The report job copies the artifacts into `evidence/room-aaa/safari-physical/<target>/`, runs `node scripts/room-aaa-safari-report.mjs evidence/room-aaa/safari-physical`, and commits the evidence and this report.
4. Physical iPhone Safari.app still needs the phone unlocked, Safari Remote Automation enabled, and the phone attached to a Mac running `safaridriver` (or a Mac with the phone in Developer settings). No hosted runner can attach to it.

## Files

- `evidence/room-aaa/safari-physical/ios-simulator-intel-safari/results.json`
- `evidence/room-aaa/safari-physical/ios-simulator-intel-safari/run.log`
- `evidence/room-aaa/safari-physical/ios-simulator-safari/results.json`
- `evidence/room-aaa/safari-physical/ios-simulator-safari/run.log`
- `evidence/room-aaa/safari-physical/macos-intel-safari/results.json`
- `evidence/room-aaa/safari-physical/macos-intel-safari/run.log`
- `evidence/room-aaa/safari-physical/macos-safari/results.json`
- `evidence/room-aaa/safari-physical/macos-safari/run.log`
- `evidence/room-aaa/safari-physical/macos-safari/preview.png` (preview)
- `evidence/room-aaa/safari-physical/macos-safari/safari-checkout.png` (smoke)
- `evidence/room-aaa/safari-physical/macos-safari/safari-low.png` (low)
- `evidence/room-aaa/safari-physical/macos-safari/safari-medium.png` (medium)
- `evidence/room-aaa/safari-physical/macos-safari/safari-high.png` (high)
- `evidence/room-aaa/safari-physical/macos-safari/animation-a.png` (animationA)
- `evidence/room-aaa/safari-physical/macos-safari/animation-b.png` (animationB)
- `evidence/room-aaa/safari-physical/summary.json`
- `docs/character-art/aaa/SAFARI_PHYSICAL_VALIDATION.md`

