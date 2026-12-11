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
 * Blueprint: a complete responsive task-management application.
 *
 * The blueprint owns the reference implementation (verified `node:test` suites and
 * a zero-dependency Node server). The factory cuts it into independently
 * verifiable capabilities, gives each one its own git worktree and branch, and
 * runs the task's own tests before the work is allowed to merge.
 */
const source = load();

export default {
  id: 'taskflow',
  name: 'Task management application',
  appName: 'TaskFlow',
  slug: 'taskflow',
  summary:
    'Responsive task manager: accounts, projects, task assignment, notifications, administration. Zero runtime dependencies (Node.js standard library) with a durable JSON store and real HTTP tests.',
  keywords: [
    'task management',
    'task manager',
    'task tracker',
    'task app',
    'tasks',
    'project management',
    'project manager',
    'project tracker',
    'todos',
    'todo list',
    'kanban',
    'issue tracker',
    'issue tracking',
    'ticketing',
    'team collaboration',
    'assignments',
    'notifications',
    'administrative dashboard',
    'admin dashboard',
    'user authentication',
    'authentication',
  ],
  stack: {
    runtime: 'Node.js 22',
    dependencies: [],
    database: 'JSON document store (atomic writes)',
    tests: 'node:test + fetch integration tests',
    ui: 'Single-page HTML/CSS/JS, system light and dark appearance',
  },
  reuse: [
    {
      name: 'Node.js standard library (http, crypto, fs, node:test)',
      url: 'https://nodejs.org/api/',
      license: 'MIT',
      reason: 'Removes the need for an HTTP framework, ORM, session library and test runner: one runtime, no supply chain.',
    },
    {
      name: 'PBKDF2 password hashing (OWASP recommendation)',
      url: 'https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html',
      license: 'Reference guidance',
      reason: 'Salted PBKDF2-HMAC-SHA256 with 120k iterations instead of a hand-written crypto scheme.',
    },
    {
      name: 'HTTP-only, SameSite session cookies',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies',
      license: 'Reference guidance',
      reason: 'In-house sessions kept in the durable store, no external identity provider required.',
    },
  ],
  files: source,
  dag: {
    foundation: [],
    accounts: ['foundation'],
    projects: ['foundation', 'accounts'],
    tasks: ['foundation', 'accounts', 'projects'],
    notifications: ['foundation', 'accounts', 'projects', 'tasks'],
    administration: ['foundation', 'accounts', 'projects', 'tasks'],
    interface: ['foundation', 'accounts', 'projects', 'tasks', 'notifications', 'administration'],
    delivery: ['foundation', 'accounts', 'projects', 'tasks', 'notifications', 'administration', 'interface'],
  },
  capabilities: [
    {
      id: 'foundation',
      module: 'platform',
      title: 'HTTP application foundation',
      objective:
        'Boot a zero-dependency HTTP server with routing, JSON bodies, static files, a durable JSON store, password hashing and session cookies.',
      files: [
        'package.json',
        'src/db.js',
        'src/auth.js',
        'src/notify.js',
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
        { name: 'node:crypto pbkdf2', url: 'https://nodejs.org/api/crypto.html', reason: 'Password hashing.' },
      ],
      acceptance: [
        'GET /api/health answers {"status":"ok"} with live counts',
        'Unknown API routes answer 404 JSON',
        'A malformed JSON body answers 400 instead of crashing',
        'The database file is written atomically and reloads after a restart',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'accounts',
      module: 'authentication',
      title: 'Account and session API',
      objective: 'Register, sign in, sign out and resolve the current user, with the first account becoming administrator.',
      files: ['src/routes/auth.js', 'tests/auth.test.js'],
      tests: ['tests/auth.test.js'],
      packages: [],
      references: [
        { name: 'OWASP session management', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html', reason: 'Session cookie hardening.' },
      ],
      acceptance: [
        'The first registered account is an administrator, later ones are members',
        'Duplicate emails answer 409 and short passwords answer 400',
        'Login sets an HTTP-only session cookie that /api/auth/me resolves',
        'Logout invalidates the session',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
    {
      id: 'projects',
      module: 'projects',
      title: 'Projects and membership',
      objective: 'Create, read, update, archive and delete projects, and invite members by email with owner-only permissions.',
      files: ['src/access.js', 'src/routes/projects.js', 'tests/projects.test.js'],
      tests: ['tests/projects.test.js'],
      packages: [],
      references: [{ name: 'HTTP semantics (RFC 9110)', url: 'https://www.rfc-editor.org/rfc/rfc9110', reason: 'Status codes for create, conflict and forbidden.' }],
      acceptance: [
        'A project needs a name and records its owner',
        'Only visible projects are listed for a user',
        'Members cannot change or delete a project (403)',
        'Deleting a project removes its tasks and answers 404 afterwards',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'tasks',
      module: 'tasks',
      title: 'Tasks, assignment and workflow',
      objective: 'Create and update tasks with status, priority, due date and assignee, with the mine filter across projects.',
      files: ['src/routes/tasks.js', 'tests/tasks.test.js'],
      tests: ['tests/tasks.test.js'],
      packages: [],
      references: [{ name: 'node:test assertions', url: 'https://nodejs.org/api/assert.html', reason: 'Strict assertions in the acceptance tests.' }],
      acceptance: [
        'Tasks default to todo/normal and validate status and priority',
        'Assignees must be project members',
        'GET /api/tasks?mine=1 returns only the caller’s tasks',
        'A task can be driven to done and deleted',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'notifications',
      module: 'notifications',
      title: 'In-app notifications',
      objective: 'Notify assignees and project owners, expose an unread count and mark notifications read.',
      files: ['src/routes/notifications.js', 'tests/notifications.test.js'],
      tests: ['tests/notifications.test.js'],
      packages: [],
      references: [{ name: 'MDN HTTP cookies', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies', reason: 'Session-scoped reads of a user’s own notifications.' }],
      acceptance: [
        'Assigning a task notifies the assignee with the task and project id',
        'Completing a task notifies the project owner',
        'Notifications can be marked read individually or all at once',
        'Another user’s notification cannot be read (404)',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
    {
      id: 'administration',
      module: 'administration',
      title: 'Administrative dashboard API',
      objective: 'Workspace statistics, account listing and role changes, restricted to administrators.',
      files: ['src/routes/admin.js', 'tests/admin.test.js'],
      tests: ['tests/admin.test.js'],
      packages: [],
      references: [{ name: 'OWASP access control', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html', reason: 'Server-side role checks on every administrative route.' }],
      acceptance: [
        'Non-administrators receive 403 from every admin route',
        'Statistics count users, projects, tasks, unassigned tasks and status buckets',
        'Roles can be promoted and demoted, but not self-demoted',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
    {
      id: 'interface',
      module: 'frontend',
      title: 'Responsive single-page interface',
      objective: 'Ship the chat-quality front end: sign-in, project grid, task board, notification drawer, admin table, light and dark appearance.',
      files: ['public/index.html', 'public/style.css', 'public/app.js', 'tests/ui.test.js'],
      tests: ['tests/ui.test.js'],
      packages: [],
      references: [
        { name: 'MDN: prefers-color-scheme', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme', reason: 'System light/dark appearance without a theme toggle.' },
        { name: 'MDN: backdrop-filter', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter', reason: 'Frosted panels for the glass surface treatment.' },
      ],
      acceptance: [
        'The shell is served at / with the stylesheet and bundle',
        'Unknown paths fall back to the shell',
        'The browser bundle parses (node --check)',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'delivery',
      module: 'delivery',
      title: 'Delivery documentation and container',
      objective: 'Document the API and structure, and ship a production Dockerfile for the finished application.',
      files: ['README.md', 'Dockerfile', 'tests/delivery.test.js'],
      tests: ['tests/delivery.test.js'],
      packages: [],
      references: [{ name: 'Node Docker images', url: 'https://hub.docker.com/_/node', reason: 'Pinned node:22-alpine image for delivery.' }],
      acceptance: [
        'README documents setup, features and the API table',
        'Dockerfile pins node:22-alpine and starts src/server.js',
        'package.json declares no runtime dependencies',
      ],
      complexity: 1,
      agentRole: 'coding',
    },
  ],
};
