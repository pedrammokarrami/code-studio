import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const script = path.join(root, 'scripts', 'console-deploy-preflight.js');

function runPreflight(scriptPath, args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => resolve({ status: -1, stdout, stderr: String(error) }));
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

function pageWithMeta(meta) {
  return `<!doctype html><html><head>${meta}</head><body>AIGAMERIA — Universal Console Stores</body></html>`;
}

async function listen(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/console/`;
}

test("the live deploy preflight accepts the HTTP frame-ancestors 'self' header", async (t) => {
  const base = await listen(t, (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const kind = url.searchParams.get('case') || 'exact';
    const type = 'text/html; charset=utf-8';
    if (kind === 'exact') {
      res.writeHead(200, {
        'content-type': type,
        'content-security-policy': "frame-ancestors 'self'",
      });
      res.end(pageWithMeta('<meta http-equiv="Content-Security-Policy" content="frame-ancestors \'self\'">'));
      return;
    }
    if (kind === 'mixed') {
      // A browser uses the header even when a meta tag repeats the same directive.
      res.writeHead(200, {
        'content-type': type,
        'Content-Security-Policy': "default-src 'self'; Frame-Ancestors 'Self'; img-src 'self' data:",
      });
      res.end(pageWithMeta('<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">'));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('unknown case');
  });

  for (const kind of ['exact', 'mixed']) {
    const result = await runPreflight(script, ['--live'], {
      CONSOLE_LIVE_URL: `${base}?case=${kind}`,
    });
    assert.equal(result.status, 0, `${kind}: ${result.stderr}`);
    assert.match(result.stdout, /\[console-deploy\] PASS/);
    assert.doesNotMatch(result.stderr, /FAIL/);
  }
});

test('the live deploy preflight rejects a missing, wrong or meta-only frame-ancestors', async (t) => {
  const headers = {
    none: "frame-ancestors 'none'",
    wildcard: 'frame-ancestors *',
    'other-origin': 'frame-ancestors https://aigameria.com',
    'extra-origin': "frame-ancestors 'self' https://evil.example",
    'unquoted-self': 'frame-ancestors self',
    'empty-values': 'frame-ancestors',
    'no-directive': "default-src 'self'",
  };
  const meta = '<meta http-equiv="Content-Security-Policy" content="frame-ancestors \'self\'">';
  const base = await listen(t, (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const kind = url.searchParams.get('case') || 'missing';
    const type = 'text/html; charset=utf-8';
    if (kind === 'missing') {
      // The HTML meta tag must not be accepted when the HTTP header is absent.
      res.writeHead(200, { 'content-type': type });
    } else if (kind === 'meta-only') {
      res.writeHead(200, { 'content-type': type, 'content-security-policy': "default-src 'self'" });
    } else if (kind === 'status-404') {
      res.writeHead(404, { 'content-type': type, 'content-security-policy': "frame-ancestors 'self'" });
    } else if (kind === 'status-500') {
      res.writeHead(500, { 'content-type': type, 'content-security-policy': "frame-ancestors 'self'" });
    } else if (headers[kind]) {
      res.writeHead(200, { 'content-type': type, 'content-security-policy': headers[kind] });
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('unknown case');
      return;
    }
    res.end(pageWithMeta(meta));
  });

  const cases = [
    ['missing', /\(no header\)/],
    ['meta-only', /it sent "default-src 'self'"/],
    ['status-404', /HTTP 404/],
    ['status-500', /HTTP 500/],
    ...Object.keys(headers).map((kind) => [kind, /frame-ancestors 'self'/]),
  ];
  for (const [kind, pattern] of cases) {
    const result = await runPreflight(script, ['--live'], {
      CONSOLE_LIVE_URL: `${base}?case=${kind}`,
    });
    assert.equal(result.status, 1, `${kind}: ${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /\[console-deploy\] FAIL/);
    assert.match(result.stderr, pattern);
    assert.doesNotMatch(result.stdout, /PASS/);
  }

  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const dead = `http://127.0.0.1:${closed.address().port}/console/`;
  await new Promise((resolve) => closed.close(resolve));
  const unreachable = await runPreflight(script, ['--live'], { CONSOLE_LIVE_URL: dead });
  assert.equal(unreachable.status, 1);
  assert.match(unreachable.stderr, /\[console-deploy\] FAIL could not read/);
});

