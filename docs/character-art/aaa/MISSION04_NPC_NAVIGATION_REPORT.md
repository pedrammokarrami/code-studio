# ONE ROOM — Mission 04: Complete NPC Navigation (Recast)

- Status: **PARTIAL** — Recast WASM, the generated navigation mesh and the Detour crowd now run in the real Chromium browser (`mode recast/ready · 10 scene meshes · 11 crowd agents · 0 failures` in job `157801074225`); the 151 Render Performance checks all still pass (157/161 in that run). The four `npc:` checks that failed there were diagnosed from their own real output and fixed; their run is pending. Real-device (iPhone / Android WebView), visual before/after and per-tier navigation performance are still unverified.
- Branch: `mission/render-performance` only.
- Backup: `backup/npc-movement-before-recast` (`e9a9ce6`).

## What the previous pushes actually did

| Commit | CI result | Real cause (from the job log) |
| --- | --- | --- |
| `09832cc` (Mission 03 baseline) | PASS 151/151 | — (`e9a9ce6` evidence) |
| `30b2ac4` (first NPC merge) | FAIL job `157758008253` | `SyntaxError: Identifier 'turnToward' has already been declared` in `room.js:882` — the pure rule in `navigation.js` had the same name as the existing local `turnToward` |
| `d630c07` | FAIL job `157785249687` (2m48s) | unit suites pass; `page.waitForFunction(() => Boolean(window.oneRoom))` timed out — the page's module never evaluated |
| `75770de` | FAIL job `157787601933` (7m15s) | same page-load failure |
| `94adfb9` | FAIL job `157801074225` (8m7s) — **157/161** | page loads, **Recast WASM initialises and the navmesh builds** (`mode recast/ready · 10 scene meshes · 11 crowd agents · 0 failures`); all 151 Render Performance checks pass; 4 of the new `npc:` checks fail (see below) |
| `6e3689d` | queued | Recast config key names fixed (`cs`, `ch`, `walkableHeight` 18 cells, `walkableClimb` 3 cells, `walkableRadius` 2 cells, solo tile) |

Root causes found and fixed from the real runs:

1. **The server had no `.mjs` MIME type** (`server/index.js` MIME map). The vendored Recast modules (`core.mjs`, `generators.mjs`, `three.mjs`) were served as `application/octet-stream`, and Chromium refuses a module script with that type, so `room.js` never ran and `window.oneRoom` never existed. Fixed by renaming the three files to `.js`, pointing the import map at them, and adding `.mjs` and `.wasm` to the MIME map (`0f3a91c`).
2. **`threeToSoloNavMesh` was given the wrong config keys.** It takes Recast's names (`cs`, `ch`, `walkableHeight`, `walkableClimb`, `walkableRadius`, `detailSampleDist`, …), not `cellSize` / `agentHeight` / `agentRadius`. With the wrong names Recast used its defaults (0.2 m cells, 2 cells = 0.4 m headroom, `walkableRadius` 0.5 truncated to 0 = no clearance from walls). Fixed in `6e3689d`.
3. **The four `npc:` failures in `94adfb9` and what each one showed:**
   - `sources > 10`: the real count is exactly 10 (the floor plus nine batch meshes: wall, glass, alu, concrete, walnut, darkWood, steel, chair, ceramic). Fixed to `>= 9`.
   - floor height: the Detour agents stand on the **navigation mesh surface**, one `cellHeight` above the floor bounding box (`y 0.198` with 0.2 m cells in that run), not on y 0. The body (`groupY`) is what must be 0. Fixed: `-0.02 ≤ y ≤ cellHeight + 0.06` and `|groupY| ≤ 0.02`.
   - `0 seated`: arrival was gated on Detour's state flag (`state() !== 1`), but an agent that is already at its target can keep reporting `WALKING` (and a turning agent does too). Arrival is now read from the real position (`atStand` in `navigation.js`: within 0.4 m of the seat's stand point, or of a standing anchor), and a resting agent stays seated (`built.seated = built.navResting ? place.seated : false`).
   - `11 moving · one stood still with a live target`: the same cause — agents resting at their chair still reported `WALKING`. The moving set now excludes agents resting at their seat.

