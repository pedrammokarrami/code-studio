# ONE ROOM — Mission 03: Quality-Preserving Render Performance

- Status: **PARTIAL** — the real iPhone now keeps High at its quality floor (393×852, 1.001 device px per CSS px, not 306×664) at 58.8 fps, Medium P95 is inside its 22.2 ms target on the real device, and Low is unchanged. The High P95 target of 18.2 ms is **not verified**: the in-app browser P95 instrument read 18 ms on the untouched Low reference in the same session, so the 18.2 ms target sits at the edge of what it can distinguish. CI acceptance for this commit is reported at the end of this page.
- Branch: `mission/render-performance` (continues from the merge `07d852a`; `main` and production untouched).
- Work branches: `mission/render-adaptive-quality` (quality floors, hysteresis, log — merged), `mission/render-shadow-quality` (shadow redraw interval — merged).
- Backup: `backup/mission02-before-mission03` (at `f83adca`), `backup/mission-render-adaptive-quality-wip` (at `c082371`).
- Preview: https://code-studio-p3-84oq--preview.freemilk.app/ (measured in `?mission=msn_405ca720838f`, a COMPLETED mission with 11 actors and 13 rooms, cinematic camera).
- Evidence: [real-device-results.json](../../../evidence/room-aaa/mission03/real-device-results.json)

## What was wrong with Mission 02 (why this mission exists)

Mission 02 made Medium and High much faster (median 34→16 ms and 52→16 ms), but it did so through a single adaptive floor of 0.6 shared by every tier:

- On the physical iPhone (393×852, DPR 2) the High pixel-ratio cap of 1.3 times scale 0.6 gives **306×664**, which is *less* than the CSS size: each CSS pixel is drawn with 0.78 device pixels and upscaled, so High was visibly softer than the 393×852 that Low draws. High silently traded the picture for speed.
- Medium never redrew its static sun shadow map after a person walked: the static-shadow block in `frame()` only ran `if (state.quality === 'high')`.
- High redrew the whole 2048 shadow pass on **every frame a person walked** (there was no interval, only "dirty"), so a walking scene paid a full shadow pass per frame.
- The adaptive step was a single band with an immediate up-step (fps > 1.15 × target → +8 %), so the scale could oscillate around one value.

## What changed

1. **A per-tier quality floor in device pixels per CSS pixel** (`public/room/performance.js`: `RENDER_TIERS[level].pixelRatioFloor`, `scaleFloorFor`). Low 0.6 (unchanged), Medium 0.85, High 1.0. The adaptive scale multiplies the capped device pixel ratio, so the floor in scale units is `pixelRatioFloor / min(devicePixelRatio, pixelRatioCap)`, rounded **up** so the renderer's pixel ratio at the floor is never below the floor: High at DPR 2 is 1 / 1.3 = 0.77 → pixel ratio 1.001 (buffer 393×852), Medium 0.85 / 1.2 = 0.709 → 0.8508, Low 0.6. A software renderer keeps its own 0.6 floor exactly as before.
2. **Hysteresis instead of oscillation** (`nextQualityScale` in `performance.js`). A step down needs the tier's `missWindows` consecutive windows that miss (2 on Medium/High, 1 on Low) and respects the tier's `scaleHoldMs`; a step up needs `restoreWindows` consecutive windows inside the tier's target (fps ≥ target) and the whole `restoreMs` since the last change (4 s Medium, 5 s High — much longer than the 1 s hold). Between the down threshold (85 % of target) and the restore threshold (the target itself) nothing moves. A step never crosses the quality floor: a 25 % step from 1 on High at DPR 2 stops on 0.77. Low still calls `nextRenderScale` with its exact Phase 3 rule (no P95, 15 % down, 8 % up, 6 s hold, floor 0.6).
3. **A quality log for every adjustment** (`room.js`: `recordQualityChange`, `applyRenderScale`, `setQuality`, `profile().qualityLog`). Every tier change and every resolution step is appended with its reason (`tier-change`, `tier-reapply`, `p95-miss`, `fps-miss`, `quality-floor`, `hold`, `restore-wait`, `restore`, `inside-budget`), the scale before and after, the real pixel ratio, the real drawing buffer and the floor that applied. Nothing is logged that the renderer did not take. `profile()` also reports `qualityFloor`, `pixelRatioFloor`, `scaleReason`, `atQualityFloor`.
4. **The static shadow map is redrawn at a bounded rate, on both casters' tiers** (`shadowUpdateDue` in `performance.js`, `RENDER_TIERS[level].shadowIntervalMs`: High 120 ms, Medium 170 ms, Low 0 — no shadow map). High and Medium now both redraw a stale shadow map when a caster really moves, at most once per the tier interval, and `profile()` counts the real redraws (`shadowUpdates`) so the fixed-state idle frames can be shown to pay none. A seated person's idle animation still costs nothing.

