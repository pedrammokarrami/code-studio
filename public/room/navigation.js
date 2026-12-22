/* ONE ROOM — the NPC navigation rules (Mission 04: proven game AI).
 *
 * Pure rules only: no three.js and no recast-navigation import, so node:test
 * can check every one of them without a browser or WebAssembly. The navigation
 * mesh is built from the real scene by recast-navigation-js (MIT, 0.44.0) in
 * room.js; this module says which of the scene's meshes are the floor, walls
 * and furniture that mesh is built from, how fast an agent walks and turns,
 * when it has arrived, and what its behavior is.
 */

/**
 * The navigation budget of one quality tier. The navigation mesh is generated
 * once and navigated on the CPU (Detour crowd), so the tiers only trade the
 * mesh's voxel size and the agent's speed: a phone uses a coarser mesh (fewer
 * voxels to build and search), a desktop a finer one that hugs the furniture.
 * No tier is without navigation: every tier has a mesh and a crowd.
 */
export const NAV_TIERS = Object.freeze({
  low: Object.freeze({
    cellSize: 0.2,
    cellHeight: 0.1,
    agentRadius: 0.28,
    agentHeight: 1.8,
    agentMaxClimb: 0.3,
    agentMaxSlope: 42,
    walkSpeed: 1.3,
    turnRate: 4.5,
    arrivalRadius: 0.62,
    slowRadius: 0.9,
    separation: 1.4,
    collisionQueryRange: 1.4,
    pathOptimizationRange: 4,
    maxAgents: 24,
    maxAgentRadius: 0.7,
  }),
  medium: Object.freeze({
    cellSize: 0.18,
    cellHeight: 0.1,
    agentRadius: 0.26,
    agentHeight: 1.8,
    agentMaxClimb: 0.3,
    agentMaxSlope: 44,
    walkSpeed: 1.35,
    turnRate: 5,
    arrivalRadius: 0.62,
    slowRadius: 0.85,
    separation: 1.4,
    collisionQueryRange: 1.4,
    pathOptimizationRange: 4,
    maxAgents: 24,
    maxAgentRadius: 0.7,
  }),
  high: Object.freeze({
    cellSize: 0.16,
    cellHeight: 0.1,
    agentRadius: 0.24,
    agentHeight: 1.8,
    agentMaxClimb: 0.3,
    agentMaxSlope: 45,
    walkSpeed: 1.4,
    turnRate: 5.5,
    arrivalRadius: 0.62,
    slowRadius: 0.8,
    separation: 1.4,
    collisionQueryRange: 1.4,
    pathOptimizationRange: 4,
    maxAgents: 24,
    maxAgentRadius: 0.7,
  }),
});

/** One tier's navigation budget, Low when the name is unknown. */
export function navParams(level) {
  return NAV_TIERS[level] || NAV_TIERS.low;
}

/**
 * The meshes of the real scene the navigation mesh is built from: the walkable
 * floor, the room and corridor walls, the glass fronts (with their real door
 * openings), the columns and the furniture (desks, chairs, sofas, plants, the
 * founder's desk). Everything else is left out on purpose, because it is not a
 * solid the people walk around:
 *   - the additive light cones, halos, pendant cords and lamp glows (no volume),
 *   - the contact shadow quads and carpet planes laid at floor height,
 *   - the monitors' screens, signs, art and boards hung on the walls,
 *   - the ceiling and the night city (above and outside the walk).
 * `object` is a three.js Mesh (or anything shaped like one).
 */
const NAV_BATCH_KEYS = new Set(['wall', 'glass', 'alu', 'concrete', 'walnut', 'darkWood', 'steel', 'chair', 'ceramic']);

export function isNavSource(object) {
  if (!object || typeof object !== 'object') return false;
  if (object.isMesh !== true) return false;
  if (object.isSkinnedMesh || object.isInstancedMesh) return false;
  if (object.visible === false) return false;
  const name = String(object.name || '');
  if (name.startsWith('pick:')) return false;
  const userData = object.userData || {};
  if (userData.kind === 'actor' || userData.kind === 'delivery' || userData.kind === 'room') return false;
  if (name === 'floor') return true;
  if (!name.startsWith('batch:')) return false;
  return NAV_BATCH_KEYS.has(name.slice('batch:'.length));
}

/** The shortest signed turn from one facing to another, in radians. */
export function wrapAngle(angle) {
  let value = Number(angle) || 0;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

/** The angle between two facings (|wrap|), 0..π. */
export function angleBetween(fromYaw, toYaw) {
  return Math.abs(wrapAngle((Number(toYaw) || 0) - (Number(fromYaw) || 0)));
}

/**
 * The next facing: a body turns toward its direction at a real turn rate
 * (radians per second), never snapping: `turnRate` 4.5 rad/s turns around in
 * 0.7 s, the pace of a person turning on the spot.
 */
export function turnStep(currentYaw, targetYaw, dt, turnRate = 5) {
  const difference = wrapAngle((Number(targetYaw) || 0) - (Number(currentYaw) || 0));
  const rate = Number.isFinite(turnRate) && turnRate > 0 ? turnRate : 5;
  const step = Math.min(Math.abs(difference), Math.max(0, Number(dt) || 0) * rate);
  return (Number(currentYaw) || 0) + Math.sign(difference) * step;
}

/**
 * How much of its walk speed a body keeps while it faces `angle` away from the
 * direction it is walking: 1 when it faces within a quarter turn (≤ 30°), 0 when
 * it has to turn more than 70° first, and a smooth ramp between. An agent that
 * must turn around turns on the spot (speed 0) before it walks, so it never
 * slides sideways.
 */
export function headingFactor(angle) {
  const value = Math.abs(Number(angle) || 0);
  const inner = Math.PI / 6;
  const outer = Math.PI / 2 - 0.35;
  if (value <= inner) return 1;
  if (value >= outer) return 0;
  return Math.round(((outer - value) / (outer - inner)) * 1000) / 1000;
}

/**
 * The speed factor for arriving at a destination `distance` away: 1 far from
 * it, slowing down inside `slowRadius`, and 0 inside the arrival radius, so an
 * agent stops at its destination instead of overshooting and walking back.
 */
export function arriveFactor(distance, { arrivalRadius = 0.62, slowRadius = 0.85 } = {}) {
  const value = Number(distance);
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value <= arrivalRadius) return 0;
  if (value >= slowRadius) return 1;
  return Math.round(((value - arrivalRadius) / Math.max(1e-6, slowRadius - arrivalRadius)) * 1000) / 1000;
}

