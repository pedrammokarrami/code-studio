import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand, truncate, which } from './util.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..');
const scriptDir = path.join(appRoot, 'tools', 'replica');

/**
 * The tools Code Studio carries: the Replica skill pack's standard-library
 * scripts, copied into tools/replica so the published container has them too.
 * Nothing outside this list can be run, and every argument is a plain string
 * that stays inside the project.
 */
export const TOOLS = [
  {
    id: 'contrast',
    script: 'contrast.py',
    title: 'Contrast check',
    summary: 'WCAG contrast for every colour pair in a token file, or for two hex colours.',
    usage: 'contrast #ffffff #111111 --json · contrast replica/design/tokens.json --json',
    maxArgs: 12,
  },
  {
    id: 'imgdiff',
    script: 'imgdiff.py',
    title: 'Screenshot diff',
    summary: 'How close a screen of the clone looks to the original, in layout or pixel mode.',
    usage: 'imgdiff original.png clone.png --mode layout --json',
    maxArgs: 16,
  },
  {
    id: 'parity',
    script: 'parity.py',
    title: 'Feature parity',
    summary: 'How much of the original the clone does, what is missing, and in what order to build it.',
    usage: 'parity replica/features.csv --markdown · parity replica/features.csv --visual diffs/*.json --json',
    maxArgs: 16,
  },
  {
    id: 'sweep',
    script: 'sweep.py',
    title: 'Rebrand sweep',
    summary: 'Finds the original app name, domain or colours left anywhere in the codebase.',
    usage: 'sweep . --avoid "Calendly" --domains calendly.com --json',
    maxArgs: 16,
  },
  {
    id: 'reviews',
    script: 'reviews.py',
    title: 'Feedback ranker',
    summary: 'Ranks what the original app’s users hate and ask for, with quotes and links.',
    usage: 'reviews replica/reviews.csv --out replica/feedback.md --json',
    maxArgs: 12,
  },
  {
    id: 'listing',
    script: 'listing.py',
    title: 'Store listing linter',
    summary: 'Checks an App Store and Play listing against the field limits and copycat rules.',
    usage: 'listing replica/launch/listing.json --avoid "Calendly" --json',
    maxArgs: 12,
  },
];

function findTool(id) {
  return TOOLS.find((tool) => tool.id === id || tool.script === id) || null;
}

/**
 * A tool's arguments are positional values and flags, never a command line:
 * no absolute path, no `..` segment, no NUL byte, and nothing long enough to
 * smuggle a second command in.
 */
function checkArguments(args, tool) {
  if (args === undefined) return { args: [] };
  if (!Array.isArray(args)) return { error: 'Arguments must be a list of strings.' };
  if (args.length > tool.maxArgs) return { error: `${tool.title} takes at most ${tool.maxArgs} arguments.` };
  const out = [];
  for (const value of args) {
    if (typeof value !== 'string') return { error: 'Every argument must be a string.' };
    if (value.length > 300) return { error: `An argument of ${value.length} characters is too long.` };
    if (value.includes('\0')) return { error: 'An argument cannot contain a NUL byte.' };
    if (path.isAbsolute(value)) return { error: `Use a path inside the project, not the absolute path "${value}".` };
    if (value.split(/[\\/]/).includes('..')) return { error: `An argument cannot climb out of the project ("${value}").` };
    out.push(value);
  }
  return { args: out };
}

async function exists(file) {
  try {
    await fsp.access(file);
    return true;
  } catch {
    return false;
  }
}

/** The catalogue with what actually runs here, for the app and for a mission. */
export async function toolCatalogue() {
  const python = await which('python3');
  const tools = await Promise.all(
    TOOLS.map(async (tool) => ({
      id: tool.id,
      title: tool.title,
      summary: tool.summary,
      usage: tool.usage,
      script: `tools/replica/${tool.script}`,
      available: python && (await exists(path.join(scriptDir, tool.script))),
    })),
  );
  return { python, directory: 'tools/replica', tools };
}

/**
 * Run one catalogue entry through python3 with argv exactly as given, so the
 * output is the tool's own evidence: its text, its exit code and its duration.
 */
export async function runTool({ id, args, timeoutMs } = {}) {
  const tool = findTool(String(id || ''));
  if (!tool) {
    return {
      kind: 'invalid',
      ok: false,
      error: `Unknown tool "${id}". Known tools: ${TOOLS.map((item) => item.id).join(', ')}.`,
    };
  }
  const checked = checkArguments(args, tool);
  if (checked.error) return { kind: 'invalid', ok: false, id: tool.id, error: checked.error };

  const script = path.join(scriptDir, tool.script);
  if (!(await exists(script))) {
    return { kind: 'blocked', ok: false, id: tool.id, error: `${tool.title} is missing from ${script}.` };
  }
  if (!(await which('python3'))) {
    return {
      kind: 'blocked',
      ok: false,
      id: tool.id,
      error: 'python3 is not installed in this container, so the Python tools cannot run (add it to the Dockerfile).',
    };
  }

  const timeout = Math.max(5_000, Math.min(120_000, Number(timeoutMs) || 45_000));
  const result = await runCommand('python3', [script, ...checked.args], { cwd: appRoot, timeoutMs: timeout });
  return {
    kind: result.exitCode === 0 ? 'done' : 'failed',
    ok: result.exitCode === 0,
    id: tool.id,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    timedOut: result.timedOut,
    output: truncate(result.output, 20_000),
  };
}