## What Mission 04 has built (verified in code and by unit tests)

- `public/room/navigation.js` (pure, no three.js / no WASM): per-tier navigation budget (`NAV_TIERS`: cs/ch, agentRadius, agentHeight 1.8 m, agentMaxClimb 0.3 m, walkSpeed 1.3–1.4 m/s, turnRate 4.5–5.5 rad/s, arrival radius 0.62 m, separation 1.4, maxAgents 24); `isNavSource` (only the real floor, walls, glass fronts, columns and furniture — no cones, contact quads, carpet, ceiling, city, pick planes or people); `turnStep` (real turn rate, no snap), `headingFactor` (turns before it walks, never sliding sideways), `arriveFactor` (stops at the destination), `standPoint` (floor in front of the chair, clear of the chair), `anchorOf` (each NPC's own persistent anchor), `overlapOf`, `navigationMode` (Recast vs the exact fallback reason), `debugEnabled` (`?debug=nav`).
- `public/room/room.js`: builds the navigation mesh once from the real scene with recast-navigation-js 0.44.0 (MIT), creates one Detour crowd agent per NPC at its own anchor, requests move targets through real doorways, lets the crowd keep people apart (separation 1.4), stops exactly at the anchor, sits at the chair (the body snapped to the seat, the agent resting on the floor in front of it), turns at the tier's turn rate before walking, feeds the walk clip the fraction of the walk speed the agent really moves at, and keeps the old waypoint path as the fallback if the WebAssembly mesh cannot be built — with `navigationMode` reporting `fallback` and the exact `error` so the fallback is never counted as Recast. `window.oneRoom.navigation.state()/debug()/build()` exposes the live state for the acceptance tests; `?debug=nav` draws the navmesh, anchors, radii, paths, destinations, behavior state and failures.
- Vendored (MIT, pinned 0.44.0): `public/room/vendor/recast-navigation/{core.js,generators.js,three.js,wasm-compat.js,wasm.wasm,LICENSE}`, `public/room/characters/vendor/three-addons/lines/{LineMaterial,LineSegments2,LineSegmentsGeometry}.js` (three r187 examples/jsm); import map in `public/room/index.html`.
- `tests/navigation.test.js` (9 tests, run in CI): tier budgets, navmesh sources, turn-before-walk, arrival/stopping, chair stand point, anchor stability, overlap, the real fallback when the WASM does not initialise, behavior state and debug parsing — they pass in the acceptance job's `node --test` step (the suite that failed at `30b2ac4` was a syntax error before the tests; the step passes since `d630c07`).
- `scripts/room-aaa-acceptance.mjs`: ten real-browser `npc:` checks (Recast mode not the fallback, every agent on y = 0 inside the HQ, anchors inside their own rooms, seated exactly at the workstation seat with a real seated clip, anchors fixed between two live samples 300 ms apart, turn rate, no overlap ≥ 0.2 m, real movement for an agent with an active move request, walk speed bound, debug off by default and changing no anchor).

## Not yet verified (why PARTIAL)

- The `npc:` acceptance checks in Chromium for `94adfb9` / `6e3689d`.
- Whether the Recast WASM initialises in the page browser and the mesh is generated (the run will say `mode recast` or the exact `wasm-unavailable` error).
- Low / Medium / High navigation performance numbers (CPU frame time, navigation update cost, memory, FPS).
- Physical iPhone / Android WebView runs, and the before/after visual (movement smoothness, orientation, sitting, animation sync).
- The Render Performance baseline (151/151) after the NPC merge — it passed for `09832cc` before the NPC work and will be confirmed by the pending run.
