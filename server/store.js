import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  appendJsonl,
  ensureDir,
  now,
  readJson,
  readJsonl,
  slugify,
  uid,
  writeJsonAtomic,
} from './util.js';

export const TASK_STATES = [
  'PLANNED',
  'RESEARCHING',
  'READY',
  'QUEUED',
  'RUNNING',
  'VALIDATING',
  'COMPLETED',
  'FAILED',
  'BLOCKED',
  'RETRYING',
  'CANCELLED',
];

export const MISSION_STATES = [
  'PLANNING',
  'RESEARCHING',
  'EXECUTING',
  'INTEGRATING',
  'VERIFYING',
  'COMPLETED',
  'FAILED',
  'BLOCKED',
  'PAUSED',
  'CANCELLED',
];

const DEFAULT_SETTINGS = {
  concurrency: 3,
  maxRetries: 2,
  agentDriver: 'auto',
  provider: { label: 'OpenAI-compatible endpoint', baseUrl: '', model: '', cheapModel: '', models: '', apiKey: '' },
  githubToken: '',
  researchOffline: false,
  // Remote Linux server. The key is write-only, exactly like the provider key.
  remote: { host: '', port: 22, user: '', key: '', keyPath: '', password: '' },
};

/**
 * Durable mission store.
 *
 * Every mission lives in its own directory:
 *   data/missions/<id>/mission.json   atomic snapshot (tmp + rename)
 *   data/missions/<id>/events.jsonl   append-only execution log
 * Workspaces live in data/workspaces/<id>/.
 *
 * The store is the source of truth across browser refreshes, server restarts and
 * worker crashes: nothing about a mission lives only in memory.
 */
