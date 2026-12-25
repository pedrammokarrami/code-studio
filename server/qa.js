import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { collectTestFiles, listTree, parseTestCounts, runCommand, truncate, which } from './util.js';

/**
 * Quality control. Every claim in the final report comes from a command that was
 * actually executed: node --test exit codes and counts, node --check output, a
 * real boot of the produced server and a real /api/health request. A task with
 * no tests is reported as syntax-checked only, never as verified.
 */

export async function verifyTask({ dir, task }) {
  const commands = [];
  const tests = { files: 0, total: 0, passed: 0, failed: 0 };

  // A site task is verified by its own report file: it runs no unit test by design.
  if (task.evidence?.agent === 'site-check' || task.evidence?.agent === 'site-server') {
    let report = '';
    try {
      report = await fsp.readFile(path.join(dir, 'site-reports', `${task.id}.md`), 'utf8');
    } catch {
      report = '';
    }
    const passed = report.length > 0 && !/— FAIL/.test(report);
    return {
      commands,
      tests,
      verified: passed,
      passed,
      note: passed
        ? `Every declared check passed; the evidence is in site-reports/${task.id}.md.`
        : `A declared check failed; see site-reports/${task.id}.md.`,
    };
  }

  if (!task.tests || !task.tests.length) {
    const jsFiles = (task.files || []).filter((file) => file.endsWith('.js'));
    for (const relative of jsFiles) {
      commands.push(await runCommand(process.execPath, ['--check', relative], { cwd: dir, timeoutMs: 30000 }));
    }
    const ok = commands.length > 0 && commands.every((command) => command.exitCode === 0);
    return {
      commands,
      tests,
      verified: false,
      passed: ok,
      note: commands.length
        ? 'No automated tests were declared for this task; its files were syntax-checked only.'
        : 'No tests and no checkable files were produced.',
    };
  }

  for (const testFile of task.tests) {
    const result = await runCommand(process.execPath, ['--test', testFile], { cwd: dir, timeoutMs: 180000 });
    commands.push(result);
    const counts = parseTestCounts(result.output);
    tests.files += 1;
    tests.total += counts.tests;
    tests.passed += counts.passed;
    tests.failed += counts.failed;
  }

  const passed =
    commands.every((command) => command.exitCode === 0) && tests.failed === 0 && tests.total > 0;
  return {
    commands,
    tests,
    verified: passed,
    passed,
    note: passed
      ? 'All declared tests passed.'
      : tests.total === 0
        ? 'The declared tests produced no results, so nothing was verified.'
        : 'At least one declared test failed.',
  };
}

