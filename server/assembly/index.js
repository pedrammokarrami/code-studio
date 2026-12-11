import { acquire, inspectProject, validateCandidate } from './acquire.js';
import { install, installPlan } from './install.js';
import { build, startAndProbe } from './run.js';

/**
 * Assembly of one existing project: validate, acquire, inspect, install, build,
 * run, probe. Every stage is PASS, FAIL or BLOCKED with the command evidence that
 * decided it. The run stops at the first stage that is not PASS.
 *
 * BLOCKED means the environment could not run the step (no network, tool missing).
 * FAIL means the step ran and the project or the candidate did not meet the check.
 */

// Pinned at the head of master when fetched: lucaspulliese/next-ecommerce, MIT,
// Next.js 15 storefront with product data in src/utils/data (no database).
export const CANDIDATE = {
  url: 'https://github.com/lucaspulliese/next-ecommerce',
  commit: 'c65309c9d6eead436e8213973f5349695a7f6adc',
};

export const DEMO_PATHS = [
  { path: '/', expect: /<html/i },
  { path: '/products', expect: /<html/i },
  { path: '/cart', expect: /<html/i },
];

// A tool that could not start is an environment problem, not a project failure.
const outcome = (result) => {
  if (result.exitCode === 0) return 'PASS';
  if (result.exitCode === null && !result.timedOut) return 'BLOCKED';
  return 'FAIL';
};

export async function assemble({ url, commit, workspace, port = 3100, log = () => {} }) {
  const evidence = {
    candidate: { url, commit },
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
    stage('install', installStatus, { reason: `${plan.manager} exited ${installed.exitCode}` });
    return finish(installStatus);
  }
  stage('install', 'PASS', { detail: `${plan.manager} ${plan.args[0]} --ignore-scripts` });

  if (!profile.scripts.build) {
    stage('build', 'FAIL', { reason: 'the project declares no build script' });
    return finish('FAIL');
  }
  const built = await build(workspace, plan.manager);
  record('build', built);
  const buildStatus = outcome(built);
  if (buildStatus !== 'PASS') {
    stage('build', buildStatus, { reason: `build exited ${built.exitCode}` });
    return finish(buildStatus);
  }
  stage('build', 'PASS');

  const preview = await startAndProbe({ dir: workspace, manager: plan.manager, port, paths: DEMO_PATHS });
  evidence.preview = { url: `http://127.0.0.1:${port}`, ...preview };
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
    stage('preview', 'FAIL', { reason: `${failed.length} page check(s) failed` });
    return finish('FAIL');
  }
  if (!preview.stopped) {
    stage('preview', 'FAIL', { reason: 'the application process did not exit after SIGTERM and SIGKILL' });
    return finish('FAIL');
  }
  stage('preview', 'PASS', {
    detail: `${preview.checks.length} pages answered on port ${port}; process stopped by ${preview.stopMethod}`,
  });
  return finish('PASS');
}
