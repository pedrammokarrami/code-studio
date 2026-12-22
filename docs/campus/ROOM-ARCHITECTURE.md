# Startup Campus — Room Architecture

Baseline: `07d852a` (code-studio-p3). This document audits the thirteen rooms the
`/` HQ already draws and specifies what each room is for. It does not add a
second renderer, replace a room, or delete anything the baseline already has.

The world is a projection of the mission (`server/hq.js` → `buildWorld`). A room
is real only when its department produced work; the room state, the people, the
artifacts and the approvals all come from the mission snapshot. The architecture
below keeps that rule: every new fixture or interaction is a view of the same
mission, never a stored state of its own.

## 1. The floor plan that already exists

| | |
| --- | --- |
| Hub | one hall, 45.6 m × 16 m, corridor 4.8 m wide |
| Rooms | 13: seven on the north side, six on the south side |
| Room size | 5.6 m × 5.2 m, 3.55 m ceiling |
| Workstations | three desks in every room (`room.desks`) |
| Department head | one standing position behind the desks (`room.head`) |
| Founder desk | the hall centre, where approvals are answered |
| Lounge | glass corner of the hall |
| Character scale | 1.80 / 1.74 / 1.68 m, real human height |

Every room already carries: a glass front and sliding door onto the hall, a
night-city window on the outer wall, a department sign and LED strip above the
door, a walnut-and-steel desk with a monitor showing the department's live
screen, keyboard, mouse, notebook, mug, desk lamp, chair, a whiteboard on one
side wall, a framed print on the other, a plant in the outer corner and warm
ceiling panels. `public/room/world.js` builds all of it; this document does not
change that file.

## 2. Room specification

Each room below has a **purpose**, the **existing facilities** it already owns,
the **missing facilities** proposed for it (added beside what exists, never
replacing it), the **equipment** that will be built as real geometry, the
**personnel** the projection can place there, its **activities**, its
**interactions** and its **workflows**.

The machine-readable copy is [`ROOM-MATRIX.json`](./ROOM-MATRIX.json).

| # | Room | Id | Purpose | Existing | Missing (proposed) |
| --- | --- | --- | --- | --- | --- |
| 1 | CEO & Strategy | `strategy` | Turns the request into a goal, decisions and a budget. | All common fixtures; founder desk; venture, pathway and audit records. | Decision table, strategy board, venture-gate indicator. |
| 2 | Research & Market | `research` | Reads the market and competitors with real sources. | All common fixtures; research findings; technical proof. | Source bench, market board, research plaque. |
| 3 | Product & R&D | `product` | Writes the buildable specification and journeys. | All common fixtures; product specification record. | Prototype bench, specification board, product plaque. |
| 4 | Software Engineering | `engineering` | Builds the code and proves it with real tests. | All common fixtures; code and test evidence. | Build rack, test bench, engineering plaque. |
| 5 | UI/UX & Design | `design` | Owns the interface, design system and accessibility. | All common fixtures; design artifacts. | Drafting table, design-system board, design plaque. |
| 6 | Marketing & Growth | `marketing` | Owns the message, landing page and campaigns. | All common fixtures; site and landing artifacts. | Campaign camera, campaign board, growth plaque. |
| 7 | Sales & BD | `sales` | Owns leads, quotes and the pipeline. | All common fixtures; customer site and preview. | CRM terminal, pipeline board, sales plaque. |
| 8 | Finance & Accounting | `finance` | Owns the model, pricing and unit economics. | All common fixtures; mission cost and token records. | Ledger cabinet, finance board, finance plaque. |
| 9 | Legal & Compliance | `legal` | Drafts terms, privacy and licence records. | All common fixtures; licence and source records. | Filing cabinet, compliance board, legal plaque. |
| 10 | Customer Support | `support` | Owns the help centre, answers and triage. | All common fixtures; support artifacts. | Headset station, triage board, support plaque. |
| 11 | Operations & PM | `operations` | Keeps schedule, delivery, integration and risks. | All common fixtures; verification checks. | Planning stand, operations board, operations plaque. |
| 12 | Creative Studio | `creative` | Produces images, video, logos and presentations. | All common fixtures; creative artifacts. | Studio softbox, creative board, studio plaque. |
| 13 | Data & Analytics | `data` | Owns event schema, metrics and dashboards. | All common fixtures; data artifacts. | Data rack, metrics board, data plaque. |

