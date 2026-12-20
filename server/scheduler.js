import { AgentUnavailableError, executeTask } from './agents/index.js';
import { asksQuestions, briefFor, briefMessage } from './clarify.js';
import { initInterview, interviewIntro, nextQuestionFor } from './interview.js';
import { createMemory } from './memory.js';
import { planMission } from './planner.js';
import { improvementPlans, isImprovementRequest, proposalMessages } from './proposals.js';
import { pathwayBrief, pathwayMessages, runPathways } from './pathways.js';
import { probeBrief, probeMessage, probeTechnical } from './probe.js';
import { auditMessage, runAudit } from './quality.js';
import { routeForTask, providerForRoute, usageRecord } from './routing.js';
import { aiFreeProvider, ensureAiFreeModels } from './agents/aifree.js';
import { specBrief, specFor, specMessage } from './spec.js';
import { planWorkforce, workforceMessage } from './workforce.js';
import { discover } from './research.js';
import { reviewVenture, ventureBrief, ventureMessages } from './venture.js';
import { progress, propagateBlocked, readyTasks, validateGraph } from './graph.js';
import { integrationSummary, mergeCompletedTasks, pendingMerges } from './integrator.js';
import { runChecks, verifyTask } from './qa.js';
import { buildReport } from './report.js';
import { createWorkspaceManager } from './workspaces.js';
import { createLearning } from './learning.js';
import { now, truncate } from './util.js';

function firstLine(value, limit = 220) {
  return truncate(String(value || '').split('\n')[0], limit);
}

/**
 * A stored server session wins field by field; whatever Settings does not hold
 * comes from the environment, which is the only thing a publish keeps.
 */
export function remoteSession(stored = {}, fromEnv = {}) {
  const pick = (key, fallback) => stored?.[key] || fromEnv?.[key] || fallback;
  return {
    host: pick('host', ''),
    port: Number(pick('port', 22)) || 22,
    user: pick('user', ''),
    key: pick('key', ''),
    keyPath: pick('keyPath', ''),
    password: pick('password', ''),
  };
}

export function summarizeTask(task) {
  return {
    id: task.id,
    title: task.title,
    moduleId: task.moduleId,
    status: task.status,
    attempts: task.attempts,
    note: task.note || '',
    agentRole: task.agentRole,
    branch: task.branch || null,
    evidence: task.evidence
      ? {
          agent: task.evidence.agent,
          verified: Boolean(task.evidence.verified),
          tests: task.evidence.tests || null,
          filesChanged: task.evidence.filesChanged || 0,
          commit: task.evidence.commit || null,
        }
      : null,
  };
}

/**
 * The supervisor. One mission at a time per mission id, tasks dispatched in
 * parallel up to the configured limit, retries bounded, every transition
 * persisted before the next step so a restart resumes instead of restarting.
 */
export class Factory {
  constructor({ store, config }) {
    this.store = store;
    this.config = config;
    this.workspaces = createWorkspaceManager({ store });
    // What earlier missions proved is kept here and planned again.
    this.learning = createLearning({ dataDir: config.dataDir });
    this.runs = new Map();
    // Two tasks merging into the mission branch at the same time would collide in
    // one git index, so merges of a mission go through one queue.
    this.merges = new Map();
  }

