import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runCommand, truncate, which } from '../util.js';

/**
 * Remote Linux server control over OpenSSH.
 *
 * The private key only ever lives in the settings file on the server. It is
 * written to a 0600 temporary file for the length of one call and removed again,
 * and it never appears in a command string, a log or an API response.
 *
 * Reuse first: this drives the system `ssh` client (OpenSSH, the same tool a
 * terminal would use) instead of reimplementing the SSH protocol. If the client is
 * not installed the result is BLOCKED, never a fake success.
 */

const HOST_RE = /^[a-zA-Z0-9][a-zA-Z0-9.-]*$/;
const USER_RE = /^[a-zA-Z0-9._-]+$/;

export function validateServer(server = {}) {
  const problems = [];
  const port = Number(server.port || 22);
  if (!HOST_RE.test(String(server.host || ''))) problems.push('a host name or IP address is required');
  if (!USER_RE.test(String(server.user || ''))) problems.push('a user name is required');
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('the port must be a number between 1 and 65535');
  if (!server.key && !server.keyPath && !server.password) {
    problems.push('a private key, the path of an existing key, or a password is required');
  }
  return { ok: problems.length === 0, problems, port };
}

export function sshArgs(server, { keyFile = null } = {}) {
  const port = Number(server.port || 22);
  const args = [
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ConnectTimeout=12',
    '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=3',
    '-p', String(port),
  ];
  if (server.password && !server.key && !server.keyPath) {
    // Password login: no batch mode, and never a public key prompt.
    args.push(
      '-o', 'BatchMode=no',
      '-o', 'PubkeyAuthentication=no',
      '-o', 'PreferredAuthentications=password,keyboard-interactive',
      '-o', 'NumberOfPasswordPrompts=1',
    );
  } else {
    args.push('-o', 'BatchMode=yes');
    if (keyFile) args.push('-i', keyFile);
    else if (server.keyPath) args.push('-i', String(server.keyPath));
  }
  return args;
}

function target(server) {
  return `${server.user}@${server.host}`;
}

async function withKey(server, run) {
  if (!server.key) return run(null);
  const keyFile = path.join(os.tmpdir(), `factory-ssh-${process.pid}-${Date.now()}`);
  const key = String(server.key).trimEnd();
  await fsp.writeFile(keyFile, `${key}\n`, { mode: 0o600 });
  await fsp.chmod(keyFile, 0o600);
  try {
    return await run(keyFile);
  } finally {
    await fsp.rm(keyFile, { force: true });
  }
}

/** Run one command on the remote host and return its real output and exit code. */
export async function runRemote(server, command, { timeoutMs = 120000 } = {}) {
  const valid = validateServer(server);
  if (!valid.ok) return { ok: false, kind: 'invalid', reason: valid.problems.join('; ') };
  if (!(await which('ssh'))) {
    return {
      ok: false,
      kind: 'blocked',
      reason: 'The ssh client is not installed in this environment, so no connection was attempted.',
    };
  }

  const passwordMode = Boolean(server.password) && !server.key && !server.keyPath;
  if (passwordMode && !(await which('sshpass'))) {
    return {
      ok: false,
      kind: 'blocked',
      reason: 'Password login needs sshpass, which is not installed in this environment.',
    };
  }

  return withKey(server, async (keyFile) => {
    const auth = passwordMode ? 'password' : 'key';
    const result = passwordMode
      ? await runCommand('sshpass', ['-e', 'ssh', ...sshArgs(server), target(server), command], {
          timeoutMs,
          // The password travels in the environment, never in argv or a log.
          env: { SSHPASS: String(server.password) },
        })
      : await runCommand('ssh', [...sshArgs(server, { keyFile }), target(server), command], { timeoutMs });
    return {
      ok: result.exitCode === 0,
      kind: result.exitCode === 0 ? 'connected' : 'failed',
      auth,
      // The command line is recorded without the key path or the password.
      command: `ssh -p ${Number(server.port || 22)} ${target(server)} '${truncate(command, 120)}'`,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      timedOut: result.timedOut,
      // A whole file read has to survive intact, so the cap is generous; a shell
      // command's own output stays bounded by this same number.
      output: truncate(result.output, 200_000),
    };
  });
}

/** Prove the login works and describe the machine before anything is changed on it. */
export async function testConnection(server) {
  return runRemote(server, 'uname -srm; id -un; pwd', { timeoutMs: 30000 });
}