The common existing fixtures are listed once in `ROOM-MATRIX.json`
(`commonExistingFacilities`); the table does not mean a room lacks them.

### Equipment

Every room has three **workstations** (the existing desks and monitors), one
**meeting** place at the department head's position, one **equipment** station
in the free outer corner (the proposed room-specific device) and one
**information display** at the department sign over the door. The equipment
station is a real object built by the 3D-assets work and its interaction is
handled by the interactive-rooms work.

### Personnel

Each room has one chief (the department lead, present only when the room has
real work) and one employee per real task, up to the room's three desks. The
employee's name, duty, role, task and cost are the real values from the
mission. The strategy room also owns the founder at the hall desk.

### Activities

Activities are read from the real state (`public/room/activity.js`), never
invented: `research`, `coding`, `planning`, `meeting`, `discussion`,
`analysis`, `presentation`, `testing`, `waiting`, `completed`, `error`,
`offline`, `unknown`.

## 3. Relationships and organisational structure

```
Founder
   │  request, answers, approvals
   ▼
CEO & Strategy ── goal, budget, priorities ──► every department
   │
   ├──► Research & Market ── evidence ──► Product & Strategy
   ├──► Product & R&D ── specification ──► Engineering, Design, Operations
   ├──► Software Engineering ── tested build ──► Operations, Data
   ├──► UI/UX & Design ── design system ──► Engineering, Marketing
   ├──► Marketing & Growth ── leads ──► Sales, Research
   ├──► Sales & BD ── pipeline ──► Finance, Support
   ├──► Finance & Accounting ── pricing, unit economics ──► Strategy, Sales
   ├──► Legal & Compliance ── privacy, terms ──► Engineering, Marketing
   ├──► Customer Support ── feedback ──► Product, Research
   ├──► Operations & PM ── delivery, runbook ──► Strategy, Support
   ├──► Creative Studio ── assets ──► Design, Marketing
   └──► Data & Analytics ── metrics, schema ──► Product, Engineering, Strategy
```

Exact handoffs, artifact names and the approval gates are in
[`DEPARTMENT-WORKFLOWS.md`](./DEPARTMENT-WORKFLOWS.md).

## 4. Data schema (room configuration)

The server already sends one `world` document. Its room-shaped fields are the
contract every client module reads:

```json
{
  "room": {
    "id": "engineering",
    "name": "مهندسی",
    "nameEn": "Software Engineering",
    "glyph": "code",
    "color": "#7da7d9",
    "duty": "…",
    "dutyEn": "…",
    "x": 12.4,
    "z": -5,
    "w": 5.6,
    "d": 5.2,
    "side": "north",
    "door": [12.4, 0, -2.4],
    "desks": [[10.65, 0, -4.4], [12.4, 0, -4.4], [14.15, 0, -4.4]],
    "head": [12.4, 0, -6.5],
    "state": "active",
    "counts": { "tasks": 2, "running": 1, "completed": 1, "stopped": 0, "outputs": 3 },
    "artifacts": 3,
    "approvalId": null
  }
}
```

The full snapshot, actor and artifact schemas are recorded in
`ROOM-MATRIX.json` under `dataSchemas`. New modules must treat the mission as
read-only; a room can add a view (`state`, `counts`, `artifacts`) but never a
second source of truth.

## 5. Missing facilities — proposal, not deletion

The baseline has no room-specific equipment beside the common furniture. The
proposed additions are:

1. One room-specific equipment station in the free outer corner opposite the
   plant: table/bench, rack, cabinet, easel, camera or softbox as the room
   needs.
2. One branded plaque above that station, in the department's colour and glyph.
3. One interactive hotspot on each desk, the meeting place, the equipment
   station and the department sign above the door.
4. One contextual information panel for each hotspot, built only from the
   mission's real room, actor, artifact, approval and activity records.

None of these replaces a plant, whiteboard, print, desk, monitor, chair, door,
sign, window or light that already exists.

## 6. Rules this architecture keeps

- The world stays a pure projection of the mission (`buildWorld`).
- No second store, no queued interaction state, no fake button.
- The 13 room ids, names, colours and floor positions stay exactly as
  `server/hq.js` and `public/room/world.js` define them.
- Mobile, tablet and desktop share the same room contract; the client only
  changes how much geometry it draws.
- Performance work (`mission/render-performance`) is independent: this work does
  not change `performance.js`, global lighting, shadows or render budgets.
