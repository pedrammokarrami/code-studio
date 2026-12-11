/**
 * Dependency graph over mission tasks.
 *
 * A task is eligible to run when it is PLANNED, READY or RETRYING, holds no
 * live lease, and every task it depends on is COMPLETED. Cycles are rejected at
 * planning time so the scheduler can never deadlock.
 */

const RUNNABLE = new Set(['PLANNED', 'READY', 'RETRYING']);
const ACTIVE = new Set(['QUEUED', 'RUNNING', 'VALIDATING']);

export function taskList(mission) {
  return Object.values(mission.tasks || {});
}

export function validateGraph(tasks) {
  const problems = [];
  const ids = new Set(tasks.map((task) => task.id));
  for (const task of tasks) {
    for (const dep of task.deps || []) {
      if (!ids.has(dep)) problems.push(`task ${task.id} depends on unknown task ${dep}`);
      if (dep === task.id) problems.push(`task ${task.id} depends on itself`);
    }
  }
  const cycle = findCycle(tasks);
  if (cycle.length) problems.push(`dependency cycle: ${cycle.join(' -> ')}`);
  return problems;
}

export function findCycle(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const state = new Map();
  const stack = [];
  let found = [];

  function visit(id) {
    if (found.length) return;
    const status = state.get(id);
    if (status === 'done') return;
    if (status === 'visiting') {
      const start = stack.indexOf(id);
      found = [...stack.slice(start), id];
      return;
    }
    state.set(id, 'visiting');
    stack.push(id);
    const task = byId.get(id);
    for (const dep of task?.deps || []) {
      if (byId.has(dep)) visit(dep);
      if (found.length) break;
    }
    stack.pop();
    state.set(id, 'done');
  }

  for (const task of tasks) visit(task.id);
  return found;
}

export function readyTasks(mission) {
  const tasks = taskList(mission);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return tasks.filter((task) => {
    if (!RUNNABLE.has(task.status)) return false;
    if (task.lease) return false;
    return (task.deps || []).every((dep) => byId.get(dep)?.status === 'COMPLETED');
  });
}

export function isActive(mission) {
  return taskList(mission).some((task) => ACTIVE.has(task.status));
}

export function nextRunnable(mission) {
  const ready = readyTasks(mission);
  if (!ready.length) return null;
  return ready.sort((a, b) => (a.complexity || 1) - (b.complexity || 1) || a.id.localeCompare(b.id))[0];
}

export function blockedBy(mission, task) {
  const byId = new Map(taskList(mission).map((item) => [item.id, item]));
  return (task.deps || [])
    .map((id) => byId.get(id))
    .filter((dep) => dep && dep.status !== 'COMPLETED')
    .map((dep) => dep.id);
}

/** Mark everything downstream of a task that will never recover as BLOCKED. */
export function propagateBlocked(mission, failedTaskId, reason) {
  const tasks = taskList(mission);
  const dependents = new Map();
  for (const task of tasks) {
    for (const dep of task.deps || []) {
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep).push(task.id);
    }
  }
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const blocked = [];
  const queue = [...(dependents.get(failedTaskId) || [])];
  while (queue.length) {
    const id = queue.shift();
    const task = byId.get(id);
    if (!task || task.status === 'COMPLETED' || task.status === 'BLOCKED') continue;
    if (task.status === 'FAILED' && task.id !== failedTaskId) {
      // already failed: still walk through it to reach its own dependents
    } else {
      task.status = 'BLOCKED';
      task.note = reason;
      blocked.push(task.id);
    }
    queue.push(...(dependents.get(id) || []));
  }
  return blocked;
}

export function levels(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const depth = new Map();
  function depthOf(id, seen = new Set()) {
    if (depth.has(id)) return depth.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const task = byId.get(id);
    const deps = (task?.deps || []).filter((dep) => byId.has(dep));
    const value = deps.length ? Math.max(...deps.map((dep) => depthOf(dep, seen))) + 1 : 0;
    depth.set(id, value);
    return value;
  }
  for (const task of tasks) depthOf(task.id);
  return tasks.map((task) => ({ id: task.id, level: depth.get(task.id) || 0 }));
}

export function progress(mission) {
  const tasks = taskList(mission);
  const counts = {};
  for (const task of tasks) counts[task.status] = (counts[task.status] || 0) + 1;
  const completed = counts.COMPLETED || 0;
  return {
    total: tasks.length,
    completed,
    failed: (counts.FAILED || 0) + (counts.BLOCKED || 0),
    running: (counts.RUNNING || 0) + (counts.VALIDATING || 0),
    queued: counts.QUEUED || 0,
    counts,
    percent: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
  };
}
