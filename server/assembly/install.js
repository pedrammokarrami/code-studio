import { runCommand } from '../util.js';

/**
 * Dependency installation from the candidate's own lockfile.
 *
 * Rules:
 * - No lockfile, no install: unpinned dependency trees are never resolved.
 * - Install scripts are skipped (--ignore-scripts). A candidate's postinstall
 *   code is not run by the factory without inspection.
 * - pnpm is run through the exact version the candidate pins in its own
 *   `packageManager` field, so a pnpm install is as reproducible as a lockfile
 *   install; a pnpm project that pins nothing is refused rather than resolved
 *   as `latest`.
 */

export const TOOL_ENV = { CI: '1', NEXT_TELEMETRY_DISABLED: '1', npm_config_fund: 'false' };

// The exact argv is part of the plan, so the evidence records the flags that ran.
// yarn install without --frozen-lockfile may rewrite yarn.lock, so it is never used.
export function installPlan(profile) {
  if (!profile.lockfile) {
    return {
      ok: false,
      reason: 'No lockfile (package-lock.json, yarn.lock or pnpm-lock.yaml). Refusing to resolve dependencies without one.',
    };
  }
  if (profile.lockfile === 'npm') {
    return { ok: true, manager: 'npm', managerArgs: [], args: ['ci', '--ignore-scripts', '--no-audit', '--no-fund'] };
  }
  if (profile.lockfile === 'yarn') {
    return { ok: true, manager: 'yarn', managerArgs: [], args: ['install', '--frozen-lockfile', '--ignore-scripts', '--non-interactive'] };
  }
  // pnpm: the pinned version is the candidate's own field, never `latest`.
  const pinned = String(profile.packageManager || '').trim();
  if (!/^pnpm@\d+\.\d+\.\d+$/.test(pinned)) {
    return {
      ok: false,
      reason: 'A pnpm project must pin pnpm in packageManager (pnpm@x.y.z). Resolving pnpm@latest is never done.',
    };
  }
  return {
    ok: true,
    manager: 'npx',
    managerArgs: ['-y', pinned],
    args: ['install', '--frozen-lockfile', '--ignore-scripts'],
  };
}

/**
 * The argv that runs one of the candidate's own scripts through its manager.
 * npm and pnpm need `run <script>`, yarn takes the script as its own command.
 */
export function scriptCommand(plan, script, extra = []) {
  const npmLike = plan.manager === 'npm' || plan.manager === 'npx';
  const args = npmLike ? ['run', script, ...(extra.length ? ['--', ...extra] : [])] : [script, ...extra];
  return { manager: plan.manager, args: [...(plan.managerArgs || []), ...args] };
}

export function install(dir, plan) {
  return runCommand(plan.manager, [...(plan.managerArgs || []), ...plan.args], { cwd: dir, timeoutMs: 900_000, env: TOOL_ENV });
}
