import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, buildWorld, hqLayout } from '../server/hq.js';
import {
  STAFF_DEPARTMENTS,
  staffAssignments,
  staffBehaviorFor,
  staffPoint,
  staffProfileFor,
  staffRouteFor,
} from '../public/room/staff.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

function mission(overrides = {}) {
  return {
    id: 'msn_staff',
    title: 'Staff venture',
    prompt: 'build a booking system for dental clinics',
    status: 'EXECUTING',
    phase: 'build',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    chat: [],
    tasks: {},
    agentRuns: [],
    ...overrides,
  };
}

const staffMission = mission({
  tasks: {
    'T-engineering': {
      id: 'T-engineering',
      moduleId: 'platform',
      title: 'Build the HTTP application foundation',
      status: 'RUNNING',
      role: 'backend',
      roleName: 'Backend engineer',
    },
    'T-research': {
      id: 'T-research',
      moduleId: 'research',
      title: 'Market research with sources',
      status: 'COMPLETED',
      role: 'researcher',
      roleName: 'Market analyst',
      evidence: { files: [{ path: 'docs/market_map.json' }], filesChanged: 1 },
    },
    'T-finance': {
      id: 'T-finance',
      moduleId: 'finance',
      title: 'Pricing model and unit economics',
      status: 'QUEUED',
      role: 'finance',
      roleName: 'Finance analyst',
    },
  },
  venture: {
    approval: {
      required: true,
      question: 'How should I continue?',
      proposal: 'A booking system for one clinic',
      acceptLabel: 'Build the differentiated option',
      keepLabel: 'Build my idea as it is',
      decision: null,
    },
  },
});

test('every real actor has a reusable profile from its department and task', () => {
  assert.equal(Object.keys(STAFF_DEPARTMENTS).length, 13);
  assert.deepEqual(Object.keys(STAFF_DEPARTMENTS), DEPARTMENTS.map((department) => department.id));
  const world = buildWorld(staffMission);
  const rooms = hqLayout().rooms;
  assert.ok(world.actors.length >= 6, 'the mission has real employees and leads');
  for (const actor of world.actors) {
    const room = rooms.find((item) => item.id === actor.dept) || null;
    const profile = staffProfileFor(actor, room);
    assert.ok(profile, `${actor.id} has a profile`);
    assert.equal(profile.id, actor.id);
    assert.equal(profile.name, actor.name);
    assert.equal(profile.dept, actor.dept);
    assert.equal(profile.role, actor.role);
    assert.equal(profile.taskId, actor.taskId || null);
    assert.equal(profile.taskStatus, actor.taskStatus || '');
    assert.equal(profile.cost, Number(actor.cost) || 0);
    assert.ok(profile.focus.length > 10);
    assert.ok(profile.title.length > 0);
    assert.ok(['lead', 'staff'].includes(profile.seniority));
    assert.ok(['head', 'workstation'].includes(profile.station));
  }
  const profiles = staffAssignments(world);
  assert.equal(profiles.length, world.actors.length);
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    world.actors.map((actor) => actor.id),
  );
  assert.equal(staffProfileFor(null), null);
  assert.equal(staffAssignments(null).length, 0);
});

test('an employee at work or a waiting lead keeps its real activity and takes no break', () => {
  const world = buildWorld(staffMission);
  const worker = world.actors.find((actor) => actor.dept === 'engineering' && actor.role !== 'chief');
  assert.ok(worker);
  const working = staffBehaviorFor(worker, world, {
    now: 1000,
    quality: 'high',
    connected: true,
    reduced: false,
  });
  assert.equal(working.activity, 'coding');
  assert.equal(working.behavior.kind, 'working');
  assert.equal(working.errand, null, 'a working employee stays at the workstation');
  assert.equal(working.profile.id, worker.id);

  const chief = world.actors.find((actor) => actor.id === 'chief_strategy');
  assert.ok(chief);
  const lead = staffBehaviorFor(chief, world, { now: 1000 });
  assert.equal(lead.profile.seniority, 'lead');
  assert.equal(lead.behavior.kind, 'lead');
  assert.equal(lead.errand, null, 'a lead waits at the founder desk, never on a break');

  const offline = staffBehaviorFor(worker, world, { now: 1000, connected: false });
  assert.equal(offline.activity, 'offline');
  assert.equal(offline.behavior.kind, 'offline');
  assert.equal(offline.errand, null, 'offline never walks');
  assert.equal(staffBehaviorFor(null, null).behavior.kind, 'offline');
});

