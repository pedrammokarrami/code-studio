import { runCommand } from '../util.js';

/**
 * Dependency installation from the candidate's own lockfile.
 *
 * Rules:
 * - No lockfile, no install: unpinned dependency trees are never resolved.
 * - Install scripts are skipped (--ignore-scripts). A candidate's postinstall
 *   code is not run by the factory without inspection.
 */

export const TOOL_ENV = { CI: '1', NEXT_TELEMETRY_DISABLED: '1', npm_config_fund: 'false' };

// The exact argv is part of the plan, so the evidence records the flags that ran.
// yarn install without --frozen-lockfile may rewrite yarn.lock, so it is never used.
export function installPlan(profile) {
  if (!profile.lockfile) {
    return { ok: false, reason: 'No lockfile (package-lock.json or yarn.lock). Refusing to resolve dependencies without one.' };
  }
  if (profile.lockfile === 'npm') {
    return { ok: true, manager: 'npm', args: ['ci', '--ignore-scripts', '--no-audit', '--no-fund'] };
  }
  if (profile.lockfile === 'yarn') {
    return { ok: true, manager: 'yarn', args: ['install', '--frozen-lockfile', '--ignore-scripts', '--non-interactive'] };
  }
  return { ok: false, reason: 'pnpm projects are not provisioned in this image yet.' };
}

export function install(dir, plan) {
  return runCommand(plan.manager, plan.args, { cwd: dir, timeoutMs: 900_000, env: TOOL_ENV });
}
