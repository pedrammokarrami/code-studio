import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, buildWorld, hqLayout } from '../server/hq.js';
import {
  ROOM_EQUIPMENT,
  STATION_KINDS,
  equipmentForRoom,
  hotspotsFor,
  parseStationId,
  resolveStation,
  stationLines,
  stationNote,
} from '../public/room/interactions.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

function mission(overrides = {}) {
  return {
    id: 'msn_station',
    title: 'Station venture',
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

const workMission = mission({
  tasks: {
    'T-engineering': {
      id: 'T-engineering',
      moduleId: 'platform',
      title: 'Build the HTTP application foundation',
      status: 'RUNNING',
      role: 'backend',
      roleName: 'Backend engineer',
      evidence: { files: [{ path: 'src/routes/health.js', bytes: 300 }], filesChanged: 1 },
    },
    'T-research': {
      id: 'T-research',
      moduleId: 'research',
      title: 'Market research with sources',
      status: 'COMPLETED',
      role: 'researcher',
      roleName: 'Market analyst',
      evidence: { files: [{ path: 'docs/market_map.json', bytes: 220 }], filesChanged: 1 },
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
  artifacts: [],
});

test('all thirteen rooms have six real station targets: three desks, meeting, equipment and display', () => {
  const rooms = hqLayout().rooms;
  const list = hotspotsFor(rooms);
  assert.equal(list.length, 13 * 6);
  assert.equal(new Set(list.map((item) => item.id)).size, 78);
  assert.equal(STATION_KINDS.length, 4);
  for (const room of rooms) {
    const mine = list.filter((item) => item.roomId === room.id);
    assert.equal(mine.length, 6, `${room.id} has six stations`);
    assert.equal(mine.filter((item) => item.kind === 'workstation').length, 3);
    for (const kind of ['meeting', 'equipment', 'display']) {
      assert.equal(mine.filter((item) => item.kind === kind).length, 1, `${room.id} has a ${kind} station`);
    }
    const parsed = mine.map((item) => parseStationId(item.id));
    assert.ok(parsed.every(Boolean), `${room.id} station ids parse`);
    assert.ok(mine.every((item) => item.at.every(Number.isFinite) && item.size.every((value) => value > 0)));
    assert.ok(mine.every((item) => item.label && item.labelFa));
  }
  assert.equal(hotspotsFor([]).length, 0);
  assert.equal(parseStationId('not-a-station'), null);
  assert.equal(parseStationId('strategy:unknown:0'), null);
});

test('every station is inside its room and on a real object', () => {
  for (const room of hqLayout().rooms) {
    const mine = hotspotsFor([room]);
    for (const station of mine) {
      assert.ok(Math.abs(station.at[0] - room.x) <= room.w / 2, `${station.id} is inside in x`);
      assert.ok(Math.abs(station.at[2] - room.z) <= room.d / 2, `${station.id} is inside in z`);
      assert.ok(station.at[1] > 0.5 && station.at[1] < 3.3);
      if (station.kind === 'workstation') {
        const desk = room.desks[station.index];
        assert.equal(station.at[0], desk[0]);
        assert.equal(station.at[2], desk[2]);
      }
      if (station.kind === 'meeting') {
        assert.equal(station.at[0], room.head[0]);
        assert.equal(station.at[2], room.head[2]);
      }
      if (station.kind === 'display') {
        assert.equal(station.at[0], room.door[0]);
        assert.equal(station.at[2], room.door[2]);
        assert.equal(station.at[1], 2.64);
      }
    }
  }
});

test('a workstation resolves to the real employee the mission placed at that desk', () => {
  const world = buildWorld(workMission);
  const id = 'engineering:workstation:0';
  const station = resolveStation(world, id);
  assert.ok(station);
  assert.equal(station.kind, 'workstation');
  assert.equal(station.room.id, 'engineering');
  assert.ok(station.actor, 'the running task has an employee at its desk');
  assert.equal(station.actor.dept, 'engineering');
  assert.equal(station.actor.taskId, 'T-engineering');
  assert.equal(station.actor.taskStatus, 'RUNNING');
  assert.equal(station.activity, 'coding');
  const lines = stationLines(station, 'en');
  assert.ok(lines.some((line) => line.includes(station.actor.name)), 'the panel names the real employee');
  assert.ok(lines.some((line) => line.includes('Workstation')), 'the panel names the station');
  const fa = stationLines(station, 'fa');
  assert.ok(fa.some((line) => line.includes('ایستگاه کاری')));
  assert.ok(fa.length > 0);
});

test('an empty desk and a room with no work say so, never a made-up activity', () => {
  const empty = buildWorld(mission({ phase: 'intake', status: 'PLANNING' }));
  const station = resolveStation(empty, 'engineering:workstation:0');
  assert.ok(station);
  assert.equal(station.actor, null);
  const lines = stationLines(station, 'en');
  assert.ok(lines.some((line) => line.includes('No employee is seated')), 'an empty desk says nobody sits there');
  assert.ok(lines.some((line) => line.includes('Workstation 1 of 3')));
  assert.equal(resolveStation(empty, 'engineering:workstation:9'), null);
  assert.equal(resolveStation(null, 'engineering:workstation:0'), null);
  assert.equal(resolveStation(empty, 'missing:display:0'), null);
});

test('a meeting space shows who waits on the founder and the real approval', () => {
  const world = buildWorld(workMission);
  const station = resolveStation(world, 'strategy:meeting:0');
  assert.ok(station);
  assert.equal(station.kind, 'meeting');
  assert.equal(station.room.id, 'strategy');
  assert.ok(station.waiting.length >= 1, 'the strategy head waits at the founder desk');
  assert.equal(station.actor.id, 'chief_strategy');
  assert.equal(station.approval.kind, 'approval');
  assert.equal(station.approval.question, 'How should I continue?');
  const lines = stationLines(station, 'en');
  assert.ok(lines.some((line) => line.includes('waiting for the founder')));
  assert.ok(lines.some((line) => line.includes('How should I continue?')));
  const fa = stationLines(station, 'fa');
  assert.ok(fa.some((line) => line.includes('منتظر بنیان‌گذار')));
  assert.ok(fa.some((line) => line.includes('وضعیت اتاق')));
});

test('equipment and information display read the real outputs, counts, state and mission', () => {
  const world = buildWorld(workMission);
  const equipment = resolveStation(world, 'engineering:equipment:0');
  assert.ok(equipment);
  assert.ok(equipment.equipment.length > 0, 'the room equipment list is real');
  assert.ok(equipment.artifacts.length >= 1, 'the running task evidence opens from the station');
  assert.ok(
    equipment.artifacts.some((artifact) => artifact.path === 'src/routes/health.js'),
    'the real engineering file is attached to the station',
  );
  const equipmentLines = stationLines(equipment, 'en');
  assert.ok(equipmentLines.some((line) => line.includes('Build rack')));
  assert.ok(equipmentLines.some((line) => line.includes('real output')));

  const display = resolveStation(world, 'research:display:0');
  assert.ok(display);
  assert.equal(display.kind, 'display');
  assert.equal(display.room.id, 'research');
  assert.equal(display.state, 'idle');
  assert.equal(display.activity, 'completed');
  const lines = stationLines(display, 'en');
  assert.ok(lines.some((line) => line.includes('Room state: Ready')));
  assert.ok(lines.some((line) => line.includes('Real activity: Completed')));
  assert.ok(lines.some((line) => line.includes('Outputs: 1')));
  assert.ok(lines.some((line) => line.includes('Mission: EXECUTING')));
});

test('every room has its own equipment list and note in both languages', () => {
  for (const department of DEPARTMENTS) {
    const equipment = equipmentForRoom(department.id);
    assert.ok(equipment.length >= 2, `${department.id} has equipment`);
    for (const item of equipment) {
      assert.ok(item.label && item.labelFa, `${department.id} equipment is bilingual`);
    }
    for (const kind of STATION_KINDS) {
      assert.ok(stationNote(kind, 'en').length > 0);
      assert.ok(stationNote(kind, 'fa').length > 0);
    }
  }
  assert.equal(Object.keys(ROOM_EQUIPMENT).length, 13);
  assert.deepEqual(Object.keys(ROOM_EQUIPMENT), DEPARTMENTS.map((department) => department.id));
  assert.equal(equipmentForRoom('unknown').length, 0);
});

test('the room client wires the station hotspots, pick targets and contextual panel', async () => {
  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes("from './interactions.js'"), 'room.js imports the station model');
  assert.ok(room.includes('function syncHotspots'), 'room.js builds the pick targets');
  assert.ok(room.includes('new THREE.InstancedMesh'), 'the targets are one invisible instanced mesh');
  assert.ok(room.includes('data.ids[hotspotHit.instanceId]'), 'the tap resolves the real station instance');
  assert.ok(room.includes('kind === \'hotspot\''), 'the pick knows a station target');
  assert.ok(room.includes('function renderStationSheet'), 'the contextual panel exists');
  assert.ok(room.includes('data-action="station"'), 'the room sheet has a real station button');
  assert.ok(room.includes('renderStationSheet(world, selected.id)'), 'selecting a station renders its panel');
  assert.ok(room.includes('data-action="answer"'), 'the panel answers the real approval');
  assert.ok(room.includes('data-action="artifact"'), 'the panel opens real artifacts');
  assert.ok(room.includes('window.oneRoom ='), 'the QA diagnostics exist');
  assert.ok(room.includes('selectStation(id)'), 'the diagnostics select a real station');
  const world = await fsp.readFile(path.join(root, 'public', 'room', 'world.js'), 'utf8');
  assert.ok(!world.includes('campus-hotspots'), 'the shared world was not edited for the station targets');
});