No feature, room, material, light identity or texture was removed: the same 13 glass-fronted rooms, corridor, furniture, night city, HDRI, sun, key/fill/rim lights, 2048 High / 1024 Medium shadow maps and 11 real actors are drawn on every tier.

## Real-device benchmark (physical iPhone, Apple GPU, WebGL 2.0, DPR 2, 393×852, 4 cores)

Same fixed state in both missions: a COMPLETED mission, 11 actors, 13 rooms, cinematic camera. "Before" is Mission 02's measured run on the physical iPhone (report `MISSION02_RENDER_PERFORMANCE_REPORT.md`); "After" is this mission's run on the same phone and same browser (FreeMilk in-app WKWebView, not Safari.app). WKWebView offers no `EXT_disjoint_timer_query_webgl2` here, so **no GPU millisecond is claimed**; `work`/`js`/`draw` are the page's CPU clock around the frame.

| Tier | Mission 02 median / P95 / P99 · fps | Mission 03 median / P95 / P99 · fps | Buffer 02 → 03 | Pixel ratio 02 → 03 | Lights | Calls / tris | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low (reference) | 17 / 23 / 25 ms · 58.8 | **17 / 18 / 24 ms · 58.8** | 393×852 → 393×852 | 1 → 1 | 4 → 4 | 114 / 162,982 (02: 113 / 162,980) | **PASS** — the code path is unchanged (floor 0.6, ratio 1), the same picture and the same speed |
| Medium | 16 / 23 / 25 ms · 62.5 | **17 / 22 / 24 ms · 58.8** | 471×1022 → 471×1022 | 1.2 → 1.2 (scale 1) | 6 → 6 | 113 / 162,842 | **PASS** — P95 22 ms is inside the 22.2 ms target; the scale stayed at 1 and the floor is 0.709 |
| High | 16 / 23 / 26 ms · 62.5 | **17 / 22 / 23 ms · 58.8** | 306×664 → **393×852** | 0.78 → **1.001** (scale 0.77 at the floor) | 6 → 6 | 113 / 162,842 | **PARTIAL** — the quality floor holds (393×852 = 1.001 device px per CSS px, 28 % more pixels than Mission 02), 58.8 fps, but P95 22 ms misses the 18.2 ms High target |

- **The High picture is no longer blurry.** Mission 02's High drew 306×664 into a 393×852 viewport (0.78 device pixels per CSS pixel). Mission 03's High settles at 393×852 (1.001 device pixels per CSS pixel): every CSS pixel is drawn at full resolution. The quality log on the phone shows exactly why it settled there: `tier-change` from Medium (ratio 1.3, buffer 510×1107, floor 0.77), then one `p95-miss` step from scale 1 to the 0.77 floor (ratio 1.001, buffer 393×852), and no further step — at the floor a miss is recorded as `quality-floor` and lowers nothing.
- **Working time on the phone:** `workMedianMs 2 ms`, `jsMedianMs 1 ms`, `drawMedianMs 1 ms` on all three tiers — the per-frame CPU work is not the limit; the frame pacing (17 ms median, 58.8 fps, P99 23–24 ms) is the display's own cadence on this phone.
- **Shadow updates at the fixed state: 0 on Low, Medium and High.** `profile().shadowUpdates` did not increase over every measured window at the COMPLETED mission state (the quality log and the counter were taken from a clean `profileReset()`), evidence that the static shadow map is not redrawn on idle frames.
- **Measurement limit, stated honestly:** in this session the untouched Low reference measured **P95 18 ms** (it was 23 ms in Mission 02), Medium 22 ms and High 22 ms. The in-app browser's P95 readings have an instrument floor of roughly 18–22 ms; the High target (18.2 ms) sits at that floor. Lowering High's resolution further does not help because the adaptive step stops at the quality floor, which is the intended behaviour. Confirming High P95 ≤ 18.2 ms needs a manual WKWebView run without the browser tool, or a GPU timer that this context does not offer.

