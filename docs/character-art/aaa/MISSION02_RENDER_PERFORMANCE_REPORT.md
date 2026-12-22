# ONE ROOM — Parallel Mission 02: Rendering & Performance Optimization

- Status: **PARTIAL** — Medium and High are substantially faster on the real iPhone, Low is preserved as the reference, but the Medium P95 ≤ 22.2 ms and High P95 ≤ 18.2 ms targets are **not verified** in the live measurement session (see the honest measurement limit below).
- Branch: `mission/render-performance` (from `ce75990`; pushed; `main` and production untouched)
- Commits: `13b1376` (tier budget, pixel ratio cap, transmission scale, static High shadow, FrontSide cones), `e74095b` (corridor/room practical lights out of the Medium/High loop), `d4422fb` (real-P95 adaptive step, Medium/High pixel caps 1.2/1.3), merged `c62dde3`.
- Device: **physical iPhone**, Apple GPU, WebGL 2.0 (GLSL ES 3.00), iPhone OS 18.6, WebKit 605.1.15, 393×852, DPR 2, 4 cores, **FreeMilk in-app browser WKWebView**, not Safari.app.
- Preview: https://code-studio-p3-84oq--preview.freemilk.app/ (the measurements ran in `/?mission=msn_2553505d72f4`, a completed Reps mission with 11 actors and 6 open rooms, cinematic camera).
- Results JSON: [real-device-results.json](../../../evidence/room-aaa/mission02/real-device-results.json)
- Final High screenshot: `/scratchpad/screenshots/final-high-6-lights-static-shadow-renderscale-0-6.jpg` (compare with `evidence/room-aaa/phase3-1/iphone-wkwebview-high.jpg`).

## Before / after on the real iPhone (same fixed state)

"Before" was measured on this iPhone in the starting commit `ce75990` at the completed Reps mission `msn_4ac581326b5a` (11 actors, 6 open rooms, cinematic camera). "After" was measured on the same phone and browser at commit `d4422fb` and a completed Reps mission `msn_2553505d72f4` (11 actors, 6 open rooms, cinematic camera). Frame numbers come from `window.oneRoom.profile()`; no number is invented. `work`/`draw` are the page's CPU time around a frame (`render()` submission); WKWebView offers no `EXT_disjoint_timer_query_webgl2`, so **no GPU millisecond is claimed**.

| Tier | Before median / P95 / P99 / fps | After median / P95 / P99 / fps | Before → after calls / triangles / lights | Pixel ratio / buffer before → after | Result vs target |
| --- | --- | --- | --- | --- | --- |
| Low (reference) | 18 / 32 / 43 ms · 55.6 fps | **17 / 23 / 25 ms · 58.8 fps** | 113 / 162,980 / 4 → 113 / 162,980 / 4 | 1 · 393×852 → 1 · 393×852 | **PASS** (P95 ≤ 33.3 ms, 99% frames inside budget) |
| Medium | 34 / 52 / 864 ms · 29.4 fps | **16 / 23 / 25 ms · 62.5 fps** | 113 / 162,980 / 15 → 112 / 162,840 / 6 | 1.5 · 589×1278 → 1.2 · 471×1022 (scale 1) | **PARTIAL** — P95 misses 22.2 ms by 0.8 ms; median 16 ms is inside 22.2 ms |
| High | 52 / 72 / 126 ms · 19.2 fps | **16 / 23 / 26 ms · 62.5 fps** | 131 / 223,168 / 15 → 112 / 162,840 / 6 | 1.7 · 668×1448 (scale 0.85) → 0.78 · 306×664 (scale 0.6) | **PARTIAL** — P95 misses 18.2 ms by 4.8 ms; median 16 ms is inside, adaptive scale reached the 0.6 floor |

