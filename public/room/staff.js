/* Startup Campus — digital employees.
 *
 * Pure JavaScript (no THREE, no DOM, no cloud, no model call): every employee
 * is the real actor the server's world already carries. The profile is its
 * department, role, task and assignment; the behavior is a deterministic local
 * schedule read from that state, and an idle employee may take a short break
 * behind the desk row only while a task exists, the mission is running, the
 * connection is up, motion is not reduced and the tier is not Low.
 *
 * Nothing here changes the mission: it never invents an employee or a task,
 * never spends tokens and never asks a service for an answer.
 */

import { activityOf } from './activity.js';

export const STAFF_DEPARTMENTS = Object.freeze({
  strategy: { focus: 'Goal, decisions and budget', label: 'Step back from the decision table', labelFa: 'یک قدم عقب‌تر از میز تصمیم‌گیری', periodMs: 64000, durationMs: 4600 },
  research: { focus: 'Sources, market and competitors', label: 'Step back from the source bench', labelFa: 'یک قدم عقب‌تر از میز منابع', periodMs: 68000, durationMs: 4800 },
  product: { focus: 'Specification, journeys and scope', label: 'Step back from the prototype bench', labelFa: 'یک قدم عقب‌تر از میز نمونه‌سازی', periodMs: 60000, durationMs: 4400 },
  engineering: { focus: 'Build, tests and handover', label: 'Stretch behind the build rack', labelFa: 'کشش پشت رک ساخت', periodMs: 56000, durationMs: 4200 },
  design: { focus: 'Interface, design system and accessibility', label: 'Step back from the drafting table', labelFa: 'یک قدم عقب‌تر از میز طراحی', periodMs: 66000, durationMs: 4600 },
  marketing: { focus: 'Message, landing page and campaigns', label: 'Step back from the campaign screen', labelFa: 'یک قدم عقب‌تر از صفحهٔ کمپین', periodMs: 62000, durationMs: 4600 },
  sales: { focus: 'Leads, quotes and pipeline', label: 'Step back from the CRM terminal', labelFa: 'یک قدم عقب‌تر از پایانهٔ CRM', periodMs: 58000, durationMs: 4400 },
  finance: { focus: 'Model, pricing and unit economics', label: 'Step back from the ledger cabinet', labelFa: 'یک قدم عقب‌تر از کمد دفاتر', periodMs: 70000, durationMs: 4800 },
  legal: { focus: 'Terms, privacy and licences', label: 'Step back from the filing cabinet', labelFa: 'یک قدم عقب‌تر از کمد بایگانی', periodMs: 72000, durationMs: 4800 },
  support: { focus: 'Help centre, replies and triage', label: 'Step back from the headset station', labelFa: 'یک قدم عقب‌تر از ایستگاه هدست', periodMs: 60000, durationMs: 4400 },
  operations: { focus: 'Schedule, delivery and risks', label: 'Step back from the planning stand', labelFa: 'یک قدم عقب‌تر از پایهٔ برنامه‌ریزی', periodMs: 62000, durationMs: 4600 },
  creative: { focus: 'Images, video, logos and presentations', label: 'Step back from the studio light', labelFa: 'یک قدم عقب‌تر از نور استودیو', periodMs: 65000, durationMs: 4600 },
  data: { focus: 'Event schema, metrics and dashboards', label: 'Step back from the metrics board', labelFa: 'یک قدم عقب‌تر از تختهٔ شاخص', periodMs: 63000, durationMs: 4400 },
});

const DEFAULT_DEPARTMENT = { focus: 'The department’s real work', label: 'Stretch behind the desks', labelFa: 'کشش پشت میزها', periodMs: 62000, durationMs: 4500 };

