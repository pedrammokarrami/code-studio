import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SKILL_PACKS, validatePack } from '../server/skills.js';
import { runCommand } from '../server/util.js';

/**
 * Proves every skill pack the factory carries.
 *
 * For each pack: a clone without file contents, then the pinned commit's own
 * SKILL.md paths. Nothing from a pack is checked out or executed, so a large
 * repository costs seconds, and the evidence is the two commands, their exit
 * codes and the skills they list.
 *
 *   node scripts/skills-check.js            every pack
 *   node scripts/skills-check.js ponytail   one pack, by its id
 *
 * Evidence is written to <EVIDENCE_DIR>/skills.json (default `evidence`).
 * Exit code 0 only when every pack is PASS.
 */

const GIT_ENV = { GIT_TERMINAL_PROMPT: '0' };

const root = process.cwd();
const evidenceDir = path.resolve(process.env.EVIDENCE_DIR || path.join(root, 'evidence'));
const wanted = process.argv[2] || null;
const packs = wanted ? SKILL_PACKS.filter((pack) => pack.id === wanted) : SKILL_PACKS;
if (!packs.length) {
  console.error(`Unknown skill pack "${wanted}". The factory carries: ${SKILL_PACKS.map((pack) => pack.id).join(', ')}`);
  process.exit(1);
}

const workRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'skills-check-'));
const evidence = { checkedAt: new Date().toISOString(), status: 'PASS', packs: [] };

try {
  for (const pack of packs) {
    const entry = {
      id: pack.id,
      url: pack.url,
      branch: pack.branch,
      commit: pack.commit,
      license: pack.license,
      status: 'FAIL',
      skills: [],
      reason: null,
      commands: [],
    };
    evidence.packs.push(entry);

    const valid = validatePack(pack);
    if (!valid.ok) {
      entry.reason = valid.reason;
      console.log(`[skills] ${pack.id} FAIL - ${entry.reason}`);
      continue;
    }

    const dir = path.join(workRoot, pack.id);
    // A blobless clone lists the commit's tree without downloading any file.
    const clone = await runCommand('git', ['clone', '--filter=blob:none', '--no-checkout', '--quiet', pack.url, dir], {
      timeoutMs: 300_000,
      env: GIT_ENV,
    });
    entry.commands.push(clone);
    if (clone.exitCode !== 0) {
      // A clone that could not start is an environment problem, not a pack failure.
      entry.status = clone.exitCode === null && !clone.timedOut ? 'BLOCKED' : 'FAIL';
      entry.reason = `git clone exited ${clone.exitCode}`;
      console.log(`[skills] ${pack.id} ${entry.status} - ${entry.reason}`);
      continue;
    }

    const pinned = await runCommand('git', ['rev-parse', '--verify', '--quiet', `${pack.commit}^{commit}`], {
      cwd: dir,
      timeoutMs: 60_000,
      env: GIT_ENV,
    });
    entry.commands.push(pinned);
    if (pinned.exitCode !== 0) {
      entry.reason = `commit ${pack.commit} is not in the repository`;
      console.log(`[skills] ${pack.id} FAIL - ${entry.reason}`);
      continue;
    }

    const skillNames = (output) =>
      output
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.endsWith('SKILL.md'))
        .map((line) => path.basename(path.dirname(line)));

    // The skills are read from the pinned commit's tree, not from the branch it moved to.
    // `ls-tree` pathspecs are prefixes only, so the tree is listed one top-level folder
    // at a time and the SKILL.md paths are read from what it lists.
    const roots = await runCommand('git', ['ls-tree', pack.commit], { cwd: dir, timeoutMs: 120_000, env: GIT_ENV });
    entry.commands.push(roots);
    if (roots.exitCode !== 0) {
      entry.reason = `git ls-tree exited ${roots.exitCode}`;
      console.log(`[skills] ${pack.id} FAIL - ${entry.reason}`);
      continue;
    }

    entry.skills = skillNames(roots.output);
    const folders = roots.output
      .split('\n')
      .map((line) => line.split('\t'))
      .filter((fields) => fields.length === 2 && /^040000 tree/.test(fields[0].trim()))
      .map((fields) => fields[1].trim())
      .slice(0, 60);

    for (const folder of folders) {
      const tree = await runCommand('git', ['ls-tree', '-r', '--name-only', pack.commit, '--', folder], {
        cwd: dir,
        timeoutMs: 120_000,
        env: GIT_ENV,
      });
      if (tree.exitCode !== 0) continue;
      const found = skillNames(tree.output);
      // Only the folders that carry a skill are kept as evidence.
      if (found.length) entry.commands.push(tree);
      entry.skills.push(...found);
    }
    entry.skills = [...new Set(entry.skills)].sort();

    if (!entry.skills.length) {
      entry.reason = 'the pinned commit carries no SKILL.md';
      console.log(`[skills] ${pack.id} FAIL - ${entry.reason}`);
      continue;
    }

    entry.status = 'PASS';
    console.log(`[skills] ${pack.id} PASS ${entry.skills.length} skill(s) at ${pack.commit.slice(0, 7)} (${pack.license})`);
  }
} finally {
  await fsp.rm(workRoot, { recursive: true, force: true });
}

if (evidence.packs.some((pack) => pack.status !== 'PASS')) evidence.status = 'FAIL';
for (const pack of evidence.packs) {
  if (pack.status === 'PASS') continue;
  // The job log is the evidence that survives even if the artifact cannot be fetched.
  for (const command of pack.commands.filter((item) => item.exitCode !== 0)) {
    const tail = String(command.output || '').split('\n').slice(-40).join('\n');
    console.log(`--- ${pack.id}: ${command.command}\n--- exit ${command.exitCode}\n${tail}\n---`);
  }
}

await fsp.mkdir(evidenceDir, { recursive: true });
await fsp.writeFile(path.join(evidenceDir, 'skills.json'), JSON.stringify(evidence, null, 2));
console.log(`skills status: ${evidence.status}`);
process.exitCode = evidence.status === 'PASS' ? 0 : 1;
