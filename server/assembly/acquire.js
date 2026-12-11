import fsp from 'node:fs/promises';
import path from 'node:path';
import { runCommand, safeJoin } from '../util.js';

/**
 * Acquisition of an existing project: a clone pinned to one commit.
 *
 * Nothing from the candidate is executed here. The clone is read, the exact commit
 * that was evaluated is checked out, and the checkout is compared with the request.
 */

const GIT_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/;
const SHA = /^[0-9a-f]{40}$/;
const GIT_ENV = { GIT_TERMINAL_PROMPT: '0' };

export function validateCandidate({ url, commit }) {
  if (!GIT_URL.test(String(url || ''))) {
    return { ok: false, reason: 'Only https://github.com/<owner>/<repo> candidates are accepted.' };
  }
  if (!SHA.test(String(commit || ''))) {
    return { ok: false, reason: 'A full 40-character commit SHA is required, so the exact version is recorded.' };
  }
  return { ok: true };
}

/**
 * Clone the candidate into `dir` and check out `commit`.
 * `kind` tells the caller why it failed: 'external' (network, repository or
 * permissions: BLOCKED) or 'integrity' (the candidate is not what was approved: FAIL).
 */
export async function acquire({ url, commit, dir }) {
  const check = validateCandidate({ url, commit });
  if (!check.ok) return { ok: false, kind: 'integrity', reason: check.reason, steps: [] };

  const steps = [];
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(path.dirname(dir), { recursive: true });

  const clone = await runCommand('git', ['clone', '--no-checkout', '--quiet', url, dir], { timeoutMs: 300_000, env: GIT_ENV });
  steps.push(clone);
  if (clone.exitCode !== 0) {
    return { ok: false, kind: 'external', reason: 'git clone failed (network, repository or permissions)', steps };
  }

  const checkout = await runCommand('git', ['-c', 'advice.detachedHead=false', 'checkout', '--quiet', commit], {
    cwd: dir,
    timeoutMs: 120_000,
    env: GIT_ENV,
  });
  steps.push(checkout);
  if (checkout.exitCode !== 0) return { ok: false, kind: 'integrity', reason: `commit ${commit} is not in the repository`, steps };

  const head = await runCommand('git', ['rev-parse', 'HEAD'], { cwd: dir, timeoutMs: 10_000 });
  steps.push(head);
  const resolved = head.output.trim();
  if (resolved !== commit) {
    return { ok: false, kind: 'integrity', reason: 'checked-out commit does not match the pinned one', steps };
  }

  const origin = await runCommand('git', ['remote', 'get-url', 'origin'], { cwd: dir, timeoutMs: 10_000 });
  steps.push(origin);
  return {
    ok: true,
    kind: null,
    steps,
    provenance: { url, commit: resolved, origin: origin.output.trim() },
  };
}

/** Read the candidate's manifests and licence without executing anything. */
export async function inspectProject(dir) {
  const read = async (file) => {
    try {
      return await fsp.readFile(safeJoin(dir, file), 'utf8');
    } catch {
      return null;
    }
  };
  const pkgRaw = await read('package.json');
  const lockfiles = {
    npm: (await read('package-lock.json')) !== null,
    yarn: (await read('yarn.lock')) !== null,
    pnpm: (await read('pnpm-lock.yaml')) !== null,
  };
  const lockfile = lockfiles.npm ? 'npm' : lockfiles.yarn ? 'yarn' : lockfiles.pnpm ? 'pnpm' : null;
  const pkg = pkgRaw ? safeParse(pkgRaw) : null;
  const licenseText = (await read('LICENSE')) ?? (await read('LICENSE.md')) ?? '';
  return {
    hasPackageJson: pkgRaw !== null,
    packageName: pkg?.name || null,
    scripts: pkg?.scripts || {},
    dependencies: Object.keys(pkg?.dependencies || {}),
    devDependencies: Object.keys(pkg?.devDependencies || {}),
    lockfile,
    packageManager: pkg?.packageManager || null,
    license: detectLicense(licenseText),
  };
}

export function detectLicense(text) {
  if (/MIT License/i.test(text)) return 'MIT';
  if (/Apache License,? Version 2\.0/i.test(text)) return 'Apache-2.0';
  if (/BSD [23]-Clause/i.test(text)) return 'BSD';
  if (/GNU (Affero )?General Public License/i.test(text)) return 'GPL-family (copyleft)';
  return 'unknown';
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
