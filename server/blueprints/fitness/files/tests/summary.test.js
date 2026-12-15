import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('an empty log answers zero totals instead of failing', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const summary = await app.api('GET', '/api/summary');
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.totals, { workouts: 0, sets: 0, reps: 0, volume: 0, minutes: 0 });
  assert.equal(summary.body.last7, 0);
  assert.deepEqual(summary.body.exercises, []);
  assert.deepEqual(summary.body.focuses, []);
});

test('the volume adds sets × reps × weight up', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  await app.api('POST', '/api/workouts', { exercise: 'Bench press', sets: 3, reps: 8, weight: 60, minutes: 30, date: '2026-01-05', focus: 'push' });
  await app.api('POST', '/api/workouts', { exercise: 'Squat', sets: 5, reps: 5, weight: 100, minutes: 40, date: '2026-01-06', focus: 'legs' });

  const summary = await app.api('GET', '/api/summary');
  // 3 × 8 × 60 = 1440 and 5 × 5 × 100 = 2500.
  assert.equal(summary.body.totals.volume, 3940);
  assert.equal(summary.body.totals.sets, 8);
  assert.equal(summary.body.totals.reps, 49);
  assert.equal(summary.body.totals.minutes, 70);
  assert.equal(summary.body.totals.workouts, 2);
  assert.deepEqual(
    summary.body.exercises.map((entry) => entry.exercise),
    ['Bench press', 'Squat'],
  );
  assert.deepEqual(
    summary.body.focuses.map((entry) => entry.focus),
    ['legs', 'push'],
  );
});

test('the last seven days count the records dated today and after', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  await app.api('POST', '/api/workouts', { exercise: 'Run', minutes: 20, focus: 'cardio' });
  await app.api('POST', '/api/workouts', { exercise: 'Old set', date: '2020-01-01' });

  const summary = await app.api('GET', '/api/summary');
  assert.equal(summary.body.last7, 1);
  assert.equal(summary.body.totals.workouts, 2);
});
