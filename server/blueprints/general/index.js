import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * Blueprint: the general web application.
 *
 * This is what the factory builds when a request names no architecture it
 * knows and no model provider is connected: a real, tested application —
 * a shared list of records with status, notes, due date and tags, a
 * zero-dependency Node.js server, a durable JSON store and its own tests —
 * not an empty shell and not a guess at the requested domain.
 */
const source = load();

export default {
  id: 'general-app',
  name: 'General web application',
  appName: 'Tracker',
  slug: 'tracker',
  summary:
    'A complete responsive web application for a request no other blueprint covers: records with status, notes, due date and tags, an overview with counts, a zero-dependency Node.js server, a durable JSON store and real HTTP and UI tests.',
  // No keywords: only the planner's fallback selects this blueprint, so a
  // specific architecture always wins when one covers the request.
  keywords: [],
  stack: {
    runtime: 'Node.js 22',
    dependencies: [],
    database: 'JSON document store (atomic writes)',
    tests: 'node:test + fetch integration tests',
    ui: 'Single-page HTML/CSS/JS, system light and dark appearance',
  },
  reuse: [
    {
      name: 'Node.js standard library (http, fs, node:test)',
      url: 'https://nodejs.org/api/',
      license: 'MIT',
      reason: 'No HTTP framework, ORM or test runner is added: one runtime, no supply chain.',
    },
  ],
  files: source,
  dag: {
    foundation: [],
    items: ['foundation'],
    overview: ['foundation', 'items'],
    interface: ['foundation', 'items', 'overview'],
    delivery: ['foundation', 'items', 'overview', 'interface'],
  },
  capabilities: [
    {
      id: 'foundation',
      module: 'platform',
      title: 'HTTP application foundation',
      objective: 'Boot a zero-dependency HTTP server with routing, JSON bodies, static files and a durable JSON store.',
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
        'GET /api/health answers {"status":"ok"} with the live item count',
        'Unknown API routes answer 404 JSON',
        'A malformed JSON body answers 400 instead of crashing',
        'The database file is written atomically and reloads after a restart',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'items',
      module: 'records',
      title: 'Records API with status, notes, due date and tags',
      objective: 'Create, read, update, delete, search and filter the records, with validated titles, statuses and tags.',
      files: ['src/routes/items.js', 'tests/items.test.js'],
      tests: ['tests/items.test.js'],
      packages: [],
      references: [{ name: 'node:test assertions', url: 'https://nodejs.org/api/assert.html', reason: 'Strict assertions in the integration tests.' }],
      acceptance: [
        'A record needs a title of 2 to 120 characters and defaults to todo',
        'Status must be todo, doing or done',
        'Tags are trimmed, lower-cased and kept unique per record',
        'GET /api/items filters by q, status and tag',
        'A missing record answers 404 for read, update and delete',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'overview',
      module: 'overview',
      title: 'Overview with counts and tags',
      objective: 'Summarise the records: the total, the count per status, the tags in use and the newest records.',
      files: ['src/routes/overview.js', 'tests/overview.test.js'],
      tests: ['tests/overview.test.js'],
      packages: [],
      references: [{ name: 'JSON (RFC 8259)', url: 'https://www.rfc-editor.org/rfc/rfc8259', reason: 'The overview is plain JSON the interface reads.' }],
      acceptance: [
        'GET /api/overview counts every record per status',
        'Tags are listed with how many records carry them, the busiest first',
        'The three newest records are returned',
        'An empty store answers zero counts instead of failing',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
    {
      id: 'interface',
      module: 'frontend',
      title: 'Responsive single-page interface',
      objective: 'Ship the interface: add a record, search and filter, move it between statuses, delete it, and see the counts, in system light and dark appearance.',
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
      objective: 'Document how to run the application and its API, and ship a production Dockerfile.',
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
