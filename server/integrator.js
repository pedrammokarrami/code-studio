import { readyTasks } from './graph.js';

/**
 * Integration engine.
 *
 * Each completed task already lives on its own branch; the integration engine
 * merges those branches into the mission branch in dependency order, records the
 * merge commit, and reports conflicts with the files that collided so the
 * supervisor can send the work back to an agent instead of silently keeping the
 * first version it saw.
 */
export async function mergeCompletedTasks({ mission, workspaces, emit = () => {} }) {
  const merged = new Set((mission.integrations || []).filter((entry) => entry.status === 'merged').map((entry) => entry.taskId));
  const tasks = Object.values(mission.tasks || {});

  // Dependency order: merge producers before consumers.
  const order = [];
  const seen = new Set();
  const byId = new Map(tasks.map((task) => [task.id, task]));
  function visit(task) {
    if (seen.has(task.id)) return;
    seen.add(task.id);
    for (const dep of task.deps || []) {
      const dependency = byId.get(dep);
      if (dependency) visit(dependency);
    }
    order.push(task);
  }
  for (const task of tasks) visit(task);

  const results = [];
  for (const task of order) {
    if (task.status !== 'COMPLETED') continue;
    if (merged.has(task.id)) continue;
    const result = await workspaces.mergeTask(mission, task);
    const record = {
      taskId: task.id,
      title: task.title,
      branch: task.branch,
      status: result.status,
      commit: result.commit || null,
      conflicts: result.conflicts || [],
      at: new Date().toISOString(),
    };
    mission.integrations = [...(mission.integrations || []), record];
    results.push(record);
    await emit({ type: 'integration', ...record });
    if (result.status === 'conflict') {
      task.status = 'RETRYING';
      task.note = `Integration conflict in: ${record.conflicts.join(', ') || 'unknown files'}. Re-running on the current mission branch.`;
      task.evidence = null;
      task.pendingMerge = true;
      // Dependents must wait for the repaired version.
      task.history = [...(task.history || []), { at: record.at, event: 'integration-conflict', conflicts: record.conflicts }];
      break;
    }
  }
  return results;
}

export function integrationSummary(mission) {
  const integrations = mission.integrations || [];
  const merged = integrations.filter((entry) => entry.status === 'merged');
  const conflicts = integrations.filter((entry) => entry.status === 'conflict');
  return {
    merged: merged.length,
    conflicts: conflicts.length,
    commits: merged.map((entry) => ({ taskId: entry.taskId, commit: entry.commit })).filter((entry) => entry.commit),
    conflictFiles: [...new Set(conflicts.flatMap((entry) => entry.conflicts || []))],
  };
}

export function pendingMerges(mission) {
  const merged = new Set((mission.integrations || []).filter((entry) => entry.status === 'merged').map((entry) => entry.taskId));
  return Object.values(mission.tasks || {}).filter((task) => task.status === 'COMPLETED' && !merged.has(task.id));
}

export { readyTasks };
