import { runRemote } from './ssh.js';
import { applyPatch } from './repair.js';

/**
 * A general repair loop for any project reachable over SSH.
 *
 * It is not tied to one site: the caller describes what must be true (checks) and
 * which safe, reversible fixes exist (fixes). The loop measures, picks the first
 * failing check, applies one fix that declares it can address it, measures again,
 * keeps the fix when the check turns green and rolls it back when it does not.
 * A checkpoint file on the server means a restart resumes instead of restarting.
 *
 * Every fix is one of three reusable actions, all built on tools already present
 * on the server: append to a served file, add an nginx proxy route, restart a unit.
 */

export const FIX_KINDS = ['append', 'proxy', 'restart'];

/** The next thing to do, given what has been measured so far. Pure, so it is testable. */
export function selectNextStep({ checks, failures, attempted = [] }) {
  if (!failures.length) return { done: true, reason: 'every check passed' };
  const check = failures[0];
  const candidates = (checks || [])
    .flatMap((item) => item.fixes || [])
    .filter((fix) => (fix.addresses || []).includes(check.id) && !attempted.includes(fix.id));
  if (!candidates.length) {
    return { done: false, blocked: true, check, reason: `no unused fix addresses ${check.id}` };
  }
  return { done: false, check, fix: candidates[0] };
}

export function validateLoopSpec(spec = {}) {
  const problems = [];
  if (!spec.slug || !/^[a-z0-9-]+$/.test(spec.slug)) problems.push('a slug of lowercase letters, digits and dashes is required');
  if (!Array.isArray(spec.checks) || !spec.checks.length) problems.push('at least one check is required');
  for (const check of spec.checks || []) {
    if (!check.id) problems.push('every check needs an id');
    if (check.kind !== 'http') problems.push(`check ${check.id}: only "http" checks are supported yet`);
    if (!String(check.url || '').startsWith('http')) problems.push(`check ${check.id}: an http url is required`);
    for (const fix of check.fixes || []) {
      if (!FIX_KINDS.includes(fix.kind)) problems.push(`check ${check.id}: unknown fix kind ${fix.kind}`);
      // Without this the loop cannot tell which check a fix is meant to repair, and
      // would silently find nothing to do. It is a required field, not an option.
      if (!Array.isArray(fix.addresses) || !fix.addresses.length) problems.push(`check ${check.id}: fix ${fix.id} needs addresses`);
      if (fix.kind === 'append' && (!fix.file || typeof fix.text !== 'string')) problems.push(`check ${check.id}: append needs file and text`);
      if (fix.kind === 'proxy' && (!fix.match || !fix.upstream)) problems.push(`check ${check.id}: proxy needs match and upstream`);
      if (fix.kind === 'restart' && !fix.unit) problems.push(`check ${check.id}: restart needs unit`);
    }
  }
  return { ok: problems.length === 0, problems };
}

const q = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

async function measureCheck(server, check) {
  const result = await runRemote(
    server,
    `curl -sk -o /dev/null -w '%{http_code}' --max-time 15 --resolve ${check.host || 'localhost'}:443:127.0.0.1 ${q(check.url)}`,
    { timeoutMs: 30000 },
  );
  // A transport failure has no output at all: never assume it is a string.
  const raw = String(result.output || '').trim().split('\n').pop();
  const code = Number(raw);
  return {
    id: check.id,
    ok: result.ok && code === (check.expect || 200),
    status: Number.isFinite(code) && raw !== '' ? code : null,
    expected: check.expect || 200,
    ok_transport: Boolean(result.ok),
    detail: result.ok ? `HTTP ${raw || 'no status'}` : result.reason || String(result.output || 'no answer'),
  };
}

async function applyFix(server, fix, { backupRoot }) {
  if (fix.kind === 'append') {
    const read = await runRemote(server, `test -f ${q(fix.file)} && base64 -w0 ${q(fix.file)} | head -c 200000`, { timeoutMs: 60000 });
    if (!read.ok) return { ok: false, kind: 'read-failed', reason: read.reason || read.output };
    const current = Buffer.from(read.output.trim(), 'base64').toString('utf8');
    const patched = await applyPatch(server, { file: fix.file, content: `${current}\n${fix.text}\n`, check: 'none' }, { backupRoot });
    return { ...patched, kind: patched.ok ? 'applied' : patched.kind, action: 'append' };
  }
  if (fix.kind === 'proxy') {
    const quoted = JSON.stringify(fix.match);
    const upstream = JSON.stringify(fix.upstream);
    const block = `    location = ${fix.match} { proxy_pass ${fix.upstream}; }`;
    const script = [
      "import json,os,shutil,datetime",
      `p='/etc/nginx/sites-enabled/${fix.site || 'default'}'`,
      `b='/root/code-studio-backups/'+os.path.basename(p)+'.'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S')`,
      "os.makedirs('/root/code-studio-backups',exist_ok=True);shutil.copy2(p,b)",
      "s=open(p).read()",
      `if ${quoted} in s:\n    print('ALREADY')`,
      "else:\n    i=s.find('    location /')\n    assert i>0\n    open(p,'w').write(s[:i]+'+block+'+'\\\\n'+s[i:])\n    print('ADDED '+b)",
    ].join('\n');
    const result = await runRemote(server, `python3 - <<'PY'\n${script}\nPY\nnginx -t 2>&1 | tail -1 && systemctl reload nginx && echo RELOADED`, { timeoutMs: 90000 });
    return { ok: result.ok && /ADDED|ALREADY|RELOADED/.test(result.output), kind: result.ok ? 'applied' : 'failed', action: 'proxy', output: result.output };
  }
  if (fix.kind === 'restart') {
    const result = await runRemote(server, `systemctl restart ${q(fix.unit)} && systemctl is-active ${q(fix.unit)}`, { timeoutMs: 90000 });
    return { ok: result.ok && /active/.test(result.output), kind: result.ok ? 'applied' : 'failed', action: 'restart', output: result.output };
  }
  return { ok: false, kind: 'unsupported' };
}

