import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('a record is logged with its defaults and read back', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const created = await app.api('POST', '/api/workouts', { exercise: 'Bench press' });
  assert.equal(created.status, 201);
  assert.equal(created.body.workout.sets, 1);
  assert.equal(created.body.workout.reps, 1);
  assert.equal(created.body.workout.weight, 0);
  assert.equal(created.body.workout.focus, 'full');
  assert.equal(created.body.workout.minutes, 0);
  assert.equal(created.body.workout.date, new Date().toISOString().slice(0, 10));

  const read = await app.api('GET', `/api/workouts/${created.body.workout.id}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.workout.exercise, 'Bench press');
});

test('the exercise, sets, focus and date are validated', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const short = await app.api('POST', '/api/workouts', { exercise: 'a' });
  assert.equal(short.status, 400);
  assert.match(short.body.error, /2 to 60/);

  const sets = await app.api('POST', '/api/workouts', { exercise: 'Squat', sets: 0 });
  assert.equal(sets.status, 400);
  assert.match(sets.body.error, /between 1 and 20/);

  const focus = await app.api('POST', '/api/workouts', { exercise: 'Squat', focus: 'yoga' });
  assert.equal(focus.status, 400);
  assert.match(focus.body.error, /push, pull, legs, full, cardio/);

  const date = await app.api('POST', '/api/workouts', { exercise: 'Squat', date: '5/1/2026' });
  assert.equal(date.status, 400);
  assert.match(date.body.error, /YYYY-MM-DD/);
});

test('the log filters by date range, exercise and focus', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  await app.api('POST', '/api/workouts', { exercise: 'Bench press', date: '2026-01-05', focus: 'push' });
  await app.api('POST', '/api/workouts', { exercise: 'Squat', date: '2026-01-06', focus: 'legs' });
  await app.api('POST', '/api/workouts', { exercise: 'Bench press', date: '2026-01-07', focus: 'push' });

  assert.equal((await app.api('GET', '/api/workouts?from=2026-01-06')).body.workouts.length, 2);
  assert.equal((await app.api('GET', '/api/workouts?to=2026-01-05')).body.workouts.length, 1);
  assert.equal((await app.api('GET', '/api/workouts?exercise=bench')).body.workouts.length, 2);
  assert.equal((await app.api('GET', '/api/workouts?focus=legs')).body.workouts.length, 1);
});

test('a record changes, and a deleted one is gone', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const created = await app.api('POST', '/api/workouts', { exercise: 'Deadlift', sets: 3, reps: 5, weight: 100 });
  const id = created.body.workout.id;

  const patched = await app.api('PATCH', `/api/workouts/${id}`, { weight: 110, notes: 'felt strong' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.workout.weight, 110);
  assert.equal(patched.body.workout.notes, 'felt strong');

  const rejected = await app.api('PATCH', `/api/workouts/${id}`, { sets: 40 });
  assert.equal(rejected.status, 400);

  assert.equal((await app.api('GET', '/api/workouts/wo_missing')).status, 404);
  assert.equal((await app.api('DELETE', `/api/workouts/${id}`)).status, 200);
  assert.equal((await app.api('GET', `/api/workouts/${id}`)).status, 404);
  assert.equal((await app.api('GET', '/api/workouts')).body.workouts.length, 0);
});
