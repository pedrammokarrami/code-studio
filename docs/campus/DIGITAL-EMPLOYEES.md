# Startup Campus — Digital Employees

The people in the thirteen rooms are the mission's real actors. This work makes
them reusable digital employees with deterministic local behavior. It does not
call a model, a cloud service or the network for an employee, and it does not
change `public/room/world.js`.

## 1. Profile

`staffProfileFor(actor, room)` in `public/room/staff.js` builds the profile of
one actor from what the server's world already says:

| Field | Source |
| --- | --- |
| `id`, `name` | `actor.id`, `actor.name` |
| `dept`, `departmentName` | `actor.dept`, `room.name` |
| `role`, `seniority` | `actor.role`; `lead` for a chief, `staff` otherwise |
| `title`, `duty` | the real role/task and the department duty |
| `taskId`, `taskStatus`, `cost` | the real task and recorded cost |
| `state`, `approvalId` | the real actor state and approval |
| `focus` | the department's focus from `STAFF_DEPARTMENTS` |
| `station` | `head` for a chief, `workstation` for an employee |

Staff assignments are exported by `staffAssignments(world)` in the same order as
`world.actors`; there is never a profile for an actor the mission does not have.

## 2. Local behavior and scheduling

`staffBehaviorFor(actor, world, { now, quality, reduced, connected, enabled })`
returns `{ profile, activity, behavior, errand, config }`:

- `activity` is the real `activityOf(actor, world, { connected })`, never
  invented.
- Working employees, waiting leads, offline actors and difficulties keep no
  errand.
- An idle employee may take a short break **only** when it has a completed task
  (`state === 'idle'`, no approval, activity `completed`), the mission is
  running, the journal is connected, the founder has activity enabled and motion
  is not reduced.
- The schedule is deterministic: the employee's id and mission id give a fixed
  phase, and the same `now` always gives the same answer. There is no random
  state and no stored queue.
- On the high tier the cadence and duration come from the department profile.
  The medium tier runs the same local check less often and for a shorter break
  (cadence × 1.6, duration × 0.75); the low tier runs no break at all.
- The break point is the outer aisle behind the desk row, clear of the desks,
  the chief and the room equipment. `staffRouteFor(room, fromX, fromZ, toX,
  toZ)` keeps the route inside the room and detours through the outer or
  corridor-side aisle when the direct line would cross a desk.
- While a person walks to the break point or back, the walk is the ordinary
  route (through doors and the hall, never a wall); when seated at the desk,
  the existing chair and clip remain.

### Configuration

`window.oneRoom.setStaffActivity(false)` switches the local breaks off and
`setStaffActivity(true)` switches them back on. The current state is reported by
`window.oneRoom.staff()` and `window.oneRoom.stats().staff`:

```
{ enabled, count, people: [{ id, profile, behavior, errand, moving, seated,
position }] }
```

Reduced motion (`prefers-reduced-motion`) and the Low quality tier disable
breaks without changing any real work state.

## 3. Room-specific assignments

A department head stands at the head position of its room and owns the
department's approvals. Each task employee belongs to its own room and sits at
its real desk; `profile.taskId` and `profile.taskStatus` carry the task the
mission is running or completed. The room assignment is always derived from
`world.actors[].dept` and `world.rooms`. Nobody is placed in a room that has no
real work.

## 4. Performance

- No three.js import in `staff.js`: it is pure JavaScript and can run in
  `node:test` without a browser.
- No network call, no timer per employee, no cloud inference and no storage.
- One deterministic arithmetic check per actor per frame; a break exists only
  during a short real window.
- Low tier skips local breaks; medium runs fewer; reduced motion stays seated.
- No new geometry, material, light or shadow is added by this work.

## 5. Tests

`tests/campus-agents.test.js` checks:

- one reusable profile for every real actor, matching its department, role, duty,
  task, status and recorded cost;
- working employees and waiting leads keep their real activity and take no break;
- an idle employee with a completed task has a deterministic break at the outer
  aisle, with the real department labels;
- reduced motion, the Low tier and the founder switch suppress breaks, and the
  medium tier runs fewer, shorter windows;
- the route stays inside the room and avoids desks when the direct line is clear;
- `room.js` wires the profiles, route and switch, while `world.js` is unchanged.

Real-browser evidence is captured by the campus acceptance run in
`.github/workflows/campus-acceptance.yml`.
