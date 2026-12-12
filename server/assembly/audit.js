import { acquire, inspectProject, validateCandidate } from './acquire.js';
import { install, installPlan } from './install.js';
import { build } from './run.js';
import { collectTestFiles, parseTestCounts, runCommand } from '../util.js';

/**
 * Audit an existing repository and say what really works.
 *
 * The answer is a list of facts, each one with the command that decided it:
 * what the repository contains, which tests ran, which build succeeded, and what
 * could not be checked in this environment (so it is "not tested", never a guess).
 *
 * It reuses the acquisition, install, build and test code of the assembly
 * engine; nothing new is executed and nothing is written outside the workspace.
 */

const stage = (report, name, status, detail = {}) => {
  report.stages.push({ name, status, ...detail });
  return status;
};

export async function auditRepo({ url, commit, workspace, log = () => {} }) {
  const report = {
    repo: { url, commit },
    startedAt: new Date().toISOString(),
    finishedAt: null,
    verdict: 'FAIL',
    stages: [],
    facts: [],
    commands: [],
    tests: { files: 0, total: 0, passed: 0, failed: 0 },
    whatWorks: [],
    whatIsBroken: [],
    notTested: [],
    blockers: [],
  };
  const record = (name, result) => {
    report.commands.push({
      stage: name,
      command: result.command,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      output: String(result.output || '').slice(-4000),
    });
  };
  const finish = (verdict) => {
    report.verdict = verdict;
    report.finishedAt = new Date().toISOString();
    return report;
  };

  const valid = validateCandidate({ url, commit });
  if (!valid.ok) {
    stage(report, 'validate', 'FAIL', { reason: valid.reason });
    report.whatIsBroken.push(valid.reason);
    return finish('FAIL');
  }
  stage(report, 'validate', 'PASS');

  const acquired = await acquire({ url, commit, dir: workspace });
  acquired.steps.forEach((step) => record('acquire', step));
  if (!acquired.ok) {
    stage(report, 'acquire', 'BLOCKED', { reason: acquired.reason });
    report.notTested.push(`clone: ${acquired.reason}`);
    return finish('BLOCKED');
  }
  stage(report, 'acquire', 'PASS', { detail: acquired.provenance?.origin });
  report.facts.push(`Fetched ${acquired.provenance?.origin} at ${acquired.provenance?.commit}`);

  const profile = await inspectProject(workspace);
  stage(report, 'inspect', 'PASS', {
    detail: `lockfile ${profile.lockfile || 'none'}, build ${profile.scripts.build ? 'yes' : 'no'}, licence ${profile.license}`,
  });
  report.facts.push(`Licence: ${profile.license}`);
  report.facts.push(`Run scripts: ${Object.keys(profile.scripts || {}).join(', ') || 'none'}`);

  // Tests: whatever the repository itself declares. No tests is a fact, not a pass.
  const testFiles = await collectTestFiles(workspace);
  report.tests.files = testFiles.length;
  if (testFiles.length) {
    const suite = await runCommand(process.execPath, ['--test', ...testFiles], { cwd: workspace, timeoutMs: 300000 });
    record('tests', suite);
    const counts = parseTestCounts(suite.output);
    report.tests.total = counts.tests;
    report.tests.passed = counts.passed;
    report.tests.failed = counts.failed;
    if (suite.exitCode === 0) {
      stage(report, 'tests', 'PASS', { detail: `${counts.passed}/${counts.tests} passed` });
      report.whatWorks.push(`${counts.passed} test(s) pass in this environment`);
    } else {
      stage(report, 'tests', 'FAIL', { detail: `${counts.failed} failing` });
      report.whatIsBroken.push(`${counts.failed || 'some'} test(s) fail; see the command output`);
    }
  } else {
    stage(report, 'tests', 'NOT TESTED', { detail: 'the repository declares no *.test.js file' });
    report.notTested.push('tests: the repository has no JavaScript test suite this auditor could run');
  }

  // Build: only when the repository declares one.
  if (profile.scripts?.build) {
    const plan = installPlan(profile);
    if (!plan.ok) {
      stage(report, 'install', 'NOT TESTED', { reason: plan.reason });
      report.notTested.push(`install: ${plan.reason}`);
    } else {
      const installed = await install(workspace, plan);
      record('install', installed);
      if (installed.exitCode === 0) stage(report, 'install', 'PASS', { detail: installed.command });
      else {
        stage(report, 'install', 'FAIL', { reason: `exited ${installed.exitCode}` });
        report.whatIsBroken.push('dependencies did not install');
      }
      const built = await build(workspace, plan.manager);
      record('build', built);
      if (built.exitCode === 0) {
        stage(report, 'build', 'PASS');
        report.whatWorks.push('the production build succeeds');
      } else {
        stage(report, 'build', 'FAIL', { reason: `exited ${built.exitCode}` });
        report.whatIsBroken.push('the production build fails; see the command output');
      }
    }
  } else {
    stage(report, 'build', 'NOT TESTED', { reason: 'no build script' });
    report.notTested.push('build: the repository declares no build script');
  }

  const broken = report.whatIsBroken.length > 0;
  return finish(broken ? 'FAIL' : 'PASS');
}

/** One short line per stage, for a chat or a Telegram report. */
export function auditSummary(report) {
  const lines = [`Audit ${report.repo.url} @ ${report.repo.commit}`, `verdict: ${report.verdict}`];
  for (const item of report.stages) lines.push(`${item.name}: ${item.status}${item.detail ? ` (${item.detail})` : ''}${item.reason ? ` (${item.reason})` : ''}`);
  if (report.tests.total) lines.push(`tests: ${report.tests.passed}/${report.tests.total} passed, ${report.tests.failed} failed`);
  for (const item of report.notTested) lines.push(`not tested: ${item}`);
  for (const item of report.whatIsBroken) lines.push(`broken: ${item}`);
  return lines.join('\n');
}
