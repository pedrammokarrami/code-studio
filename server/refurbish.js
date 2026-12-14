import { runRemote } from './remote/ssh.js';
import { truncate } from './util.js';

/**
 * Heretic: a model the factory refurbishes, without training it.
 *
 * A mission may want a model that answers where it should and that is not
 * sycophantic, and the owner may want it on their own machine. Heretic changes
 * the weights of a model it can run with contrasting prompts and an optimizer,
 * and then the provider talks to the changed model like any other.
 *
 * https://github.com/p-e-w/heretic (archived, read-only) · AGPL-3.0. It needs a
 * GPU, Python 3.10+ and PyTorch 2.6+, so it never runs in this container: the
 * command runs on the Linux server the factory already controls over SSH, and its
 * own output and exit code are the evidence. The skill is `.agents/skills/heretic`.
 */

export const REFURBISH_REPO = 'https://github.com/p-e-w/heretic';

/** The configurations the repository ships, and the modes it documents. */
export const CONFIGURATIONS = [
  'config.default.toml',
  'config.noslop.toml',
  'config.nohumor.toml',
  'config.nosyco.toml',
  'config.emotions.toml',
  'config.terse.toml',
];
export const MODES = ['modify', 'reproduce', 'collect'];

const MODEL = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const CONFIG = /^[A-Za-z0-9][A-Za-z0-9._/-]*\.toml$/;
const RELATIVE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** The model and the configuration used when the request names neither. */
export function hereticConfig(env = process.env) {
  return {
    model: String(env.HERETIC_MODEL || '').trim(),
    config: String(env.HERETIC_CONFIG || '').trim(),
  };
}

/** A model is the Hugging Face id the repository's own command asks for. */
export function validateModel(model) {
  const value = String(model || '').trim();
  if (!value) return { ok: false, reason: 'A model is required, as its Hugging Face id (Qwen/Qwen3-4B-Instruct-2507).' };
  if (value.length > 120) return { ok: false, reason: 'A model id cannot be longer than 120 characters.' };
  if (!MODEL.test(value)) {
    return { ok: false, reason: 'The model is its Hugging Face id: one owner, a slash, then the model.' };
  }
  return { ok: true, value };
}

/** A configuration is one the repository ships, or a .toml file in the project. */
export function validateConfiguration(file) {
  const value = String(file || '').trim();
  if (!value) return { ok: true, value: '' };
  if (value.startsWith('/') || value.includes('\\')) {
    return { ok: false, reason: `Use a configuration inside the project, not the absolute path "${value}".` };
  }
  if (value.split('/').includes('..')) {
    return { ok: false, reason: `A configuration cannot climb out of the project ("${value}").` };
  }
  if (!CONFIG.test(value)) {
    return { ok: false, reason: 'A configuration is a .toml file, such as config.noslop.toml.' };
  }
  return { ok: true, value };
}

/** A manifest, or the folder it is kept in, stays inside the project as well. */
export function validatePath(file) {
  const value = String(file || '').trim();
  if (!value) return { ok: false, reason: 'A path inside the project is required for this mode.' };
  if (value.startsWith('/') || value.includes('\\')) {
    return { ok: false, reason: `Use a path inside the project, not the absolute path "${value}".` };
  }
  if (value.split('/').includes('..')) return { ok: false, reason: `A path cannot climb out of the project ("${value}").` };
  if (!RELATIVE.test(value)) return { ok: false, reason: `"${value}" is not a path inside the project.` };
  return { ok: true, value };
}

/**
 * The exact command for one run, with no shell guessing in it: the model and the
 * configuration are checked, so the command is only built from safe values.
 *
 * - modify: `heretic <model>`, with `HERETIC_CONFIG_FILE` when a file is named
 * - reproduce: `heretic --reproduce <reproduce.json>` (minutes, not hours)
 * - collect: `heretic --collect-reproducibles <folder>`
 */