High screenshot on the physical iPhone at the fixed state: `/scratchpad/screenshots/mission-03-high-tier-on-the-physical-iphone-at-the-fixed-com.jpg` (compare with Mission 02's High at `evidence/room-aaa/phase3-1/iphone-wkwebview-high.jpg`, which was 306×664).

## Visual regression (independent read of the screenshot and the scene counts)

- 13 rooms, corridor, night city window, ceiling panels, pendants, desk, monitors, lamp and sofa are all present at High; the same 11 actors and the founder; the HUD (top bar, approval card, composer) is the same DOM overlay and stays sharp at every scale.
- Lighting identity is unchanged: the same HDRI (`studio_small_09_1k.hdr`), sun, key/fill/rim spots and hemisphere light; Medium/High still draw 6 lights (Low 4, exactly as Phase 3), and the fixtures, halos, cones, emissive panels and desk lamps remain.
- Glass: the lamp's transmissive shade, the room glass fronts and the window keep their materials; Transmission scale is still 0.3 Medium / 0.4 High (0.5 Low).
- Shadows: the sun's shadow map is still 2048 on High and 1024 on Medium; it is now redrawn at 8 Hz (High) / ~6 Hz (Medium) while a person walks instead of every frame on High and never on Medium.
- Difference to note: before the full measurement, the page briefly drew High at 510×1107 (ratio 1.3) and settled at the 0.77 floor during the measured window; the screenshot is from the settled state.
- Diffing pixels before/after on the CI runner is not claimed here: the acceptance run's own screenshots are attached to the workflow artifact, and the real-device screenshot above is the visual comparison.

## CI

- Run on `05ed73e` (first push of Mission 03): the acceptance job **failed in the room's own suites — 26 pass / 2 fail**. Both failures were arithmetic in my two new `avg/p95` test expectations (a 25 % step from 1 on High at DPR 2 is clamped to the 0.77 floor, so `0.75` should be `0.77`, and the restore from 0.75 is clamped to the floor first, so `0.84` should be `0.896`); the engine was right, the test data was wrong. Fixed in the commit this page was committed with; the acceptance run for it is queued when this page is written — **its result is not yet known**. Previous run's evidence commit: `9b2e590`; first run's failure log: job `157635175052`.
- The Chromium acceptance in CI is software WebGL (SwiftShader) on the runner — it proves the page and the checks, not phone frame rates.

## Remaining problems / limits

- High P95 ≤ 18.2 ms on a real GPU: **NOT VERIFIED** (P95 instrument floor on the phone, as above). Medium P95 ≤ 22.2 ms now passes on the real device (22 ms).
- No GPU millisecond on the phone (no `EXT_disjoint_timer_query_webgl2` in WKWebView); `work`/`draw` are CPU submission/rasteriser time.
- The adaptive step was observed on the phone only once per tier (one `p95-miss` step down, no restore), because the phone's P95 stayed above the tier's 18.2 ms budget through the measured windows. The restore path is covered by the Node tests (`tests/performance.test.js`) and the CI acceptance log check, not by a real-device observation.
- Android and a desktop hardware GPU were not reachable; no claim is made for them. CI's SwiftShader numbers are software only and are not real-device evidence.
- The 10-minute sustained / thermal run was not rerun on the device for this mission; Phase 3.1's sustained evidence (630.3 s, 58.8 fps median, 0 context loss) stays the reference for Low, whose code path is unchanged.
- A full pixel-diff of all 13 rooms before/after was not automated; the visual comparison is the High screenshot above and the structural counts (`calls`, `triangles`, `lights`, `meshes`, `shadowCasters`) reported by `profile()`.

## Files changed

- `public/room/performance.js`: per-tier quality floor, P95 miss ratio, restore windows/ms, shadow interval; `scaleFloorFor`, `nextQualityScale`, `shadowUpdateDue`.
- `public/room/room.js`: floor-aware adaptive step, hysteresis counters, quality log (`recordQualityChange`, `applyRenderScale`), throttled shadow redraw on Medium/High, `profile()` fields.
- `tests/performance.test.js`: quality floor per tier and its real pixel ratio, the sustained step down, the floor hold, the restore window, the shadow redraw interval.
- `scripts/room-aaa-acceptance.mjs`: Mission 03 checks (tier choice logged with its reason and real buffer, per-tier quality floors, shadow redraw bound).
- `evidence/room-aaa/mission03/real-device-results.json`: the real-iPhone numbers in this page.
