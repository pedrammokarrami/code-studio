# Startup Campus — 3D Assets and Environments

This work audits the assets the baseline (`07d852a`) already uses and adds the
missing room-specific equipment through one independent module,
`public/room/assets/room-assets.js`. It does not edit `public/room/world.js`,
`public/room/performance.js`, shared lighting, shadows or the render budget.

## 1. Existing asset audit

The baseline already serves these local files from `public/room/assets/`:

| Asset | Use | Licence |
| --- | --- | --- |
| `models/Xbot.glb` | rigged humanoid with 14 real clips; founder and employees | three.js r128 examples, MIT (Mixamo character) |
| `models/Michelle.glb` | human character, r160 | three.js examples r160, MIT (Mixamo character) |
| `models/Soldier.glb` | armoured fallback with Idle / Walk / Run | three.js r128 examples, MIT (Mixamo character) |
| `models/SheenChair.glb` | desk chairs and lounge chair | Khronos glTF sample model, CC BY 4.0 |
| `models/GlamVelvetSofa.glb` | lounge sofa | Khronos glTF sample model, CC BY 4.0 |
| `models/IridescenceLamp.glb` | desk and floor lamp | Khronos glTF sample model, CC BY 4.0 |
| `textures/wood_floor_*.jpg` | PBR floor, 1K and 2K | Poly Haven `wood_floor`, CC0 |
| `textures/plaster_*.jpg` | PBR wall, 1K and 2K | Poly Haven `painted_plaster_wall`, CC0 |
| `hdri/studio_small_09_1k.hdr` | image-based studio light | Poly Haven `studio_small_09`, CC0 |
| `characters/aaa/**` | AAA founders and staff textures, LODs, clips | three.js / Mixamo, see `characters/aaa/README.md` |

The complete line-by-line record is in [`public/room/assets/LICENSES.md`](../../public/room/assets/LICENSES.md)
and the AAA pack record is in [`docs/character-art/aaa/LICENSES.md`](../character-art/aaa/LICENSES.md).

## 2. What every room already has

`public/room/world.js` builds, in every one of the thirteen rooms:

- a glass front with a sliding door onto the hall;
- a night-city window on the outer wall;
- a department sign and LED strip above the door;
- three walnut-and-steel desks with a monitor showing the department's live
  screen, keyboard, mouse, notebook, mug, lamp and a chair;
- a whiteboard on the side wall, a framed print on the opposite wall and a
  plant in the outer corner;
- warm recessed ceiling panels and the room's real state strip.

These fixtures stay as they are. The new module adds the missing equipment
station, never replacing any of them.

## 3. Missing equipment collection (new, procedural)

One station per room, placed in the free outer corner opposite the plant and
whiteboard, beside the outer wall. It is built from boxes, cylinders and cones
with shared neutral materials and one accent material per department. No new
lights or textures are added; the screen and LED faces use an accent
`MeshBasicMaterial`, so global lighting and the shadow pass are unchanged.

| Room | Asset id | Object | High parts | Low parts |
| --- | --- | --- | --- | --- |
| strategy | `strategy-decision-table` | decision table with two stools, screen and accent card | 7 | 3 |
| research | `research-source-shelf` | source shelf with research binders and monitor | 6 | 3 |
| product | `product-prototype-bench` | prototype bench, 3D printer and monit | 7 | 4 |
| engineering | `engineering-build-rack` | build rack with status LEDs and monitor | 6 | 3 |
| design | `design-drafting-table` | drafting table, tablet and tool tray | 6 | 3 |
| marketing | `marketing-campaign-camera` | tripod camera and campaign display | 7 | 4 |
| sales | `sales-crm-terminal` | CRM desk, monitor, phone and keyboard | 7 | 4 |
| finance | `finance-ledger-cabinet` | ledger cabinet, handles and ledger binders | 6 | 3 |
| legal | `legal-filing-cabinet` | filing cabinet, handles and policy binders | 6 | 3 |
| support | `support-headset-station` | help-desk station with headset and monitor | 7 | 4 |
| operations | `operations-planning-stand` | planning stand with Kanban board and cards | 7 | 3 |
| creative | `creative-studio-softbox` | studio softbox light stand and camera | 6 | 3 |
| data | `data-data-rack` | data rack with status LEDs and metrics screen | 6 | 3 |

The machine-readable manifest is `public/room/assets/manifests/rooms.json`
and the same list is available from `assetManifest()`.

## 4. Geometry and performance care

- The common world is not edited; the stations live in one group added to the
  scene, named `campus-room-assets`.
- Geometry is created once per unique shape and reused for every room.
- The neutral materials are shared across rooms; only the accent and screen
  materials are per room.
- No station casts or receives a shadow, so the static shadow map and the
  light loop are unchanged.
- On the low tier the station keeps only its declared low parts (`visible =
  false` for the rest); medium and high draw every part.
- On a room without an asset the module builds nothing.
- Every station has `frustumCulled = true` and no animation loop.
- `assetLod()` returns `low` for the low tier or beyond 18 m, `medium` for the
  medium tier or between 9 and 18 m, and `high` closer in.

## 5. Integration

`public/room/room.js` imports `buildRoomAssets` and calls `syncRoomAssets()`
once the real world is built and whenever the founder changes the quality
tier. The layer is disposed and rebuilt on a tier change. The flat plan and the
existing room, actor and artifact interactions are untouched.

## 6. Verification

`tests/campus-assets.test.js` checks:

- one asset per department, and the thirteen ids match `DEPARTMENTS`;
- every room keeps its common existing facilities in the matrix;
- every station stands inside its room, on the side opposite the plant, clear
  of every desk and the head;
- the builder creates the declared parts with a minimal THREE stand-in and
  hides the extra parts on the low tier;
- every new asset has a recorded licence and an LOD declaration.

The browser evidence (before/after screenshots at desktop and phone sizes) is
captured by the campus acceptance run in `.github/workflows/campus-acceptance.yml`.
It is reported honestly as PARTIAL until that run has completed on this branch.