export class Store {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.missionsDir = path.join(dataDir, 'missions');
    this.workspacesDir = path.join(dataDir, 'workspaces');
    this.settingsFile = path.join(dataDir, 'settings.json');
    this.missions = new Map();
    this.subscribers = new Map();
    this.eventListeners = new Set();
    this.writeChains = new Map();
  }

  async init() {
    await ensureDir(this.missionsDir);
    await ensureDir(this.workspacesDir);
    let entries = [];
    try {
      entries = await fsp.readdir(this.missionsDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const mission = await readJson(path.join(this.missionsDir, entry.name, 'mission.json'), null);
      if (mission?.id) this.missions.set(mission.id, mission);
    }
    return this.missions.size;
  }

  missionDir(id) {
    return path.join(this.missionsDir, id);
  }

  workspacePath(id) {
    return path.join(this.workspacesDir, id);
  }

  settingsDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }

  async getSettings() {
    const stored = await readJson(this.settingsFile, {});
    const settings = this.settingsDefaults();
    return {
      ...settings,
      ...stored,
      provider: { ...settings.provider, ...(stored.provider || {}) },
      remote: { ...settings.remote, ...(stored.remote || {}) },
    };
  }

  async saveSettings(patch = {}) {
    const current = await this.getSettings();
    const next = {
      ...current,
      ...patch,
      provider: { ...current.provider, ...(patch.provider || {}) },
      remote: { ...current.remote, ...(patch.remote || {}) },
    };
    // API keys and private keys are write-only: an empty value keeps the stored one.
    if (!next.provider.apiKey && current.provider.apiKey) next.provider.apiKey = current.provider.apiKey;
    if (patch.provider && patch.provider.apiKey === '') next.provider.apiKey = current.provider.apiKey;
    if (!next.remote.key && current.remote.key) next.remote.key = current.remote.key;
    if (patch.remote && patch.remote.key === '') next.remote.key = current.remote.key;
    if (!next.remote.password && current.remote.password) next.remote.password = current.remote.password;
    if (patch.remote && patch.remote.password === '') next.remote.password = current.remote.password;
    await writeJsonAtomic(this.settingsFile, next);
    return next;
  }

  publicSettings(settings) {
    return {
      concurrency: settings.concurrency,
      maxRetries: settings.maxRetries,
      agentDriver: settings.agentDriver,
      researchOffline: Boolean(settings.researchOffline),
      provider: {
        label: settings.provider.label || '',
        baseUrl: settings.provider.baseUrl || '',
        model: settings.provider.model || '',
        hasApiKey: Boolean(settings.provider.apiKey),
      },
      hasGithubToken: Boolean(settings.githubToken),
      remote: {
        host: settings.remote?.host || '',
        port: settings.remote?.port || 22,
        user: settings.remote?.user || '',
        keyPath: settings.remote?.keyPath || '',
        hasKey: Boolean(settings.remote?.key),
        hasPassword: Boolean(settings.remote?.password),
      },
    };
  }

  createMission({ prompt, title, settings }) {
    const id = uid('msn');
    const mission = {
      id,
      slug: slugify(title || prompt),
      title: title || prompt.slice(0, 80),
      prompt,
      createdAt: now(),
      updatedAt: now(),
      status: 'PLANNING',
      phase: 'intake',
      chat: [],
      blueprint: null,
      modules: [],
      tasks: {},
      taskOrder: [],
      research: { resources: [], queries: [], status: 'pending', notes: [] },
      integrations: [],
      checks: [],
      report: null,
      agentRuns: [],
      settings: {
        concurrency: settings.concurrency,
        maxRetries: settings.maxRetries,
        agentDriver: settings.agentDriver,
      },
      stats: { agentsUsed: 0, retries: 0, providerCalls: 0 },
      error: null,
      cancelRequested: false,
    };
    this.missions.set(id, mission);
    return mission;
  }

  get(id) {
    return this.missions.get(id) || null;
  }

  list() {
    return [...this.missions.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async save(mission) {
    mission.updatedAt = now();
    await writeJsonAtomic(path.join(this.missionDir(mission.id), 'mission.json'), mission);
    this.broadcast(mission.id, { type: 'mission', mission: this.summarize(mission) });
    return mission;
  }

  summarize(mission) {
    const tasks = Object.values(mission.tasks || {});
    const done = tasks.filter((task) => task.status === 'COMPLETED').length;
    const failed = tasks.filter((task) => task.status === 'FAILED' || task.status === 'BLOCKED').length;
    const running = tasks.filter((task) => ['RUNNING', 'VALIDATING', 'QUEUED', 'RESEARCHING'].includes(task.status)).length;
    return {
      id: mission.id,
      title: mission.title,
      prompt: mission.prompt,
      status: mission.status,
      phase: mission.phase,
      createdAt: mission.createdAt,
      updatedAt: mission.updatedAt,
      progress: { total: tasks.length, completed: done, failed, running },
      reportReady: Boolean(mission.report),
      error: mission.error,
    };
  }

  addMessage(mission, role, text, meta = {}) {
    const message = { id: uid('msg'), role, text, at: now(), ...meta };
    mission.chat.push(message);
    this.emit(mission.id, { type: 'chat', message });
    return message;
  }

  emit(id, event) {
    const payload = { at: now(), ...event };
    this.broadcast(id, payload);
    for (const listener of this.eventListeners) {
      try {
        listener({ missionId: id, event: payload });
      } catch {
        /* a reporter must never break a mission */
      }
    }
    const file = path.join(this.missionDir(id), 'events.jsonl');
    const previous = this.writeChains.get(id) || Promise.resolve();
    const next = previous
      .then(() => appendJsonl(file, payload))
      .catch(() => {
        /* the snapshot is the source of truth; a lost log line must not break a mission */
      });
    this.writeChains.set(id, next);
    return next;
  }

  broadcast(id, payload) {
    const listeners = this.subscribers.get(id);
    if (!listeners) return;
    for (const listener of listeners) {
      try {
        listener(payload);
      } catch {
        /* a dead SSE connection must never break a mission */
      }
    }
  }

  subscribe(id, listener) {
    if (!this.subscribers.has(id)) this.subscribers.set(id, new Set());
    this.subscribers.get(id).add(listener);
    return () => {
      this.subscribers.get(id)?.delete(listener);
    };
  }

  /** Every transition of every mission, for a bridge that reports outside the app. */
  onEvent(listener) {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  readEvents(id) {
    return readJsonl(path.join(this.missionDir(id), 'events.jsonl'));
  }

  /** Recover tasks whose lease died with the process that held it. */
  recoverInFlight() {
    const recovered = [];
    for (const mission of this.missions.values()) {
      for (const task of Object.values(mission.tasks || {})) {
        if (['RUNNING', 'VALIDATING', 'QUEUED', 'RESEARCHING'].includes(task.status)) {
          task.status = 'RETRYING';
          task.lease = null;
          task.note = 'Worker stopped while this task was in flight; re-queued on restart.';
          recovered.push({ mission: mission.id, task: task.id });
        }
      }
      if (['EXECUTING', 'INTEGRATING', 'VERIFYING', 'RESEARCHING', 'PLANNING', 'VENTURING'].includes(mission.status)) {
        mission.status = 'PAUSED';
        mission.phase = mission.phase === 'intake' ? 'intake' : mission.phase;
        mission.error = mission.error || 'Server restarted while the mission was running. It resumes from its persisted state.';
      }
    }
    return recovered;
  }
}
