import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NAV_TIERS,
  anchorOf,
  angleBetween,
  arriveFactor,
  atStand,
  behaviorOf,
  debugEnabled,
  headingFactor,
  isNavSource,
  navParams,
  navigationMode,
  overlapOf,
  standPoint,
  turnStep,
  wrapAngle,
} from '../public/room/navigation.js';

test('every tier has its own navigation budget, and no tier is left without a crowd', () => {
  const low = navParams('low');
  const medium = navParams('medium');
  const high = navParams('high');
  for (const tier of [low, medium, high]) {
    assert.ok(tier.cellSize >= 0.1 && tier.cellSize <= 0.4, 'the mesh voxel is a real walkable size');
    assert.ok(tier.cellHeight >= 0.05 && tier.cellHeight <= 0.3);
    assert.ok(tier.agentRadius >= 0.18 && tier.agentRadius * 2 < 1.25, 'a person fits the 1.25 m real doorway');
    assert.equal(tier.agentHeight, 1.8, 'every tier walks a real human height');
    assert.ok(tier.agentMaxClimb >= 0.3, 'the 5 cm door rail is a climbable step');
    assert.ok(tier.walkSpeed >= 0.9 && tier.walkSpeed <= 1.8, 'a human walking speed, never a run or a crawl');
    assert.ok(tier.turnRate >= 2 && tier.turnRate <= 10, 'a real turn rate, not a snap');
    assert.ok(tier.maxAgents >= 11, 'the 11 existing actors always have an agent');
    assert.ok(tier.separation >= 1, 'the crowd keeps two people apart');
  }
  assert.ok(low.cellSize > medium.cellSize && medium.cellSize >= high.cellSize, 'a phone searches a coarser mesh than a desktop');
  assert.ok(low.walkSpeed <= high.walkSpeed);
  assert.deepEqual(navParams('unknown'), low, 'an unknown tier falls back to Low');
  assert.deepEqual(navParams(undefined), low);
  assert.ok(Object.isFrozen(NAV_TIERS.high));
});

test('the mesh is built only from the real floor, walls and furniture, never from light or shadow geometry', () => {
  assert.equal(isNavSource({ isMesh: true, name: 'floor' }), true, 'the real floor is walkable');
  for (const key of ['wall', 'glass', 'alu', 'concrete', 'walnut', 'darkWood', 'steel', 'chair', 'ceramic']) {
    assert.equal(isNavSource({ isMesh: true, name: `batch:${key}` }), true, `${key} is a real obstacle in the mesh`);
  }
  for (const key of ['cone', 'contact', 'carpet', 'pendant', 'lampWarm', 'screen', 'cloth', 'white', 'art', 'board', 'black', 'leaf']) {
    assert.equal(isNavSource({ isMesh: true, name: `batch:${key}` }), false, `${key} is light, shadow or decoration, not a solid`);
  }
  assert.equal(isNavSource({ isMesh: true, name: 'ceiling' }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'city' }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'pick:rooms' }), false, 'the pick planes are invisible, not the floor');
  assert.equal(isNavSource({ isMesh: true, name: 'floor', isSkinnedMesh: true }), false, 'the people are not the building');
  assert.equal(isNavSource({ isMesh: true, name: 'floor', isInstancedMesh: true }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'floor', visible: false }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'floor', userData: { kind: 'actor', id: 'x' } }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'floor', userData: { kind: 'delivery', id: 'x' } }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'floor', userData: { kind: 'room', id: 'x' } }), false);
  assert.equal(isNavSource({ isMesh: true, name: 'batch:unknownKey' }), false);
  assert.equal(isNavSource({ name: 'floor' }), false, 'a non-mesh object is not a source');
  assert.equal(isNavSource(null), false);
  assert.equal(isNavSource(undefined), false);
});

