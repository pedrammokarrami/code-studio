import { AgentError, runBlueprintTask } from './builtin.js';
import { runCliAgent } from './cli.js';
import { generateFiles, hasProvider } from './llm.js';
import { runRemote } from '../remote/ssh.js';
import { applyPatch, readRemoteFile } from '../remote/repair.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ensureDir, safeJoin, truncate } from '../util.js';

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

/** A server session is usable only when it has a host, a user and one credential. */
export function serverConfigured(remote = {}) {
  return Boolean(remote.host && remote.user && (remote.key || remote.keyPath || remote.password));
}

/**
 * Run one task's declared commands on the server itself, over the same ssh
 * session the app uses. Each command keeps its real exit code and the tail of its
 * output; a command that was not run says so instead of looking successful.
 */
export async function runServerCommands(task, settings) {
  const remote = settings?.remote || {};
  const configured = serverConfigured(remote);
  const commands = [];
  for (const declared of task.remoteSpec?.commands || []) {
    const entry = {
      id: declared.id || 'command',
      command: String(declared.run || ''),
      expect: declared.expect === undefined ? '' : String(declared.expect),
      exitCode: null,
      ok: false,
      note: '',
      output: '',
    };
    if (!configured) {
      entry.note = 'Not run: no server host, user and credential are stored in Settings.';
      commands.push(entry);
      continue;
    }
    let result = await runRemote(remote, entry.command, { timeoutMs: 60000 });
    // The first connections of a fresh container can race on the host key file;
    // a refused login is a real answer and is never retried.
    if (!result.ok && result.exitCode === 255 && !/Permission denied/i.test(String(result.output || ''))) {
      result = await runRemote(remote, entry.command, { timeoutMs: 60000 });
    }
    entry.exitCode = result.exitCode ?? null;
    entry.output = truncate(
      String(result.output || '')
        .split('\n')
        .filter((line) => !/^Warning: Permanently added /.test(line))
        .join('\n')
        .trim(),
      600,
    );
    const mentions = !entry.expect || entry.output.includes(entry.expect);
    entry.ok = Boolean(result.ok) && mentions;
    if (!entry.ok) {
      // Keep what the server itself said, so a failure names its own cause.
      const last = entry.output.split('\n').filter(Boolean).pop() || '';
      entry.note = result.ok
        ? `The answer did not contain “${entry.expect}”.`
        : [result.reason, last].filter(Boolean).join(' · ') || `exit ${entry.exitCode} on ${remote.host}`;
    }
    commands.push(entry);
  }
  return { configured, host: remote.host || '', commands };
}

/**
 * Apply one task's declared changes on the server itself: read the file, skip it
 * when the change is already there, write the new contents through the repair
 * tool (which keeps a timestamped backup and restores it when the check fails).
 */
export async function runServerPatches(task, settings) {
  const remote = settings?.remote || {};
  const configured = serverConfigured(remote);
  const patches = [];
  for (const declared of task.remoteSpec?.patches || []) {
    const entry = {
      file: String(declared.file || ''),
      action: 'skipped',
      ok: false,
      note: '',
      backup: null,
    };
    if (!configured) {
      entry.note = 'Not applied: no server host, user and credential are stored in Settings.';
      patches.push(entry);
      continue;
    }
    const read = await readRemoteFile(remote, entry.file);
    if (!read.ok) {
      entry.note = `Could not read ${entry.file}: ${read.reason || read.kind}`;
      patches.push(entry);
      continue;
    }
    const current = String(read.contents || '');
    if (declared.find && current.includes(String(declared.find))) {
      entry.action = 'already';
      entry.ok = true;
      entry.note = 'The change is already on the server.';
      patches.push(entry);
      continue;
    }
    let next = '';
    if (declared.replace) {
      const from = String(declared.replace.from || '');
      if (!current.includes(from)) {
        entry.action = 'failed';
        entry.note = `The text to replace was not found in ${entry.file}.`;
        patches.push(entry);
        continue;
      }
      next = current.replace(from, String(declared.replace.to || ''));
    } else {
      next = `${current.trimEnd()}\n\n${String(declared.append || '')}\n`;
    }
    const applied = await applyPatch(remote, { file: entry.file, content: next, check: declared.check || 'none' });
    entry.action = applied.ok ? 'applied' : 'failed';
    entry.ok = Boolean(applied.ok);
    entry.backup = applied.backup || null;
    entry.note = applied.ok ? '' : applied.reason || 'the verification failed and the file was restored';
    patches.push(entry);
  }
  return { configured, host: remote.host || '', patches };
}

/**
 * Run one task with the best available agent:
 *   1. the CLI driver chosen in Settings (OpenHands, Goose, OpenCode, JCode, ACP),
 *   2. the provider-backed coding agent for architecturally generated tasks,
 *   3. the built-in blueprint agent for blueprint tasks.
 * A missing capability raises AgentUnavailableError; it never fakes a result.
 */