const checkpointPath = (slug) => `/root/code-studio-missions/${slug}.json`;

async function readCheckpoint(server, slug) {
  const result = await runRemote(server, `test -f ${q(checkpointPath(slug))} && cat ${q(checkpointPath(slug))} || echo NONE`, { timeoutMs: 30000 });
  if (/^NONE$/m.test(result.output)) return null;
  try {
    return JSON.parse(result.output);
  } catch {
    return null;
  }
}

async function writeCheckpoint(server, slug, state) {
  const dir = `/root/code-studio-missions`;
  const payload = Buffer.from(JSON.stringify(state, null, 2), 'utf8').toString('base64');
  await runRemote(server, `mkdir -p ${dir} && printf %s ${q(payload)} | base64 -d > ${checkpointPath(slug)}`, { timeoutMs: 30000 });
}

/**
 * Run at most `maxCycles` measure→fix→measure rounds. Each round changes exactly
 * one thing, and a fix that does not turn its check green is rolled back.
 */
export async function runRepairLoop(server, spec, { maxCycles = 3, backupRoot = '/root/code-studio-backups', log = () => {} } = {}) {
  const valid = validateLoopSpec(spec);
  if (!valid.ok) return { ok: false, kind: 'invalid', problems: valid.problems };

  const state = (await readCheckpoint(server, spec.slug)) || {
    slug: spec.slug,
    attempted: [],
    history: [],
    startedAt: new Date().toISOString(),
  };

  const checks = spec.checks;
  const attempts = [];
  let results = [];

  for (let cycle = 0; cycle < maxCycles; cycle += 1) {
    results = [];
    for (const check of checks) results.push(await measureCheck(server, check));
    const failures = results.filter((item) => !item.ok);
    state.history.push({ at: new Date().toISOString(), cycle, results: results.map(({ id, ok, status }) => ({ id, ok, status })) });
    if (!failures.length) {
      state.status = 'PASS';
      state.finishedAt = new Date().toISOString();
      await writeCheckpoint(server, spec.slug, state);
      return { ok: true, kind: 'passed', cycles: cycle, results, history: state.history };
    }

    const step = selectNextStep({ checks, failures, attempted: state.attempted });
    if (step.done || step.blocked) {
      state.status = step.blocked ? 'BLOCKED' : 'PASS';
      await writeCheckpoint(server, spec.slug, state);
      return { ok: false, kind: step.blocked ? 'blocked' : 'passed', reason: step.reason, results, history: state.history };
    }

    log(`[cycle ${cycle}] ${step.check.id} -> ${step.fix.id} (${step.fix.kind})`);
    state.attempted.push(step.fix.id);
    const applied = await applyFix(server, step.fix, { backupRoot });
    const after = await measureCheck(server, step.check);
    attempts.push({ cycle, check: step.check.id, fix: step.fix.id, applied, after });
    state.history.push({
      at: new Date().toISOString(),
      cycle,
      fix: step.fix.id,
      applied: applied.ok,
      before: step.check.id,
      after: after.ok ? 'PASS' : `FAIL ${after.status}`,
    });

    if (applied.ok && after.ok) {
      state.status = 'IN_PROGRESS';
      await writeCheckpoint(server, spec.slug, state);
      continue;
    }
    if (applied.ok && applied.backup) {
      // The fix did not help: put the file back the way it was.
      await runRemote(server, `cp -a ${q(applied.backup)} ${q(applied.file)}`, { timeoutMs: 30000 });
      state.history.push({ at: new Date().toISOString(), cycle, reverted: applied.backup });
    }
    await writeCheckpoint(server, spec.slug, state);
  }

  return {
    ok: false,
    kind: 'cycles-exhausted',
    reason: `no fix made every check pass within ${maxCycles} cycles`,
    results,
    attempts,
    history: state.history,
  };
}
