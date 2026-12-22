# Startup Campus — Acceptance

**Verdict: PARTIAL** — the independent acceptance framework and Playwright run
are in place, but the real Chromium run has not yet been executed on this
branch. `scripts/campus-acceptance.mjs` replaces this file with the actual
result (`PASS`, `PARTIAL` or `FAIL`) and the real evidence.

This branch is QA only: it does not edit production code, the shared scene
engine or the performance files.

## Room-by-room matrix

| Room | id | Desktop | iPhone | iPad | Android |
| --- | --- | --- | --- | --- | --- |
| CEO & Strategy | `strategy` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Research & Market | `research` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Product & R&D | `product` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Software Engineering | `engineering` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| UI/UX & Design | `design` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Marketing & Growth | `marketing` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Sales & BD | `sales` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Finance & Accounting | `finance` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Legal & Compliance | `legal` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Customer Support | `support` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Operations & PM | `operations` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Creative Studio | `creative` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |
| Data & Analytics | `data` | PARTIAL | PARTIAL | PARTIAL | PARTIAL |

The matrix is filled only by a real browser run. Each cell means the real rail
button selected the room, the sheet opened with its real state and duty, and
every interaction that exists on the branch was exercised. A locked room with
no work is still a real room; its sheet says so, never inventing activity.

## Acceptance criteria

| Criterion | What is checked |
| --- | --- |
| Thirteen rooms | The API world, the rail and the built 3D world still hold all 13 rooms. |
| Navigation and transitions | Every room is selected through its real rail button at desktop, iPhone, iPad and Android; the selected state and sheet title change to that room. |
| Room interactions | Room, actor, artifact and station buttons (when present) open a real panel from the mission data; no dead button is accepted. |
| Digital employees | Every real actor has a profile from its department and task; working people keep their real activity; local break behavior is deterministic and configurable. |
| 3D environments | Every room has its own equipment station inside its walls; props never land outside a room or on an actor's seat. |
| Visual identity | Every department has its colour, plaque and material package; the page loads `campus.css` after `room.css`; no global light or shadow is changed. |
| Placement and collisions | Real rooms, desks, doors and actors remain inside the hall and room bounds; new stations sit inside their rooms. |
| Accessibility | Every visible control has an accessible name; one focus ring shows; the keyboard Enter selects a room. |
| Touch targets | Every room sheet action reaches 44 px when `campus.css` is present, and never falls under the 30 px baseline. |
| Layout | The HUD, rail, sheet and composer fit the viewport without horizontal overflow. |
| Missing assets | No page error, console error, failed request or same-origin HTTP 4xx/5xx is ignored. |
| Screenshots and report | Real screenshots at every viewport and a machine-readable report are written under `evidence/campus/`. |

## How the run works

```
node scripts/campus-acceptance.mjs http://127.0.0.1:8099 evidence/campus
node scripts/campus-acceptance.mjs http://127.0.0.1:8099 evidence/campus --require-campus
```

- The script creates a real mission through the factory API, answers the real
  interview and leaves the first blocking founder approval to the room's own HUD
  card. A failed HUD answer falls back to the API and is recorded as PARTIAL.
- It then drives real Chromium at 1280×800 (desktop), 393×852 (iPhone),
  820×1180 (iPad) and 360×800 (Android), with touch emulation on the mobile
  profiles. It uses SwiftShader software WebGL: the result is real for that
  rasteriser, never claimed as a hardware GPU result.
- Each real room button is pressed, the sheet is checked, every station that
  exists is opened (all six per room on desktop, the first per room on mobile),
  and an actor and an artifact are opened where the room has one.
- `--require-campus` or `CAMPUS_REQUIRE_NEW=1` turns a missing new campus
  module into FAIL for the integration run. Without it, a missing module is
  honestly PARTIAL on the QA branch itself.
- `docs/campus/CAMPUS-ACCEPTANCE.md`, `docs/campus/DEFECT-REPORT.md`,
  `evidence/campus/report.json`, `defects.json`, `acceptance.log` and the
  screenshots are written by the run.

## Evidence on this branch

No real browser run has completed on this branch yet. The workflow
`.github/workflows/campus-acceptance.yml` runs it on a pushed branch and
uploads the real evidence; the status is **PARTIAL** until then.
