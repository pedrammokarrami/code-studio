import path from 'node:path';
import { acquire, inspectProject, validateCandidate } from './acquire.js';
import { install, installPlan, scriptCommand, TOOL_ENV } from './install.js';
import { build, startAndProbe } from './run.js';
import { runCommand } from '../util.js';

/**
 * Assembly of one existing project: validate, acquire, inspect, install, and then
 * the check the project itself declares. Every stage is PASS, FAIL or BLOCKED with
 * the command evidence that decided it, and the run stops at the first stage that
 * is not PASS.
 *
 * BLOCKED means the environment could not run the step (no network, tool missing).
 * FAIL means the step ran and the project or the candidate did not meet the check.
 *
 * Every candidate is pinned to one exact commit, so the evidence names the version
 * that was verified and nothing can move under it.
 */

// Pinned at the head of master when fetched: lucaspulliese/next-ecommerce, MIT,
// Next.js 15 storefront with product data in src/utils/data (no database).
const NEXT_ECOMMERCE = {
  id: 'next-ecommerce',
  kind: 'web-app',
  url: 'https://github.com/lucaspulliese/next-ecommerce',
  commit: 'c65309c9d6eead436e8213973f5349695a7f6adc',
};

// Pinned at the head of main when fetched: tt-a1i/archify, Apache-2.0, the agent
// skill that turns a codebase, a plan or an idea into one interactive HTML diagram.
// It is a pnpm project that is not a server, so its own suite is what verifies it.
const ARCHIFY = {
  id: 'archify',
  kind: 'suite',
  url: 'https://github.com/tt-a1i/archify',
  commit: '3383334ae2d443457af080e4f611e94c26cf12a6',
};

/** The candidates this engine may assemble, each pinned to one exact commit. */
export const CANDIDATES = [NEXT_ECOMMERCE, ARCHIFY];

/** The candidate a run assembles when it is not told which one. */
export const CANDIDATE = NEXT_ECOMMERCE;

// HTTP checks prove the server answers with the markup that the page renders on the server.
// Product cards are loaded in the browser from /api/products, so they are verified by the
// browser check (scripts/browser-check.js), not here.
export const DEMO_PATHS = [
  { path: '/', expect: /Why should you choose us/ },
  { path: '/products', expect: /products-page/ },
  { path: '/cart', expect: /Shopping Cart/ },
  { path: '/product/1', expect: /product-single/ },
];

// A tool that could not start is an environment problem, not a project failure.
const outcome = (result) => {
  if (result.exitCode === 0) return 'PASS';
  if (result.exitCode === null && !result.timedOut) return 'BLOCKED';
  return 'FAIL';
};

/**
 * Run the browser check against the live application. It is a separate process
 * (Playwright with Chromium), so its own crashes cannot take down the assembly.
 * The report it writes is the evidence; its exit code decides PASS or FAIL.
 */
export function browserCheckFor(evidenceDir) {
  return async (baseUrl) => {
    // The demo runs from the factory root, so the script is resolved from there.
    const scriptPath = path.join(process.cwd(), 'scripts', 'browser-check.js');
    const result = await runCommand(process.execPath, [scriptPath, baseUrl, evidenceDir], { timeoutMs: 600_000 });
    const summary = result.output.split('\n').filter((line) => line.startsWith('[browser]')).slice(-1)[0] || '';
    return {
      ok: result.exitCode === 0,
      detail: summary || `browser check exit ${result.exitCode}`,
      error: result.exitCode === 0 ? null : `browser check exited ${result.exitCode}: ${summary}`,
      command: result.command,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      output: result.output,
    };
  };
}

/**
 * Assemble one candidate: its clone is validated and acquired at the pinned
 * commit, inspected without being executed, its locked dependencies are
 * installed, and then it is verified by what it declares — a server candidate by
 * its build, its start script and its pages (and the browser check when one is
 * given), a project that is not a server by its own test suite.
 */