test('a body turns toward its direction at a real turn rate before it walks', () => {
  assert.equal(wrapAngle(0), 0);
  assert.ok(Math.abs(wrapAngle(Math.PI * 3) - Math.PI) < 1e-9);
  assert.ok(Math.abs(wrapAngle(-Math.PI * 3) - -Math.PI) < 1e-9);
  assert.ok(Math.abs(angleBetween(0, Math.PI / 2) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(angleBetween(Math.PI / 2, 0) - Math.PI / 2) < 1e-9, 'the angle is the same both ways');

  // Facing the walk direction: full speed. Turned right around: stop and turn.
  assert.equal(headingFactor(0), 1);
  assert.equal(headingFactor(Math.PI / 6), 1, 'a quarter turn or less walks on at full speed');
  assert.equal(headingFactor(Math.PI / 2), 0, 'a right angle has to turn first, so speed is 0');
  assert.equal(headingFactor(Math.PI), 0);
  const mid = headingFactor(0.9);
  assert.ok(mid > 0 && mid < 1, 'between 30° and 70° the speed ramps down');

  // 5 rad/s for a quarter second turns at most 1.25 rad, never snapping round.
  const first = turnStep(0, Math.PI, 0.25, 5);
  assert.ok(Math.abs(first - 1.25) < 1e-9, 'toward the target at the real rate');
  assert.ok(Math.abs(turnStep(1.25, Math.PI, 0.25, 5) - 2.5) < 1e-9);
  assert.ok(Math.abs(turnStep(2.5, Math.PI, 0.25, 5) - Math.PI) < 1e-9, 'it never overshoots the target');
  assert.ok(Math.abs(turnStep(0, -Math.PI / 2, 0.1, 5) - -0.5) < 1e-9, 'it turns the short way, not the long way');
  assert.equal(turnStep(0, 0, 1, 5), 0);
  assert.equal(turnStep(0, 1, 0, 5), 0, 'no frame time, no turn');
  assert.equal(turnStep(0, 1, 1, 0), 1, 'a missing turn rate falls back to 5 rad/s');
  // A half turn at 5 rad/s takes a real 0.63 s, not one frame.
  let yaw = 0;
  let frames = 0;
  while (Math.abs(wrapAngle(Math.PI - yaw)) > 1e-9 && frames < 200) {
    yaw = turnStep(yaw, Math.PI, 1 / 60, 5);
    frames += 1;
  }
  assert.ok(frames >= 30 && frames <= 40, `${frames} frames at 60 fps to turn around (${(frames / 60).toFixed(2)} s)`);
});

test('an agent stops accurately at its destination instead of overshooting', () => {
  assert.equal(arriveFactor(2), 1, 'far away it walks at full speed');
  assert.equal(arriveFactor(0.85), 1);
  assert.equal(arriveFactor(0.62), 0, 'inside the arrival radius it stops');
  assert.equal(arriveFactor(0.3), 0);
  assert.equal(arriveFactor(0), 0);
  assert.equal(arriveFactor(-1), 0);
  assert.ok(arriveFactor(0.7) > 0 && arriveFactor(0.7) < 1, 'inside the slow radius it slows');
  assert.ok(arriveFactor(0.7) < arriveFactor(0.8), 'the closer it is, the slower it goes');
  assert.ok(Math.abs(arriveFactor(0.74) - 0.522) < 1e-9);
  assert.equal(arriveFactor(1, { arrivalRadius: 0.5, slowRadius: 0.5 }), 1);
  assert.equal(arriveFactor(0.4, { arrivalRadius: 0.5, slowRadius: 0.5 }), 0);
  assert.equal(arriveFactor(Number.NaN), 0);
  assert.equal(arriveFactor(0.5, { arrivalRadius: 0.62, slowRadius: 0.6 }), 0, 'an inverted radius still stops, never goes negative');
});

test('a seat’s stand point is on the floor in front of the chair, never inside it', () => {
  // The north rooms sit at yaw 0, their desk is behind the seat (+z) and the
  // door is at -z: the stand point is 0.55 m toward the door.
  const north = standPoint({ x: -18.6, z: -5.02, yaw: 0 });
  assert.equal(north.x, -18.6);
  assert.ok(Math.abs(north.z - -5.57) < 1e-9);
  // The south rooms face the other way (yaw π).
  const south = standPoint({ x: 0, z: 5.02, yaw: Math.PI });
  assert.ok(Math.abs(south.x) < 1e-9);
  assert.ok(Math.abs(south.z - 5.57) < 1e-9);
  // 0.55 m from the seat is outside the 0.5 m wide chair (half depth 0.26)
  // and leaves the 0.24 m agent radius clear of it.
  const chairEdge = 0.26;
  assert.ok(0.55 - chairEdge > 0.24, 'the agent stands clear of the chair, never inside it');
  assert.ok(Math.abs(standPoint({ x: 1, z: 2, yaw: 0 }, 0).z - 1.45) < 1e-9, 'a missing radius falls back to 0.55');
  assert.ok(Math.abs(standPoint({ x: 0, z: 0, yaw: 0 }).z - -0.55) < 1e-9);
  assert.ok(Math.abs(standPoint({ x: 0, z: 0, yaw: 0 }, 1).z - -1) < 1e-9);
  assert.equal(standPoint(null).x, 0);
  assert.equal(standPoint(null).z, -0.55);
});

test('every NPC keeps its own anchor, and the anchor stays where it was put', () => {
  const seat = { x: 6.2, z: -5.02, yaw: 0, seated: true };
  const first = anchorOf({ id: 'a1', dept: 'strategy' }, seat);
  const again = anchorOf({ id: 'a1', dept: 'strategy' }, seat);
  assert.deepEqual(first, again, 'the same seat gives the same anchor');
  assert.equal(first.id, 'a1');
  assert.equal(first.x, 6.2);
  assert.equal(first.z, -5.02);
  assert.equal(first.seated, true);
  assert.equal(first.yaw, 0);

  // A person with no room seat keeps the position the server reports for it.
  const reported = anchorOf({ id: 'a2', at: [-3.5, 0, 1.25] }, null);
  assert.equal(reported.x, -3.5);
  assert.equal(reported.z, 1.25);
  assert.equal(reported.seated, false);
  assert.equal(reported.id, 'a2');
  const fallback = anchorOf({ id: 'a3' }, null, { x: 4, z: 2 });
  assert.equal(fallback.x, 4);
  assert.equal(fallback.z, 2);
  // The anchor is the seat the world gives, not the wandering position.
  const atDesk = anchorOf({ id: 'a4', at: [9, 0, 9] }, { x: 1, z: 1, yaw: Math.PI, seated: true });
  assert.equal(atDesk.x, 1);
  assert.equal(atDesk.z, 1);
  assert.equal(atDesk.seated, true);
});

test('two NPCs keep their distance instead of standing inside one another', () => {
  const radius = 0.24;
  assert.equal(overlapOf({ x: 0, z: 0 }, { x: 0.48, z: 0 }, radius), 0, 'just touching is clear');
  assert.equal(overlapOf({ x: 0, z: 0 }, { x: 1, z: 0 }, radius), 0);
  assert.equal(overlapOf({ x: 0, z: 0 }, { x: 0, z: 0 }, radius), 1, 'the same point overlaps completely');
  assert.ok(Math.abs(overlapOf({ x: 0, z: 0 }, { x: 0.3, z: 0 }, radius) - 0.375) < 1e-9);
  assert.ok(Math.abs(overlapOf({ x: 1, z: 1 }, { x: 1.24, z: 1.24 }, radius) - 0.293) < 1e-9, 'the diagonal is a real distance');
  assert.equal(overlapOf(null, { x: 0, z: 0 }, radius), 0);
  assert.equal(overlapOf({ x: 0, z: 0 }, { x: 0, z: 0 }, 0), 0);
  // Neighbouring desks are 1.75 m apart, so two seated people are clear.
  assert.equal(overlapOf({ x: -1.75, z: 0 }, { x: 0, z: 0 }, radius), 0);
});

test('a failed WebAssembly init reports the exact fallback, never as Recast', () => {
  const ready = navigationMode({ available: true, sources: 42 });
  assert.equal(ready.mode, 'recast');
  assert.equal(ready.fallback, false);
  assert.equal(ready.reason, 'ready');
  assert.equal(ready.error, null);

  const noWasm = navigationMode({ available: false, error: 'WebAssembly.instantiate(): CompileError: invalid function' });
  assert.equal(noWasm.mode, 'waypoints');
  assert.equal(noWasm.fallback, true);
  assert.equal(noWasm.reason, 'wasm-unavailable');
  assert.equal(noWasm.error, 'WebAssembly.instantiate(): CompileError: invalid function', 'the exact cause is kept');

  const noSources = navigationMode({ available: true, sources: 0, error: 'no floor or wall geometry in the scene' });
  assert.equal(noSources.mode, 'waypoints');
  assert.equal(noSources.fallback, true);
  assert.equal(noSources.reason, 'no-sources');

  const none = navigationMode();
  assert.equal(none.mode, 'waypoints');
  assert.equal(none.fallback, true);
  assert.equal(none.reason, 'wasm-unavailable');
  assert.equal(none.error, 'the navigation mesh failed');
});

test('the behavior state is read from the real state, and debug changes nothing else', () => {
  assert.equal(behaviorOf({ online: false }), 'offline', 'a cut connection stops the person, not a stale walk');
  assert.equal(behaviorOf({ online: false, moving: true, waiting: true }), 'offline');
  assert.equal(behaviorOf({ online: true, moving: true }), 'walking');
  assert.equal(behaviorOf({ online: true, waiting: true }), 'meeting');
  assert.equal(behaviorOf({ online: true, seated: true, anchorSeated: true }), 'seated');
  assert.equal(behaviorOf({ online: true, seated: true, anchorSeated: false }), 'seated');
  assert.equal(behaviorOf({ online: true }), 'standing');
  assert.equal(behaviorOf(), 'standing');

  // The debug view is only the query's: off by default, on only for ?debug=nav.
  assert.equal(debugEnabled(''), false);
  assert.equal(debugEnabled('?mission=msn_1'), false);
  assert.equal(debugEnabled('?debug=nav'), true);
  assert.equal(debugEnabled('?mission=msn_1&debug=nav'), true);
  assert.equal(debugEnabled('?debug=nav&mission=msn_1'), true);
  assert.equal(debugEnabled('?nav=debug'), true);
  assert.equal(debugEnabled('?debug=navx'), false);
  assert.equal(debugEnabled('?debug=other'), false);
  assert.equal(debugEnabled(null), false);
  // The behavior reads the same with or without the debug flag: it is not an input.
  const state = { online: true, moving: true };
  assert.equal(behaviorOf({ ...state, debug: true }), behaviorOf(state));
  assert.equal(behaviorOf({ ...state, debug: false }), behaviorOf(state));
});


test('arrival is read from the real position, so an agent already at its chair is seated', () => {
  const seat = { x: 6.2, z: -5.02, yaw: 0, seated: true };
  // The stand point of that seat is (6.2, -5.57): a Detour agent there has
  // arrived even while it still reports WALKING.
  assert.equal(atStand(seat, { x: 6.2, z: -5.57 }), true);
  assert.equal(atStand(seat, { x: 6.2, z: -5.4 }), true, 'inside the 0.4 m reach');
  assert.equal(atStand(seat, { x: 6.2, z: -5.02 }), false, 'at the chair itself is 0.55 m from the stand point');
  assert.equal(atStand(seat, { x: 6.2, z: -6.5 }), false, 'an agent not yet at its chair is not seated');
  assert.equal(atStand(seat, { x: 6.2, z: -5.57 }, 0.05), true);
  assert.equal(atStand(seat, { x: 6.2, z: -5.4 }, 0.1), false);
  // A standing place (a head or the founder's desk) is its own anchor.
  const standing = { x: 0, z: 1.5, yaw: 0, seated: false };
  assert.equal(atStand(standing, { x: 0.2, z: 1.5 }), true);
  assert.equal(atStand(standing, { x: 3, z: 1.5 }), false);
  assert.equal(atStand(null, { x: 0, z: 0 }), false);
  assert.equal(atStand(seat, null), false);
  assert.equal(atStand({ seated: true }, { x: 0, z: 0 }), false, 'an anchor with no position is never arrived at');
});