export async function executeTask({ mission, task, settings, provider, workspaceDir }) {
  // A site task works on the server itself over ssh, then measures the public
  // routes over https from this container. No model is needed for either.
  if (task.generator === 'site' && task.remoteSpec) {
    // The change comes first, so the command that verifies it reads the new file.
    const changes = await runServerPatches(task, settings);
    const server = await runServerCommands(task, settings);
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
      '## Changes on the server',
      '',
      ...(changes.patches.length ? [] : ['_This task changes no file on the server._']),
      ...changes.patches.map(
        (patch) => `- \`${patch.file}\` ${patch.action} — ${patch.ok ? 'PASS' : 'FAIL'}${patch.backup ? ` (backup ${patch.backup})` : ''}${patch.note ? ` (${patch.note})` : ''}`,
      ),
      '',
      '## Commands on the server',
      '',
      ...(server.commands.length ? [] : ['_This task declared no command for the server._']),
      ...server.commands.map(
        (command) =>
          `- \`${command.id}\` exit ${command.exitCode === null ? 'not run' : command.exitCode} — \`${truncate(command.command, 160)}\` — ${
            command.ok ? 'PASS' : 'NOT VERIFIED'
          }${command.note ? ` (${command.note})` : ''}`,
      ),
      '',
      '## Live routes measured from the factory',
      '',
      ...checks.map((check) => `- \`${check.id}\` ${check.detail} (expected ${check.expected}) — ${check.ok ? 'PASS' : 'FAIL'}`),
      '',
      server.configured
        ? `Commands were run over ssh on ${server.host}; the live routes were measured over https.`
        : 'No server session is stored in Settings, so the commands were not run and only the live routes were measured over https.',
    ];
    // One report file per task: four tasks writing one file would conflict on merge.
    const files = await writeFiles(workspaceDir, { [`site-reports/${task.id}.md`]: `${lines.join('\n')}\n` });
    // A task that declares commands or changes has not done its job until they ran.
    if ((server.commands.length || changes.patches.length) && !server.configured) {
      throw new AgentError(
        `${task.id} declares work for the server (${server.commands.length} command(s), ${changes.patches.length} change(s)), ` +
          'but no server session is stored: put the host, the user and the password in Settings ' +
          '(or REMOTE_HOST, REMOTE_USER and REMOTE_PASSWORD) and resume the mission.',
        { retryable: false },
      );
    }
    const failedChanges = changes.patches.filter((patch) => !patch.ok);
    if (failedChanges.length) {
      throw new AgentError(
        `The change on the server failed for ${task.id}: ${failedChanges.map((patch) => `${patch.file} (${patch.note || 'not applied'})`).join(', ')}`,
        { retryable: false },
      );
    }
    const failedCommands = server.commands.filter((command) => !command.ok && command.exitCode !== null);
    const failed = checks.filter((check) => !check.ok);
    if (!checks.length && !server.commands.length) throw new AgentError(`No check was declared for ${task.id}.`, { retryable: false });
    if (failedCommands.length) {
      throw new AgentError(
        `Server command failed for ${task.id}: ${failedCommands.map((command) => `${command.id} ${command.note || 'not verified'}`).join(', ')}`,
        { retryable: false },
      );
    }
    if (failed.length) {
      throw new AgentError(`Site check failed: ${failed.map((check) => `${check.id} ${check.status ?? 'unreachable'}`).join(', ')}`, { retryable: false });
    }
    const ran = server.commands.filter((command) => command.exitCode !== null);
    const written = changes.patches.filter((patch) => patch.action === 'applied').length;
    const summary = [
      ran.length ? `${ran.filter((command) => command.ok).length}/${ran.length} server command(s) passed on ${server.host}` : 'no server command ran',
      written || changes.patches.length ? `${written}/${changes.patches.length} file(s) changed on the server` : '',
      `${checks.length} live check(s) passed`,
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      agent: ran.length || written ? 'site-server' : 'site-check',
      summary,
      files,
      usage: null,
      commands: server.commands,
      patches: changes.patches,
    };
  }

  const chosen = settings.agentDriver && settings.agentDriver !== 'auto' ? settings.agentDriver : null;

  if (chosen && chosen !== 'builtin') {
    try {
      const result = await runCliAgent({ driverId: chosen, prompt: promptForTask(mission, task), cwd: workspaceDir });
      return { ...result, files: result.files || [], fallback: false };
    } catch (error) {
      // Fallback when the chosen agent fails: a blueprint task can still be done
      // by the built-in blueprint agent, and the fallback is recorded.
      if (task.generator !== 'site') {
        try {
          const result = await runBlueprintTask({ mission, task, workspaceDir });
          return { ...result, fallback: true, fallbackReason: String(error?.message || 'the CLI agent failed').slice(0, 200) };
        } catch {
          throw error;
        }
      }
      throw error;
    }
  }

  const needsProvider = task.generator === 'provider';
  if (needsProvider) {
    if (!hasProvider(provider)) {
      throw new AgentUnavailableError(
        'This task was planned by an architecture agent and needs a model provider. Add an OpenAI-compatible endpoint in Settings, then resume the mission.',
      );
    }
    try {
      const result = await generateFiles({ provider, task });
      const written = await writeFiles(workspaceDir, result.files);
      return { agent: 'provider', summary: result.summary, files: written, usage: result.usage, commands: [], fallback: false };
    } catch (error) {
      // Fallback: a blueprint capability behind this task id still builds real files.
      try {
        const result = await runBlueprintTask({ mission, task, workspaceDir });
        return { ...result, fallback: true, fallbackReason: String(error?.message || 'the provider agent failed').slice(0, 200) };
      } catch {
        throw error;
      }
    }
  }

  return { ...(await runBlueprintTask({ mission, task, workspaceDir })), fallback: false };
}
