import { AgentError, runBlueprintTask } from './builtin.js';
import { runCliAgent } from './cli.js';
import { generateFiles, hasProvider } from './llm.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ensureDir, safeJoin } from '../util.js';

export class AgentUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AgentUnavailableError';
    this.retryable = false;
  }
}

export function promptForTask(mission, task) {
  return [
    `Mission: ${mission.prompt}`,
    `Task: ${task.title} (${task.id})`,
    `Objective: ${task.objective}`,
    task.inputs?.length ? `Existing files you may read: ${task.inputs.join(', ')}` : '',
    task.outputs?.length ? `Files you must produce: ${task.outputs.join(', ')}` : '',
    task.tests?.length ? `Tests that must pass: ${task.tests.join(', ')}` : '',
    task.acceptance?.length ? `Acceptance criteria:\n${task.acceptance.map((item) => `- ${item}`).join('\n')}` : '',
    'Work only inside the current directory. Do not touch files owned by other tasks.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function writeFiles(workspaceDir, files) {
  const written = [];
  for (const [relative, contents] of Object.entries(files)) {
    const target = safeJoin(workspaceDir, relative);
    if (!target) throw new AgentError(`Refusing to write outside the workspace: ${relative}`, { retryable: false });
    await ensureDir(path.dirname(target));
    await fsp.writeFile(target, contents);
    written.push({ path: relative, bytes: Buffer.byteLength(contents), lines: contents.split('\n').length });
  }
  return written;
}

/**
 * Run one task with the best available agent:
 *   1. the CLI driver chosen in Settings (OpenHands, Goose, OpenCode, JCode, ACP),
 *   2. the provider-backed coding agent for architecturally generated tasks,
 *   3. the built-in blueprint agent for blueprint tasks.
 * A missing capability raises AgentUnavailableError; it never fakes a result.
 */
export async function executeTask({ mission, task, settings, provider, workspaceDir }) {
  // A site task is measured from this container over https: no SSH, no model needed.
  if (task.generator === 'site' && task.remoteSpec) {
    const checks = [];
    for (const check of task.remoteSpec.checks || []) {
      const started = Date.now();
      let status = null;
      let detail = '';
      try {
        const response = await fetch(check.url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
        status = response.status;
        detail = `HTTP ${status} in ${Date.now() - started}ms`;
      } catch (error) {
        detail = `unreachable: ${error.message}`;
      }
      checks.push({ id: check.id, ok: status === (check.expect || 200), status, expected: check.expect || 200, detail });
    }
    const lines = [
      `# ${task.title}`,
      '',
      `Objective: ${task.objective}`,
      '',
      ...checks.map((check) => `- \`${check.id}\` ${check.detail} (expected ${check.expected}) — ${check.ok ? 'PASS' : 'FAIL'}`),
      '',
      'Measured from the factory container over https; nothing was changed on the site by this task.',
    ];
    // One report file per task: four tasks writing one file would conflict on merge.
    const files = await writeFiles(workspaceDir, { [`site-reports/${task.id}.md`]: `${lines.join('\n')}\n` });
    const failed = checks.filter((check) => !check.ok);
    if (!checks.length) throw new AgentError(`No check was declared for ${task.id}.`, { retryable: false });
    if (failed.length) {
      throw new AgentError(`Site check failed: ${failed.map((check) => `${check.id} ${check.status ?? 'unreachable'}`).join(', ')}`, { retryable: false });
    }
    return { agent: 'site-check', summary: `${checks.length} live check(s) passed.`, files, usage: null, commands: [] };
  }

  const chosen = settings.agentDriver && settings.agentDriver !== 'auto' ? settings.agentDriver : null;

  if (chosen && chosen !== 'builtin') {
    const result = await runCliAgent({ driverId: chosen, prompt: promptForTask(mission, task), cwd: workspaceDir });
    return { ...result, files: result.files || [] };
  }

  const needsProvider = task.generator === 'provider';
  if (needsProvider) {
    if (!hasProvider(provider)) {
      throw new AgentUnavailableError(
        'This task was planned by an architecture agent and needs a model provider. Add an OpenAI-compatible endpoint in Settings, then resume the mission.',
      );
    }
    const result = await generateFiles({ provider, task });
    const written = await writeFiles(workspaceDir, result.files);
    return { agent: 'provider', summary: result.summary, files: written, usage: result.usage, commands: [] };
  }

  return runBlueprintTask({ mission, task, workspaceDir });
}