export function refurbishCommand({ model, config: file, mode = 'modify', manifest } = {}) {
  const chosen = String(mode || 'modify').trim();
  if (!MODES.includes(chosen)) {
    return { ok: false, reason: `Unknown mode "${mode}". Modes: ${MODES.join(', ')}.` };
  }

  if (chosen === 'reproduce' || chosen === 'collect') {
    const path = validatePath(manifest);
    if (!path.ok) return { ok: false, reason: path.reason };
    const flag = chosen === 'reproduce' ? '--reproduce' : '--collect-reproducibles';
    return {
      ok: true,
      mode: chosen,
      command: `heretic ${flag} ${path.value}`,
      env: {},
      notes: ['The manifest is the one an uploaded model carries in its reproduce/ folder.'],
    };
  }

  const checkedModel = validateModel(model);
  if (!checkedModel.ok) return { ok: false, reason: checkedModel.reason };
  const checkedConfig = validateConfiguration(file);
  if (!checkedConfig.ok) return { ok: false, reason: checkedConfig.reason };

  const env = {};
  if (checkedConfig.value) env.HERETIC_CONFIG_FILE = checkedConfig.value;
  const prefix = checkedConfig.value ? `HERETIC_CONFIG_FILE=${checkedConfig.value} ` : '';
  return {
    ok: true,
    mode: chosen,
    // The quantization (bnb_4bit) is a configuration setting, not a flag.
    command: `${prefix}heretic ${checkedModel.value}`,
    env,
    model: checkedModel.value,
    notes: [
      'Runs on a GPU with Python 3.10+ and PyTorch 2.6+, never in this container.',
      'About 30–40 minutes for a 4B model on an RTX 3090.',
      'Refusal suppression is the default; a configuration selects anything else.',
    ],
  };
}

/**
 * Run one refurbishing job on the Linux server and keep its real evidence. A
 * server that is not set blocks the job with the reason, never a fake success.
 */
export async function refurbish(server, options = {}) {
  const plan = refurbishCommand(options);
  if (!plan.ok) return { kind: 'invalid', ok: false, error: plan.reason };

  const ready = Boolean(server?.host && server?.user && (server?.password || server?.key || server?.keyPath));
  if (!ready) {
    return {
      kind: 'blocked',
      ok: false,
      plan,
      error: 'Set the Linux server in Settings first: Heretic needs that GPU machine, not this container.',
    };
  }

  // A refurbishing run is hours, not a task build: two hours by default, eight
  // at most, and the SSH client keeps the connection alive meanwhile.
  const timeoutMs = Math.max(60_000, Math.min(28_800_000, Number(options.timeoutMs) || 7_200_000));
  const result = await runRemote(server, plan.command, { timeoutMs });
  if (result.kind === 'invalid' || result.kind === 'blocked') {
    return { kind: result.kind, ok: false, plan, error: result.reason };
  }
  return {
    kind: result.ok ? 'done' : 'failed',
    ok: result.ok,
    plan,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    timedOut: Boolean(result.timedOut),
    output: truncate(result.output, 40_000),
    // The model is served like any other: the provider names its endpoint.
    next: result.ok
      ? 'Point the provider in Settings at the OpenAI-compatible endpoint that serves the refurbished model.'
      : 'The run did not finish: its own output above says where it stopped.',
  };
}

/** What the factory can do, and what the server must have, for a run. */
export function refurbishStatus(server, config = hereticConfig(process.env)) {
  return {
    repo: REFURBISH_REPO,
    license: 'AGPL-3.0',
    // The repository is archived and read-only: it receives no fixes.
    archived: true,
    model: config.model || null,
    config: config.config || null,
    configurations: CONFIGURATIONS,
    modes: MODES,
    server: {
      host: String(server?.host || ''),
      user: String(server?.user || ''),
      port: Number(server?.port || 22),
      configured: Boolean(server?.host && server?.user && (server?.password || server?.key || server?.keyPath)),
    },
    detail:
      'Heretic changes a model without training it. It needs a GPU, Python 3.10+ and PyTorch 2.6+, so it runs on the Linux server, never in this container.',
    skill: 'heretic',
  };
}