async function makeSourceRepo(t, { headers = 2, page = '' } = {}) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'console-deploy-source-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  await fsp.mkdir(path.join(dir, 'scripts'), { recursive: true });
  await fsp.mkdir(path.join(dir, 'server'), { recursive: true });
  await fsp.mkdir(path.join(dir, 'site', 'console'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'package.json'), '{"type":"module"}\n');
  await fsp.copyFile(script, path.join(dir, 'scripts', 'console-deploy-preflight.js'));
  const header = "  'content-security-policy': \"frame-ancestors 'self'\",";
  const serverSource = ['function serve(file) {', ...Array.from({ length: headers }, () => header), '}', ''].join('\n');
  await fsp.writeFile(path.join(dir, 'server', 'index.js'), serverSource);
  await fsp.writeFile(path.join(dir, 'site', 'console', 'index.html'), pageWithMeta(page));
  return path.join(dir, 'scripts', 'console-deploy-preflight.js');
}

test('the source deploy preflight requires both server headers and no meta frame-ancestors', async (t) => {
  const withoutFrameAncestors = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">';
  const okScript = await makeSourceRepo(t, { headers: 2, page: withoutFrameAncestors });
  let result = await runPreflight(okScript, ['--source']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS source sends Content-Security-Policy: frame-ancestors 'self' for \/console\//);

  const oneHeader = await makeSourceRepo(t, { headers: 1, page: withoutFrameAncestors });
  result = await runPreflight(oneHeader, ['--source']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /both a console file and the HTML fallback/);

  const meta = await makeSourceRepo(t, {
    headers: 2,
    page: '<meta http-equiv="Content-Security-Policy" content="frame-ancestors \'self\'">',
  });
  result = await runPreflight(meta, ['--source']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must not carry frame-ancestors in a meta tag/);
});

test('the source deploy preflight passes on this repository', async () => {
  const result = await runPreflight(script, ['--source']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS source sends Content-Security-Policy: frame-ancestors 'self' for \/console\//);
});

test('the deploy workflow runs the source gate before publishing and the live gate after read-back', async () => {
  const deploy = await fsp.readFile(path.join(root, '.github', 'workflows', 'deploy-hub.yml'), 'utf8');
  const source = deploy.indexOf('node scripts/console-deploy-preflight.js --source');
  const publish = deploy.indexOf('name: Publish the Universal Console Stores');
  const readBack = deploy.indexOf('name: Read the live console stores back');
  const live = deploy.indexOf('node scripts/console-deploy-preflight.js --live');
  assert.ok(source !== -1 && publish !== -1 && readBack !== -1 && live !== -1);
  assert.ok(source < publish, 'the source gate runs before publishing /console/');
  assert.ok(publish < readBack, 'the live read-back runs after publishing');
  assert.ok(readBack < live, 'the live header gate runs after the read-back');
  assert.doesNotMatch(deploy, /continue-on-error:\s*true/i, 'a failing gate fails the deployment job');
});

test('the console workflow runs the deploy preflight and the other console tests', async () => {
  const workflow = await fsp.readFile(path.join(root, '.github', 'workflows', 'console-stores.yml'), 'utf8');
  assert.match(workflow, /node scripts\/console-deploy-preflight\.js --source/);
  assert.match(workflow, /node --test tests\/console-store\.test\.js tests\/console-security\.test\.js tests\/console-deploy-preflight\.test\.js/);
  const occurrences = workflow.match(/tests\/console-deploy-preflight\.test\.js/g) || [];
  assert.ok(occurrences.length >= 3, 'the new gate test is in both path filters and the targeted test command');
});
