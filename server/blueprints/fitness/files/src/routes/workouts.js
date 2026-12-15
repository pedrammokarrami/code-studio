import { HttpError } from '../errors.js';

const FOCUS = ['push', 'pull', 'legs', 'full', 'cardio'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function today() {
  return new Date().toISOString().slice(0, 10);
}

function cleanDate(value) {
  const date = String(value ?? '').trim();
  if (!date) return today();
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new HttpError(400, 'A date must be written as YYYY-MM-DD.');
  }
  return date;
}

function cleanWhole(value, min, max, name) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new HttpError(400, `${name} must be a whole number between ${min} and ${max}.`);
  }
  return number;
}

function cleanWeight(value) {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number) || number < 0 || number > 500) {
    throw new HttpError(400, 'Weight must be a number between 0 and 500 kg; 0 is bodyweight.');
  }
  return Math.round(number * 10) / 10;
}

function cleanExercise(value) {
  const exercise = String(value ?? '').trim();
  if (exercise.length < 2 || exercise.length > 60) {
    throw new HttpError(400, 'An exercise of 2 to 60 characters is required.');
  }
  return exercise;
}

function cleanFocus(value) {
  const focus = String(value ?? 'full').trim().toLowerCase();
  if (!FOCUS.includes(focus)) throw new HttpError(400, `Focus must be one of ${FOCUS.join(', ')}.`);
  return focus;
}

export default function register({ routes, db }) {
  const workouts = () => db.collection('workouts');

  routes.push({
    method: 'GET',
    pattern: /^\/api\/workouts$/,
    handler: ({ url }) => {
      const from = String(url.searchParams.get('from') || '').trim();
      const to = String(url.searchParams.get('to') || '').trim();
      const exercise = String(url.searchParams.get('exercise') || '').trim().toLowerCase();
      const focus = String(url.searchParams.get('focus') || '').trim().toLowerCase();
      const found = workouts()
        .all()
        .filter((workout) => {
          if (from && workout.date < from) return false;
          if (to && workout.date > to) return false;
          if (focus && workout.focus !== focus) return false;
          if (exercise && !workout.exercise.toLowerCase().includes(exercise)) return false;
          return true;
        });
      return { status: 200, body: { workouts: found } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/workouts$/,
    handler: ({ body }) => {
      const workout = workouts().insert({
        date: cleanDate(body.date),
        exercise: cleanExercise(body.exercise),
        sets: body.sets === undefined ? 1 : cleanWhole(body.sets, 1, 20, 'Sets'),
        reps: body.reps === undefined ? 1 : cleanWhole(body.reps, 1, 100, 'Reps'),
        weight: cleanWeight(body.weight),
        focus: cleanFocus(body.focus),
        minutes: body.minutes === undefined ? 0 : cleanWhole(body.minutes, 0, 600, 'Minutes'),
        notes: String(body.notes ?? '').slice(0, 1000),
      });
      return { status: 201, body: { workout } };
    },
  });

  routes.push({
    method: 'GET',
    pattern: /^\/api\/workouts\/([\w-]+)$/,
    handler: ({ params }) => {
      const workout = workouts().get(params[0]);
      if (!workout) throw new HttpError(404, 'Record not found');
      return { status: 200, body: { workout } };
    },
  });

  routes.push({
    method: 'PATCH',
    pattern: /^\/api\/workouts\/([\w-]+)$/,
    handler: ({ params, body }) => {
      const patch = {};
      if (body.date !== undefined) patch.date = cleanDate(body.date);
      if (body.exercise !== undefined) patch.exercise = cleanExercise(body.exercise);
      if (body.sets !== undefined) patch.sets = cleanWhole(body.sets, 1, 20, 'Sets');
      if (body.reps !== undefined) patch.reps = cleanWhole(body.reps, 1, 100, 'Reps');
      if (body.weight !== undefined) patch.weight = cleanWeight(body.weight);
      if (body.focus !== undefined) patch.focus = cleanFocus(body.focus);
      if (body.minutes !== undefined) patch.minutes = cleanWhole(body.minutes, 0, 600, 'Minutes');
      if (body.notes !== undefined) patch.notes = String(body.notes ?? '').slice(0, 1000);
      const workout = workouts().update(params[0], patch);
      if (!workout) throw new HttpError(404, 'Record not found');
      return { status: 200, body: { workout } };
    },
  });

  routes.push({
    method: 'DELETE',
    pattern: /^\/api\/workouts\/([\w-]+)$/,
    handler: ({ params }) => {
      if (!workouts().remove(params[0])) throw new HttpError(404, 'Record not found');
      return { status: 200, body: { deleted: params[0] } };
    },
  });
}
