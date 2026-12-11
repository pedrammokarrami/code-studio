import { spawn } from 'node:child_process';
import { runCommand, truncate } from '../util.js';
import { TOOL_ENV } from './install.js';

/**
 * Build and run a downloaded project, then prove it answers over HTTP.
 * The server is started in its own process group so it can be stopped completely.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function build(dir, manager) {
  const args = manager === 'yarn' ? ['build'] : ['run', 'build'];
  return runCommand(manager, args, { cwd: dir, timeoutMs: 900_000, env: TOOL_ENV });
}

async function fetchPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'manual' });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    return { status: null, body: '', error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function checkPath(base, item) {
  const page = await fetchPage(`${base}${item.path}`);
  const ok = page.status === 200 && (!item.expect || item.expect.test(page.body));
  return { path: item.path, status: page.status, ok, bytes: page.body.length, error: page.error || null };
}

function signalGroup(child, signal) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    /* the group already exited */
  }
}

/**
 * Start the project's own `start` script on `port`, wait for it to answer,
 * check each path, then stop it. `paths` items: { path, expect? (RegExp) }.
 */
export async function startAndProbe({ dir, manager, port, paths, startTimeoutMs = 180_000, afterReady = null }) {
  const args = manager === 'yarn' ? ['start', '-p', String(port)] : ['run', 'start', '--', '-p', String(port)];
  const child = spawn(manager, args, {
    cwd: dir,
    env: { ...process.env, ...TOOL_ENV, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });

  let output = '';
  const capture = (chunk) => {
    output = (output + chunk.toString()).slice(-200_000);
  };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);

  let exit = null;
  const closed = new Promise((resolve) => {
    child.on('error', (error) => {
      exit = { error: error.message };
      resolve();
    });
    child.on('close', (code, signal) => {
      exit = { code, signal };
      resolve();
    });
  });

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + startTimeoutMs;
  let ready = false;
  while (!exit && Date.now() < deadline) {
    if ((await fetchPage(`${base}/`)).status !== null) {
      ready = true;
      break;
    }
    await Promise.race([closed, sleep(1000)]);
  }

  const checks = [];
  if (ready) for (const item of paths) checks.push(await checkPath(base, item));

  // The browser step runs while the application is still up, then the process is stopped.
  let afterResult = null;
  if (ready && afterReady) {
    try {
      afterResult = await afterReady(base);
    } catch (error) {
      afterResult = { ok: false, error: error.message };
    }
  }

  // Stop the whole process group: graceful first, then forced. The result records
  // whether the process really exited, so "cleaned up" is evidence, not an assumption.
  let stopMethod = 'already-exited';
  if (exit === null) {
    signalGroup(child, 'SIGTERM');
    await Promise.race([closed, sleep(5000)]);
    stopMethod = exit === null ? 'SIGKILL' : 'SIGTERM';
    if (exit === null) {
      signalGroup(child, 'SIGKILL');
      await Promise.race([closed, sleep(5000)]);
    }
  }
  const stopped = exit !== null;

  return { ready, exit, stopped, stopMethod, checks, afterResult, output: truncate(output, 20_000) };
}
