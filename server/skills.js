import fsp from 'node:fs/promises';
import path from 'node:path';
import { acquire, validateCandidate } from './assembly/acquire.js';

/**
 * The skill packs the factory carries for its agents.
 *
 * A pack is an existing open-source repository of agent skills, and it is pinned
 * to one exact commit: the factory never follows a branch, so what an agent was
 * given is recorded and cannot move under it. Nothing from a pack is executed:
 * the skills are Markdown instructions, and a pack that needs a script is that
 * pack's own business, not this container's.
 *
 * `scripts/skills-check.js` proves every pin: it clones each pack without blobs
 * and lists the commit's own `SKILL.md` files, which is the evidence that the
 * pinned commit carries the skills the factory claims it carries.
 */

// Every pack is a Claude Code / Codex style skill bundle: a folder per skill
// with a SKILL.md that names the skill and says when to use it.
export const SKILL_PACKS = [
  {
    id: 'ponytail',
    url: 'https://github.com/DietrichGebert/ponytail',
    branch: 'main',
    commit: 'c01848810e995f356b91dfcf5d1d24fa8c5dda67',
    license: 'MIT',
    what: 'YAGNI for a coding agent: the laziest senior dev in the room, so the best code is the code never written.',
  },
  {
    id: 'superpowers',
    url: 'https://github.com/obra/superpowers',
    branch: 'main',
    commit: '522986dabe61efd8bee711a6ffe30df679cf6195',
    license: 'MIT',
    what: 'An agentic skills framework and a development method: brainstorm, plan, subagents, review.',
  },
  {
    id: 'ui-ux-pro-max',
    url: 'https://github.com/nextlevelbuilder/ui-ux-pro-max-skill',
    branch: 'main',
    commit: '8b1c52645dde6310ec1e2635b26ee59cd54a28c1',
    license: 'MIT',
    what: 'Design intelligence for a professional UI/UX on web, mobile and desktop.',
  },
  {
    id: 'impeccable',
    url: 'https://github.com/pbakaus/impeccable',
    branch: 'main',
    commit: 'c0789b64de5658a2639973a44ee179e1588c4625',
    license: 'Apache-2.0',
    what: 'The design vocabulary for a coding agent: polish and bolder, critique and audit, catch AI slop before it ships.',
  },
  {
    id: 'bug-hunter',
    url: 'https://github.com/elementalsouls/Claude-BugHunter',
    branch: 'main',
    commit: '3ee03991e41ce4b38e2219fe9969d8da62c5631b',
    license: 'MIT',
    what: 'Bug hunting and external red-team work: vulnerability classes, disclosed-report patterns, identity and infrastructure matrices.',
  },
  {
    id: 'agent-skills',
    url: 'https://github.com/janestreet/agent_skills',
    branch: 'master',
    commit: '45a7e47ad18b692e0df94df5619bc38b482f3d51',
    license: 'MIT',
    what: "Jane Street's own agent skills.",
  },
  {
    id: 'tokeneconomizer',
    url: 'https://github.com/microsoft/TokenEconomizer',
    branch: 'main',
    commit: '7993da53b42288263e2837c96707a2fc30f90066',
    license: 'MIT',
    what: 'Cost control for coding agents: micro-skills that remember how a repository works, unused tools left out of later sessions, and a loop guard that redirects a stuck turn.',
  },
];

/** The licences a pack may carry: a pack with an unknown licence is not carried. */
export const PACK_LICENSES = ['MIT', 'Apache-2.0', 'BSD', 'ISC'];

/**
 * A pack is carried only when it is a pinned GitHub repository with a licence
 * this project can carry; a branch name is never a pin.
 */
export function validatePack(pack) {
  if (!pack || typeof pack.id !== 'string' || !/^[a-z0-9-]+$/.test(pack.id)) {
    return { ok: false, reason: 'A pack needs a lowercase id of letters, digits and dashes.' };
  }
  const candidate = validateCandidate(pack);
  if (!candidate.ok) return { ok: false, reason: candidate.reason };
  if (!pack.branch) return { ok: false, reason: `${pack.id} does not name the branch its pin came from.` };
  if (!PACK_LICENSES.includes(pack.license)) {
    return { ok: false, reason: `${pack.id} carries the licence ${pack.license || 'none'}, which is not carried here.` };
  }
  return { ok: true };
}

/** What the app shows: every pack, pinned, with the licence it came under. */
export function packCatalogue(packs = SKILL_PACKS) {
  return packs.map((pack) => ({
    id: pack.id,
    url: pack.url,
    branch: pack.branch,
    commit: pack.commit,
    license: pack.license,
    what: pack.what,
  }));
}

/** The pack a request names, or null. */
export function packById(id, packs = SKILL_PACKS) {
  return packs.find((pack) => pack.id === id) || null;
}

/**
 * The skills a checkout really contains: every `SKILL.md`, with its folder name
 * as the skill's name. Read from the files, never assumed from the repository.
 */
export async function skillFilesOnDisk(dir, maxDepth = 5) {
  const found = [];
  const walk = async (current, depth) => {
    if (depth > maxDepth) return;
    const entries = await fsp.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      if (entry.name !== 'SKILL.md') continue;
      found.push({ name: path.basename(path.dirname(full)), file: path.relative(dir, full) });
    }
  };
  await walk(dir, 0);
  return found.sort((left, right) => left.file.localeCompare(right.file));
}

/**
 * Clone one pack at its pin without executing anything, and read the skills it
 * carries. The same acquisition the Assembly engine uses, so a pack and a
 * candidate are pinned in one way, not two.
 */
export async function acquireSkillPack(pack, dir) {
  const valid = validatePack(pack);
  if (!valid.ok) return { ok: false, kind: 'integrity', reason: valid.reason, skills: [], steps: [] };

  const acquired = await acquire({ url: pack.url, commit: pack.commit, dir });
  if (!acquired.ok) {
    return { ok: false, kind: acquired.kind, reason: acquired.reason, skills: [], steps: acquired.steps, provenance: null };
  }
  const skills = await skillFilesOnDisk(dir);
  if (!skills.length) {
    return {
      ok: false,
      kind: 'integrity',
      reason: 'the pinned commit carries no SKILL.md, so it is not a skill pack',
      skills,
      steps: acquired.steps,
      provenance: acquired.provenance,
    };
  }
  return { ok: true, kind: null, reason: null, skills, steps: acquired.steps, provenance: acquired.provenance };
}
