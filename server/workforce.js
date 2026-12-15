import { now } from './util.js';

/**
 * The dynamic workforce.
 *
 * Tasks are not handed to one generic agent: each task is dispatched to a role
 * with a responsibility, its inputs, a structured output, the tools it may use,
 * its authority, the quality bar it is held to, the roles it talks to and who
 * answers for it. A role is not a prompt with a title: the assignment is
 * recorded on the mission (`mission.workforce`, `task.role`) and the role's
 * output is the task's evidence. Assignments are made per task, so independent
 * work still runs in parallel on the existing scheduler.
 */

export const ROLES = [
  {
    id: 'architect',
    name: 'Technical Architect',
    responsibility: 'Decide the shape of the platform: the HTTP foundation, the store, the error contract.',
    inputs: ['mission.spec', 'mission.pathways', 'blueprint stack'],
    outputs: ['platform files', 'syntax and boot checks'],
    tools: ['write task files', 'run node --test in the task worktree'],
    authority: 'decides standard technical choices',
    qualityBar: 'the task tests pass and the platform boots and answers /api/health',
    links: { answersTo: 'product-director', worksWith: ['backend', 'devops'] },
  },
  {
    id: 'backend',
    name: 'Backend Engineer',
    responsibility: 'Build the records, routes and rules the specification asks for.',
    inputs: ['task objective', 'platform files from dependency tasks'],
    outputs: ['route files', 'unit and integration tests'],
    tools: ['write task files', 'run node --test in the task worktree'],
    authority: 'writes only its task worktree',
    qualityBar: 'its own tests pass with real exit codes before merge',
    links: { answersTo: 'architect', worksWith: ['database', 'frontend', 'qa'] },
  },
  {
    id: 'database',
    name: 'Database Engineer',
    responsibility: 'Own the store: atomic writes, reload after restart, data validation.',
    inputs: ['data model of the specification'],
    outputs: ['store module and its tests'],
    tools: ['write task files', 'run node --test in the task worktree'],
    authority: 'decides storage details inside the chosen stack',
    qualityBar: 'data survives a restart and invalid writes are refused',
    links: { answersTo: 'architect', worksWith: ['backend'] },
  },
  {
    id: 'frontend',
    name: 'Frontend Engineer',
    responsibility: 'Build the interface the persona and journeys ask for.',
    inputs: ['UX requirements', 'the API the backend merged'],
    outputs: ['HTML, CSS and browser bundle with its own tests'],
    tools: ['write task files', 'node --check on the bundle'],
    authority: 'decides UI detail inside the design system',
    qualityBar: 'the page is served, accessible and its bundle parses',
    links: { answersTo: 'product-director', worksWith: ['backend', 'qa'] },
  },
  {
    id: 'security',
    name: 'Security Engineer',
    responsibility: 'Own authentication, permissions and the checks that keep secrets server-side.',
    inputs: ['security requirements of the specification'],
    outputs: ['auth and permission modules with tests'],
    tools: ['write task files', 'run node --test in the task worktree'],
    authority: 'can refuse an unsafe design inside its task',
    qualityBar: 'auth tests pass and no secret reaches a log or a page',
    links: { answersTo: 'architect', worksWith: ['backend', 'qa'] },
  },
  {
    id: 'devops',
    name: 'DevOps Engineer',
    responsibility: 'Own delivery: documentation, the container and the remote server changes.',
    inputs: ['the built project', 'the server session'],
    outputs: ['README, Dockerfile, deploy commands and their evidence'],
    tools: ['write delivery files', 'run declared commands'],
    authority: 'never deploys without explicit authorisation',
    qualityBar: 'delivery tests pass and the declared checks answer 200',
    links: { answersTo: 'architect', worksWith: ['architect', 'qa'] },
  },
  {
    id: 'qa',
    name: 'QA Engineer',
    responsibility: 'Check what was built with real commands and keep the evidence.',
    inputs: ['task evidence', 'project test suite'],
    outputs: ['test runs with exit codes and counts'],
    tools: ['run node --test, node --check and fetch checks'],
    authority: 'can fail a task',
    qualityBar: 'every claim has a command that really ran',
    links: { answersTo: 'reviewer', worksWith: ['backend', 'frontend'] },
  },
  {
    id: 'reviewer',
    name: 'Independent Reviewer',
    responsibility: 'Audit the result independently of whoever built it and reject it when it falls short.',
    inputs: ['the built artefacts', 'the specification', 'the evidence'],
    outputs: ['two scorecards with reasons'],
    tools: ['read the workspace', 'measure files and checks'],
    authority: 'can reject the work back to the owning phase',
    qualityBar: 'no score without a basis; technical tests never stand in for product quality',
    links: { answersTo: 'founder', worksWith: ['qa', 'product-director'] },
  },
];

