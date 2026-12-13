import fsp from 'node:fs/promises';
import path from 'node:path';
import { runCommand } from '../util.js';
import { runRemote } from './ssh.js';

/**
 * Minimal remote repair.
 *
 * A patch is a file path and its complete new contents. The module reads the
 * current file, keeps a timestamped backup, writes the new contents through
 * base64 (so no quoting can corrupt the file), runs one verification command,
 * and restores the backup automatically when the verification fails.
 *
 * Only existing files under an allowed root can be patched: this is a repair
 * tool, not a way to write arbitrary files on a production server.
 */

const ALLOWED_ROOTS = ['/opt/', '/etc/nginx/', '/var/www/', '/root/'];

export const CHECKS = {
  none: null,
  node: 'node --check',
  nginx: 'nginx -t',
  html: 'test -s',
};

export function validatePatch({ file, content, check = 'none' }) {
  const problems = [];
  if (typeof file !== 'string' || !file.startsWith('/')) problems.push('an absolute path is required');
  if (file.includes('..')) problems.push('the path must not contain ..');
  if (!ALLOWED_ROOTS.some((root) => String(file).startsWith(root))) {
    problems.push(`the path must be inside ${ALLOWED_ROOTS.join(', ')}`);
  }
  if (typeof content !== 'string' || content.length === 0) problems.push('the new contents are required');
  if (content.length > 400_000) problems.push('the file is too large for a minimal patch');
  if (!(check in CHECKS)) problems.push(`the check must be one of ${Object.keys(CHECKS).join(', ')}`);
  return { ok: problems.length === 0, problems };
}

export function encode(content) {
  return Buffer.from(String(content), 'utf8').toString('base64');
}

const q = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

async function sh(server, command, timeoutMs = 60000) {
  return runRemote(server, command, { timeoutMs });
}

/** A transport failure is not a missing file: report it as it is. */
function transportFailure(result, file) {
  if (result.ok) return null;
  return {
    ok: false,
    kind: result.kind || 'failed',
    file,
    reason: result.reason || result.output?.trim() || `the server answered with exit ${result.exitCode}`,
    output: result.output || '',
  };
}

export async function applyPatch(server, patch, { backupRoot = '/root/code-studio-backups' } = {}) {
  const valid = validatePatch(patch);
  if (!valid.ok) return { ok: false, kind: 'invalid', reason: valid.problems.join('; ') };

  const file = patch.file;
  const check = CHECKS[patch.check || 'none'];

  // 1. The file must exist; only existing files are repaired.
  const exists = await sh(server, `test -f ${q(file)} && wc -c < ${q(file)} || echo MISSING`);
  const existsFailure = transportFailure(exists, file);
  if (existsFailure) return existsFailure;
  if (/MISSING/.test(exists.output)) {
    return { ok: false, kind: 'missing', reason: `${file} does not exist on the server` };
  }

  // 2. Backup with a timestamp, inside a directory only the operator can read.
  const backup = await sh(server, `mkdir -p ${q(backupRoot)} && cp -a ${q(file)} ${q(backupRoot)}/$(basename ${q(file)}).$(date +%Y%m%d-%H%M%S) && ls -t ${q(backupRoot)} | head -1`);
  const backupFailure = transportFailure(backup, file);
  if (backupFailure) return backupFailure;
  const backupName = backup.output.trim().split('\n').pop();

  // 3. Write the new contents through base64: nothing is interpolated by a shell.
  const written = await sh(server, `printf %s ${q(encode(patch.content))} | base64 -d > ${q(file)} && wc -c < ${q(file)}`);
  if (written.exitCode !== 0) return restore(server, file, backupRoot, backupName, written);

  // 4. Verify the result; a failing check restores the backup.
  if (check) {
    const verified = await sh(server, `${check} ${q(file)}`, 120000);
    if (verified.exitCode !== 0) return restore(server, file, backupRoot, backupName, verified);
  }

  return {
    ok: true,
    kind: 'patched',
    file,
    bytes: Number(written.output.trim().split('\n').pop()) || patch.content.length,
    backup: path.posix.join(backupRoot, backupName),
    check: patch.check || 'none',
    checkExitCode: check ? 0 : null,
    command: written.command,
  };
}

async function restore(server, file, backupRoot, backupName, failure) {
  const restored = await sh(server, `cp -a ${q(path.posix.join(backupRoot, backupName))} ${q(file)}`);
  return {
    ok: false,
    kind: 'check-failed',
    file,
    reason: `the verification failed, so the file was restored`,
    checkExitCode: failure.exitCode,
    output: failure.output.slice(0, 4000),
    restored: restored.exitCode === 0,
  };
}

/** Read a file from the server so a repair can be based on its real contents. */
export async function readRemoteFile(server, file) {
  const result = await sh(server, `test -f ${q(file)} && cat ${q(file)} || echo MISSING`);
  const failure = transportFailure(result, file);
  if (failure) return failure;
  if (/^MISSING$/m.test(result.output)) return { ok: false, kind: 'missing', file, reason: `${file} does not exist on the server` };
  return { ok: true, kind: 'read', file, contents: result.output };
}

// What this container may send: its own repository files, never anything else.
const SEND_ROOTS = ['site/', 'public/', 'tools/', 'docs/'];

export function validateSource(from) {
  const problems = [];
  if (typeof from !== 'string' || !from.trim()) {
    problems.push('the repository file to send is required');
  } else {
    if (from.startsWith('/') || from.includes('..')) problems.push('the source must be a path inside this repository');
    if (!SEND_ROOTS.some((root) => from.startsWith(root))) {
      problems.push(`the source must be inside ${SEND_ROOTS.join(', ')}`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Push a file from this container's own checkout to the server.
 *
 * The image is built from this repository, so its file is the current one: a
 * deploy never depends on a CDN cache or on a branch that moved.
 */
export async function sendFile(server, { file, from, check = 'none' } = {}) {
  const source = validateSource(from);
  if (!source.ok) return { ok: false, kind: 'invalid', reason: source.problems.join('; ') };
  let content;
  try {
    content = await fsp.readFile(path.resolve(process.cwd(), from), 'utf8');
  } catch (error) {
    return { ok: false, kind: 'missing', reason: `${from} is not in this container: ${error.code || error.message}` };
  }
  const result = await applyPatch(server, { file, content, check });
  return { ...result, from, sourceBytes: content.length };
}