/**
 * Where a person stands up to when it leaves a seat: `radius` in front of the
 * seat, in the direction the seat faces (the seat's yaw), so the navigation
 * agent starts on the walkable floor in front of the chair, never inside it.
 */
export function standPoint(anchor, radius = 0.55) {
  const x = Number(anchor?.x) || 0;
  const z = Number(anchor?.z) || 0;
  const yaw = Number(anchor?.yaw) || 0;
  const reach = Number.isFinite(radius) && radius > 0 ? radius : 0.55;
  return {
    x: Math.round((x - Math.sin(yaw) * reach) * 1000) / 1000,
    z: Math.round((z - Math.cos(yaw) * reach) * 1000) / 1000,
  };
}

/**
 * Whether an agent has reached the place it was sent to: on the floor at the
 * stand point of a seat (0.55 m in front of the chair), or at the anchor
 * itself when it is not a seat. It is read from the real position, never from
 * one state flag: a Detour agent that already reached its target can still
 * report WALKING, and one that is turning on the spot reports WALKING too.
 */
export function atStand(anchor, position, tolerance = 0.4) {
  if (!anchor || !position) return false;
  const x = Number(anchor.x);
  const z = Number(anchor.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const target = anchor.seated ? standPoint(anchor) : { x, z };
  const distance = Math.hypot(target.x - (Number(position.x) || 0), target.z - (Number(position.z) || 0));
  const reach = Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0.4;
  return distance <= reach;
}

/**
 * The anchor an actor keeps: its desk seat (or its waiting spot) for its room.
 */
export function anchorOf(actor, place, fallback = { x: 0, z: 0 }) {
  const x = Number(place?.x);
  const z = Number(place?.z);
  if (Number.isFinite(x) && Number.isFinite(z)) {
    return {
      x,
      z,
      yaw: Number(place?.yaw) || 0,
      seated: Boolean(place?.seated),
      id: String(actor?.id || actor?.dept || 'actor'),
    };
  }
  const at = Array.isArray(actor?.at) ? actor.at : null;
  const ax = at && Number.isFinite(Number(at[0])) ? Number(at[0]) : Number(fallback.x) || 0;
  const az = at && Number.isFinite(Number(at[2])) ? Number(at[2]) : Number(fallback.z) || 0;
  return { x: ax, z: az, yaw: 0, seated: false, id: String(actor?.id || 'actor') };
}

/**
 * The behavior an NPC is in, from its real state — nothing invented:
 *   'offline'  the connection is down: it stands still where the last real
 *              state put it
 *   'seated'   it is at its desk seat, working (or idle at the desk)
 *   'meeting'  it waits on the founder in the arc, or gathers at a meeting
 *   'walking'  it is on its way to its anchor
 *   'standing' it is at its anchor, on its feet (a department head, the founder)
 */
export function behaviorOf({ online = true, moving = false, seated = false, anchorSeated = false, waiting = false } = {}) {
  if (!online) return 'offline';
  if (moving) return 'walking';
  if (waiting) return 'meeting';
  if (seated && anchorSeated) return 'seated';
  if (seated) return 'seated';
  return 'standing';
}

/** How much two agents of `radius` overlap: 0 when they are clear, < 1 when not. */
export function overlapOf(one, other, radius = 0.24) {
  if (!one || !other) return 0;
  const distance = Math.hypot((Number(one.x) || 0) - (Number(other.x) || 0), (Number(one.z) || 0) - (Number(other.z) || 0));
  const reach = radius * 2;
  if (!(reach > 0)) return 0;
  return distance >= reach ? 0 : Math.round((1 - distance / reach) * 1000) / 1000;
}

/** Whether the development-only navigation debug view is asked for in a query. */
export function debugEnabled(search = '') {
  const text = String(search || '');
  return /(?:^|[?&])debug=nav(?:&|$)/.test(text) || /(?:^|[?&])nav=debug(?:&|$)/.test(text);
}

/**
 * Whether the page navigates on the recast-navigation mesh or falls back to the
 * hall waypoints. `available` is whether the WASM module initialised and built
 * a mesh from at least one real source; otherwise the mode is the fallback with
 * the exact reason, so a silent fallback is never mistaken for Recast.
 */
export function navigationMode({ available = false, sources = 0, error = null } = {}) {
  if (available && Number(sources) > 0) return { mode: 'recast', fallback: false, reason: 'ready', error: null };
  if (available) {
    return { mode: 'waypoints', fallback: true, reason: 'no-sources', error: error || 'no floor or wall geometry in the scene' };
  }
  return { mode: 'waypoints', fallback: true, reason: 'wasm-unavailable', error: error || 'the navigation mesh failed' };
}