  /** Merge one task into the mission branch, one task at a time per mission. */
  mergeTask(mission, task) {
    const previous = this.merges.get(mission.id) || Promise.resolve();
    const next = previous.then(
      () => this.workspaces.mergeTask(mission, task),
      () => this.workspaces.mergeTask(mission, task),
    );
    this.merges.set(
      mission.id,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  isRunning(missionId) {
    return this.runs.has(missionId);
  }

  async settingsFor(mission) {
    const stored = await this.store.getSettings();
    const configured = {
      ...stored.provider,
      baseUrl: stored.provider.baseUrl || this.config.provider.baseUrl,
      model: stored.provider.model || this.config.provider.model,
      cheapModel: stored.provider.cheapModel || this.config.provider.cheapModel || '',
      models: stored.provider.models || this.config.provider.models || '',
      apiKey: stored.provider.apiKey || this.config.provider.apiKey,
    };
    // The founder's own site is asked first: the best, newest model it offers
    // answers, and the configured endpoint stays the fallback when it does not.
    const provider = (this.config.aiFree === false ? null : aiFreeProvider('standard', configured)) || configured;
    return {
      concurrency: Math.max(1, Math.min(8, mission.settings?.concurrency || stored.concurrency || this.config.concurrency)),
      maxRetries: Math.max(0, Math.min(6, mission.settings?.maxRetries ?? stored.maxRetries ?? this.config.maxRetries)),
      agentDriver: mission.settings?.agentDriver || stored.agentDriver || this.config.agentDriver,
      provider,
      // The endpoint a call falls back to when the founder's own site fails.
      fallbackProvider: configured,
      githubToken: stored.githubToken || this.config.githubToken,
      researchOffline: Boolean(stored.researchOffline || this.config.researchOffline),
      // A site task runs its commands on the server itself, over this session.
      // The stored session wins; the environment keeps it across a publish.
      remote: remoteSession(stored.remote, this.config.remote),
      dataDir: this.config.dataDir,
    };
  }

  cancel(mission) {
    mission.cancelRequested = true;
    const run = this.runs.get(mission.id);
    if (run) run.cancelled = true;
    this.store.addMessage(mission, 'factory', 'Cancelling after the tasks that are already running finish.');
    return mission;
  }

  start(mission) {
    if (this.runs.has(mission.id)) return this.runs.get(mission.id).promise;
    mission.cancelRequested = false;
    mission.error = null;
    const run = { cancelled: false };
    run.promise = this.execute(mission, run)
      .catch((error) => this.fail(mission, error))
      .finally(() => {
        this.runs.delete(mission.id);
      });
    this.runs.set(mission.id, run);
    return run.promise;
  }

  async execute(mission, run) {
    // The list of models on the founder's own free site is read before the
    // mission starts, so every phase asks the best, newest model it offers.
    if (this.config.aiFree !== false) await ensureAiFreeModels().catch(() => {});
    const settings = await this.settingsFor(mission);
    if (!mission.blueprint || !Object.keys(mission.tasks || {}).length) {
      // The Venture Brain first: the real goal, the market, the competitors, the
      // score and the ways to stand apart — before any question or plan. A weak
      // idea waits for the founder before its direction is changed.
      if (asksQuestions(mission) && !mission.venture) {
        await this.venturePhase(mission, settings);
      }
      if (mission.venture?.approval?.required && mission.venture.approval.decision == null) return;
      // The founder interview: one question at a time, chosen from what the
      // request still leaves open; the answers live in the mission's memory.
      if (asksQuestions(mission)) {
        const waiting = await this.interviewPhase(mission, settings);
        if (waiting) return;
      }
      // The product competition: for an important request, three pathways and an
      // independent judge; a small request skips it and says so in its record.
      if (asksQuestions(mission) && !mission.pathways) {
        await this.pathwaysPhase(mission, settings);
      }
      // The specification the build reads: the decision written down.
      if (asksQuestions(mission) && !mission.spec) {
        await this.specPhase(mission);
      }
      // Two improvement plans from two different, newest models — for a request
      // that changes something that already exists.
      if (isImprovementRequest(mission.prompt) && !mission.proposals) {
        await this.proposalsPhase(mission, settings);
      }
      // Technical proof: a candidate is installed and run before the plan reads it.
      if (asksQuestions(mission) && !mission.probes) {
        await this.probesPhase(mission, settings);
      }
      const planned = await this.planPhase(mission, settings);
      if (!planned) return;
    }
    if (mission.research?.status !== 'done') await this.researchPhase(mission, settings);
    if (run.cancelled || mission.cancelRequested) return this.finish(mission, 'CANCELLED');

    await this.buildPhase(mission, settings);
    if (run.cancelled || mission.cancelRequested) return this.finish(mission, 'CANCELLED');

    await this.integratePhase(mission, settings);
    const verification = await this.verifyPhase(mission, settings);
    await this.auditorPhase(mission, settings, verification);
    await this.reportPhase(mission, verification);
    await this.rememberPhase(mission, settings);
  }

  /** Judge the idea and the market before anything is asked or planned. */
  async venturePhase(mission, settings) {
    mission.status = 'VENTURING';
    mission.phase = 'venture';
    await this.store.save(mission);
    this.store.emit(mission.id, { type: 'phase', phase: 'venture' });
    const analysis = await reviewVenture(mission.prompt, {
      provider: settings.provider,
      githubToken: settings.githubToken,
      offline: Boolean(settings.researchOffline),
    });
    mission.venture = analysis;
    for (const text of ventureMessages(analysis)) this.store.addMessage(mission, 'factory', text);
    await this.store.save(mission);
    this.store.emit(mission.id, {
      type: 'venture',
      verdict: analysis.verdict,
      overall: analysis.scores?.overall ?? null,
      approval: Boolean(analysis.approval?.required),
    });
  }

  /**
   * The founder interview: the next unknown asked as one question with options,
   * the founder's reply recorded, the next question chosen from the answer —
   * and no question once enough is known.
   */
  async interviewPhase(mission, settings) {
    const state = initInterview(mission);
    let question = state.current;
    if (!question) question = await nextQuestionFor(mission, { provider: settings.provider });
    if (question) {
      mission.status = 'CLARIFYING';
      mission.phase = 'clarify';
      if (!state.introPosted) {
        state.introPosted = true;
        this.store.addMessage(mission, 'factory', interviewIntro(state.lang));
      }
      state.current = question;
      await this.store.save(mission);
      this.store.emit(mission.id, { type: 'question', question: question.id });
      return true;
    }
    // Enough is known: the interview closes and the founder hears it once.
    state.done = true;
    state.current = null;
    if ((state.turns || []).length && !state.acknowledged) {
      state.acknowledged = true;
      this.store.addMessage(mission, 'factory', briefMessage(mission));
    }
    await this.store.save(mission);
    return false;
  }

  /** Three product pathways and an independent judge, for an important request. */
  async pathwaysPhase(mission, settings) {
    const outcome = await runPathways(mission, { provider: settings.provider });
    mission.pathways = outcome;
    if (!outcome.ran) {
      await this.store.save(mission);
      return;
    }
    for (const text of pathwayMessages(outcome)) this.store.addMessage(mission, 'factory', text);
    await this.store.save(mission);
    this.store.emit(mission.id, {
      type: 'pathways',
      winner: outcome.judge?.winner || null,
      source: outcome.source || null,
    });
  }

  /** Write the specification the build reads, from the decision so far. */
  async specPhase(mission) {
    const spec = specFor(mission);
    mission.spec = spec;
    this.store.addMessage(mission, 'factory', specMessage(spec));
    await this.store.save(mission);
    this.store.emit(mission.id, { type: 'spec', vision: spec.vision });
  }

  /**
   * Two improvement plans from the two newest models the router can call: two
   * different models (and makers first), both kept in the mission and shown in
   * the chat with the model that wrote each. The founder chooses one; a model
   * that does not answer is recorded with its reason and the other still stands.
   */
  async proposalsPhase(mission, settings) {
    mission.phase = 'proposals';
    await this.store.save(mission);
    const outcome = await improvementPlans({
      prompt: mission.prompt,
      target: mission.spec?.vision || mission.blueprint?.name || '',
      count: 2,
      settings,
    });
    mission.proposals = outcome;
    for (const text of proposalMessages(outcome)) this.store.addMessage(mission, 'factory', text);
    await this.store.save(mission);
    this.store.emit(mission.id, {
      type: 'proposals',
      ok: outcome.ok,
      plans: (outcome.plans || []).filter((entry) => entry.plan).length,
    });
  }

  /** Prove one candidate for real: install, load, licence, freshness, vulnerabilities. */
  async probesPhase(mission, settings) {
    const { base } = await this.workspaces.paths(mission);
    const probe = await probeTechnical(mission, { settings, sandbox: `${base}/probe` });
    mission.probes = probe;
    const message = probeMessage(probe);
    if (message) this.store.addMessage(mission, 'factory', message);
    await this.store.save(mission);
    this.store.emit(mission.id, { type: 'probes', ran: probe.ran, accepted: probe.accepted || [], rejected: probe.rejected || [] });
  }

  /** The independent auditor scores engineering and product quality and may reject the work. */
  async auditorPhase(mission, settings, verification) {
    const dir = (await this.workspaces.ensure(mission)).repo;
    const audit = await runAudit({
      mission,
      verification,
      dir,
      provider: settings.provider,
    });
    mission.audit = audit;
    this.store.addMessage(mission, 'factory', auditMessage(audit));
    await this.store.save(mission);
    this.store.emit(mission.id, {
      type: 'audit',
      verdict: audit.verdict,
      engineering: audit.scores.engineering,
      product: audit.scores.product,
      returnTo: audit.returnTo || null,
    });
  }

  /** What this mission taught goes into company memory: six kinds, kept across missions. */
  async rememberPhase(mission, settings) {
    try {
      const memory = createMemory({ dataDir: settings.dataDir });
      const count = await memory.recordMission(mission);
      mission.memory = { remembered: count, at: now() };
      await this.store.save(mission);
    } catch {
      // Memory must never break a mission.
    }
  }

  async planPhase(mission, settings) {
    mission.status = 'PLANNING';
    mission.phase = 'plan';
    await this.store.save(mission);
    this.store.addMessage(mission, 'factory', 'I have your mission. Analysing the requested outcome and looking for an architecture I can reuse.');
    this.store.emit(mission.id, { type: 'phase', phase: 'plan' });

    let plan;
    try {
      const memory = createMemory({ dataDir: settings.dataDir });
      const digest = await memory.summary({ project: mission.id });
      plan = await planMission({
        prompt: `${briefFor(mission)}${ventureBrief(mission)}${pathwayBrief(mission)}${specBrief(mission)}`,
        provider: settings.provider,
        lessons: await this.learning.list('aigameria-site'),
        // The blueprint is chosen from the founder's own words, not the generated briefs.
        context: { memory: digest, technical: probeBrief(mission), request: briefFor(mission) },
      });
    } catch (error) {
      if (error.name === 'NeedsProviderError') {
        mission.status = 'BLOCKED';
        mission.error = error.message;
        this.store.addMessage(mission, 'factory', error.message);
        await this.store.save(mission);
        return false;
      }
      throw error;
    }

    mission.blueprint = plan.blueprint;
    mission.modules = plan.modules;
    mission.tasks = plan.tasks;
    mission.taskOrder = Object.keys(plan.tasks);
    mission.variables = plan.variables || {};
    if (plan.title) {
      const title = String(plan.title);
      mission.title = title.length > 88 ? `${title.slice(0, 88).replace(/\s+\S*$/, '')}…` : title;
    }
    mission.planning = {
      blueprint: plan.blueprint?.id || null,
      providerUsed: Boolean(plan.providerUsed),
      general: Boolean(plan.general),
      selection: plan.selection ? { score: plan.selection.score, hits: plan.selection.hits } : null,
      plannedAt: now(),
    };

    const problems = validateGraph(Object.values(plan.tasks));
    if (problems.length) throw new Error(`The plan is not executable: ${problems.join('; ')}`);

    // Every task is dispatched to a role with a responsibility and a quality bar.
    planWorkforce(mission);

    const tasks = Object.values(plan.tasks);
    const parallelNow = readyTasks(mission);
    const planNote = plan.general
      ? 'No architecture I know covers this request and no model provider is connected, so I build the general ' +
        'web application: real, tested code you can try as soon as its build is done. Connect an OpenAI-compatible ' +
        'provider and the next mission is planned for its own domain.'
      : plan.blueprint?.id === 'taskflow'
        ? 'I reuse a verified reference implementation of a task management architecture instead of writing it from scratch.'
        : 'I reuse a verified reference implementation of this architecture instead of writing it from scratch.';
    this.store.addMessage(
      mission,
      'factory',
      `Plan ready: ${mission.modules.length} module(s), ${tasks.length} task(s). ` +
        `${parallelNow.length} task(s) can start immediately in parallel; the rest wait for their dependencies. ` +
        planNote,
    );
    const workforceNote = workforceMessage(mission);
    if (workforceNote) this.store.addMessage(mission, 'factory', workforceNote);
    this.store.emit(mission.id, { type: 'plan', modules: mission.modules.length, tasks: tasks.length });
    await this.store.save(mission);
    return true;
  }

  async researchPhase(mission, settings) {
    mission.status = 'RESEARCHING';
    mission.phase = 'research';
    this.store.addMessage(
      mission,
      'factory',
      'Researching existing implementations before any code is written: GitHub, npm, PyPI, crates.io and the MCP registry.',
    );
    this.store.emit(mission.id, { type: 'phase', phase: 'research' });
    await this.store.save(mission);

    const result = await discover({
      mission,
      settings,
      emit: (event) => this.store.emit(mission.id, event),
    });

    mission.research = {
      status: 'done',
      at: now(),
      network: result.network,
      queries: result.queries,
      resources: result.resources,
      findings: result.findings,
      selected: result.selected,
      errors: result.errors,
      unavailableRegistries: [...new Set(result.errors.map((error) => error.registry))],
    };

    const reused = result.selected.map((item) => item.name);
    this.store.addMessage(
      mission,
      'factory',
      `Research done. ${result.findings.length} candidate(s) found${result.network ? '' : ' (offline mode: curated catalogue only)'}. ` +
        `${reused.length ? `Reusing: ${reused.join(', ')}.` : 'No ready-made component matched, so the blueprint starts from the runtime.'} ` +
        (result.errors.length ? `${result.errors.length} registry call(s) were unavailable and are recorded in the report.` : ''),
    );
    await this.store.save(mission);
  }

  async buildPhase(mission, settings) {
    mission.status = 'EXECUTING';
    mission.phase = 'build';
    this.store.addMessage(
      mission,
      'factory',
      `Building now with up to ${settings.concurrency} agent(s) in parallel, each in its own git worktree and branch.`,
    );
    await this.store.save(mission);

    const active = new Set();
    for (;;) {
      if (mission.cancelRequested) break;
      while (active.size < settings.concurrency) {
        const task = readyTasks(mission).sort((a, b) => (a.complexity || 1) - (b.complexity || 1) || a.id.localeCompare(b.id))[0];
        if (!task) break;
        task.status = 'QUEUED';
        task.lease = { at: now(), worker: 'factory' };
        await this.store.save(mission);
        const promise = this.runTask(mission, task, settings).finally(() => active.delete(promise));
        active.add(promise);
        this.store.emit(mission.id, { type: 'task', task: summarizeTask(task) });
      }
      if (!active.size) break;
      await Promise.race(active);
      this.store.emit(mission.id, { type: 'progress', progress: progress(mission) });
    }
    await Promise.allSettled([...active]);

    // Nothing runnable is left: anything not completed can never run.
    for (const task of Object.values(mission.tasks)) {
      if (['PLANNED', 'READY', 'RETRYING', 'QUEUED', 'RUNNING', 'VALIDATING'].includes(task.status)) {
        task.status = 'BLOCKED';
        task.lease = null;
        task.note = task.note || 'No runnable path remained (its dependencies did not complete).';
      }
    }
    taskSummaryMessage(this.store, mission);
    await this.store.save(mission);
  }

  async runTask(mission, task, settings) {
    try {
      const workspace = await this.workspaces.createTaskWorkspace(mission, task);
      task.workspace = workspace;
      task.branch = workspace.branch;
      task.status = 'RUNNING';
      task.history = [...(task.history || []), { at: now(), event: 'started', attempt: (task.attempts || 0) + 1, mode: workspace.mode }];
      await this.store.save(mission);
      this.store.emit(mission.id, { type: 'task', task: summarizeTask(task) });

      // The model route this task takes: the best, newest model on the
      // founder's own free site first; otherwise the models of the endpoint and
      // the local models of this machine take the work in turn; its model,
      // tokens, cost and latency are kept.
      if (this.config.aiFree !== false) await ensureAiFreeModels().catch(() => {});
      const route = routeForTask(task, settings);
      const provider = providerForRoute(route, settings.provider, settings.fallbackProvider);
      const startedAt = Date.now();
      const result = await executeTask({
        mission,
        task,
        settings,
        provider,
        workspaceDir: workspace.dir,
      });
      const latencyMs = Date.now() - startedAt;
      const usage = usageRecord({ route, usage: result.usage, task });

      mission.stats.agentsUsed += 1;
      if (result.usage) mission.stats.providerCalls += 1;
      mission.agentRuns = [
        ...(mission.agentRuns || []),
        {
          taskId: task.id,
          agent: result.agent,
          role: task.role || null,
          roleName: task.roleName || null,
          model: usage.model,
          tier: usage.tier,
          route: usage.route,
          tokens: usage.tokens,
          cost: usage.cost,
          latencyMs,
          fallback: Boolean(result.fallback),
          fallbackReason: result.fallbackReason || null,
          at: now(),
          files: (result.files || []).length,
          summary: result.summary,
          usage: result.usage || null,
        },
      ];

      const commit = await this.workspaces.commitTask({ task });
      if (!commit.changed || !commit.changed.length) {
        throw new Error(`The agent reported success but changed no files in ${task.id}.`);
      }

      task.evidence = {
        agent: result.agent,
        summary: result.summary,
        files: result.files,
        filesChanged: commit.changed.length,
        commit: commit.commit,
        mode: commit.mode,
      };

      task.status = 'VALIDATING';
      await this.store.save(mission);

      const verification = await verifyTask({ dir: workspace.dir, task });
      task.evidence.commands = verification.commands.map((command) => ({
        command: command.command,
        exitCode: command.exitCode,
        durationMs: command.durationMs,
        timedOut: command.timedOut,
        output: truncate(command.output, 4000),
      }));
      // Commands a task ran on the server itself, kept apart from the local checks.
      task.evidence.serverCommands = (result.commands || []).map((command) => ({
        id: command.id,
        command: command.command,
        exitCode: command.exitCode ?? null,
        expect: command.expect || '',
        ok: Boolean(command.ok),
        note: command.note || '',
        output: truncate(command.output || '', 600),
      }));
      // Files a task changed on the server itself, with the backup it left behind.
      task.evidence.serverPatches = (result.patches || []).map((patch) => ({
        file: patch.file,
        action: patch.action,
        ok: Boolean(patch.ok),
        note: patch.note || '',
        backup: patch.backup || null,
      }));
      task.evidence.tests = verification.tests;
      task.evidence.verified = verification.verified;
      task.evidence.note = verification.note;

      if (!verification.passed) {
        throw new Error(`Validation failed for ${task.id}. ${verification.note}`);
      }

      const merge = await this.mergeTask(mission, task);
      mission.integrations = [
        ...(mission.integrations || []),
        {
          taskId: task.id,
          title: task.title,
          branch: task.branch,
          status: merge.status,
          commit: merge.commit || null,
          conflicts: merge.conflicts || [],
          at: now(),
        },
      ];
      if (merge.status !== 'merged') {
        const conflicted = (merge.conflicts || []).join(', ') || 'unknown files';
        throw new Error(`Integration conflict with the mission branch in: ${conflicted}.`);
      }

      task.status = 'COMPLETED';
      task.lease = null;
      task.note = verification.verified ? 'Verified by its own test suite and merged into the project.' : verification.note;
      for (const subtask of task.subtasks || []) subtask.status = verification.verified ? 'verified' : 'checked';
      task.history = [...task.history, { at: now(), event: 'completed', tests: verification.tests, commit: merge.commit }];
      this.store.emit(mission.id, {
        type: 'evidence',
        taskId: task.id,
        command: verification.commands[0]?.command || '',
        exitCode: verification.commands[0]?.exitCode ?? null,
        tests: verification.tests,
        verified: verification.verified,
      });
    } catch (error) {
      await this.failTask(mission, task, error, settings);
    } finally {
      if (task.status !== 'COMPLETED') task.lease = null;
      await this.store.save(mission);
      this.store.emit(mission.id, { type: 'task', task: summarizeTask(task) });
    }
  }

  async failTask(mission, task, error, settings) {
    const message = String(error.message || error);
    task.history = [...(task.history || []), { at: now(), event: 'failed', error: truncate(message, 2000) }];
    task.attempts = (task.attempts || 0) + 1;

    const hardStop =
      error instanceof AgentUnavailableError ||
      error.code === 'AGENT_UNAVAILABLE' ||
      error.retryable === false ||
      !error.message;

    if (!hardStop && task.attempts <= settings.maxRetries) {
      task.status = 'RETRYING';
      task.note = `Attempt ${task.attempts} failed: ${firstLine(message)} Retrying.`;
      mission.stats.retries += 1;
      this.store.addMessage(
        mission,
        'factory',
        `“${task.title}” did not pass validation (attempt ${task.attempts} of ${settings.maxRetries + 1}). Re-running it with corrected instructions: ${firstLine(message)}`,
      );
      return;
    }

    task.status = 'FAILED';
    task.lease = null;
    task.note = truncate(message, 1200);
    const blocked = propagateBlocked(mission, task.id, `Blocked: ${task.id} did not complete.`);
    this.store.addMessage(
      mission,
      'factory',
      `“${task.title}” failed and will not be retried: ${firstLine(message)}` +
        (blocked.length ? ` ${blocked.length} dependent task(s) are now blocked.` : ''),
    );
  }

  async integratePhase(mission, settings) {
    mission.status = 'INTEGRATING';
    mission.phase = 'integrate';
    await this.store.save(mission);

    for (let round = 0; round < 4; round += 1) {
      const retrying = Object.values(mission.tasks).filter((task) => task.status === 'RETRYING');
      if (retrying.length) {
        await this.buildPhase(mission, settings);
        continue;
      }
      if (!pendingMerges(mission).length) break;
      await mergeCompletedTasks({
        mission,
        workspaces: this.workspaces,
        emit: (event) => this.store.emit(mission.id, event),
      });
      await this.store.save(mission);
    }

    const summary = integrationSummary(mission);
    this.store.addMessage(
      mission,
      'factory',
      `Integration complete: ${summary.merged} task branch(es) merged into the mission branch` +
        (summary.conflicts ? `, ${summary.conflicts} conflict(s) handled` : '') +
        '.',
    );
    await this.store.save(mission);
  }

  async verifyPhase(mission, settings) {
    mission.status = 'VERIFYING';
    mission.phase = 'verify';
    await this.store.save(mission);
    this.store.addMessage(mission, 'factory', 'Running the project-level checks: full test suite, syntax, production boot, dependency and licence audit.');

    const dir = (await this.workspaces.ensure(mission)).repo;
    const result = await runChecks({
      dir,
      mission,
      emit: (event) => this.store.emit(mission.id, event),
    });
    mission.checks = result.checks;
    mission.verification = {
      at: now(),
      verified: result.verified,
      tests: result.tests,
      security: result.security,
    };

    const failing = result.checks.filter((check) => check.exitCode !== 0).map((check) => check.name);
    this.store.addMessage(
      mission,
      'factory',
      result.verified
        ? `Verified: ${result.tests.passed} test(s) passed, no failures, the application boots and answers /api/health.`
        : `Some checks did not pass: ${failing.join(', ') || 'unknown'}. The details are in the report.`,
    );
    await this.store.save(mission);
    return result;
  }

  async reportPhase(mission, verification) {
    const failedTasks = Object.values(mission.tasks).filter((task) => task.status === 'FAILED' || task.status === 'BLOCKED');
    const auditRejected = mission.audit?.verdict === 'rejected';
    const complete = failedTasks.length === 0 && verification.verified && !auditRejected;
    mission.status = complete ? 'COMPLETED' : failedTasks.some((task) => task.status === 'BLOCKED') ? 'BLOCKED' : 'FAILED';
    mission.error = complete
      ? null
      : auditRejected && !failedTasks.length
        ? `The independent auditor rejected the product (engineering ${mission.audit.scores.engineering}/100, product ${mission.audit.scores.product}/100): ${mission.audit.reasons?.[0] || 'see the report'}`
        : failedTasks.length
          ? `${failedTasks.length} task(s) did not complete.`
          : 'The verification phase found failing checks.';
    mission.phase = 'report';
    await this.store.save(mission);

    const stats = progress(mission);
    const gitLog = await this.workspaces.log(mission);
    const report = buildReport({ mission, verification, gitLog, stats });

    mission.report = report;
    mission.phase = 'done';
    this.store.addMessage(
      mission,
      'factory',
      mission.status === 'COMPLETED'
        ? 'The mission is complete. The report lists every task, the tests that ran, the commits and the remaining limitations.'
        : 'The mission finished with open items. The report records exactly what passed, what failed and why.',
      { reportReady: true },
    );
    await this.store.save(mission);

    // A mission that completed teaches the next one: its task specs are kept.
    const learned = await this.learning.learnFrom(mission);
    if (mission.status === 'COMPLETED' && learned.length) {
      this.store.addMessage(
        mission,
        'factory',
        `Learned ${learned.length} task spec(s): the next mission of this kind checks them again as its own tasks.`,
      );
      await this.store.save(mission);
    }
  }

  finish(mission, status) {
    mission.status = status;
    mission.phase = status === 'CANCELLED' ? 'done' : mission.phase;
    this.store.addMessage(mission, 'factory', 'Mission cancelled. Completed work is kept in its workspace.');
    return this.store.save(mission);
  }

  async fail(mission, error) {
    mission.status = 'FAILED';
    mission.error = String(error?.message || error);
    this.store.addMessage(mission, 'factory', `The mission stopped: ${firstLine(mission.error, 400)}`);
    this.store.emit(mission.id, { type: 'error', message: mission.error });
    await this.store.save(mission);
  }
}

function taskSummaryMessage(store, mission) {
  const stats = progress(mission);
  store.addMessage(
    mission,
    'factory',
    `Build phase finished: ${stats.completed} of ${stats.total} task(s) completed` +
      (stats.failed ? `, ${stats.failed} failed or blocked` : '') +
      '.',
  );
}
