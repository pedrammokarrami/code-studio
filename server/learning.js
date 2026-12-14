import path from 'node:path';
import { ensureDir, now, readJson, writeJsonAtomic } from './util.js';

/**
 * The factory learns from its own work.
 *
 * A mission that completed keeps the spec of every task that really ran (its checks,
 * its server commands and its patches). The next mission of the same kind gets those
 * specs back as tasks, so the same verification is repeated instead of rediscovered.
 *
 * Nothing is learned from a mission that did not complete, and a lesson is kept once
 * per signature, so a repeated mission cannot grow the list without bound.
 */
export function createLearning({ dataDir }) {
  const lessonsFile = (kind) => path.join(dataDir, 'learning', `${kind}.json`);

  async function list(kind) {
    const stored = await readJson(lessonsFile(kind), { lessons: [] });
    return Array.isArray(stored?.lessons) ? stored.lessons : [];
  }

  async function add(kind, lesson) {
    const lessons = await list(kind);
    if (!lesson || !lesson.title || !lesson.signature) return lessons;
    if (lessons.some((item) => item.signature === lesson.signature)) return lessons;
    const next = { lessons: [...lessons, { ...lesson, learnedAt: now() }].slice(-40) };
    await ensureDir(path.dirname(lessonsFile(kind)));
    await writeJsonAtomic(lessonsFile(kind), next);
    return next.lessons;
  }

  /** Keep what worked: one lesson per task that completed and declared work. */
  async function learnFrom(mission) {
    if (!mission || mission.status !== 'COMPLETED') return [];
    const kind = mission.blueprint?.id || 'general';
    const already = await list(kind);
    const kept = [...already];
    const worked = Object.values(mission.tasks || {}).filter(
      (task) => task.status === 'COMPLETED' && task.remoteSpec,
    );
    for (const task of worked) {
      const spec = task.remoteSpec;
      const signature = [
        task.title,
        ...(spec.checks || []).map((check) => check.id || check.url),
        ...(spec.commands || []).map((command) => command.id),
        ...(spec.patches || []).map((patch) => patch.file),
      ].join('|');
      if (!task.title || !signature || kept.some((item) => item.signature === signature)) continue;
      kept.push({
        signature,
        title: task.title,
        objective: task.objective || task.title,
        checks: spec.checks || [],
        commands: spec.commands || [],
        patches: spec.patches || [],
        mission: mission.id,
        commit: task.evidence?.commit || null,
        learnedAt: now(),
      });
    }
    if (kept.length === already.length) return kept;
    const stored = kept.slice(-40);
    await ensureDir(path.dirname(lessonsFile(kind)));
    await writeJsonAtomic(lessonsFile(kind), { lessons: stored });
    return stored;
  }

  return { list, add, learnFrom, lessonsFile };
}