export async function assemble({ candidate = CANDIDATE, workspace, port = 3100, evidenceDir = null, log = () => {} }) {
  const { url, commit } = candidate;
  const kind = candidate.kind || 'web-app';
  const evidence = {
    candidate: { id: candidate.id || null, kind, url, commit },
    status: 'FAIL',
    stages: [],
    commands: [],
    provenance: null,
    profile: null,
    preview: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };

  const finish = (status) => {
    evidence.status = status;
    evidence.finishedAt = new Date().toISOString();
    return evidence;
  };
  const stage = (name, status, detail = {}) => {
    evidence.stages.push({ name, status, ...detail });
    log(`[${name}] ${status}${detail.reason ? ` - ${detail.reason}` : ''}${detail.detail ? ` (${detail.detail})` : ''}`);
    return status;
  };
  const record = (name, result) => {
    evidence.commands.push({
      stage: name,
      command: result.command,
      exitCode: result.exitCode,
      timedOut: Boolean(result.timedOut),
      durationMs: result.durationMs,
      output: result.output,
    });
  };

  const valid = validateCandidate({ url, commit });
  if (!valid.ok) {
    stage('validate', 'FAIL', { reason: valid.reason });
    return finish('FAIL');
  }
  stage('validate', 'PASS');

  const acquired = await acquire({ url, commit, dir: workspace });
  acquired.steps.forEach((step) => record('acquire', step));
  if (!acquired.ok) {
    const status = acquired.kind === 'external' ? 'BLOCKED' : 'FAIL';
    stage('acquire', status, { reason: acquired.reason });
    return finish(status);
  }
  evidence.provenance = acquired.provenance;
  stage('acquire', 'PASS', { detail: `${acquired.provenance.origin} at ${acquired.provenance.commit}` });

  const profile = await inspectProject(workspace);
  evidence.profile = profile;
  if (!profile.hasPackageJson) {
    stage('inspect', 'FAIL', { reason: 'the project has no package.json' });
    return finish('FAIL');
  }
  stage('inspect', 'PASS', {
    detail: `lockfile ${profile.lockfile || 'none'}, build script ${profile.scripts.build ? 'yes' : 'no'}, licence ${profile.license}`,
  });

  const plan = installPlan(profile);
  if (!plan.ok) {
    stage('install', 'FAIL', { reason: plan.reason });
    return finish('FAIL');
  }
  const installed = await install(workspace, plan);
  record('install', installed);
  const installStatus = outcome(installed);
  if (installStatus !== 'PASS') {
    stage('install', installStatus, { reason: `${installed.command} exited ${installed.exitCode}` });
    return finish(installStatus);
  }
  stage('install', 'PASS', { detail: installed.command });

  // A project that is not a server is verified by the suite it declares itself.
  if (kind === 'suite') {
    if (!profile.scripts.test) {
      stage('suite', 'FAIL', { reason: 'the project declares neither a build/start script nor a test script' });
      return finish('FAIL');
    }
    const command = scriptCommand(plan, 'test');
    const suite = await runCommand(command.manager, command.args, { cwd: workspace, timeoutMs: 900_000, env: TOOL_ENV });
    record('suite', suite);
    const suiteStatus = outcome(suite);
    if (suiteStatus !== 'PASS') {
      stage('suite', suiteStatus, { reason: `${suite.command} exited ${suite.exitCode}` });
      return finish(suiteStatus);
    }
    stage('suite', 'PASS', { detail: suite.command });
    return finish('PASS');
  }

  if (!profile.scripts.build) {
    stage('build', 'FAIL', { reason: 'the project declares no build script' });
    return finish('FAIL');
  }
  const built = await build(workspace, plan);
  record('build', built);
  const buildStatus = outcome(built);
  if (buildStatus !== 'PASS') {
    stage('build', buildStatus, { reason: `build exited ${built.exitCode}` });
    return finish(buildStatus);
  }
  stage('build', 'PASS');

  const preview = await startAndProbe({
    dir: workspace,
    plan,
    port,
    paths: DEMO_PATHS,
    afterReady: evidenceDir ? browserCheckFor(evidenceDir) : null,
  });
  evidence.preview = { url: `http://127.0.0.1:${port}`, ...preview };
  if (preview.afterResult?.command) {
    record('browser', {
      command: preview.afterResult.command,
      exitCode: preview.afterResult.exitCode,
      durationMs: preview.afterResult.durationMs || 0,
      output: preview.afterResult.output,
    });
  }
  if (preview.exit?.error) {
    stage('preview', 'BLOCKED', { reason: `could not start: ${preview.exit.error}` });
    return finish('BLOCKED');
  }
  if (!preview.ready) {
    stage('preview', 'FAIL', { reason: 'the application did not answer on its port' });
    return finish('FAIL');
  }
  const failed = preview.checks.filter((check) => !check.ok);
  if (failed.length) {
    stage('preview', 'FAIL', { reason: `${failed.length} page check(s) failed: ${failed.map((c) => c.path).join(', ')}` });
    return finish('FAIL');
  }
  if (!preview.stopped) {
    stage('preview', 'FAIL', { reason: 'the application process did not exit after SIGTERM and SIGKILL' });
    return finish('FAIL');
  }
  stage('preview', 'PASS', {
    detail: `${preview.checks.length} pages with expected markup on port ${port}; process stopped by ${preview.stopMethod}`,
  });

  // Browser verification is a separate stage so its result is reported on its own.
  if (preview.afterResult && preview.afterResult.ok === false) {
    stage('browser', 'FAIL', { reason: preview.afterResult.error || 'browser check failed' });
    return finish('FAIL');
  }
  if (!preview.afterResult) {
    stage('browser', 'BLOCKED', { reason: 'the browser check did not run' });
    return finish('BLOCKED');
  }
  stage('browser', 'PASS', { detail: preview.afterResult.detail });
  return finish('PASS');
}