async function smokeBoot(dir, timeoutMs = 20000) {
  const entry = path.join(dir, 'src', 'server.js');
  try {
    await fsp.access(entry);
  } catch {
    return { ok: false, output: 'src/server.js is missing, so the application could not be booted.', durationMs: 0, skipped: true };
  }
  const port = 4100 + Math.floor(Math.random() * 2000);
  let output = '';
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: dir,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  const started = Date.now();
  try {
    for (let attempt = 0; attempt < Math.ceil(timeoutMs / 250); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (child.exitCode !== null) break;
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`);
        const body = await response.text();
        if (response.ok) {
          return {
            ok: true,
            output: `Booted on :${port}. GET /api/health → ${response.status} ${truncate(body, 400)}\n${truncate(output, 800)}`,
            durationMs: Date.now() - started,
          };
        }
      } catch {
        // the server is still starting
      }
    }
    return {
      ok: false,
      output: `The application did not answer /api/health within ${timeoutMs}ms.\n${truncate(output, 2000)}`,
      durationMs: Date.now() - started,
    };
  } finally {
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

function licenseSummary(mission) {
  const findings = mission.research?.findings || [];
  const buckets = { permissive: 0, copyleft: 0, unknown: 0, review: 0 };
  for (const finding of findings) {
    const risk = finding.licenseRisk || 'unknown';
    buckets[risk] = (buckets[risk] || 0) + 1;
  }
  const selected = (mission.research?.selected || []).map((item) => ({
    name: item.name,
    license: item.license,
    url: item.url,
  }));
  const problems = selected.filter((item) => /GPL|AGPL|UNKNOWN/i.test(String(item.license)));
  return { buckets, selected, problems };
}

export async function runChecks({ dir, mission, emit = () => {} }) {
  const checks = [];

  // A site mission has no app to build or test: its own site reports are the checks.
  if (mission?.blueprint?.id === 'aigameria-site' || mission?.blueprint?.id === 'aigameria-tech') {
    const reports = await listTree(path.join(dir, 'site-reports'));
    const files = reports.filter((entry) => entry.type === 'file');
    const failing = [];
    for (const file of files) {
      let body = '';
      try {
        body = await fsp.readFile(path.join(dir, 'site-reports', file.path), 'utf8');
      } catch {
        body = '';
      }
      if (/— FAIL|unreachable/.test(body)) failing.push(file.path);
    }
    checks.push({
      name: 'Live site checks',
      command: `read ${files.length} site report(s)`,
      exitCode: files.length ? (failing.length ? 1 : 0) : 1,
      durationMs: 0,
      output: files.length
        ? failing.length
          ? `Failing reports: ${failing.join(', ')}`
          : `${files.length} report(s) contain only PASS lines.`
        : 'No site report was produced.',
    });
    await emit({ type: 'check', name: 'Live site checks', exitCode: checks[0].exitCode });
    return {
      checks,
      tests: { total: 0, passed: 0, failed: 0 },
      security: { auditExitCode: 0, auditNote: 'The site mission runs no dependency install.', licenses: { buckets: {}, selected: [], problems: [] } },
      verified: checks[0].exitCode === 0,
    };
  }

  const testFiles = await collectTestFiles(dir);
  const suite = testFiles.length
    ? await runCommand(process.execPath, ['--test', ...testFiles], { cwd: dir, timeoutMs: 300000 })
    : { command: 'node --test (no test files found)', exitCode: 1, durationMs: 0, output: 'The project contains no *.test.js files.' };
  checks.push({
    name: 'Unit and integration tests',
    command: testFiles.length ? `node --test ${testFiles.join(' ')}` : 'node --test (no test files found)',
    exitCode: suite.exitCode,
    durationMs: suite.durationMs,
    output: truncate(suite.output, 6000),
  });
  await emit({ type: 'check', name: 'Unit and integration tests', exitCode: suite.exitCode });

  const tree = await listTree(dir);
  const jsFiles = tree
    .filter((entry) => entry.type === 'file' && (entry.path.endsWith('.js') || entry.path.endsWith('.mjs')))
    .map((entry) => entry.path)
    .slice(0, 80);
  const syntaxFailures = [];
  for (const file of jsFiles) {
    const result = await runCommand(process.execPath, ['--check', file], { cwd: dir, timeoutMs: 30000 });
    if (result.exitCode !== 0) syntaxFailures.push({ file, output: truncate(result.output, 600) });
  }
  checks.push({
    name: 'Syntax check of every JavaScript file',
    command: `node --check (${jsFiles.length} files)`,
    exitCode: syntaxFailures.length ? 1 : 0,
    durationMs: 0,
    output: syntaxFailures.length ? truncate(JSON.stringify(syntaxFailures, null, 2), 3000) : `${jsFiles.length} files parse cleanly.`,
  });
  await emit({ type: 'check', name: 'Syntax check', exitCode: syntaxFailures.length ? 1 : 0 });

  const boot = await smokeBoot(dir);
  checks.push({
    name: 'Production boot and health request',
    command: 'node src/server.js, then GET /api/health',
    exitCode: boot.ok ? 0 : 1,
    durationMs: boot.durationMs,
    output: truncate(boot.output, 3000),
  });
  await emit({ type: 'check', name: 'Production boot', exitCode: boot.ok ? 0 : 1 });

  let audit;
  const hasDependencies = await fsp
    .readFile(path.join(dir, 'package.json'), 'utf8')
    .then((raw) => Object.keys(JSON.parse(raw).dependencies || {}).length > 0)
    .catch(() => false);
  if (hasDependencies && (await which('npm'))) {
    const result = await runCommand('npm', ['audit', '--json', '--audit-level=high'], { cwd: dir, timeoutMs: 180000 });
    audit = {
      name: 'Dependency audit',
      command: 'npm audit --json --audit-level=high',
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      output: truncate(result.output, 4000),
    };
  } else {
    audit = {
      name: 'Dependency audit',
      command: 'npm audit',
      exitCode: 0,
      durationMs: 0,
      output: hasDependencies ? 'npm is not installed in this runtime; the audit could not run.' : 'The project declares no third-party dependencies, so there is nothing to audit.',
    };
  }
  checks.push(audit);

  const licenses = licenseSummary(mission);
  checks.push({
    name: 'Licence validation',
    command: 'research findings',
    exitCode: licenses.problems.length ? 1 : 0,
    durationMs: 0,
    output: licenses.problems.length
      ? `Reused components needing licence review: ${licenses.problems.map((item) => `${item.name} (${item.license})`).join(', ')}`
      : `All ${licenses.selected.length} reused component(s) carry permissive or reference licences.`,
  });

  const counts = parseTestCounts(suite.output);
  return {
    checks,
    tests: { total: counts.tests, passed: counts.passed, failed: counts.failed },
    security: {
      auditExitCode: audit.exitCode,
      auditNote: audit.output.slice(0, 600),
      licenses,
    },
    verified: suite.exitCode === 0 && syntaxFailures.length === 0 && boot.ok,
  };
}
