import fsp from 'node:fs/promises';
import path from 'node:path';
import { ensureDir, listTree, removeDir, runCommand, safeJoin, which } from './util.js';

export class WorkspaceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WorkspaceError';
  }
}

const IGNORED = new Set(['.git', 'node_modules', 'data', '.factory']);

function branchFor(taskId) {
  return `task/${String(taskId).replace(/[^\w-]/g, '-')}`;
}

function dirName(taskId) {
  return String(taskId).replace(/[^\w-]/g, '_');
}

async function copyTree(source, target, ignore = IGNORED) {
  await ensureDir(target);
  let entries = [];
  try {
    entries = await fsp.readdir(source, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (ignore.has(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) await copyTree(from, to, ignore);
    else if (entry.isFile()) {
      await ensureDir(path.dirname(to));
      await fsp.copyFile(from, to);
    }
  }
}

/**
 * Isolated execution workspaces.
 *
 * One git repository per mission, one worktree and branch per task, so parallel
 * agents never share a directory and never silently overwrite each other. When
 * git is unavailable the manager falls back to isolated directories and records
 * that in the mission evidence instead of pretending a merge happened.
 */
export function createWorkspaceManager({ store }) {
  const modes = new Map();

  async function paths(mission) {
    const base = store.workspacePath(mission.id);
    return { base, repo: path.join(base, 'repo'), tasks: path.join(base, 'tasks') };
  }

  async function ensure(mission) {
    const layout = await paths(mission);
    if (modes.has(mission.id)) return { ...layout, mode: modes.get(mission.id) };
    await ensureDir(layout.base);
    let mode = 'directory';
    if (await which('git')) {
      await ensureDir(layout.repo);
      const marker = await runCommand('git', ['rev-parse', '--git-dir'], { cwd: layout.repo });
      if (marker.exitCode !== 0) {
        const init = await runCommand('git', ['init', '-b', 'mission'], { cwd: layout.repo });
        if (init.exitCode !== 0) {
          await runCommand('git', ['init'], { cwd: layout.repo });
          await runCommand('git', ['symbolic-ref', 'HEAD', 'refs/heads/mission'], { cwd: layout.repo });
        }
      }
      const verified = await runCommand('git', ['rev-parse', '--git-dir'], { cwd: layout.repo });
      if (verified.exitCode === 0) {
        mode = 'git';
        const head = await runCommand('git', ['rev-parse', '--verify', 'HEAD'], { cwd: layout.repo });
        if (head.exitCode !== 0) {
          await runCommand('git', ['checkout', '-B', 'mission'], { cwd: layout.repo });
          await runCommand(
            'git',
            [
              '-c',
              'user.name=Software Factory',
              '-c',
              'user.email=factory@localhost',
              '-c',
              'commit.gpgsign=false',
              'commit',
              '--allow-empty',
              '-m',
              'chore: initialise mission workspace',
            ],
            { cwd: layout.repo },
          );
        }
        const branch = await runCommand('git', ['rev-parse', '--verify', 'refs/heads/mission'], { cwd: layout.repo });
        if (branch.exitCode !== 0) mode = 'directory';
      }
    }
    modes.set(mission.id, mode);
    return { ...layout, mode };
  }

  async function createTaskWorkspace(mission, task) {
    const { repo, tasks, mode } = await ensure(mission);
    const dir = path.join(tasks, dirName(task.id));
    const branch = branchFor(task.id);
    await removeDir(dir);
    if (mode === 'git') {
      await ensureDir(tasks);
      await runCommand('git', ['worktree', 'prune'], { cwd: repo });
      await runCommand('git', ['branch', '-D', branch], { cwd: repo });
      const created = await runCommand('git', ['worktree', 'add', '-f', dir, '-b', branch, 'mission'], { cwd: repo });
      if (created.exitCode !== 0) {
        // A repository whose mission branch could not be used still gets an
        // isolated directory, so one git quirk never stops every task.
        await ensureDir(dir);
        await copyTree(repo, dir);
        return { dir, branch, mode: 'directory' };
      }
    } else {
      await ensureDir(dir);
      await copyTree(repo, dir);
    }
    return { dir, branch, mode };
  }

  async function changedFiles(dir) {
    const status = await runCommand('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir });
    if (status.exitCode !== 0) return null;
    return status.output
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.slice(2).trim());
  }

  async function commitTask({ task }) {
    const dir = task.workspace?.dir;
    if (!dir) throw new WorkspaceError(`Task ${task.id} has no workspace.`);
    if (task.workspace.mode !== 'git') {
      const files = await listTree(dir);
      return { mode: 'directory', commit: null, changed: files.filter((entry) => entry.type === 'file').map((entry) => entry.path) };
    }
    const changes = await changedFiles(dir);
    if (!changes || changes.length === 0) {
      return { mode: 'git', commit: null, changed: [], output: 'No file changes were produced.' };
    }
    await runCommand('git', ['add', '-A'], { cwd: dir });
    const commit = await runCommand(
      'git',
      ['-c', 'user.name=Software Factory', '-c', 'user.email=factory@localhost', 'commit', '-m', `${task.id}: ${task.title}`],
      { cwd: dir },
    );
    const sha = await runCommand('git', ['rev-parse', 'HEAD'], { cwd: dir });
    return {
      mode: 'git',
      commit: commit.exitCode === 0 ? sha.output.trim() : null,
      changed: changes,
      output: `${commit.output}${sha.output}`.trim(),
    };
  }

  async function mergeTask(mission, task) {
    const { repo, mode } = await ensure(mission);
    const branch = task.branch || branchFor(task.id);
    const taskMode = task.workspace?.mode || mode;
    if (taskMode !== 'git') {
      const source = task.workspace?.dir;
      if (!source) return { status: 'failed', reason: 'no workspace' };
      await copyTree(source, repo);
      return { status: 'merged', mode: taskMode, commit: null };
    }
    await runCommand('git', ['checkout', 'mission'], { cwd: repo });
    const merge = await runCommand('git', [
      '-c',
      'user.name=Software Factory',
      '-c',
      'user.email=factory@localhost',
      'merge',
      '--no-ff',
      '--no-edit',
      '-m',
      `merge: ${task.id} ${task.title}`,
      branch,
    ], { cwd: repo });
    if (merge.exitCode === 0) {
      const sha = await runCommand('git', ['rev-parse', 'HEAD'], { cwd: repo });
      return { status: 'merged', mode, commit: sha.output.trim(), output: merge.output };
    }
    const conflicts = await runCommand('git', ['diff', '--name-only', '--diff-filter=U'], { cwd: repo });
    const files = conflicts.output
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    await runCommand('git', ['merge', '--abort'], { cwd: repo });
    return { status: 'conflict', mode, conflicts: files, output: merge.output };
  }

  async function removeTaskWorkspace(mission, task) {
    const { repo, mode } = await ensure(mission);
    const dir = task.workspace?.dir;
    if (!dir) return;
    if (mode === 'git') await runCommand('git', ['worktree', 'remove', '--force', dir], { cwd: repo });
    await removeDir(dir);
  }

  async function missionTree(mission) {
    const { repo } = await ensure(mission);
    return listTree(repo);
  }

  async function readMissionFile(mission, relative) {
    const { repo } = await ensure(mission);
    const target = safeJoin(repo, relative);
    if (!target) return null;
    try {
      const stat = await fsp.stat(target);
      if (!stat.isFile()) return null;
      if (stat.size > 400_000) return 'File is too large to display in the app.';
      return await fsp.readFile(target, 'utf8');
    } catch {
      return null;
    }
  }

  async function log(mission, limit = 30) {
    const { repo, mode } = await ensure(mission);
    if (mode !== 'git') return { mode, commits: [] };
    const result = await runCommand('git', ['log', `-${limit}`, '--pretty=%H|%s|%cI'], { cwd: repo });
    const commits = result.output
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [sha, subject, date] = line.split('|');
        return { sha, subject, date };
      });
    return { mode, commits };
  }

  async function diffStat(mission) {
    const { repo, mode } = await ensure(mission);
    if (mode !== 'git') return '';
    const result = await runCommand('git', ['show', '--stat', '--oneline', 'HEAD'], { cwd: repo });
    return result.output;
  }

  return {
    ensure,
    paths,
    createTaskWorkspace,
    commitTask,
    mergeTask,
    removeTaskWorkspace,
    missionTree,
    readMissionFile,
    log,
    diffStat,
  };
}