/** A small deterministic hash, so the same employee always gets the same phase. */
function hashText(text) {
  let hash = 2166136261;
  const value = String(text || '');
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** The reusable profile of a real employee: read from the actor and its room. */
export function staffProfileFor(actor, room = null) {
  if (!actor || !actor.id) return null;
  const department = actor.dept || room?.id || 'engineering';
  const meta = STAFF_DEPARTMENTS[department] || DEFAULT_DEPARTMENT;
  const chief = actor.role === 'chief';
  return {
    id: actor.id,
    name: actor.name || actor.id,
    role: actor.role || 'employee',
    dept: department,
    departmentName: room?.name || department,
    departmentNameEn: room?.nameEn || department,
    title: chief ? (room?.nameEn ? `${room.nameEn} lead` : 'Department lead') : actor.name || actor.role || 'employee',
    duty: actor.duty || (chief ? room?.dutyEn || '' : ''),
    taskId: actor.taskId || null,
    taskStatus: actor.taskStatus || '',
    cost: Number(actor.cost) || 0,
    state: actor.state || 'idle',
    approvalId: actor.approvalId || null,
    seniority: chief ? 'lead' : 'staff',
    focus: meta.focus,
    station: chief ? 'head' : 'workstation',
    reduced: false,
  };
}

/** The profile of every real actor in the mission, in department order. */
export function staffAssignments(world) {
  if (!world) return [];
  const rooms = world.rooms || [];
  const out = [];
  for (const actor of world.actors || []) {
    const room = rooms.find((item) => item.id === actor.dept) || null;
    const profile = staffProfileFor(actor, room);
    if (profile) out.push(profile);
  }
  return out;
}

/** The point behind the desk row, in the outer aisle of the room. */
export function staffPoint(room) {
  if (!room) return null;
  const north = room.side === 'north';
  const back = north ? -1 : 1;
  const freeSide = north ? 1 : -1;
  const x = room.x + freeSide * 1.15;
  const z = room.z + back * (room.d / 2 - 0.95);
  return [Number(x.toFixed(3)), 0, Number(z.toFixed(3))];
}

function segmentsHitBox(fromX, fromZ, toX, toZ, minX, maxX, minZ, maxZ) {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  let t0 = 0;
  let t1 = 1;
  const checks = [
    [-dx, fromX - minX],
    [dx, maxX - fromX],
    [-dz, fromZ - minZ],
    [dz, maxZ - fromZ],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

/**
 * A route inside one room that never crosses a desk: the direct line when it is
 * clear, otherwise the shorter of the outer aisle and the corridor-side aisle.
 */
export function staffRouteFor(room, fromX, fromZ, toX, toZ) {
  if (!room) return [[fromX, fromZ], [toX, toZ]];
  const desks = Array.isArray(room.desks) ? room.desks : [];
  const blocked = desks.some((desk) =>
    segmentsHitBox(
      fromX,
      fromZ,
      toX,
      toZ,
      Number(desk[0]) - 1.04,
      Number(desk[0]) + 1.04,
      Number(desk[2]) - 0.49,
      Number(desk[2]) + 0.49,
    ),
  );
  if (!blocked) return [[fromX, fromZ], [toX, toZ]];
  const north = room.side === 'north';
  const back = north ? -1 : 1;
  const aisleZ = room.z + back * (room.d / 2 - 0.9);
  const innerZ = room.z - back * (room.d / 2 - 0.55);
  const via = (z) => [
    [fromX, fromZ],
    [fromX, z],
    [toX, z],
    [toX, toZ],
  ];
  const outer = via(aisleZ);
  const inner = via(innerZ);
  const length = (points) => {
    let total = 0;
    for (let index = 1; index < points.length; index += 1) {
      total += Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]);
    }
    return total;
  };
  return length(outer) <= length(inner) ? outer : inner;
}

/**
 * What one employee is doing now: its real activity, its deterministic local
 * behavior and, for an idle employee with a completed task, whether its short
 * break is active. No network, no model, no random state.
 *
 *   options: { now, quality, reduced, connected, enabled }
 *     `now`       milliseconds (the page's performance.now)
 *     `quality`   'high' | 'medium' | 'low'
 *     `reduced`   prefers-reduced-motion is on
 *     `connected` the journal is up
 *     `enabled`   the founder's configuration (default true)
 */
export function staffBehaviorFor(actor, world, options = {}) {
  const quality = ['high', 'medium', 'low'].includes(options.quality) ? options.quality : 'high';
  const connected = options.connected !== false;
  const reduced = Boolean(options.reduced);
  const enabled = options.enabled !== false;
  const now = Number.isFinite(options.now) ? Math.max(0, options.now) : 0;
  const activity = activityOf(actor, world, { connected });
  const room = world && Array.isArray(world.rooms) ? world.rooms.find((item) => item.id === actor?.dept) || null : null;
  const ownProfile = actor ? staffProfileFor(actor, room) : null;
  const meta = STAFF_DEPARTMENTS[actor?.dept] || DEFAULT_DEPARTMENT;
  const missionRunning = Boolean(world?.mission?.running);
  const idleEmployee =
    Boolean(actor) &&
    actor.role !== 'chief' &&
    !actor.approvalId &&
    actor.state === 'idle' &&
    activity === 'completed';
  const errandsAllowed = Boolean(enabled && connected && world && room && missionRunning && idleEmployee && !reduced && quality !== 'low');
  let behavior = {
    kind: !connected || !world || activity === 'offline' || activity === 'unknown'
      ? 'offline'
      : actor?.role === 'chief'
        ? 'lead'
        : activity === 'completed'
          ? 'idle'
          : 'working',
    activity,
    cadenceMs: 0,
    durationMs: 0,
    reduced,
    enabled,
    local: true,
  };
  let errand = null;
  if (errandsAllowed) {
    const cadence = Math.round(meta.periodMs * (quality === 'medium' ? 1.6 : 1));
    const duration = Math.round(meta.durationMs * (quality === 'medium' ? 0.75 : 1));
    const cycle = Math.max(1000, cadence + duration);
    const phase = hashText(`${actor.id}:${world?.mission?.id || ''}`) % cycle;
    const at = (now + phase) % cycle;
    behavior = {
      ...behavior,
      kind: 'idle',
      cadenceMs: cadence,
      durationMs: duration,
      periodMs: cadence,
      reduced: false,
    };
    if (at < duration) {
      const point = staffPoint(room);
      errand = {
        id: `${actor.id}:break`,
        label: meta.label,
        labelFa: meta.labelFa,
        point,
        at: Math.round(at),
        durationMs: duration,
        remainingMs: Math.round(duration - at),
        periodMs: cadence,
        activity: 'waiting',
      };
      behavior.kind = 'break';
    }
  } else if (reduced) {
    behavior.kind = behavior.kind === 'idle' ? 'idle' : behavior.kind;
  }
  return { profile: ownProfile, activity, behavior, errand, config: { enabled, quality, reduced, connected } };
}