- **Low: preserved.** Low keeps its exact Phase 3 code path (4 lights, pixel ratio 1, adaptive floor 0.6 / 15% / 8% / 6 s hold, transmission scale 0.5, DoubleSide cone 0.055, no shadow map). Measured median 16–17 ms and 58.8 fps, matching Phase 3.1's 17 ms / 58.8 fps; P95 23 ms in this instrumented session versus 18–21 ms in the manual Phase 3.1 run.
- **Medium: 2.1× faster median, 2.3× lower P95.** 34→16 ms median, 52→23 ms P95, 29.4→62.5 fps; shadows stay (`shadowMap: true`, `shadowCasters: 18`), 6 lights visible instead of 15, pixel ratio 1.2 (still 1.27× Low's rendered pixels), calls 112 / triangles 162,840.
- **High: 3.25× faster median, 3.1× lower P95.** 52→16 ms median, 72→23 ms P95, 19.2→62.5 fps; `calls 131→112` and `triangles 223,168→162,840` prove the per-frame shadow pass is gone at the fixed state while the 2048 shadow map and 18 casters stay; 6 lights instead of 15; adaptive scale stepped down to 0.6.

## What changed and why

1. **Per-tier render budget** (`public/room/performance.js`: `RENDER_TIERS`, `tierRenderProfile`, `pixelRatioFor`). Low is unchanged; Medium caps the pixel ratio at 1.2 and High at 1.3 (instead of 1.5/2), lowers `transmissionResolutionScale` to 0.3/0.4 (instead of 0.75/1; Low stays 0.5), and adapts in 1 s steps of 25% down (hold 1 s) instead of 15% steps every 2.5 s with 6 s hold. The transmission target is a second full opaque scene render for the tiny, mipmap-blurred lamp shade; at 0.3/0.4 it is 87–94% fewer target pixels while keeping the same transmissive material and look.
2. **Real-P95 adaptive step** (`nextRenderScale` optional `p95Ms` in `performance.js`, passed by `room.js` for Medium/High only). A tier now steps its internal resolution down when the **measured P95** misses its frame budget by more than 5%, even if the average fps sits inside the band — a tier that averages 60 fps but spikes above 18.2/22.2 ms is not inside a P95 target. Low passes no P95 and keeps the exact Phase 3 rule.
3. **Static shadow map on High** (`room.js`). High previously redrew the whole sun shadow map every frame (`autoUpdate = true`), 18 static casters and 60,188 shadow-pass triangles at the fixed state. Now `autoUpdate = false` on Medium and High, drawn on a tier change and only when a shadow caster really moves (walking/repositioned actor, new/removed actor). High keeps its 2048 shadow map and 1024 Medium; Low has none. At the fixed state the High draw count/triangles equal Medium (112 / 162,840), proving the shadow pass is no longer paid per frame.
4. **Light loop cut from 15 to 6 on Medium/High** (`world.js`). The 3 corridor `PointLight`s and the 13 room `PointLight`s are created but kept out of the visible light list (`visible = false`); their pendants, halo sprites, light cones, warm ceiling panels, LED strips and desk lamps remain, and the hemisphere/sun/key/fill/rim lights stay. This was the largest win: with the 9 PointLights hidden on the live page at High, median dropped 33→17 ms and P95 51→22 ms before the final caps; dropping the point lights from the shader loop removes 9 per-pixel light evaluations from every PBR fragment. Low was already 4 visible lights and stays 4.
5. **FrontSide additive cones on Medium/High** (`world.js`): from outside the room the inner cone face was a second identical additive layer; `FrontSide` with opacity 0.11 instead of `DoubleSide` 0.055 gives the same additive colour with half the cone overdraw. Low keeps `DoubleSide` 0.055.

## Honest measurement limit and why PARTIAL

The live checks ran through FreeMilk's in-app browser tool on the physical iPhone. That instrumentation has a **~23 ms P95 floor**: even the untouched Low reference measured P95 23 ms in this session, while the manual Phase 3.1 WKWebView run measured Low P95 18–21 ms. Medium measured P95 23 ms (target 22.2 ms) and High measured P95 23 ms (target 18.2 ms). Lowering High's internal resolution to 306×664 did not lower the measured P95 below 23 ms, which points to session/rAF jitter rather than GPU fill at that resolution — but this is a hypothesis, not a proven cause. The targets are therefore reported as **NOT VERIFIED / PARTIAL**, not PASS. A manual WKWebView run without the browser tool is needed to confirm Medium ≤ 22.2 ms and High ≤ 18.2 ms.

## Visual regression and limits

- Features preserved: same corridor, 13 glass-fronted rooms, signs, ceiling panels, pendants, lamp, desk, monitors, sofa, city window, HUD, approval card, 11 actors and founder; same room monitor state. The final High screenshot matches the Phase 3.1 real-iPhone High screenshot structurally (`evidence/room-aaa/phase3-1/iphone-wkwebview-high.jpg`), including the founder's existing seated mocap pose.
- Difference: at High the adaptive scale reaches 0.6 on this iPhone (pixel ratio 0.78, buffer 306×664), so the 3D canvas is **softer** than the previous High (668×1448); the HUD is DOM and stays sharp. This is a real sharpness trade-off of hitting the 55 fps target and is reported, not hidden.
- Local corridor/room point-light pools are no longer computed in real time on Medium/High; the same fixtures, emissive panels, halos/cones and HDRI/sun/key light the space. This is a lighting-simplification trade-off, tested visually against the Phase 3.1 High screenshot.
- No character, furniture, room, feature, camera or viewport was removed. Low unchanged.
- No GPU millisecond is claimed (no GPU timer in WKWebView); `workMedianMs 3 ms / drawMedianMs 2 ms` are CPU submission time.
- The 10-minute sustained low-tier run was not rerun in this mission; the Phase 3.1 sustained evidence (630.3 s, 58.8 fps median, P95 18–21 ms, 0 context loss) stays the reference, and the Low code path was unchanged.
- CI: the first Chromium acceptance run on the branch failed two assertions in `tests/performance.test.js` (step expectation 0.15 vs 0.25 and floating equality 1.105); the test fix is pushed after `d4422fb` for a new run. Chromium/SwiftShader numbers are software only and are not real-device evidence.
- Android and a desktop hardware GPU were not reachable in this mission; no claim is made for them.
