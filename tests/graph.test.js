import assert from 'node:assert/strict';
import test from 'node:test';
import { findCycle, levels, progress, propagateBlocked, readyTasks, validateGraph } from '../server/graph.js';

function missionOf(tasks) {
  return { tasks: Object.fromEntries(tasks.map((task) => [task.id, task])) };
}

function task(id, deps = [], extra = {}) {
  return { id, title: id, deps, status: 'PLANNED', complexity: 1, ...extra };
}

test('only tasks with completed dependencies are ready', () => {
  const mission = missionOf([
    task('T-a'),
    task('T-b', ['T-a']),
    task('T-c', ['T-b']),
    task('T-d'),
  ]);
  assert.deepEqual(readyTasks(mission).map((item) => item.id).sort(), ['T-a', 'T-d']);

  mission.tasks['T-a'].status = 'COMPLETED';
  assert.deepEqual(readyTasks(mission).map((item) => item.id).sort(), ['T-b', 'T-d']);

  mission.tasks['T-b'].status = 'RUNNING';
  mission.tasks['T-b'].lease = { at: new Date().toISOString() };
  assert.deepEqual(readyTasks(mission).map((item) => item.id), ['T-d']);
});

test('a leased task is never handed to a second agent', () => {
  const mission = missionOf([task('T-a', [], { status: 'RETRYING', lease: { at: 'now' } })]);
  assert.equal(readyTasks(mission).length, 0);
  mission.tasks['T-a'].lease = null;
  assert.equal(readyTasks(mission).length, 1);
});

test('dependency cycles are rejected', () => {
  const tasks = [task('T-a', ['T-b']), task('T-b', ['T-a'])];
  const problems = validateGraph(tasks);
  assert.ok(problems.some((problem) => problem.includes('cycle')));
  assert.ok(findCycle(tasks).length >= 2);
});

test('unknown dependencies are reported', () => {
  const problems = validateGraph([task('T-a', ['T-missing'])]);
  assert.ok(problems.some((problem) => problem.includes('unknown task')));
});

test('blocked work propagates downstream', () => {
  const mission = missionOf([
    task('T-a', [], { status: 'FAILED' }),
    task('T-b', ['T-a']),
    task('T-c', ['T-b']),
    task('T-d', [], { status: 'COMPLETED' }),
  ]);
  const blocked = propagateBlocked(mission, 'T-a', 'Blocked: T-a did not complete.');
  assert.deepEqual(blocked.sort(), ['T-b', 'T-c']);
  assert.equal(mission.tasks['T-b'].status, 'BLOCKED');
  assert.equal(mission.tasks['T-d'].status, 'COMPLETED');
});

test('levels order producers before consumers', () => {
  const tasks = [task('T-a'), task('T-b', ['T-a']), task('T-c', ['T-b']), task('T-d', ['T-a'])];
  const byId = Object.fromEntries(levels(tasks).map((entry) => [entry.id, entry.level]));
  assert.equal(byId['T-a'], 0);
  assert.equal(byId['T-b'], 1);
  assert.equal(byId['T-c'], 2);
  assert.equal(byId['T-d'], 1);
});

test('progress counts terminal states', () => {
  const mission = missionOf([
    task('T-a', [], { status: 'COMPLETED' }),
    task('T-b', [], { status: 'FAILED' }),
    task('T-c', [], { status: 'RUNNING' }),
  ]);
  const stats = progress(mission);
  assert.equal(stats.total, 3);
  assert.equal(stats.completed, 1);
  assert.equal(stats.failed, 1);
  assert.equal(stats.percent, 33);
});
