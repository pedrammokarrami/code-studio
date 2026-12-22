# Startup Campus — Visual Design Specification

Baseline: `07d852a`. This specification finishes the visual identity of the
thirteen rooms without changing the night-city atmosphere, the global lighting,
the shadows, the adaptive resolution or the render budgets. `public/room/
world.js` is not edited. New visual identity is one isolated layer in
`public/room/visual.js` and one stylesheet in `public/room/campus.css`.

## 1. What the baseline already has

Every room already owns a glass front, sliding door, night-city window, department
sign and LED strip, walnut-and-steel desks with a live monitor, chair, desk lamp,
plant, whiteboard, framed print and warm ceiling panels. Existing evidence at
the baseline is kept under `evidence/room-aaa/` (six viewports, before/after
Phase 3 and the real-device reports). Nothing there is overwritten.

## 2. Department visual identity

The accent of every room is the department's real colour from
`server/hq.js`; the name, Persian name and glyph are the real ones too.

| Room | Colour | Identity plate | Material package |
| --- | --- | --- | --- |
| CEO & Strategy (`strategy`) | `#e8c66b` | smoked glass, brass edge, compass ring | walnut · brushed brass · smoked glass |
| Research & Market (`research`) | `#5bc8c0` | clear glass, teal edge, search ring | pale oak · teal anodised aluminium · clear glass |
| Product & R&D (`product`) | `#8fb8f5` | frosted glass, aluminium edge, blueprint ring | birch · anodised aluminium · frosted glass |
| Software Engineering (`engineering`) | `#7da7d9` | smoked glass, steel edge, code ring | dark steel · anodised aluminium · smoked glass |
| UI/UX & Design (`design`) | `#c79bf2` | clear glass, lilac edge, pen ring | pale ash · lilac lacquer · clear glass |
| Marketing & Growth (`marketing`) | `#f2994a` | warm glass, copper edge, megaphone ring | warm oak · copper trim · smoked glass |
| Sales & BD (`sales`) | `#f2c14e` | clear glass, brass edge, tag ring | walnut · golden brass · clear glass |
| Finance & Accounting (`finance`) | `#9bd37a` | frosted glass, green edge, coin ring | dark oak · green anodised aluminium · frosted glass |
| Legal & Compliance (`legal`) | `#a0aec0` | smoked glass, satin steel edge, shield ring | grey ash · satin steel · smoked glass |
| Customer Support (`support`) | `#71c7ec` | clear glass, blue edge, chat ring | pale maple · blue anodised aluminium · clear glass |
| Operations & PM (`operations`) | `#b6c2cf` | smoked glass, satin edge, list ring | dark walnut · satin aluminium · smoked glass |
| Creative Studio (`creative`) | `#f08bb4` | clear glass, rose edge, spark ring | pale ash · rose lacquer · clear glass |
| Data & Analytics (`data`) | `#6ee7b7` | frosted glass, emerald edge, bars ring | dark oak · emerald anodised aluminium · frosted glass |

Every plaque sits on the outer wall beside the window, above the equipment
station in the free outer corner and opposite the plant and whiteboard. The
department name remains on the existing sign above the door.

## 3. The identity layer

- **Placement.** `identityPosition(room)` derives the centre from the room
  layout: `x = room.x + freeSide × (w/2 − 0.5)`, `z = outerZ − back × 0.14`,
  `y = 2.05`. It never covers the plant, whiteboard, print, desks, monitor or
  chair.
- **Geometry.** A 0.64 × 0.34 × 0.03 m smoked-glass backplate with two 0.60 m
  accent edge bars and a 16-segment badge ring in the department colour. Its
  materials and geometry are shared; the whole campus is **three InstancedMesh
  draw calls** on High, **two** on Medium and **two** on Low (Low keeps the
  plate and top bar, Medium drops the ring).
- **Restraint.** No new light, no shadow, no bloom, no texture and no global
  setting is changed. The layer is `frustumCulled = false` because its three
  instanced meshes span all thirteen rooms, already only three calls.
- **Motion.** The plaque never moves; reduced motion changes nothing in the
  scene. The existing HUD and station sheets stop their transitions when the
  founder prefers reduced motion.

## 4. HUD and information display consistency

`public/room/campus.css` loads after `room.css` and only finishes what is
already there:

- `.sheet-body .station-note` is one glass caption strip for workstation,
  meeting, equipment and display panels.
- Every sheet action is at least 44 px tall for a touch screen; the phone
  layout keeps the same 44 px target with tighter gaps.
- One focus ring (`--blue`, 2 px, 2 px offset) is visible on the rail, the top
  bar, approval cards, every sheet item, the composer field and its send button.
- Transitions are disabled under `prefers-reduced-motion: reduce`.

## 5. Resolution and accessibility

The same layer is built at every device resolution from the same CSS pixels.
The plates are geometry, not a 4K texture, so a phone and a desktop draw the
same three calls and the same colours. On a phone the sheet is `min(320px,
calc(100vw - 20px))` wide from `room.css`; the new sheet actions keep the
44 px target and the focus ring remains visible. Text uses the system font
stack; no font is downloaded. Colour is never the only sign of a state: the
state, activity and station words are always written next to their colour.

## 6. Evidence

- **Before:** the baseline screenshots are the existing
  `evidence/room-aaa/desktop-1280x800.png`, `desktop-1920x1080.png`,
  `iphone-393x852.png`, `iphone-se-375x667.png`, `android-360x800.png` and
  `tablet-820x1180.png`. They are read, never replaced by this branch.
- **After:** a real browser run of `.github/workflows/campus-acceptance.yml`
  captures the same six viewports to `evidence/campus/` and compares them with
  the baseline. On this branch the after evidence is honestly **PARTIAL** until
  that run has completed; no screenshot is claimed before it is taken.
