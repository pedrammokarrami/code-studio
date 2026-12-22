# ONE ROOM — Parallel Mission 04: Native Safari.app validation

- Status: **FAIL on primary ios-simulator-safari, ios-simulator-intel-safari, macos-safari; PASS on none; BLOCKED on physical iPhone Safari.app; secondary macOS Intel fallback FAIL (macos-intel-safari)**
- Branch: `validation/safari-physical`
- Baseline: `ce75990` (ONE ROOM Phase 3.1, the previous real-iPhone run was in the FreeMilk WKWebView, not Safari.app)
- Tested commit: `c555c8355d09cc219c11f04edb9a60df5dcd7946`
- No product file under `public/`, `server/` or `tests/` was changed: only the Safari validation scripts, workflow, evidence and this report are added.
- Actions: https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Avalidation%2Fsafari-physical
- Primary native Safari.app targets: 0 PASS / 3 FAIL / 0 BLOCKED of 3; secondary macOS Intel fallback: macos-intel-safari FAIL
- The **primary** targets are Safari.app in an iPhone Simulator and Safari.app on macOS arm64. The macOS Intel Safari.app is a secondary fallback diagnostic; a WebGL2 limitation on that runner is reported in its own row, not hidden.

## What is native Safari.app here, and what is not

- **macOS arm64 target (`macos-safari`):** real **Safari.app on macOS arm64**, driven by `/usr/bin/safaridriver`. It is not the FreeMilk WKWebView. It is not a physical iPhone.
- **macOS Intel fallback target (`macos-intel-safari`):** real **Safari.app on macOS Intel**, driven by `/usr/bin/safaridriver` on the available `macos-15-intel` runner. Its WebGL renderer is reported exactly as Safari gives it; it is never presented as an Apple GPU when the Intel host does not report one.
- **iOS target (`ios-simulator-safari` / `ios-simulator-intel-safari`):** real **Safari.app in an iPhone Simulator** (iOS Safari WebDriver, `platformName: ios`, `safari:useSimulator: true`), on arm64 or Intel respectively. It is not a physical iPhone and not the FreeMilk WKWebView.
- **Physical iPhone Safari.app:** **BLOCKED**. No physical iPhone is attached to the GitHub-hosted macOS runner. The only iPhone reachable to the agent is the one running FreeMilk; its in-app browser is WKWebView, which is not Safari.app. The iOS Simulator Safari.app run is reported separately and is not a physical iPhone.
- **WKWebView reference (not Safari.app):** the Phase 3.1 real-iPhone screenshots in `evidence/room-aaa/phase3-1/` are WKWebView (FreeMilk in-app browser). They are used only for the required screenshot comparison, never as a Safari.app measurement.

## Device and browser truth

| Target | Browser / classification | User agent | Viewport | Renderer | WebGL2 · software · GPU timer | Cores / deviceMemory |
| --- | --- | --- | --- | --- | --- | --- |
| ios-simulator-intel-safari | Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone) | Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1 | 980×1653 at DPR 3 | Apple GPU | true · software false · GPU timer false | 4 / not reported GB |
| ios-simulator-safari | Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone) | Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1 | 980×1756 at DPR 3 | Apple GPU | true · software false · GPU timer false | 4 / not reported GB |
| macos-intel-safari | Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone) | Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15 | 430×880 at DPR 1 | not reported | false · software false · GPU timer false | 4 / not reported GB |
| macos-safari | Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone) | Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15 | 430×880 at DPR 1 | Apple GPU | true · software false · GPU timer false | 4 / not reported GB |

## The 12 mission items, per target

