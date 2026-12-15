import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import general from '../general/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const filesRoot = path.join(here, 'files');

function load(dir = filesRoot, prefix = '') {
  const out = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, load(path.join(dir, entry.name), relative));
    else out[relative] = fs.readFileSync(path.join(dir, entry.name), 'utf8');
  }
  return out;
}

/**
 * The server foundation is the factory's verified general one: the same HTTP
 * server, JSON store, error type, stylesheet and delivery files, with the entry
 * point, the stylesheet and the UI contract reused as they are.
 */
const shared = {
  'package.json': general.files['package.json'],
  Dockerfile: general.files['Dockerfile'],
  'src/errors.js': general.files['src/errors.js'],
  'src/db.js': general.files['src/db.js'],
  'src/app.js': general.files['src/app.js'],
  'src/server.js': general.files['src/server.js'],
  'public/style.css': general.files['public/style.css'],
  'tests/helpers.js': general.files['tests/helpers.js'],
  'tests/ui.test.js': general.files['tests/ui.test.js'],
};

/**
 * Blueprint: a workout and training log.
 *
 * Every record is one exercise as it was performed: the date, the exercise, the
 * sets, the reps and the weight, with the focus of the session, its minutes and
 * notes. The summary adds the volume of work up, so a week of training is a real
 * number rather than a list of guesses.
 */
const source = load();

export default {
  id: 'fitness',
  name: 'Workout and training log',
  appName: 'Reps',
  slug: 'reps',
  summary:
    'A responsive training log: one record per exercise performed — date, exercise, sets, reps, weight, focus, minutes and notes — with the weekly volume, the busiest exercises and the sessions of the last seven days.',
  keywords: [
    'ورزش',
    'تمرین',
    'باشگاه',
    'فیتنس',
    'بدنسازی',
    'تناسب اندام',
    'workout',
    'workouts',
    'gym',
    'fitness',
    'exercise',
    'strength training',
    'cardio',
    'sets and reps',
  ],
  stack: general.stack,
  reuse: [
    ...general.reuse,
    {
      name: 'The factory’s general web foundation',
      url: 'https://nodejs.org/api/',
      license: 'MIT',
      reason: 'The HTTP server, the JSON store, the error type, the stylesheet and the delivery files are the verified general ones, reused instead of rewritten.',
    },
  ],
  files: { ...shared, ...source },
  dag: {
    foundation: [],
    workouts: ['foundation'],
    summary: ['foundation', 'workouts'],
    interface: ['foundation', 'workouts', 'summary'],
    delivery: ['foundation', 'workouts', 'summary', 'interface'],
  },
  capabilities: [
    {
      id: 'foundation',
      module: 'platform',
      title: 'HTTP application foundation',
      objective: 'Boot the factory’s general zero-dependency HTTP server with routing, JSON bodies, static files and the durable JSON store, with the training log’s own health route.',
      files: [
        'package.json',
        'src/errors.js',
        'src/db.js',
        'src/app.js',
        'src/server.js',
        'src/routes/health.js',
        'tests/helpers.js',
        'tests/app.test.js',
      ],
      tests: ['tests/app.test.js'],
      packages: [],
      references: [
        { name: 'node:test', url: 'https://nodejs.org/api/test.html', reason: 'Built-in test runner, no dependency.' },
        { name: 'HTTP semantics (RFC 9110)', url: 'https://www.rfc-editor.org/rfc/rfc9110', reason: 'Status codes for create, missing and invalid bodies.' },
      ],
      acceptance: [
        'GET /api/health answers {"status":"ok"} with the live workout count',
        'Unknown API routes answer 404 JSON',
        'A malformed JSON body answers 400 instead of crashing',
        'The database file is written atomically and reloads after a restart',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'workouts',
      module: 'training',
      title: 'Training records with sets, reps and weight',
      objective: 'Log one exercise per record with its date, sets, reps, weight, focus, minutes and notes, and filter, change or delete it.',
      files: ['src/routes/workouts.js', 'tests/workouts.test.js'],
      tests: ['tests/workouts.test.js'],
      packages: [],
      references: [{ name: 'node:test assertions', url: 'https://nodejs.org/api/assert.html', reason: 'Strict assertions in the integration tests.' }],
      acceptance: [
        'A record needs an exercise of 2 to 60 characters and defaults to today',
        'Sets are 1–20, reps 1–100 and weight 0–500 kg (0 is bodyweight)',
        'The focus is one of push, pull, legs, full or cardio',
        'GET /api/workouts filters by from, to, exercise and focus',
        'A missing record answers 404 for read, change and delete',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'summary',
      module: 'progress',
      title: 'Volume and progress summary',
      objective: 'Add the training up: the records, the sets, the reps, the volume in kilograms and the minutes, the sessions of the last seven days and the busiest exercises and focuses.',
      files: ['src/routes/summary.js', 'tests/summary.test.js'],
      tests: ['tests/summary.test.js'],
      packages: [],
      references: [{ name: 'JSON (RFC 8259)', url: 'https://www.rfc-editor.org/rfc/rfc8259', reason: 'The summary is plain JSON the interface reads.' }],
      acceptance: [
        'The volume is the sum of sets × reps × weight, rounded to a whole kilogram',
        'The minutes are the sum of every record',
        'The last seven days count the records dated today or the six days before',
        'An empty log answers zero totals instead of failing',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
    {
      id: 'interface',
      module: 'frontend',
      title: 'Responsive training interface',
      objective: 'Ship the interface: log a set of work, see the volume and the last seven days, read the log and delete a record, in system light and dark appearance.',
      files: ['public/index.html', 'public/style.css', 'public/app.js', 'tests/ui.test.js'],
      tests: ['tests/ui.test.js'],
      packages: [],
      references: [
        { name: 'MDN: prefers-color-scheme', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme', reason: 'System light and dark appearance without a theme toggle.' },
      ],
      acceptance: [
        'The shell is served at / with the stylesheet and the bundle',
        'Unknown paths fall back to the shell',
        'The stylesheet is served as text/css',
        'The browser bundle parses (node --check)',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'delivery',
      module: 'delivery',
      title: 'Delivery documentation and container',
      objective: 'Document how to run the training log and its API, and ship a production Dockerfile.',
      files: ['README.md', 'Dockerfile', 'tests/delivery.test.js'],
      tests: ['tests/delivery.test.js'],
      packages: [],
      references: [{ name: 'Node Docker images', url: 'https://hub.docker.com/_/node', reason: 'Pinned node:22-alpine image for delivery.' }],
      acceptance: [
        'README documents setup, the features and the API table',
        'Dockerfile pins node:22-alpine and starts src/server.js',
        'package.json declares no runtime dependencies',
      ],
      complexity: 1,
      agentRole: 'coding',
    },
  ],
};