export function getRole(id) {
  return ROLES.find((role) => role.id === id) || ROLES[0];
}

const MODULE_ROLE = {
  platform: 'architect',
  site: 'frontend',
  frontend: 'frontend',
  records: 'backend',
  training: 'backend',
  progress: 'backend',
  overview: 'backend',
  accounts: 'security',
  projects: 'backend',
  tasks: 'backend',
  notifications: 'backend',
  admin: 'backend',
  delivery: 'devops',
};

/** The role that owns one task, from what the task is for and what it writes. */
export function roleFor(task) {
  const title = String(`${task.title || ''} ${task.objective || ''}`);
  const files = (task.files || []).join(' ');
  if (task.generator === 'site' || task.agentRole === 'remote') {
    return { id: 'devops', reason: 'the task changes the server and measures the live routes' };
  }
  if (task.generator === 'provider') {
    return { id: 'architect', reason: 'the task was written by the planning agent for this architecture' };
  }
  if (/auth|login|sign-?in|password|permission|security|token/i.test(title)) {
    return { id: 'security', reason: 'the task owns authentication or permissions' };
  }
  if (/database|store|persistence|db\.js/i.test(title) || /\bsrc\/db\.js\b/.test(files)) {
    return { id: 'database', reason: 'the task owns the data store' };
  }
  if (/delivery|docker|readme|container/i.test(title) || /Dockerfile|README/.test(files)) {
    return { id: 'devops', reason: 'the task owns delivery and the container' };
  }
  const byModule = MODULE_ROLE[task.moduleId];
  if (byModule) {
    return { id: byModule, reason: `the task belongs to the ${task.moduleId} module` };
  }
  if (/public\/|index\.html|style\.css|interface|page/i.test(`${files} ${title}`)) {
    return { id: 'frontend', reason: 'the task writes the interface' };
  }
  return { id: 'backend', reason: 'the task builds an application unit' };
}

/** Assign every task of the mission to its role and record who answers for what. */
export function planWorkforce(mission) {
  const assignments = {};
  const used = new Set();
  for (const task of Object.values(mission.tasks || {})) {
    const picked = roleFor(task);
    const role = getRole(picked.id);
    assignments[task.id] = { role: role.id, name: role.name, reason: picked.reason };
    used.add(role.id);
    task.role = role.id;
    task.roleName = role.name;
    task.roleReason = picked.reason;
  }
  mission.workforce = {
    at: now(),
    roles: ROLES.map((role) => ({
      id: role.id,
      name: role.name,
      responsibility: role.responsibility,
      authority: role.authority,
      qualityBar: role.qualityBar,
      answersTo: role.links.answersTo,
      worksWith: role.links.worksWith,
    })),
    used: ROLES.filter((role) => used.has(role.id)).map((role) => role.id),
    assignments,
    parallel: true,
  };
  return mission.workforce;
}

/** One chat line: who is doing what. */
export function workforceMessage(mission) {
  const workforce = mission.workforce;
  if (!workforce) return '';
  const fa = (mission.prompt || '').match(/[\u0600-\u06FF]/) !== null;
  const counts = {};
  for (const entry of Object.values(workforce.assignments || {})) counts[entry.name] = (counts[entry.name] || 0) + 1;
  const parts = Object.entries(counts).map(([name, count]) => `${name} ×${count}`);
  return fa
    ? `نیروی کاری: ${parts.join(' · ')}${Object.keys(workforce.assignments).length > 1 ? ' — کارهای مستقل موازی اجرا می‌شوند.' : ''}`
    : `Workforce: ${parts.join(' · ')}${Object.keys(workforce.assignments).length > 1 ? ' — independent tasks run in parallel.' : ''}`;
}

/** What the API shows of the workforce. */
export function publicWorkforce(workforce) {
  if (!workforce) return null;
  return {
    used: workforce.used || [],
    assignments: workforce.assignments || {},
  };
}
