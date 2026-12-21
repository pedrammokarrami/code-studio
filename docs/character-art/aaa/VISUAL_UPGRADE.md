# ONE ROOM — visual quality audit and upgrade

Branch: `feature/one-room-character-art` (nothing merged to `main` or `release/one-room`, nothing deployed).

## 1. Audit — why the room read as a low-poly prototype

The page at `/` was drawn by `public/room/room.js` on the r128 UMD build with
`MeshLambertMaterial` only:

| Area | Before | Why it failed the bar |
| --- | --- | --- |
| World | a flat 96 × 62 plane, a `GridHelper`, a 0.1 m corridor slab | a grid and a dark plane: no building, no floor, no ceiling, no walls, no windows |
| Departments | translucent 0.16-opacity boxes 1.7 m tall with a box desk and a box screen | no glass, no doors, no architecture, no furniture, no ceiling lights |
| People | `CylinderGeometry` body + `SphereGeometry` head, 1.3 m tall | capsule dolls, no face, hair, clothes, hands, feet, skeleton or animation |
| Light | `HemisphereLight` + `AmbientLight` + one `DirectionalLight` with a 512 shadow map on the desktop tier only; no environment map | flat ambient fill, no reflections, no soft shadows, no practical lights, no light depth |
| Materials | Lambert colours from the palette (`linearize` converted them by hand) | no PBR maps, no roughness/metalness, no HDRI reflections |
| Camera | aerial orbit 46–58 m away | a dollhouse view of a grid; people were a few pixels tall |
| HUD | top bar, 13-button rail, full approval card, composer | on a 393 × 852 phone the panels owned ~65 % of the screen and the top bar overflowed |

Measurements before the upgrade (Chromium desktop 1280 × 800, preview link):
116 draw calls, ~99 k triangles at the low tier (Photo: `/scratchpad/screenshots/current-one-room-at-desktop-size.jpg`,
`/scratchpad/screenshots/before-one-room-on-a-phone.jpg`).

## 2. What changed

- **Engine.** `room/index.html` maps `three` to the ES module build r187 that
  already carries the AAA character pack; `room.js` is an ES module and the world
  is built in `public/room/world.js` (1 800 lines). `three.min.js` is no longer loaded by the room page.
- **Building.** A 45.6 × 16 m floor of real PBR wood (`wood_floor` diffuse /
  normal / ARM 2K on desktop, 1K on phones), a ceiling with exposed steel
  beams, ducts, sprinkler pipes and recessed warm panels. Thirteen department
  rooms 5.6 × 5.2 m with plaster partition walls (`plaster` PBR), aluminium
  framed glass fronts and sliding glass doors, department signs drawn in a 4 × 4
  atlas, carpet and metal inlays, glass windows on the outer walls and one
  continuous night-city skyline behind them.
- **Furniture.** Walnut desks with rounded bevelled tops, steel frames, cable
  trays, monitors with real interfaces (code, charts, design canvas, documents
  drawn in a 2048 × 320 atlas), stands, keyboards, mice, notebooks, mugs, desk
  lamps, five-star chairs with casters, whiteboards, framed prints, pots and
  ficus trees with pointed leaves, an executive three-monitor desk with a glass
  top, a lounge with the `GlamVelvetSofa` and `IridescenceLamp` glTF models.
  Repeated parts are merged per material into one mesh each.
- **Light and air.** HDRI `studio_small_09_1k.hdr` through PMREM as the scene
  environment; ACES Filmic tone mapping; a cool directional window key with
  PCF soft shadows (2 048 on desktop, 1 024 on medium); three warm corridor
  practicals; a warm key, fill and cool rim spotlight on the founder's desk; a
  warm ceiling light in every unlocked department (medium and desktop);
  additive glow halos and light cones under the pendants; contact shadows
  under every desk, chair, plant, sofa and person.
