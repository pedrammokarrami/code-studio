import fsp from 'node:fs/promises';
import path from 'node:path';
import { getBlueprint } from '../blueprints/index.js';
import { generateCapabilityFiles } from '../planner.js';
import { ensureDir, safeJoin } from '../util.js';

export class AgentError extends Error {
  constructor(message, { retryable = true } = {}) {
    super(message);
    this.name = 'AgentError';
    this.retryable = retryable;
  }
}

export function capabilityFor(mission, taskId) {
  const blueprint = getBlueprint(mission.blueprint?.id);
  if (!blueprint) return null;
  const capability = blueprint.capabilities.find((item) => `T-${item.id}` === taskId);
  return capability ? { blueprint, capability } : null;
}

/**
 * Built-in blueprint agent: materialises one capability of the selected
 * blueprint into its own worktree. No model call, no network — deterministic,
 * reviewable code whose acceptance is decided by the task's own test suite.
 */
export async function runBlueprintTask({ mission, task, workspaceDir }) {
  const found = capabilityFor(mission, task.id);
  if (!found) throw new AgentError(`No blueprint capability is registered for task ${task.id}.`, { retryable: false });
  const files = generateCapabilityFiles(found.blueprint, found.capability, mission.variables || {});
  const paths = Object.keys(files);
  if (!paths.length) throw new AgentError(`Blueprint capability ${task.id} declares no files.`, { retryable: false });

  const written = [];
  for (const relative of paths) {
    const target = safeJoin(workspaceDir, relative);
    if (!target) throw new AgentError(`Refusing to write outside the workspace: ${relative}`, { retryable: false });
    await ensureDir(path.dirname(target));
    await fsp.writeFile(target, files[relative]);
    written.push({ path: relative, bytes: Buffer.byteLength(files[relative]), lines: files[relative].split('\n').length });
  }

  return {
    agent: 'blueprint',
    summary: `Materialised ${written.length} file(s) for “${found.capability.title}”.`,
    files: written,
    usage: null,
    commands: [],
  };
}

/** Used when a provider-backed task has to fall back to a known-good reference implementation. */
export async function copyBlueprintFiles({ mission, workspaceDir, paths }) {
  const blueprint = getBlueprint(mission.blueprint?.id);
  if (!blueprint) throw new AgentError('No blueprint is available to reuse.', { retryable: false });
  const files = generateCapabilityFiles(blueprint, { files: paths }, mission.variables || {});
  for (const relative of Object.keys(files)) {
    const target = safeJoin(workspaceDir, relative);
    if (!target) continue;
    await ensureDir(path.dirname(target));
    await fsp.writeFile(target, files[relative]);
  }
  return Object.keys(files);
}
