import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, hqLayout } from '../server/hq.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const campus = path.join(root, 'docs', 'campus');

const matrix = JSON.parse(await fsp.readFile(path.join(campus, 'ROOM-MATRIX.json'), 'utf8'));
const architecture = await fsp.readFile(path.join(campus, 'ROOM-ARCHITECTURE.md'), 'utf8');
const workflows = await fsp.readFile(path.join(campus, 'DEPARTMENT-WORKFLOWS.md'), 'utf8');

test('the room matrix covers exactly the thirteen real departments', () => {
  assert.equal(matrix.rooms.length, 13);
  assert.equal(matrix.layout.rooms, 13);
  assert.deepEqual(
    matrix.rooms.map((room) => room.id),
    DEPARTMENTS.map((department) => department.id),
  );
  assert.deepEqual(
    matrix.rooms.map((room) => room.color),
    DEPARTMENTS.map((department) => department.color),
  );
  assert.deepEqual(
    matrix.rooms.map((room) => room.nameEn),
    DEPARTMENTS.map((department) => department.nameEn),
  );
  assert.deepEqual(
    matrix.rooms.map((room) => room.glyph),
    DEPARTMENTS.map((department) => department.glyph),
  );
  assert.equal(new Set(matrix.rooms.map((room) => room.id)).size, 13);
  assert.equal(hqLayout().rooms.length, 13);
});

test('every room specifies purpose, facilities, equipment, personnel, activities, interactions and workflows', () => {
  for (const room of matrix.rooms) {
    assert.ok(room.purpose && room.purpose.length > 20, `${room.id} has a purpose`);
    assert.ok(Array.isArray(room.existingFacilities) && room.existingFacilities.length > 0, `${room.id} names existing facilities`);
    assert.ok(Array.isArray(room.missingFacilities) && room.missingFacilities.length > 0, `${room.id} proposes missing facilities`);
    assert.ok(Array.isArray(room.equipment) && room.equipment.length > 0, `${room.id} has equipment`);
    for (const item of room.equipment) {
      assert.ok(item.id && item.label && item.kind && item.interaction, `${room.id} equipment is complete`);
      assert.ok(['workstation', 'meeting', 'equipment', 'display'].includes(item.kind), `${room.id} equipment kind is a real station`);
    }
    assert.ok(Array.isArray(room.personnel) && room.personnel.some((person) => person.role === 'chief'), `${room.id} has a chief`);
    assert.ok(Array.isArray(room.activities) && room.activities.length > 0, `${room.id} has activities`);
    assert.ok(Array.isArray(room.interactions) && room.interactions.length > 0, `${room.id} has interactions`);
    assert.ok(room.workflows?.incoming?.length > 0 && room.workflows?.outgoing?.length > 0, `${room.id} has workflows`);
    assert.ok(room.artifacts?.length > 0, `${room.id} names its artifacts`);
    assert.ok(room.dataSchema && Object.keys(room.dataSchema).length > 0, `${room.id} has a schema`);
  }
});

test('the common existing facilities are never replaced by the proposal', () => {
  assert.ok(matrix.commonExistingFacilities.length >= 10);
  for (const facility of ['desk', 'monitor', 'chair', 'whiteboard', 'sign', 'plant']) {
    assert.ok(
      matrix.commonExistingFacilities.some((line) => line.includes(facility)),
      `the baseline ${facility} is recorded as existing`,
    );
  }
  for (const room of matrix.rooms) {
    assert.ok(room.existingFacilities.includes('commonExistingFacilities'), `${room.id} keeps the common fixtures`);
  }
});

test('the architecture and workflow documents name every room and workflow family', () => {
  for (const room of matrix.rooms) {
    assert.ok(architecture.includes(room.nameEn), `ROOM-ARCHITECTURE names ${room.nameEn}`);
    assert.ok(architecture.includes(`\`${room.id}\``), `ROOM-ARCHITECTURE names the ${room.id} id`);
    assert.ok(workflows.includes(`\`${room.id}\``), `DEPARTMENT-WORKFLOWS names the ${room.id} id`);
  }
  for (const gate of ['Venture direction', 'Founder interview', 'Clarification', 'Paused/blocked mission', 'Built project preview']) {
    assert.ok(workflows.includes(gate), `the ${gate} approval gate is documented`);
  }
  assert.match(architecture, /buildWorld/);
  assert.match(architecture, /does not change that file|does not change `?performance\.js/i);
  assert.match(workflows, /No station has a decorative-only button|No station has a decorative-only button/i);
});
