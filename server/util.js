import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

export function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function now() {
  return new Date().toISOString();
}

export function slugify(value = '', fallback = 'mission') {
  const slug = String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

export function truncate(value = '', limit = 4000) {
  const text = String(value);
  return text.length > limit ? `${text.slice(0, limit)}\n… (${text.length - limit} more characters)` : text;
}

export async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

export async function writeFileAtomic(file, contents) {
  await ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fsp.writeFile(tmp, contents);
  await fsp.rename(tmp, file);
}

export async function writeJsonAtomic(file, value) {
  await writeFileAtomic(file, JSON.stringify(value, null, 2));
}

export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function appendJsonl(file, value) {
  await ensureDir(path.dirname(file));
  await fsp.appendFile(file, `${JSON.stringify(value)}\n`);
}

export async function readJsonl(file) {
  let raw = '';
  try {
    raw = await fsp.readFile(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A torn last line from a crash must never break recovery: skip it.
    }
  }
  return out;
}

export async function removeDir(dir) {
  await fsp.rm(dir, { recursive: true, force: true });
}

/**
 * Run a command and capture real evidence: the exact argv, stdout+stderr,
 * the exit code and the duration. Never throws for a failed command.
 */
export function runCommand(command, args = [], options = {}) {
  const { cwd = process.cwd(), timeoutMs = 180000, env = {}, input = null } = options;
  const printable = [command, ...args].join(' ');
  return new Promise((resolve) => {
    const started = Date.now();
    const childEnv = { ...process.env, ...env };
    // A child `node --test` inherits this from an outer test runner and would then
    // behave as a test child (reporting over IPC instead of TAP on stdout).
    delete childEnv.NODE_TEST_CONTEXT;
    let child;
    try {
      child = spawn(command, args, {
        cwd,
        env: childEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({
        command: printable,
        exitCode: null,
        output: `spawn failed: ${error.message}`,
        durationMs: Date.now() - started,
        timedOut: false,
      });
      return;
    }

    let output = '';
    let timedOut = false;
    let settled = false;
    const capture = (chunk) => {
      output += chunk.toString();
      // Keep evidence bounded but always keep the tail (errors are at the end).
      if (output.length > 200_000) output = output.slice(-200_000);
    };
    child.stdout?.on('data', capture);
    child.stderr?.on('data', capture);

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    }, timeoutMs);

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    child.on('error', (error) => {
      finish({
        command: printable,
        exitCode: null,
        output: `${output}\nspawn error: ${error.message}`.trim(),
        durationMs: Date.now() - started,
        timedOut,
      });
    });

    child.on('close', (code) => {
      finish({
        command: printable,
        exitCode: code,
        output,
        durationMs: Date.now() - started,
        timedOut,
      });
    });

    if (input !== null) {
      child.stdin.write(input);
      child.stdin.end();
    }
  });
}

export async function which(command) {
  if (!/^[a-z0-9_.-]+$/i.test(command)) return false;
  const result = await runCommand('sh', ['-c', `command -v ${command}`], { timeoutMs: 5000 });
  return result.exitCode === 0 && result.output.trim().length > 0;
}

/** Join a relative path under a root, refusing traversal outside the root. */
export function safeJoin(root, relative) {
  const normalizedRoot = path.resolve(root);
  const target = path.resolve(normalizedRoot, relative || '.');
  if (target !== normalizedRoot && !target.startsWith(`${normalizedRoot}${path.sep}`)) return null;
  return target;
}

export async function listTree(root, options = {}) {
  const { maxEntries = 400, filter = () => true } = options;
  const out = [];
  async function walk(dir, prefix) {
    if (out.length >= maxEntries) return;
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (out.length >= maxEntries) return;
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!filter(relative, entry)) continue;
      if (entry.isDirectory()) {
        out.push({ path: `${relative}/`, type: 'dir' });
        await walk(path.join(dir, entry.name), relative);
      } else {
        let size = 0;
        try {
          size = (await fsp.stat(path.join(dir, entry.name))).size;
        } catch {
          /* raced away */
        }
        out.push({ path: relative, type: 'file', size });
      }
    }
  }
  await walk(root, '');
  return out;
}

export function parseTestCounts(output = '') {
  const counts = { tests: 0, passed: 0, failed: 0 };
  const tests = output.match(/^# tests (\d+)/m) || output.match(/tests (\d+)/);
  const passed = output.match(/^# pass (\d+)/m);
  const failed = output.match(/^# fail (\d+)/m);
  if (tests) counts.tests = Number(tests[1]);
  if (passed) counts.passed = Number(passed[1]);
  if (failed) counts.failed = Number(failed[1]);
  return counts;
}

/**
 * Collect every `*.test.js` below a directory. Node's test runner takes file
 * paths reliably, while a bare directory argument is not portable across
 * versions, so the factory always passes the files themselves.
 */
export async function collectTestFiles(dir) {
  const found = [];
  async function walk(current, prefix) {
    let entries = [];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path.join(current, entry.name), relative);
      else if (entry.name.endsWith('.test.js')) found.push(relative);
    }
  }
  await walk(dir, '');
  return found.sort();
}
