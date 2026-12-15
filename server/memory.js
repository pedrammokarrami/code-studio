import path from 'node:path';
import { ensureDir, readJson, writeJsonAtomic } from './util.js';

/**
 * Company memory.
 *
 * Six kinds of durable memory outlive one mission: founder (language,
 * preferences, decisions), venture (goal, verdict, market), product (the chosen
 * pathway, the specification), engineering (the architecture and its stack),
 * execution (what was built and its test counts) and learning (what was
 * rejected and why). Every record keeps its provenance (which mission, which
 * event, which source), a confidence and a history: a newer fact supersedes an
 * older one without deleting it. Records are isolated per project and a compact
 * digest — never the raw history — is what model prompts receive.
 */

export const KINDS = ['founder', 'venture', 'product', 'engineering', 'execution', 'learning'];

export function createMemory({ dataDir }) {
  const dir = path.join(dataDir || '.', 'memory');
  const cache = new Map();

  async function load(kind) {
    if (cache.has(kind)) return cache.get(kind);
    const records = await readJson(path.join(dir, `${kind}.json`), []);
    cache.set(kind, Array.isArray(records) ? records : []);
    return cache.get(kind);
  }

  async function flush(kind) {
    await ensureDir(dir);
    await writeJsonAtomic(path.join(dir, `${kind}.json`), cache.get(kind) || []);
  }

  /**
   * Remember one fact. With a key a newer fact supersedes the older one — the
   * old record stays with its history — and the same fact is never stored twice.
   */
  async function remember({ kind, project = null, key = null, fact, source = {}, confidence = 0.8 }) {
    if (!KINDS.includes(kind)) throw new Error(`Unknown memory kind: ${kind}`);
    const text = String(fact || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) return null;
    const records = await load(kind);
    const same = records.find((record) => record.project === project && record.fact === text && (key === null || record.key === key));
    if (same) return same;
    const at = new Date().toISOString();
    let previous = null;
    if (key) {
      previous = [...records]
        .reverse()
        .find((record) => record.project === project && record.key === key && !record.supersededBy) || null;
    }
    const record = {
      id: `mem_${kind}_${records.length + 1}_${Date.now().toString(36)}`,
      kind,
      project,
      key,
      fact: text,
      source,
      confidence: Number.isFinite(confidence) ? confidence : 0.8,
      recordedAt: at,
      history: [{ at, change: 'created', note: previous ? `supersedes ${previous.id}` : source?.mission ? `from mission ${source.mission}` : '' }],
    };
    if (previous) {
      previous.supersededBy = record.id;
      previous.history = [...(previous.history || []), { at, change: 'superseded', by: record.id, note: text.slice(0, 80) }];
    }
    records.push(record);
    await flush(kind);
    return record;
  }

  /** Recall records of the wanted kinds: this project's own plus the company-wide ones. */
  async function recall({ kinds = KINDS, project = null, limit = 20 } = {}) {
    const out = [];
    for (const kind of kinds) {
      const records = await load(kind);
      for (const record of records) {
        if (record.project === project || record.project === 'company') out.push(record);
      }
    }
    out.sort((a, b) => String(b.recordedAt).localeCompare(String(a.recordedAt)));
    return out.slice(0, limit);
  }

  /** The compact digest a model prompt receives — a few lines, never the raw history. */
  async function summary({ project = null, maxLines = 8, maxChars = 900 } = {}) {
    const lines = [];
    for (const kind of KINDS) {
      const records = (await load(kind)).filter(
        (record) => !record.supersededBy && (record.project === project || record.project === 'company'),
      );
      for (const record of records.slice(-2)) lines.push(`${kind}: ${record.fact}`);
    }
    return lines
      .slice(-maxLines)
      .map((line) => `- ${line}`)
      .join('\n')
      .slice(0, maxChars);
  }

  /** Write what this mission taught into the six kinds. */
  async function recordMission(mission) {
    const id = mission?.id || null;
    const source = { mission: id };
    const written = [];
    const push = async (entry) => {
      const record = await remember({ ...entry, source });
      if (record) written.push(record.id);
    };
    const fa = /[\u0600-\u06FF]/.test(String(mission?.prompt || ''));
    await push({ kind: 'founder', project: 'company', key: 'language', fact: fa ? 'زبان گفت‌وگوی بنیانگذار فارسی است.' : 'The founder talks in English.' });
    if (mission.venture) {
      await push({
        kind: 'venture',
        project: id,
        key: 'venture',
        fact: `Venture: ${mission.venture.goal} — verdict ${mission.venture.verdict} (${mission.venture.scores?.overall ?? '—'}/100)`,
      });
    }
    if (mission.venture?.approval?.required) {
      await push({
        kind: 'founder',
        project: id,
        key: 'direction',
        fact: `Direction decision: ${mission.venture.approval.decision || 'pending'} — ${mission.venture.approval.proposal || ''}`.slice(0, 300),
      });
    }
    if (mission.pathways?.ran && mission.pathways.judge?.winner) {
      const winner = (mission.pathways.pathways || []).find((pathway) => pathway.id === mission.pathways.judge.winner);
      await push({ kind: 'product', project: id, key: 'pathway', fact: `Chosen pathway: ${winner?.name || mission.pathways.judge.winner} — ${winner?.concept || ''}`.slice(0, 300) });
    }
    if (mission.spec) {
      await push({ kind: 'product', project: id, key: 'spec', fact: `Specification: ${mission.spec.vision}`.slice(0, 300) });
    }
    if (mission.blueprint) {
      await push({ kind: 'engineering', project: id, key: 'architecture', fact: `Architecture: ${mission.blueprint.name} — ${mission.blueprint.stack?.runtime || 'Node.js'}` });
    }
    const tasks = Object.values(mission.tasks || {});
    await push({
      kind: 'execution',
      project: id,
      key: 'result',
      fact: `Mission ${mission.status}: ${tasks.filter((task) => task.status === 'COMPLETED').length}/${tasks.length} task(s), ${mission.verification?.tests?.passed ?? 0}/${mission.verification?.tests?.total ?? 0} test(s) passed`,
    });
    for (const probe of mission.probes?.candidates || []) {
      if (probe.decision === 'rejected') {
        await push({ kind: 'learning', project: id, key: `rejected:${probe.name}`, fact: `Rejected candidate ${probe.name}: ${probe.reason}`.slice(0, 300), confidence: 0.9 });
      }
    }
    if (mission.audit) {
      await push({
        kind: 'learning',
        project: id,
        key: 'audit',
        fact: `Auditor: ${mission.audit.verdict} — engineering ${mission.audit.scores?.engineering ?? '—'}, product ${mission.audit.scores?.product ?? '—'}${
          mission.audit.reasons?.length ? ` (${mission.audit.reasons[0]})` : ''
        }`.slice(0, 320),
        confidence: 0.85,
      });
    }
    return written.length;
  }

  return { remember, recall, summary, recordMission, dir };
}