test('an idle employee with a completed task takes a deterministic local break at the outer aisle', () => {
  const world = buildWorld(staffMission);
  const idle = world.actors.find((actor) => actor.dept === 'research' && actor.role !== 'chief');
  assert.ok(idle);
  assert.equal(idle.state, 'idle');
  assert.equal(idle.taskStatus, 'COMPLETED');
  const room = hqLayout().rooms.find((item) => item.id === 'research');
  const point = staffPoint(room);
  assert.ok(Math.abs(point[0] - room.x) <= room.w / 2);
  assert.ok(Math.abs(point[2] - room.z) <= room.d / 2);
  assert.equal(point[1], 0);
  const north = room.side === 'north';
  const deskZ = room.desks[0][2];
  assert.ok(north ? point[2] < deskZ : point[2] > deskZ, 'the break point is behind the desk row');

  let active = null;
  let activeNow = null;
  for (let now = 0; now <= 200000; now += 100) {
    const behavior = staffBehaviorFor(idle, world, {
      now,
      quality: 'high',
      connected: true,
      reduced: false,
      enabled: true,
    });
    if (behavior.errand) {
      active = behavior;
      activeNow = now;
      break;
    }
  }
  assert.ok(active, 'the idle employee has a real break window');
  assert.equal(active.behavior.kind, 'break');
  assert.equal(active.behavior.local, true);
  assert.equal(active.errand.activity, 'waiting');
  assert.deepEqual(active.errand.point, point);
  assert.equal(active.errand.label, STAFF_DEPARTMENTS.research.label);
  assert.equal(active.errand.labelFa, STAFF_DEPARTMENTS.research.labelFa);
  assert.ok(active.errand.remainingMs > 0 && active.errand.remainingMs <= active.errand.durationMs);
  assert.equal(active.errand.id, `${idle.id}:break`);

  const again = staffBehaviorFor(idle, world, {
    now: activeNow,
    quality: 'high',
    connected: true,
    reduced: false,
    enabled: true,
  });
  assert.deepEqual(again, active, 'the same state and time always give the same break');
});

test('reduced motion, Low tier and the founder switch suppress the break', () => {
  const world = buildWorld(staffMission);
  const idle = world.actors.find((actor) => actor.dept === 'research' && actor.role !== 'chief');
  const find = (options) => {
    for (let now = 0; now <= 200000; now += 100) {
      const behavior = staffBehaviorFor(idle, world, { now, ...options });
      if (behavior.errand) return behavior;
    }
    return null;
  };
  assert.equal(find({ quality: 'high', reduced: true }), null, 'reduced motion stays seated');
  assert.equal(find({ quality: 'low', reduced: false }), null, 'Low tier keeps fewer local updates');
  assert.equal(find({ quality: 'high', enabled: false }), null, 'the founder can switch activity off');

  const high = staffBehaviorFor(idle, world, { now: 0, quality: 'high' });
  const medium = staffBehaviorFor(idle, world, { now: 0, quality: 'medium' });
  const low = staffBehaviorFor(idle, world, { now: 0, quality: 'low' });
  assert.ok(medium.behavior.cadenceMs > high.behavior.cadenceMs, 'medium has fewer windows on a lower tier');
  assert.ok(medium.behavior.durationMs < high.behavior.durationMs, 'a medium break is shorter');
  assert.equal(low.behavior.cadenceMs, 0);
  assert.equal(high.behavior.local, true, 'nothing here calls a server or a model');
});

test('the route stays inside the room and avoids desks when the direct line is clear', () => {
  const room = hqLayout().rooms.find((item) => item.id === 'engineering');
  assert.ok(room);
  const north = room.side === 'north';
  const back = north ? -1 : 1;
  const desk = room.desks[2];
  const chairX = desk[0];
  const chairZ = desk[2] + back * 0.62;
  const breakPoint = staffPoint(room);
  const direct = staffRouteFor(room, chairX, chairZ, breakPoint[0], breakPoint[2]);
  assert.deepEqual(direct, [[chairX, chairZ], [breakPoint[0], breakPoint[2]]], 'the chair to the outer aisle is clear');
  for (const [x, z] of direct) {
    assert.ok(Math.abs(x - room.x) <= room.w / 2 + 0.01);
    assert.ok(Math.abs(z - room.z) <= room.d / 2 + 0.01);
  }

  // A line through the desk row takes the aisle instead of the direct segment.
  const fromZ = desk[2] - back * 1.0;
  const toZ = desk[2] + back * 1.5;
  const detour = staffRouteFor(room, desk[0], fromZ, desk[0], toZ);
  assert.ok(detour.length >= 4, 'a blocked direct line is routed around the desks');
  assert.ok(detour.length > direct.length);
  assert.deepEqual(detour[0], [desk[0], fromZ]);
  assert.deepEqual(detour[detour.length - 1], [desk[0], toZ]);
  for (const [x, z] of detour) {
    assert.ok(Math.abs(x - room.x) <= room.w / 2 + 0.01);
    assert.ok(Math.abs(z - room.z) <= room.d / 2 + 0.01);
  }
  assert.deepEqual(staffRouteFor(null, 1, 2, 3, 4), [[1, 2], [3, 4]]);
});

test('the room client uses the profiles and local behavior without touching the shared world', async () => {
  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes("from './staff.js'"), 'room.js imports the employee model');
  assert.ok(room.includes('staffBehaviorFor(data, world'), 'the room asks for the local behavior');
  assert.ok(room.includes('staffRouteFor(room, group.position.x'), 'the room routes the local break');
  assert.ok(room.includes('state.staffActivity !== false'), 'the founder switch is respected');
  assert.ok(room.includes('built.erranding = errandActive'));
  assert.ok(room.includes('staffProfileFor(actor, room)'), 'the work card shows the real profile');
  assert.ok(room.includes('setStaffActivity(enabled)'), 'the local activity can be configured');
  assert.ok(room.includes('window.oneRoom ='));
  const world = await fsp.readFile(path.join(root, 'public', 'room', 'world.js'), 'utf8');
  assert.ok(!world.includes('campus-staff'), 'the shared scene engine was not edited for employees');
  const staff = await fsp.readFile(path.join(root, 'public', 'room', 'staff.js'), 'utf8');
  assert.ok(!/fetch\(|https?:\/\//.test(staff), 'the employee behavior is pure and local');
});