| # | Mission item | ios-simulator-intel-safari Safari.app | ios-simulator-safari Safari.app | macos-intel-safari Safari.app | macos-safari Safari.app |
| --- | --- | --- | --- | --- | --- |
| 1 | Direct Preview in Safari.app | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) | FAIL (FAIL: preview: the Preview URL opened directly in Safari.app) |
| 2 | WebGL2 and Apple GPU | PASS (PASS: webgl2: the page draws in a real WebGL2 context; PASS: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) | PASS (PASS: webgl2: the page draws in a real WebGL2 context; PASS: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) | FAIL (FAIL: webgl2: the page draws in a real WebGL2 context; FAIL: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) | PASS (PASS: webgl2: the page draws in a real WebGL2 context; PASS: gpu: the WebGL renderer reports Apple GPU (not a software renderer)) |
| 3 | Shader and Texture | PASS (PASS: shader: a real WebGL2 vertex/fragment shader compiles and links in Safari; PASS: texture: the live room scene holds real textures and shader programs) | PASS (PASS: shader: a real WebGL2 vertex/fragment shader compiles and links in Safari; PASS: texture: the live room scene holds real textures and shader programs) | FAIL (FAIL: shader: a real WebGL2 vertex/fragment shader compiles and links in Safari; FAIL: texture: the live room scene holds real textures and shader programs) | PASS (PASS: shader: a real WebGL2 vertex/fragment shader compiles and links in Safari; PASS: texture: the live room scene holds real textures and shader programs) |
| 4 | Camera and Animation | FAIL (PASS: camera: Cinematic / Wide / Third-person modes change the real camera; FAIL: animation: the real room and characters animate between two Safari screenshots) | FAIL (PASS: camera: Cinematic / Wide / Third-person modes change the real camera; FAIL: animation: the real room and characters animate between two Safari screenshots) | FAIL (PASS: animation: the real room and characters animate while the mission is working; FAIL: camera: Cinematic / Wide / Third-person modes change the real camera) | PASS (PASS: animation: the real room and characters animate while the mission is working; PASS: camera: Cinematic / Wide / Third-person modes change the real camera) |
| 5 | HUD, Touch and Pointer Events | FAIL (PASS: hud: a real press on the Camera control reaches the HUD; PASS: hud: a real press on the Quality control reaches the HUD; PASS: hud: no overflow and the world fills the Safari viewport; PASS: hud: the HUD frames the world instead | FAIL (FAIL: hud: a real press on the Camera control reaches the HUD; FAIL: hud: a real press on the Quality control reaches the HUD; FAIL: hud: no overflow and the world fills the Safari viewport; FAIL: hud: a real press on a department in  | FAIL (FAIL: hud: a real press on the Camera control reaches the HUD; PASS: hud: a real press on the Quality control reaches the HUD; FAIL: hud: no overflow and the world fills the Safari viewport; PASS: hud: the HUD frames the world instead | BLOCKED (PASS: hud: a real press on the Camera control reaches the HUD; PASS: hud: a real press on the Quality control reaches the HUD; PASS: hud: no overflow and the world fills the Safari viewport; PASS: hud: the HUD frames the world inst |
| 6 | Mission Composer, Reps and Approval | FAIL (FAIL: composer: the founder typed the request in the room Composer in Safari; FAIL: composer: submitting the Composer created a real mission with that request; BLOCKED: approval: the Reps question was answered by a real press on the H | FAIL (FAIL: composer: the founder typed the request in the room Composer in Safari; FAIL: composer: submitting the Composer created a real mission with that request; BLOCKED: approval: the Reps question was answered by a real press on the H | FAIL (PASS: composer: the founder typed the request in the room Composer in Safari; PASS: composer: submitting the Composer created a real mission with that request; PASS: approval: the Reps question was answered by a real press on the HUD  | PASS (PASS: composer: the founder typed the request in the room Composer in Safari; PASS: composer: submitting the Composer created a real mission with that request; PASS: approval: the Reps question was answered by a real press on the HUD  |
| 7 | Low, Medium and High | FAIL (FAIL: tier low: the low tier is measured in a fixed window at the completed state; PASS: tier low: the overdraw probe measures the fixed low view; FAIL: tier medium: the medium tier is measured in a fixed window at the completed state | FAIL (FAIL: tier low: the low tier is measured in a fixed window at the completed state; PASS: tier low: the overdraw probe measures the fixed low view; FAIL: tier medium: the medium tier is measured in a fixed window at the completed state | FAIL (FAIL: tier low: the low tier is measured in a fixed window at the completed state; FAIL: tier low: the overdraw probe measures the fixed low view; FAIL: tier medium: the medium tier is measured in a fixed window at the completed state | PASS (PASS: tier low: the low tier is measured in a fixed window at the completed state; PASS: tier low: the overdraw probe measures the fixed low view; PASS: tier medium: the medium tier is measured in a fixed window at the completed state |
| 8 | Benchmark with defined measurement windows | PASS (PASS: benchmark: every frame number came from the page in a declared measurement window) | PASS (PASS: benchmark: every frame number came from the page in a declared measurement window) | PASS (PASS: benchmark: every frame number came from the page in a declared measurement window) | PASS (PASS: benchmark: every frame number came from the page in a declared measurement window) |
| 9 | 10-minute Low tier run | FAIL (FAIL: sustained: the low tier ran for 10 minutes in fixed windows without a crash or a growing scene) | FAIL (FAIL: sustained: the low tier ran for 10 minutes in fixed windows without a crash or a growing scene) | FAIL (FAIL: sustained: the low tier ran for 10 minutes in fixed 30 s windows without a crash or a growing scene) | PASS (PASS: sustained: the low tier ran for 10 minutes in fixed 30 s windows without a crash or a growing scene) |
| 10 | Background/Foreground and Context Recovery | FAIL (FAIL: context: a forced WebGL context loss is restored and the room draws again; FAIL: context: a forced WebGL context loss is restored and the room draws again; FAIL: background: a real Background/Foreground transition fires visibili | FAIL (FAIL: context: a forced WebGL context loss is restored and the room draws again; FAIL: context: a forced WebGL context loss is restored and the room draws again; FAIL: background: a real Background/Foreground transition fires visibili | FAIL (BLOCKED: context: a forced WebGL context loss is restored and the room draws again; FAIL: background: a real Background/Foreground transition fires visibilitychange and the room recovers) | FAIL (PASS: context: a forced WebGL context loss is restored and the room draws again; FAIL: background: a real Background/Foreground transition fires visibilitychange and the room recovers) |
| 11 | Screenshot comparison with WKWebView | FAIL (FAIL: screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot) | PASS (PASS: screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot) | PASS (PASS: screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot) | PASS (PASS: screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot) |
| 12 | Safari Memory and Performance API limits | BLOCKED | BLOCKED | PASS (PASS: memory: Safari APIs are reported as measured or absent, never invented; PASS: performance: Safari long tasks and the GPU timer are reported as measured or unavailable) | PASS (PASS: memory: Safari APIs are reported as measured or absent, never invented; PASS: performance: Safari long tasks and the GPU timer are reported as measured or unavailable) |

## Measured values (only real API outputs)

### ios-simulator-intel-safari

- Classification: Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone)
- Checks: **17 PASS / 15 FAIL / 3 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: true; renderer `Apple GPU`; vendor `Apple Inc.`; WebGL version `WebGL 2.0`; software false
- Shader compile/link: true / true / true; texture readback: true; glError 0
- Mission: `undefined` · undefined · title “not reported” · composer undefined · HUD approval undefined · server answers undefined · actors undefined · rooms undefined
- Camera: wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945]
- Animation: not reported
- Pointer Events: pointerdown 3 / pointerup 2 / pointermove 0 / mousedown 0 / click 3 / last click (null)
- Touch Events: touchstart 3 / touchend 2 / touchcancel 0
- HUD layout: viewport 402×678, scroll 402×678, bar 68, rail 12, composer 44, approvals 0

| Tier | Frames / window | Median / P95 / P99 ms | FPS median / low | Inside target | Work median / P95 (JS + draw) | Calls / triangles | Programs / geometries / textures | Shadow map / casters / lights | Render scale · ratio · buffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 30 fps) | not reported / not reported ms (not reported + not reported) | 111 / 154508 | 84 / 60 / 38 | false / 0 / 4 | 1 · 1 · 402×678 |
| medium | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 45 fps) | not reported / not reported ms (not reported + not reported) | 129 / 214696 | 87 / 60 / 41 | true / 18 / 9 | 1 · 1.5 · 603×1017 |
| high | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 55 fps) | not reported / not reported ms (not reported + not reported) | 129 / 214696 | 90 / 60 / 41 | true / 18 / 9 | 1 · 2 · 804×1356 |

| Tier | Overdraw covered | Layers/screen · average · max | ≥2 / ≥3 / ≥5 layers | Probe time |
| --- | --- | --- | --- | --- |
| low | 100% | 4.2 · 4.2 · 20 | 77% / 58% / 38% | 4350 ms |
| medium | 100% | 4.2 · 4.2 · 20 | 77% / 58% / 38% | 3705 ms |
| high | 100% | 4.2 · 4.2 · 20 | 77% / 58% / 38% | 190 ms |

- Forced context loss/restore: FAIL — contextLost 1, contextRestored 1, drawCalls 0, frames 0
- Background/Foreground: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| safari: the session is native Safari.app driven by safaridriver, not WKWebView | PASS | capabilities {"safari:deviceName":"iPhone 16 Pro","safari:platformVersion":"18.6","safari:automaticInspection":false,"webkit:WebRTC":{"DisableICECandidateFiltering":false,"DisableInsecureMediaCapture":false},"webkit:alwaysAllowAutoplay":fal |
| preview: the Preview URL opened directly in Safari.app | FAIL | https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version |
| checkout: the ONE ROOM page loaded in Safari.app on the mission baseline | PASS | ONE ROOM · http://127.0.0.1:8099/ |
| webgl2: the page draws in a real WebGL2 context | PASS | WebGL2 true · WebGL 2.0 · GLSL WebGL GLSL ES 3.00 |
| gpu: the WebGL renderer reports Apple GPU (not a software renderer) | PASS | Apple GPU · vendor Apple Inc. · software false · touch true · cores 4 · deviceMemory not reported |
| shader: a real WebGL2 vertex/fragment shader compiles and links in Safari | PASS | vertex true · fragment true · link true · readback true · glError 0 |
| texture: the live room scene holds real textures and shader programs | PASS | textures 27 · programs 29 · geometries 52 · decoded estimate 105.9 MB RGBA |
| hud: a real press on the Camera control reaches the HUD | PASS | pointer+js · button#camera-toggle at [345,40,43,27] · camera cinematic → wide · title نمای کامل |
| hud: a real press on the Quality control reaches the HUD | PASS | pointer+js · button#quality at [220,40,43,27] · quality low → high |
| composer: the founder typed the request in the room Composer in Safari | FAIL | typed 0 characters with real WebDriver keys · send pointer (path) at [19,632,32,32] · composer [8,626,386,44] |
| composer: submitting the Composer created a real mission with that request | FAIL | no mission was created through the Composer (send pointer, Enter also sent) |
| approval: the Reps question was answered by a real press on the HUD approval card | BLOCKED | no mission was created by the Composer |
| mission: the Reps mission reached COMPLETED with its real actors and rooms | BLOCKED | no mission was created by the Composer |
| mission: the live room followed the mission to COMPLETED with the world built | BLOCKED | no mission was created by the Composer |
| camera: Cinematic / Wide / Third-person modes change the real camera | PASS | wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945] |
| animation: the real room and characters animate between two Safari screenshots | FAIL | spawnSync python3 ETIMEDOUT |
| hud: no overflow and the world fills the Safari viewport | PASS | scroll 402×678 · viewport 402×678 · stage 402×678 |
| hud: the HUD frames the world instead of covering it | PASS | 16% of the screen (bar 68, rail 12, composer 44, approvals 0) |
| hud: every HUD control stays inside the Safari viewport | FAIL | bar {"left":6,"top":6,"width":390,"height":68,"hidden":false} · rail {"left":195,"top":604,"width":12,"height":12,"hidden":false} · composer {"left":8,"top":626,"width":386,"height":44,"hidden":false} · approvals {"left":8,"top":577,"width" |
| hud: a real press on a department in the rail selects that department | FAIL | pointer · hit no element · selected null |
| pointer: Safari delivered real Pointer Events to the page | PASS | pointerdown 3 · pointerup 2 · pointermove 0 · mousedown 0 · click 3 · last click (no pointerType) |
| touch: Safari on iOS delivered real Touch Events | PASS | touchstart 3 · touchend 2 · touchcancel 0 · last click |
| tier low: the low tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · 111 calls / 154508 tris / 84 programs · shadowMap false · shadowCasters 0 · scale 1 · ratio 1 · buff |
| tier low: the overdraw probe measures the fixed low view | PASS | 100% covered · 4.2 layers/screen · average 4.2 · max 20 · ≥2 77% · ≥3 58% · ≥5 38% · probe 4350 ms (all rasterised layers, additive 160×90 probe) |
| tier medium: the medium tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · 129 calls / 214696 tris / 87 programs · shadowMap true · shadowCasters 18 · scale 1 · ratio 1.5 · bu |
| tier medium: the overdraw probe measures the fixed medium view | PASS | 100% covered · 4.2 layers/screen · average 4.2 · max 20 · ≥2 77% · ≥3 58% · ≥5 38% · probe 3705 ms (all rasterised layers, additive 160×90 probe) |
| tier high: the high tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · 129 calls / 214696 tris / 90 programs · shadowMap true · shadowCasters 18 · scale 1 · ratio 2 · buff |
| tier high: the overdraw probe measures the fixed high view | PASS | 100% covered · 4.2 layers/screen · average 4.2 · max 20 · ≥2 77% · ≥3 58% · ≥5 38% · probe 190 ms (all rasterised layers, additive 160×90 probe) |
| benchmark: every frame number came from the page in a declared measurement window | PASS | tier window: reset, at least 2 s, at least 30 frames, at most 15 s; actual windows low:0f/15461ms medium:0f/15213ms high:0f/15221ms |
| screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot | FAIL | spawnSync python3 ETIMEDOUT |
| sustained: the low tier ran for 10 minutes in fixed windows without a crash or a growing scene | FAIL | fetch failed |
| context: a forced WebGL context loss is restored and the room draws again | FAIL | contextLost 1 · contextRestored 1 · drawCalls 0 · frames 0 |
| context: a forced WebGL context loss is restored and the room draws again | FAIL | POST /session/966C1EB1-8517-4942-A5DC-8CC1D133231F/execute/sync → HTTP 404 invalid session id {"value":{"error":"invalid session id","message":"","stacktrace":""}} |
| background: a real Background/Foreground transition fires visibilitychange and the room recovers | FAIL | POST /session/966C1EB1-8517-4942-A5DC-8CC1D133231F/execute/sync → HTTP 404 invalid session id {"value":{"error":"invalid session id","message":"","stacktrace":""}} |
| run: the Safari.app validation reached its end | FAIL | Error: POST /session/966C1EB1-8517-4942-A5DC-8CC1D133231F/execute/sync → HTTP 404 invalid session id {"value":{"error":"invalid session id","message":"","stacktrace":""}}     at wd (file:///Users/runner/work/code-studio/code-studio/scripts/ |

### ios-simulator-safari

- Classification: Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone)
- Checks: **14 PASS / 16 FAIL / 3 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: true; renderer `Apple GPU`; vendor `Apple Inc.`; WebGL version `WebGL 2.0`; software false
- Shader compile/link: true / true / true; texture readback: true; glError 0
- Mission: `undefined` · undefined · title “not reported” · composer undefined · HUD approval undefined · server answers undefined · actors undefined · rooms undefined
- Camera: wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945]
- Animation: two real screenshots 900 ms apart differ in 0 pixels (unchanged 100%, tolerance 8); screen paints 1 → 1
- Pointer Events: pointerdown 2 / pointerup 1 / pointermove 0 / mousedown 0 / click 0 / last touchstart (null)
- Touch Events: touchstart 2 / touchend 1 / touchcancel 0
- HUD layout: not reported

| Tier | Frames / window | Median / P95 / P99 ms | FPS median / low | Inside target | Work median / P95 (JS + draw) | Calls / triangles | Programs / geometries / textures | Shadow map / casters / lights | Render scale · ratio · buffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 30 fps) | not reported / not reported ms (not reported + not reported) | 111 / 154508 | 62 / 60 / 38 | false / 0 / 4 | 1 · 1 · 390×699 |
| medium | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 45 fps) | not reported / not reported ms (not reported + not reported) | 129 / 214696 | 93 / 60 / 41 | true / 18 / 9 | 1 · 1.5 · 585×1048 |
| high | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 55 fps) | not reported / not reported ms (not reported + not reported) | 129 / 214696 | 96 / 60 / 41 | true / 18 / 9 | 1 · 2 · 780×1398 |

| Tier | Overdraw covered | Layers/screen · average · max | ≥2 / ≥3 / ≥5 layers | Probe time |
| --- | --- | --- | --- | --- |
| low | 100% | 4.12 · 4.12 · 20 | 77% / 57% / 37% | 5336 ms |
| medium | 100% | 4.12 · 4.12 · 20 | 77% / 57% / 37% | 2178 ms |
| high | 100% | 4.12 · 4.12 · 20 | 77% / 57% / 37% | 4566 ms |

- Screenshot comparison (low): layout **26.7%** (different); Safari 1170×2532 vs WKWebView 786×1704; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) 0.2%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low.jpg`
- Screenshot comparison (lowSettled): layout **28.2%** (different); Safari 1170×2532 vs WKWebView 786×1704; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) 0.2%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low-settled.jpg`

- Forced context loss/restore: FAIL — contextLost 1, contextRestored 1, drawCalls 0, frames 0
- Background/Foreground: not reported

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| safari: the session is native Safari.app driven by safaridriver, not WKWebView | PASS | capabilities {"safari:deviceName":"iPhone 16e","safari:platformVersion":"26.2","safari:automaticInspection":false,"webkit:WebRTC":{"DisableICECandidateFiltering":false,"DisableInsecureMediaCapture":false},"webkit:alwaysAllowAutoplay":false, |
| preview: the Preview URL opened directly in Safari.app | FAIL | https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version |
| checkout: the ONE ROOM page loaded in Safari.app on the mission baseline | PASS | ONE ROOM · http://127.0.0.1:8099/ |
| webgl2: the page draws in a real WebGL2 context | PASS | WebGL2 true · WebGL 2.0 · GLSL WebGL GLSL ES 3.00 |
| gpu: the WebGL renderer reports Apple GPU (not a software renderer) | PASS | Apple GPU · vendor Apple Inc. · software false · touch true · cores 4 · deviceMemory not reported |
| shader: a real WebGL2 vertex/fragment shader compiles and links in Safari | PASS | vertex true · fragment true · link true · readback true · glError 0 |
| texture: the live room scene holds real textures and shader programs | PASS | textures 27 · programs 29 · geometries 52 · decoded estimate 105.9 MB RGBA |
| hud: a real press on the Camera control reaches the HUD | FAIL | element · button#camera-toggle at [333,40,43,27] · camera cinematic → cinematic · title نمای سینمایی |
| hud: a real press on the Quality control reaches the HUD | FAIL | element · button#quality at [208,40,43,27] · quality low → low |
| composer: the founder typed the request in the room Composer in Safari | FAIL | typed 0 characters with real WebDriver keys · send element (path) at [19,653,32,32] · composer [8,647,374,44] |
| composer: submitting the Composer created a real mission with that request | FAIL | no mission was created through the Composer (send element, Enter also sent) |
| approval: the Reps question was answered by a real press on the HUD approval card | BLOCKED | no mission was created by the Composer |
| mission: the Reps mission reached COMPLETED with its real actors and rooms | BLOCKED | no mission was created by the Composer |
| mission: the live room followed the mission to COMPLETED with the world built | BLOCKED | no mission was created by the Composer |
| camera: Cinematic / Wide / Third-person modes change the real camera | PASS | wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945] |
| animation: the real room and characters animate between two Safari screenshots | FAIL | two screenshots 900 ms apart differ in 0 pixels (pixel mode tolerance 8, unchanged 100%) · screen paints 1 → 1 · screenAnimating false |
| hud: no overflow and the world fills the Safari viewport | FAIL | fetch failed |
| hud: a real press on a department in the rail selects that department | FAIL | no method · hit no element · selected null |
| pointer: Safari delivered real Pointer Events to the page | PASS | pointerdown 2 · pointerup 1 · pointermove 0 · mousedown 0 · click 0 · last touchstart (no pointerType) |
| touch: Safari on iOS delivered real Touch Events | PASS | touchstart 2 · touchend 1 · touchcancel 0 · last touchstart |
| tier low: the low tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · 111 calls / 154508 tris / 62 programs · shadowMap false · shadowCasters 0 · scale 1 · ratio 1 · buff |
| tier low: the overdraw probe measures the fixed low view | PASS | 100% covered · 4.12 layers/screen · average 4.12 · max 20 · ≥2 77% · ≥3 57% · ≥5 37% · probe 5336 ms (all rasterised layers, additive 160×90 probe) |
| tier medium: the medium tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · 129 calls / 214696 tris / 93 programs · shadowMap true · shadowCasters 18 · scale 1 · ratio 1.5 · bu |
| tier medium: the overdraw probe measures the fixed medium view | PASS | 100% covered · 4.12 layers/screen · average 4.12 · max 20 · ≥2 77% · ≥3 57% · ≥5 37% · probe 2178 ms (all rasterised layers, additive 160×90 probe) |
| tier high: the high tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · 129 calls / 214696 tris / 96 programs · shadowMap true · shadowCasters 18 · scale 1 · ratio 2 · buff |
| tier high: the overdraw probe measures the fixed high view | PASS | 100% covered · 4.12 layers/screen · average 4.12 · max 20 · ≥2 77% · ≥3 57% · ≥5 37% · probe 4566 ms (all rasterised layers, additive 160×90 probe) |
| benchmark: every frame number came from the page in a declared measurement window | PASS | tier window: reset, at least 2 s, at least 30 frames, at most 15 s; actual windows low:0f/15191ms medium:0f/15067ms high:0f/15259ms |
| screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot | PASS | vs WKWebView low: layout 26.7% (different) · height delta 0.2% · WKWebView 480×1038 vs Safari 480×1040 · vs settled: 28.2% (different) |
| sustained: the low tier ran for 10 minutes in fixed windows without a crash or a growing scene | FAIL | fetch failed |
| context: a forced WebGL context loss is restored and the room draws again | FAIL | contextLost 1 · contextRestored 1 · drawCalls 0 · frames 0 |
| context: a forced WebGL context loss is restored and the room draws again | FAIL | POST /session/7CD368B3-ECE3-4832-BDAA-7AA321010FA2/execute/sync → HTTP 404 no such window {"value":{"error":"no such window","message":"","stacktrace":""}} |
| background: a real Background/Foreground transition fires visibilitychange and the room recovers | FAIL | POST /session/7CD368B3-ECE3-4832-BDAA-7AA321010FA2/execute/sync → HTTP 404 no such window {"value":{"error":"no such window","message":"","stacktrace":""}} |
| run: the Safari.app validation reached its end | FAIL | Error: POST /session/7CD368B3-ECE3-4832-BDAA-7AA321010FA2/execute/sync → HTTP 404 invalid session id {"value":{"error":"invalid session id","message":"","stacktrace":""}}     at wd (file:///Users/runner/work/code-studio/code-studio/scripts/ |

### macos-intel-safari

- Classification: Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone)
- Checks: **16 PASS / 17 FAIL / 2 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: false; renderer `not reported`; vendor `not reported`; WebGL version `not reported`; software false
- Shader compile/link: null / null / null; texture readback: false; glError 37442
- Mission: `msn_2ff620de21b5` · COMPLETED · title “Reps — Build a workout app with a training plan, progress charts and monthly…” · composer true · HUD approval true · server answers 0 · actors 11 · rooms 13
- HUD approval detail: What should the app be called? → Reps · options Reps / Workout / Workouts / I don’t know — suggest one · pointer click on button · pointerdown 3 → 4 · touchstart 0 → 0 · mission moved on true
- Camera: wide→cinematic@null · follow→cinematic@null · cinematic→cinematic@null
- Animation: two real screenshots 900 ms apart differ in 30546 pixels (unchanged 85.4%, tolerance 8); screen paints 0 → 0
- Pointer Events: pointerdown 2 / pointerup 2 / pointermove 2 / mousedown 2 / click 2 / last click (mouse)
- Touch Events: touchstart 0 / touchend 0 / touchcancel 0
- HUD layout: viewport 430×880, scroll 430×880, bar 68, rail 41, composer 44, approvals 70

| Tier | Frames / window | Median / P95 / P99 ms | FPS median / low | Inside target | Work median / P95 (JS + draw) | Calls / triangles | Programs / geometries / textures | Shadow map / casters / lights | Render scale · ratio · buffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 30 fps) | not reported / not reported ms (not reported + not reported) | not reported / not reported | not reported / not reported / not reported | false / 0 / 0 | 1 · not reported · not reported |
| medium | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 45 fps) | not reported / not reported ms (not reported + not reported) | not reported / not reported | not reported / not reported / not reported | false / 0 / 0 | 1 · not reported · not reported |
| high | 0 / 0 ms | not reported / not reported / not reported | not reported / not reported | not reported% (target 55 fps) | not reported / not reported ms (not reported + not reported) | not reported / not reported | not reported / not reported / not reported | false / 0 / 0 | 1 · not reported · not reported |

| Tier | Overdraw covered | Layers/screen · average · max | ≥2 / ≥3 / ≥5 layers | Probe time |
| --- | --- | --- | --- | --- |
| low | not reported% | not reported · not reported · not reported | not reported% / not reported% / not reported% | not reported ms |
| medium | not reported% | not reported · not reported · not reported | not reported% / not reported% / not reported% | not reported ms |
| high | not reported% | not reported · not reported · not reported | not reported% / not reported% / not reported% | not reported ms |

- Sustained low run: 654.3 s of 600 s in 20 windows of 30 s; first {"programs":null,"textures":null,"geometries":null,"heapMB":null} → last {"programs":null,"textures":null,"geometries":null,"heapMB":null}; stable false; context lost 0 / restored 0
- JS heap during sustained: not exposed by Safari (no heap MB claimed)
- Sustained window policy: {"windowSeconds":30,"windows":20,"totalSeconds":600}

- Screenshot comparison (low): layout **19.4%** (different); Safari 430×880 vs WKWebView 786×1704; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) 5.8%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low.jpg`
- Screenshot comparison (lowSettled): layout **19.4%** (different); Safari 430×880 vs WKWebView 786×1704; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) 5.8%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low-settled.jpg`

- Forced context loss/restore: not reported
- Background/Foreground: method Safari window/new tab then back; visibility events []; context lost +0 / restored +0

- Safari Memory API: performance.memory absent (no heap number claimed); navigator.deviceMemory not reported; hardwareConcurrency 4; renderer.info not reported geometries / not reported textures / not reported programs
- Decoded texture/geometry estimate: 0 textures / 0.0 MB RGBA, 0 geometries / 0.00 MB attribute buffers (estimate from dimensions, not GPU memory)
- Safari Performance API: longtask supported false; observed false; count not claimed; measureUserAgentSpecificMemory false; EXT_disjoint_timer_query_webgl2 false; samples 0; GPU ms none claimed

#### Checks

| Check | Result | Real output |
| --- | --- | --- |
| safari: the session is native Safari.app driven by safaridriver, not WKWebView | PASS | capabilities {"safari:platformVersion":"15.8.3","safari:automaticInspection":false,"webkit:WebRTC":{"DisableICECandidateFiltering":false,"DisableInsecureMediaCapture":false},"webkit:alwaysAllowAutoplay":false,"browserVersion":"27.2","strict |
| preview: the Preview URL opened directly in Safari.app | FAIL | https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version |
| checkout: the ONE ROOM page loaded in Safari.app on the mission baseline | PASS | ONE ROOM · http://127.0.0.1:8099/ |
| webgl2: the page draws in a real WebGL2 context | FAIL | WebGL2 false · no version · GLSL not reported |
| gpu: the WebGL renderer reports Apple GPU (not a software renderer) | FAIL | no renderer · vendor no vendor · software false · touch false · cores 4 · deviceMemory not reported |
| shader: a real WebGL2 vertex/fragment shader compiles and links in Safari | FAIL | vertex null · fragment null · link null · readback false · glError 37442 |
| texture: the live room scene holds real textures and shader programs | FAIL | textures not reported · programs not reported · geometries not reported · decoded estimate not reported |
| hud: a real press on the Camera control reaches the HUD | FAIL | pointer+js · button#camera-toggle at [373,40,43,27] · camera cinematic → cinematic · title نمای سینمایی |
| hud: a real press on the Quality control reaches the HUD | PASS | pointer · button#quality at [248,40,43,27] · quality high → medium |
| composer: the founder typed the request in the room Composer in Safari | PASS | typed 126 characters with real WebDriver keys · send pointer (path) at [19,834,32,32] · composer [8,789,414,83] |
| composer: submitting the Composer created a real mission with that request | PASS | msn_2ff620de21b5 · Build a workout app with a training plan, progress charts and monthly  · via the send button · user messages 1 · first “Build a workout app with a training plan, progress charts and monthly membership payments. Make it wo |
| animation: the real room and characters animate while the mission is working | PASS | two screenshots 900 ms apart differ in 30546 pixels (pixel mode tolerance 8, unchanged 85.4%) · screen paints 0 → 0 · screenAnimating false · actors 0 |
| approval: the Reps question was answered by a real press on the HUD approval card | PASS | What should the app be called? → Reps · options Reps / Workout / Workouts / I don’t know — suggest one · pointer click on button · pointerdown 3 → 4 · touchstart 0 → 0 · mission moved on true |
| mission: the Reps mission reached COMPLETED with its real actors and rooms | PASS | status COMPLETED · actors 11 · rooms 13 · tasks 5 · server answers 0 |
| mission: the live room followed the mission to COMPLETED with the world built | FAIL | founder completed · actors 0 · rooms 13 · camera cinematic · world built undefined · mission COMPLETED · stream followed false (reloaded once) |
| camera: Cinematic / Wide / Third-person modes change the real camera | FAIL | wide→cinematic@null · follow→cinematic@null · cinematic→cinematic@null |
| hud: no overflow and the world fills the Safari viewport | FAIL | scroll 430×880 · viewport 430×880 · stage 0×0 |
| hud: the HUD frames the world instead of covering it | PASS | 24% of the screen (bar 68, rail 41, composer 44, approvals 70) |
| hud: every HUD control stays inside the Safari viewport | PASS | bar {"left":6,"top":6,"width":418,"height":68,"hidden":false} · rail {"left":8,"top":777,"width":414,"height":41,"hidden":false} · composer {"left":8,"top":828,"width":414,"height":44,"hidden":false} · approvals {"left":8,"top":709,"width": |
| hud: a real press on a department in the rail selects that department | PASS | pointer · hit svg · selected {"kind":"room","id":"strategy"} |
| pointer: Safari delivered real Pointer Events to the page | PASS | pointerdown 2 · pointerup 2 · pointermove 2 · mousedown 2 · click 2 · last click (mouse) |
| touch: Safari on iOS delivered real Touch Events | BLOCKED | macOS Safari in this run has no touchscreen; its real pointer events were tested, and the touch test is reported for the iOS Simulator target |
| tier low: the low tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · null calls / null tris / null programs · shadowMap false · shadowCasters 0 · scale 1 · ratio null ·  |
| tier low: the overdraw probe measures the fixed low view | FAIL | undefined% covered · undefined layers/screen · average undefined · max undefined · ≥2 undefined% · ≥3 undefined% · ≥5 undefined% · probe undefined ms (all rasterised layers, additive 160×90 probe) |
| tier medium: the medium tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · null calls / null tris / null programs · shadowMap false · shadowCasters 0 · scale 1 · ratio null ·  |
| tier medium: the overdraw probe measures the fixed medium view | FAIL | undefined% covered · undefined layers/screen · average undefined · max undefined · ≥2 undefined% · ≥3 undefined% · ≥5 undefined% · probe undefined ms (all rasterised layers, additive 160×90 probe) |
| tier high: the high tier is measured in a fixed window at the completed state | FAIL | 0 frames / 0 ms · median null ms (null fps) · P95 null ms · P99 null ms · inside target null% · work median null ms (JS null + draw null) · null calls / null tris / null programs · shadowMap false · shadowCasters 0 · scale 1 · ratio null ·  |
| tier high: the overdraw probe measures the fixed high view | FAIL | undefined% covered · undefined layers/screen · average undefined · max undefined · ≥2 undefined% · ≥3 undefined% · ≥5 undefined% · probe undefined ms (all rasterised layers, additive 160×90 probe) |
| benchmark: every frame number came from the page in a declared measurement window | PASS | tier window: reset, at least 2 s, at least 30 frames, at most 15 s; actual windows low:0f/15176ms medium:0f/15370ms high:0f/15207ms |
| screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot | PASS | vs WKWebView low: layout 19.4% (different) · height delta 5.8% · WKWebView 320×655 vs Safari 320×693 · vs settled: 19.4% (different) |
| sustained: the low tier ran for 10 minutes in fixed 30 s windows without a crash or a growing scene | FAIL | 654.3 s · 20 windows · first {"programs":null,"textures":null,"geometries":null,"heapMB":null} → last {"programs":null,"textures":null,"geometries":null,"heapMB":null} · context lost 0 / restored 0 · JS heap not exposed (no heap number clai |
| context: a forced WebGL context loss is restored and the room draws again | BLOCKED | WEBGL_lose_context is not offered by this Safari WebGL context |
| background: a real Background/Foreground transition fires visibilitychange and the room recovers | FAIL | method Safari window/new tab then back · events [] · context lost +0 / restored +0 · drawCalls after not reported |
| memory: Safari APIs are reported as measured or absent, never invented | PASS | performance.memory absent (no heap MB claimed) · navigator.deviceMemory absent · hardwareConcurrency 4 · renderer.info — geometries / — textures / — programs · decoded texture estimate not reported (estimate, not GPU memory) |
| performance: Safari long tasks and the GPU timer are reported as measured or unavailable | PASS | longtask supported false · observed false · count not claimed · measureUserAgentSpecificMemory false · EXT_disjoint_timer_query_webgl2 false · samples 0 · GPU ms none claimed |

#### BLOCKED in this target

- Touch Events on macOS Safari: BLOCKED (no touchscreen; tested in the iOS Simulator Safari target)
- Forced context loss: BLOCKED (WEBGL_lose_context was not offered by this Safari context)
- Physical iPhone Safari.app: BLOCKED — no physical iPhone is attached to this GitHub-hosted macOS runner; the only iPhone reachable to the agent is the FreeMilk in-app WKWebView, which is not Safari.app.

#### Limitations recorded by this target

- Safari WebGL has no standard GPU-memory counter: renderer.info gives counts, and decoded texture/geometry bytes are an estimate from dimensions, not a GPU memory measurement.
- The GPU timer is reported only when EXT_disjoint_timer_query_webgl2 exists and returned samples; otherwise no GPU millisecond is claimed.
- performance.memory, navigator.deviceMemory and PerformanceObserver longtask are reported exactly as Safari exposes them; an absent API leaves the value null instead of a number.

### macos-safari

- Classification: Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone)
- Checks: **32 PASS / 2 FAIL / 1 BLOCKED**
- Preview direct open: FAIL — https://code-studio-p3-84oq--preview.freemilk.app/ · no renderer · no GL version
- WebGL2: true; renderer `Apple GPU`; vendor `Apple Inc.`; WebGL version `WebGL 2.0`; software false
- Shader compile/link: true / true / true; texture readback: true; glError 0
- Mission: `msn_72f1627e9dc8` · COMPLETED · title “Reps — Build a workout app with a training plan, progress charts and monthly…” · composer true · HUD approval true · server answers 0 · actors 11 · rooms 13
- HUD approval detail: What should the app be called? → Reps · options Reps / Workout / Workouts / I don’t know — suggest one · element click on button · pointerdown 3 → 4 · touchstart 0 → 0 · mission moved on true
- Camera: wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945]
- Animation: two real screenshots 900 ms apart differ in 0 pixels (unchanged 100%, tolerance 8); screen paints 6 → 9
- Pointer Events: pointerdown 2 / pointerup 2 / pointermove 2 / mousedown 2 / click 2 / last click (mouse)
- Touch Events: touchstart 0 / touchend 0 / touchcancel 0
- HUD layout: viewport 430×880, scroll 430×880, bar 68, rail 41, composer 44, approvals 70

| Tier | Frames / window | Median / P95 / P99 ms | FPS median / low | Inside target | Work median / P95 (JS + draw) | Calls / triangles | Programs / geometries / textures | Shadow map / casters / lights | Render scale · ratio · buffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | 124 / 2051 ms | 17 / 20 / 21 | 58.8 / 47.6 | 100% (target 30 fps) | 3 / 7 ms (1 + 2) | 119 / 313412 | 80 / 77 / 85 | false / 36 / 4 | 1 · 1 · 430×880 |
| medium | 123 / 2034 ms | 17 / 18 / 20 | 58.8 / 50 | 100% (target 45 fps) | 3 / 6 ms (1 + 2) | 119 / 313412 | 86 / 77 / 88 | true / 54 / 15 | 1 · 1 · 430×880 |
| high | 122 / 2021 ms | 17 / 18 / 19 | 58.8 / 52.6 | 97% (target 55 fps) | 3 / 7 ms (1 + 2) | 173 / 533443 | 89 / 77 / 88 | true / 54 / 15 | 1 · 1 · 430×880 |

| Tier | Overdraw covered | Layers/screen · average · max | ≥2 / ≥3 / ≥5 layers | Probe time |
| --- | --- | --- | --- | --- |
| low | 100% | 3.99 · 3.99 · 20 | 77% / 56% / 35% | 729 ms |
| medium | 100% | 3.99 · 3.99 · 20 | 77% / 56% / 35% | 601 ms |
| high | 100% | 3.99 · 3.99 · 20 | 77% / 56% / 35% | 7 ms |

- Sustained low run: 597 s of 600 s in 20 windows of 30 s; first {"programs":89,"textures":88,"geometries":77,"heapMB":null} → last {"programs":89,"textures":86,"geometries":77,"heapMB":null}; stable true; context lost 0 / restored 0
- JS heap during sustained: not exposed by Safari (no heap MB claimed)
- Sustained window policy: {"windowSeconds":30,"windows":20,"totalSeconds":600}

- Screenshot comparison (low): layout **0.1%** (different); Safari 430×880 vs WKWebView 786×1704; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) 5.9%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low.jpg`
- Screenshot comparison (lowSettled): layout **0.1%** (different); Safari 430×880 vs WKWebView 786×1704; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) 5.9%; reference `evidence/room-aaa/phase3-1/iphone-wkwebview-low-settled.jpg`

- Forced context loss/restore: PASS — contextLost 1, contextRestored 1, drawCalls 119, frames 240
- Background/Foreground: method Safari window/new tab then back; visibility events []; context lost +0 / restored +0

- Safari Memory API: performance.memory absent (no heap number claimed); navigator.deviceMemory not reported; hardwareConcurrency 4; renderer.info 62 geometries / 82 textures / 69 programs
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
| hud: a real press on the Camera control reaches the HUD | PASS | element · button#camera-toggle at [373,40,43,27] · camera cinematic → wide · title نمای کامل |
| hud: a real press on the Quality control reaches the HUD | PASS | element · button#quality at [248,40,43,27] · quality high → medium |
| composer: the founder typed the request in the room Composer in Safari | PASS | typed 126 characters with real WebDriver keys · send element (path) at [19,834,32,32] · composer [8,789,414,83] |
| composer: submitting the Composer created a real mission with that request | PASS | msn_72f1627e9dc8 · Build a workout app with a training plan, progress charts and monthly  · via the send button · user messages 1 · first “Build a workout app with a training plan, progress charts and monthly membership payments. Make it wo |
| animation: the real room and characters animate while the mission is working | PASS | two screenshots 900 ms apart differ in 0 pixels (pixel mode tolerance 8, unchanged 100%) · screen paints 6 → 9 · screenAnimating true · actors 1 |
| approval: the Reps question was answered by a real press on the HUD approval card | PASS | What should the app be called? → Reps · options Reps / Workout / Workouts / I don’t know — suggest one · element click on button · pointerdown 3 → 4 · touchstart 0 → 0 · mission moved on true |
| mission: the Reps mission reached COMPLETED with its real actors and rooms | PASS | status COMPLETED · actors 11 · rooms 13 · tasks 5 · server answers 0 |
| mission: the live room followed the mission to COMPLETED with the world built | PASS | founder completed · actors 11 · rooms 13 · camera cinematic · world built true · mission COMPLETED · stream followed false (reloaded once) |
| camera: Cinematic / Wide / Third-person modes change the real camera | PASS | wide→wide@[28.265,26.086,12.311] · follow→follow@[28.265,26.086,12.311] · cinematic→cinematic@[6.307,2.288,-0.945] |
| hud: no overflow and the world fills the Safari viewport | PASS | scroll 430×880 · viewport 430×880 · stage 430×880 |
| hud: the HUD frames the world instead of covering it | PASS | 24% of the screen (bar 68, rail 41, composer 44, approvals 70) |
| hud: every HUD control stays inside the Safari viewport | PASS | bar {"left":6,"top":6,"width":418,"height":68,"hidden":false} · rail {"left":8,"top":777,"width":414,"height":41,"hidden":false} · composer {"left":8,"top":828,"width":414,"height":44,"hidden":false} · approvals {"left":8,"top":709,"width": |
| hud: a real press on a department in the rail selects that department | PASS | element · hit svg · selected {"kind":"room","id":"strategy"} |
| pointer: Safari delivered real Pointer Events to the page | PASS | pointerdown 2 · pointerup 2 · pointermove 2 · mousedown 2 · click 2 · last click (mouse) |
| touch: Safari on iOS delivered real Touch Events | BLOCKED | macOS Safari in this run has no touchscreen; its real pointer events were tested, and the touch test is reported for the iOS Simulator target |
| tier low: the low tier is measured in a fixed window at the completed state | PASS | 124 frames / 2051 ms · median 17 ms (58.8 fps) · P95 20 ms · P99 21 ms · inside target 100% · work median 3 ms (JS 1 + draw 2) · 119 calls / 313412 tris / 80 programs · shadowMap false · shadowCasters 36 · scale 1 · ratio 1 · buffer 430×880 |
| tier low: the overdraw probe measures the fixed low view | PASS | 100% covered · 3.99 layers/screen · average 3.99 · max 20 · ≥2 77% · ≥3 56% · ≥5 35% · probe 729 ms (all rasterised layers, additive 160×90 probe) |
| tier medium: the medium tier is measured in a fixed window at the completed state | PASS | 123 frames / 2034 ms · median 17 ms (58.8 fps) · P95 18 ms · P99 20 ms · inside target 100% · work median 3 ms (JS 1 + draw 2) · 119 calls / 313412 tris / 86 programs · shadowMap true · shadowCasters 54 · scale 1 · ratio 1 · buffer 430×880 |
| tier medium: the overdraw probe measures the fixed medium view | PASS | 100% covered · 3.99 layers/screen · average 3.99 · max 20 · ≥2 77% · ≥3 56% · ≥5 35% · probe 601 ms (all rasterised layers, additive 160×90 probe) |
| tier high: the high tier is measured in a fixed window at the completed state | PASS | 122 frames / 2021 ms · median 17 ms (58.8 fps) · P95 18 ms · P99 19 ms · inside target 97% · work median 3 ms (JS 1 + draw 2) · 173 calls / 533443 tris / 89 programs · shadowMap true · shadowCasters 54 · scale 1 · ratio 1 · buffer 430×880 |
| tier high: the overdraw probe measures the fixed high view | PASS | 100% covered · 3.99 layers/screen · average 3.99 · max 20 · ≥2 77% · ≥3 56% · ≥5 35% · probe 7 ms (all rasterised layers, additive 160×90 probe) |
| benchmark: every frame number came from the page in a declared measurement window | PASS | tier window: reset, at least 2 s, at least 30 frames, at most 15 s; actual windows low:124f/2077ms medium:123f/2068ms high:122f/2056ms |
| screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot | PASS | vs WKWebView low: layout 0.1% (different) · height delta 5.9% · WKWebView 480×982 vs Safari 480×1040 · vs settled: 0.1% (different) |
| sustained: the low tier ran for 10 minutes in fixed 30 s windows without a crash or a growing scene | PASS | 597 s · 20 windows · first {"programs":89,"textures":88,"geometries":77,"heapMB":null} → last {"programs":89,"textures":86,"geometries":77,"heapMB":null} · context lost 0 / restored 0 · JS heap not exposed (no heap number claimed) |
| context: a forced WebGL context loss is restored and the room draws again | PASS | contextLost 1 · contextRestored 1 · drawCalls 119 · frames 240 |
| background: a real Background/Foreground transition fires visibilitychange and the room recovers | FAIL | method Safari window/new tab then back · events [] · context lost +0 / restored +0 · drawCalls after 119 |
| memory: Safari APIs are reported as measured or absent, never invented | PASS | performance.memory absent (no heap MB claimed) · navigator.deviceMemory absent · hardwareConcurrency 4 · renderer.info 62 geometries / 82 textures / 69 programs · decoded texture estimate 405.9 MB RGBA (estimate, not GPU memory) |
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
- **Screenshot comparison is structural.** The required comparison uses `tools/replica/imgdiff.py` layout mode against the real Phase 3.1 WKWebView screenshot. Both screenshots are resized to 320 px wide with `sips` before the diff so a DPR-3 phone screenshot does not stall the standard-library PNG decoder; Safari.app has its own browser chrome/viewport, so the real height delta and score are reported instead of claiming pixel identity.
- **macOS Safari WebDriver screenshot:** the macOS Safari WebDriver screenshot in this run was a nearly black frame (the macOS WebDriver screenshot did not capture the WebGL canvas), while the iOS Simulator Safari screenshot did capture the room. Both real comparison scores are kept and labelled; the macOS screenshot is not presented as a WebGL capture.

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
- `evidence/room-aaa/safari-physical/macos-intel-safari/preview.png` (preview)
- `evidence/room-aaa/safari-physical/macos-intel-safari/safari-checkout.png` (smoke)
- `evidence/room-aaa/safari-physical/macos-intel-safari/safari-low.png` (low)
- `evidence/room-aaa/safari-physical/macos-intel-safari/safari-medium.png` (medium)
- `evidence/room-aaa/safari-physical/macos-intel-safari/safari-high.png` (high)
- `evidence/room-aaa/safari-physical/macos-intel-safari/animation-mission-a.png` (animationA)
- `evidence/room-aaa/safari-physical/macos-intel-safari/animation-mission-b.png` (animationB)
- `evidence/room-aaa/safari-physical/macos-safari/results.json`
- `evidence/room-aaa/safari-physical/macos-safari/run.log`
- `evidence/room-aaa/safari-physical/macos-safari/preview.png` (preview)
- `evidence/room-aaa/safari-physical/macos-safari/safari-checkout.png` (smoke)
- `evidence/room-aaa/safari-physical/macos-safari/safari-low.png` (low)
- `evidence/room-aaa/safari-physical/macos-safari/safari-medium.png` (medium)
- `evidence/room-aaa/safari-physical/macos-safari/safari-high.png` (high)
- `evidence/room-aaa/safari-physical/macos-safari/animation-mission-a.png` (animationA)
- `evidence/room-aaa/safari-physical/macos-safari/animation-mission-b.png` (animationB)
- `evidence/room-aaa/safari-physical/summary.json`
- `docs/character-art/aaa/SAFARI_PHYSICAL_VALIDATION.md`

