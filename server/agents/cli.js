import { runCommand, which } from '../util.js';

/**
 * Adapters for existing open-source coding agents.
 *
 * Each adapter runs the agent's own CLI inside the task's isolated worktree, so
 * the factory never reimplements the agent. The argv templates below are the
 * documented entry points; override one with FACTORY_<DRIVER>_ARGS when a
 * release changes its flags (comma separated, {prompt} and {cwd} substituted).
 * If the binary is not installed the adapter reports that plainly instead of
 * pretending a task ran.
 */
export const CLI_DRIVERS = [
  {
    id: 'openhands',
    name: 'OpenHands',
    command: 'openhands',
    url: 'https://github.com/All-Hands-AI/OpenHands',
    license: 'MIT',
    args: ['run', '--task', '{prompt}'],
  },
  {
    id: 'goose',
    name: 'Goose',
    command: 'goose',
    url: 'https://github.com/block/goose',
    license: 'Apache-2.0',
    args: ['run', '-t', '{prompt}'],
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode',
    url: 'https://github.com/sst/opencode',
    license: 'MIT',
    args: ['run', '{prompt}'],
  },
  {
    id: 'jcode',
    name: 'Jcode',
    command: 'jcode',
    url: 'https://github.com/jcode-dev/jcode',
    license: 'MIT',
    args: ['{prompt}'],
  },
  {
    id: 'acp',
    name: 'ACP-compatible agent',
    command: 'acp-agent',
    url: 'https://agentclientprotocol.com',
    license: 'Protocol',
    args: ['--task', '{prompt}'],
  },
];

export async function detectDrivers() {
  const out = [];
  for (const driver of CLI_DRIVERS) {
    out.push({
      id: driver.id,
      name: driver.name,
      url: driver.url,
      license: driver.license,
      installed: await which(driver.command),
    });
  }
  return out;
}

export function driverById(id) {
  return CLI_DRIVERS.find((driver) => driver.id === id) || null;
}

function argvFor(driver, prompt) {
  const override = process.env[`FACTORY_${driver.id.toUpperCase()}_ARGS`];
  const template = override ? override.split(',').map((part) => part.trim()) : driver.args;
  return template.map((part) => part.replace('{prompt}', prompt));
}

export async function runCliAgent({ driverId, prompt, cwd, timeoutMs = 900000 }) {
  const driver = driverById(driverId);
  if (!driver) throw new Error(`Unknown agent driver: ${driverId}`);
  const installed = await which(driver.command);
  if (!installed) {
    const error = new Error(
      `${driver.name} is not installed in this runtime. Install its CLI into the factory image (see ${driver.url}) ` +
        'and select it in Settings, or use the built-in blueprint agent.',
    );
    error.code = 'AGENT_UNAVAILABLE';
    throw error;
  }
  const result = await runCommand(driver.command, argvFor(driver, prompt), { cwd, timeoutMs });
  if (result.exitCode !== 0) {
    const error = new Error(`${driver.name} exited with ${result.exitCode ?? 'no code'}: ${result.output.slice(-1200)}`);
    error.code = 'AGENT_FAILED';
    error.evidence = result;
    throw error;
  }
  return { agent: driver.id, summary: `${driver.name} finished the task.`, files: [], usage: null, commands: [result] };
}