- **People.** The Rocketbox Business avatars `founder` (Business_Male_01,
  1.80 m), `staff-male` (Business_Male_02, 1.74 m) and `staff-female`
  (Business_Female_01, 1.68 m) with their streamed 512 → 1 024 → 2 048 PBR
  maps. One Founder sits at the executive desk with the typing finger layer;
  the department leads stand at the head of their rooms and the employees sit at
  their own desks, each playing `sit`, `talk`, `idle` or `walk` when they move
  through the hall. Every actor is a clone of the three loaded people, sharing
  their textures.
- **Camera.** The default view is inside the hall looking down it (FOV 48,
  target 1.2 m); room focus frames a department from its corridor side; actor
  focus frames a person from their own room; the founder focus frames the CEO
  from the side-front. A Camera button cycles Cinematic / Wide / Third-person
  (third person follows the selected employee, or the founder).
- **HUD.** Labels start off (the rooms have real signs), a filmic vignette sits
  behind the tools, buttons are smaller, the phone top bar wraps to two rows and
  scrolls, and an approval on a phone is a caption bar (question + one button)
  instead of a card.

## 3. Measured after the upgrade

| Target | Quality | Draw calls | Triangles | Actors | FPS (software WebGL) |
| --- | --- | --- | --- | --- | --- |
| Desktop 1280 × 800, no mission | low | 115 | 265 016 | 0 | 59 |
| Desktop, Workout mission (13 rooms, 11 actors) | low | 194 | 474 354 | 11 | 21–35 |
| Phone 393 × 852 (viewport) | low | 190 | 438 586 | 9–11 | — (software) |

Quality tiers: high — DPR 2, 2 048 shadows, department lights, character
shadows; medium — DPR 1.5, 1 024 static shadows, department lights; low — DPR 1,
no shadow pass and no department lights (phones with four cores or fewer).
The adaptive step still lowers a tier when frames fall under 42 FPS, and a tier
chosen by hand is held for 15 s.

## 4. Evidence

Real screenshots from the live preview, Chromium at desktop and phone viewports,
with the Workout mission created through the real API (`/api/missions`):

- Before: `/scratchpad/screenshots/current-one-room-at-desktop-size.jpg`,
  `/scratchpad/screenshots/before-one-room-on-a-phone.jpg`
- Cinematic hall: `/scratchpad/screenshots/cinematic-the-startup-hq-corridor-with-the-team-at-work.jpg`
- Founder close-up: `/scratchpad/screenshots/close-up-founder-business-male-01-at-the-executive-desk-chai.jpg`,
  `/scratchpad/screenshots/close-up-founder-business-male-01-with-soft-shadows-and-depa.jpg`
- Staff close-ups: `/scratchpad/screenshots/close-up-the-engineering-room-with-the-team-business-people-.jpg`,
  `/scratchpad/screenshots/close-up-a-staff-member-seated-at-their-desk-with-the-real-m.jpg`
- Final cinematic hall at the medium tier (2 048 → 1 024 shadows, department
  lights, the night city, the team): `/scratchpad/screenshots/final-cinematic-hall-at-medium-tier-shadows-department-light.jpg`
- Phone 393 × 852, medium tier with the mission: `/scratchpad/screenshots/phone-393-852-one-room-with-the-workout-mission-compact-hud.jpg`
- Phone 393 × 852, low tier, final HUD (top bar in two rows, approval as a
  caption bar): `/scratchpad/screenshots/final-phone-393-852-the-top-bar-wraps-in-two-rows-the-approv.jpg`

## 5. What the images still do not reach

This is a real-time three.js page, not Unreal Engine: there is no ray-traced GI,
no Lumen or Nanite, and the skyline and screens are drawn on canvases rather
than photographed. The chair sits are one mocap clip per state, so the typing is
the Founder's finger layer and the seated staff use the `sit` clip. These are the
honest limits of the upgrade; the room, the light, the furniture and the people
are now real geometry, real PBR maps and real human avatars.
