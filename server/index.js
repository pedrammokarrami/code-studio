import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDER_HELP, loadConfig } from './config.js';
import { blueprints } from './blueprints/index.js';
import { detectDrivers } from './agents/cli.js';
import { progress } from './graph.js';
import { poolStatus } from './agents/pool.js';
import { ensureLocalModels, localModels, providerForRoute, routeForQuestion } from './routing.js';
import { AIFREE_BASE, aiFreeModels, ensureAiFreeModels, pickAiFreeModel } from './agents/aifree.js';
import { Factory, remoteSession } from './scheduler.js';
import { Store } from './store.js';
import { createPreviewManager } from './preview.js';
import { auditRepo, auditSummary } from './assembly/audit.js';
import { startTelegram, taskLine } from './telegram.js';
import { TOOLS, runTool, toolCatalogue } from './tools.js';
import { packCatalogue } from './skills.js';
import { firecrawlStatus, scrapePage, searchWeb } from './firecrawl.js';
import { consult, isQuestion, publicAdvice } from './consultant.js';
import { improvementPlans } from './proposals.js';
import { refurbish, refurbishCommand, refurbishStatus } from './refurbish.js';
import { runRemote, testConnection } from './remote/ssh.js';
import { applyPatch, readRemoteFile, sendFile } from './remote/repair.js';
import { runRepairLoop } from './remote/repair-loop.js';
import { buildWorld } from './hq.js';
import { handleIntent, parseIntent } from './chat/router.js';
import { receiveAnswer } from './interview.js';
import { publicPathways } from './pathways.js';
import { publicProbes } from './probe.js';
import { publicAudit } from './quality.js';
import { publicSpec } from './spec.js';
import { publicVenture, readApprovalDecision } from './venture.js';
import { publicWorkforce } from './workforce.js';
import { collectTestFiles, parseTestCounts, runCommand, safeJoin, truncate, which } from './util.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..');
const publicDir = path.join(appRoot, 'public');
// The social page is served from its own folder too, so the preview shows it.
const socialDir = path.join(appRoot, 'site', 'social');

const config = loadConfig();
const store = new Store({ dataDir: config.dataDir });
const factory = new Factory({ store, config });
// The server session is the stored one, with the environment filling what a
// publish cannot keep; every remote endpoint uses this same session.
async function remoteServer() {
  const settings = await store.getSettings();
  return remoteSession(settings.remote, config.remote);
}
// Set once the server listens; null when no bot token is configured.
let telegram = null;

await store.init();
const recovered = store.recoverInFlight();
if (recovered.length) {
  // Persist the recovery itself, so a second crash cannot resurrect a stale lease.
  for (const mission of store.list()) await store.save(mission);
}

// The built project itself: a mission that finished is started from its own
// workspace and served under /preview/<mission>/, so it is shown as it is built.
const preview = createPreviewManager({
  workspaces: factory.workspaces,
  emit: (missionId, event) => store.emit(missionId, event),
  log: (line) => console.log(line),
});

// A model server running on this machine is looked for at boot: when one is
// running, the router and the advisor use it with no external API at all.
await ensureLocalModels().catch(() => {});
// The founder's own free AI site is read at boot too: its list of models is
// what the router picks the best, newest model from for every request.
if (config.aiFree !== false) await ensureAiFreeModels().catch(() => {});

// A site mission builds nothing locally: it publishes to the live server. Its
// published site is opened for the preview as soon as the plan names it, so
// the pane is live the moment a page shows the mission, whatever its tasks
// went on to do. A built project is started here too, the moment its build can
// be verified: the site runs on the server whether a page is open or not.
const openedPreviews = new Set();
store.onEvent(({ missionId, event }) => {
  if (openedPreviews.has(missionId)) return;
  const type = event?.type;
  if (!['plan', 'progress', 'error', 'task', 'evidence', 'integration', 'check', 'audit', 'phase'].includes(type)) return;
  const mission = store.get(missionId);
  if (!mission) return;
  const tasks = Object.values(mission.tasks || {});
  if (tasks.some((task) => task.generator === 'site')) {
    if (!['plan', 'progress', 'error'].includes(type)) return;
    openedPreviews.add(missionId);
    preview.open(mission).catch(() => {});
    return;
  }
  if (!['VERIFYING', 'COMPLETED', 'FAILED', 'BLOCKED'].includes(mission.status)) return;
  if (!tasks.some((task) => task.status === 'COMPLETED')) return;
  openedPreviews.add(missionId);
  preview.open(mission).catch(() => {});
});

// The model endpoint in force: what Settings stored, with the environment
// filling what a publish cannot keep. The key itself is never returned.
function providerInForce(stored = {}) {
  const label = stored.label || config.provider.label;
  const baseUrl = stored.baseUrl || config.provider.baseUrl;
  const model = stored.model || config.provider.model;
  const apiKey = stored.apiKey || config.provider.apiKey;
  return { label, baseUrl, model, hasApiKey: Boolean(apiKey), configured: Boolean(baseUrl && model) };
}

// The model endpoint the chat calls now, the key included (never sent back).
async function providerNow() {
  const stored = await store.getSettings();
  return {
    ...stored.provider,
    baseUrl: stored.provider.baseUrl || config.provider.baseUrl,
    model: stored.provider.model || config.provider.model,
    cheapModel: stored.provider.cheapModel || config.provider.cheapModel,
    models: stored.provider.models || config.provider.models || '',
    apiKey: stored.provider.apiKey || config.provider.apiKey,
  };
}

// What the chat says about connecting a model, in the founder's language.
const MODEL_HELP = [
  'روتر برای هر درخواست بهترین و جدیدترین مدل aifreeforever.com را خودش انتخاب می‌کند، پرامپت را در چت همان سایت می‌نویسد و جواب را برمی‌دارد؛ کلید لازم نیست.',
  'برای جواب مشاوره‌ای با استدلال، یک مدل OpenAI-compatible هم پشتیبان است:',
  '۱. کلید را در کارت بالای پیام وارد کن (PROVIDER_API_KEY).',
  '۲. بنویس: مدل <آدرس> <نام مدل> — مثل: مدل https://api.openai.com/v1 gpt-4o-mini',
  'چند مدل؟ نام‌ها را با ویرگول بنویس: مدل <آدرس> model1, model2, model3 — روتر نوبتی بین‌شان می‌گردد.',
  'مدل داخلی؟ اگر روی همین ماشین یک سرور مدل OpenAI-compatible باشد (Ollama روی ۱۱۴۳۴، LM Studio روی ۱۲۳۴، vLLM روی ۸۰۰۰)، روتر خودش پیدایش می‌کند و بدون هیچ API خارجی از آن استفاده می‌کند.',
  'چند کلید؟ در تنظیمات سرور PROVIDER_API_KEYS را با ویرگول جدا بنویس تا استخر توکن نوبتی استفاده کند.',
  'بدون هیچ مدلی هم کار می‌کند: جواب‌ها از صفحه‌های واقعی وب است و ساخت با عامل خود کارخانه — هیچ API خارجی لازم نیست.',
].join('\n');

/** A question answered in the chat: the answer lives in the mission's own chat. */
async function adviceMission(prompt, advice = {}) {
  const settings = await store.getSettings();
  const mission = store.createMission({
    prompt,
    title: prompt.split(/[.!?\n]/)[0].slice(0, 70),
    settings: { concurrency: settings.concurrency, maxRetries: settings.maxRetries, agentDriver: settings.agentDriver },
  });
  mission.status = 'ANSWERED';
  mission.phase = 'advice';
  mission.advice = { at: new Date().toISOString(), ...advice };
  store.addMessage(mission, 'user', prompt);
  store.addMessage(mission, 'factory', String(advice.message || advice.answer || ''));
  await store.save(mission);
  return mission;
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

async function readBody(req, limit = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error('Request body too large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Body must be valid JSON');
    error.status = 400;
    throw error;
  }
}

function publicTask(task) {
  return {
    ...task,
    workspace: task.workspace ? { mode: task.workspace.mode, branch: task.workspace.branch } : null,
    evidence: task.evidence
      ? {
          ...task.evidence,
          commands: (task.evidence.commands || []).map((command) => ({ ...command, output: truncate(command.output, 1500) })),
        }
      : null,
  };
}

function publicMission(mission) {
  return {
    id: mission.id,
    title: mission.title,
    prompt: mission.prompt,
    status: mission.status,
    phase: mission.phase,
    createdAt: mission.createdAt,
    updatedAt: mission.updatedAt,
    error: mission.error,
    cancelRequested: Boolean(mission.cancelRequested),
    running: factory.isRunning(mission.id),
    blueprint: mission.blueprint,
    modules: mission.modules,
    planning: mission.planning,
    variables: mission.variables,
    settings: mission.settings,
    chat: mission.chat.slice(-200),
    tasks: Object.values(mission.tasks || {}).map(publicTask),
    order: mission.taskOrder || Object.keys(mission.tasks || {}),
    research: mission.research
      ? {
          ...mission.research,
          resources: (mission.research.resources || []).slice(0, 80),
          findings: (mission.research.findings || []).slice(0, 60),
        }
      : null,
    integrations: mission.integrations || [],
    checks: mission.checks || [],
    verification: mission.verification || null,
    agentRuns: mission.agentRuns || [],
    stats: mission.stats,
    progress: progress(mission),
    // What the project itself is doing, so a reloaded page shows it as it is.
    preview: preview.status(mission),
    // The Venture Brain's analysis and — for a weak idea — the approval it waits on.
    venture: publicVenture(mission.venture),
    // The product competition: three pathways, the judge's winner and its reasons.
    pathways: publicPathways(mission.pathways),
    // The specification the build reads, the technical proof and who built what.
    spec: publicSpec(mission.spec),
    // The two improvement plans from the two newest models and the founder's pick.
    proposals: mission.proposals || null,
    probes: publicProbes(mission.probes),
    workforce: publicWorkforce(mission.workforce),
    // The independent auditor's two scorecards and verdict.
    audit: publicAudit(mission.audit),
    memory: mission.memory || null,
    // A question answered in the chat: what was checked and what the sources say.
    advice: publicAdvice(mission.advice),
    // The founder interview: the one question it waits on and what it has heard.
    interview: mission.interview
      ? {
          lang: mission.interview.lang || 'en',
          done: Boolean(mission.interview.done),
          current: mission.interview.current || null,
          turns: (mission.interview.turns || []).map(({ id, question, answer, source, at }) => ({
            id,
            question,
            answer,
            source,
            at,
          })),
        }
      : null,
    // The questions the mission waits on, with their options, while clarifying.
    clarify: mission.clarify
      ? {
          lang: mission.clarify.lang || 'en',
          intro: mission.clarify.intro || '',
          questions: mission.clarify.questions || [],
          answers: mission.clarify.answers || [],
          // 'ai' when the model wrote the questions; never a fixed list in its place.
          source: mission.clarify.source || 'none',
          model: mission.clarify.model || null,
        }
      : null,
    reportReady: Boolean(mission.report),
    report: mission.report ? { generatedAt: mission.report.generatedAt, numbers: mission.report.numbers, status: mission.report.status } : null,
  };
}

function missionSummary(mission) {
  return {
    ...store.summarize(mission),
    progress: progress(mission),
    running: factory.isRunning(mission.id),
    blueprint: mission.blueprint?.name || null,
  };
}

function findMission(id) {
  const mission = store.get(id);
  if (!mission) {
    const error = new Error('Mission not found');
    error.status = 404;
    throw error;
  }
  return mission;
}

/**
 * One message to a mission: the founder's answer, the approval, the interview
 * reply or the next word of the conversation. The chat and ONE ROOM both come
 * through here, so an approval in the room is the same action as one in the chat.
 */
async function submitMessage(mission, rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    const error = new Error('Message is empty');
    error.status = 400;
    throw error;
  }
  store.addMessage(mission, 'user', text);
  await store.save(mission);

  // The founder's choice between the two improvement plans: "plan 1" or "plan 2".
  const planPick = text.match(/^(?:طرح|plan)\s*([12۱۲])(?:\s|$)/i);
  if (planPick && mission.proposals?.ok && Array.isArray(mission.proposals.plans)) {
    const index = /[۱]/.test(planPick[1]) || planPick[1] === '1' ? 1 : 2;
    const chosen = mission.proposals.plans[index - 1] || null;
    mission.proposals.chosen = {
      index,
      model: chosen?.model || null,
      name: chosen?.name || null,
      title: chosen?.plan?.title || null,
      answer: text,
      at: new Date().toISOString(),
    };
    await store.save(mission);
    store.addMessage(
      mission,
      'factory',
      chosen?.plan
        ? `Plan ${index} is chosen: ${chosen.plan.title} (${chosen.name || chosen.model}).`
        : `Plan ${index} was noted.`,
    );
    await store.save(mission);
    return publicMission(mission);
  }

  const finished = ['COMPLETED', 'FAILED', 'CANCELLED'].includes(mission.status);
  if (!factory.isRunning(mission.id) && !finished) {
    const approval = mission.venture?.approval;
    if (approval?.required && approval.decision == null) {
      // The founder's answer to the Venture Brain: only a clear acceptance
      // changes the direction; anything else keeps the founder's own idea.
      mission.venture.approval = {
        ...approval,
        decision: readApprovalDecision(text, approval),
        answer: text,
        decidedAt: new Date().toISOString(),
      };
      await store.save(mission);
    } else if (mission.interview?.current) {
      // One answer to the founder interview: recorded, the next question follows.
      const outcome = receiveAnswer(mission, text);
      if (outcome?.message) store.addMessage(mission, 'factory', outcome.message);
      await store.save(mission);
    } else if (mission.status === 'CLARIFYING' || mission.phase === 'clarify') {
      // The answers to the factory's questions: the build starts from them.
      mission.clarify = mission.clarify || { answers: [] };
      mission.clarify.answers = [...(mission.clarify.answers || []), text];
      await store.save(mission);
    } else {
      store.addMessage(mission, 'factory', 'Resuming from the persisted state.');
    }
    factory.start(mission);
  } else if (!factory.isRunning(mission.id)) {
    store.addMessage(
      mission,
      'factory',
      'This mission is closed. Send a new mission to start another one; its report stays available below.',
    );
    await store.save(mission);
  }
  return publicMission(mission);
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;

  // ---- ONE ROOM: the world, its journal and the founder's commands. ----
  // The world is read from the mission; a command here is one of the actions
  // the chat already has, so there is never a second way to change a mission.
  // The built project's preview is the one thing the world reads live, so a
  // finished venture is opened from the room itself.
  const roomWorld = (mission) => {
    const world = buildWorld(mission);
    if (world) world.preview = preview.status(mission);
    return world;
  };

  if (pathname.startsWith('/api/room/')) {
    const asked = url.searchParams.get('mission');
    if (method === 'GET' && pathname === '/api/room/world') {
      const mission = asked ? findMission(asked) : store.list()[0] || null;
      return send(res, 200, { world: roomWorld(mission) });
    }
    if (method === 'GET' && pathname === '/api/room/journal') {
      const mission = asked ? findMission(asked) : store.list()[0] || null;
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      if (!mission) {
        res.write(`data: ${JSON.stringify({ seq: 1, world: null })}\n\n`);
        res.end();
        return undefined;
      }
      let seq = 0;
      const push = () => {
        // The mission object is the store's own, so it already holds every change.
        const fresh = store.get(mission.id) || mission;
        seq += 1;
        res.write(`data: ${JSON.stringify({ seq, world: roomWorld(fresh) })}\n\n`);
      };
      push();
      let timer = null;
      let queued = false;
      const schedule = () => {
        if (queued) return;
        queued = true;
        timer = setTimeout(() => {
          queued = false;
          timer = null;
          try {
            push();
          } catch {
            /* a closed stream must never break a mission */
          }
        }, 250);
      };
      const unsubscribe = store.subscribe(mission.id, schedule);
      const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 20000);
      req.on('close', () => {
        if (timer) clearTimeout(timer);
        clearInterval(heartbeat);
        unsubscribe();
      });
      return undefined;
    }
    if (method === 'POST' && pathname === '/api/room/command') {
      const body = await readBody(req);
      const mission = body.mission ? findMission(body.mission) : store.list()[0] || null;
      if (!mission) return send(res, 404, { error: 'No mission exists yet.' });
      const type = String(body.type || '');
      if (type === 'answer') {
        const option = String(body.option || '').trim();
        if (!option) return send(res, 400, { error: 'Choose an option.' });
        const question = String(body.question || '').trim();
        await submitMessage(mission, question ? `1. ${question} → ${option}` : option);
        return send(res, 200, { world: roomWorld(mission) });
      }
      if (type === 'reply') {
        const text = String(body.text || '').trim();
        if (!text) return send(res, 400, { error: 'Message is empty' });
        await submitMessage(mission, text);
        return send(res, 200, { world: roomWorld(mission) });
      }
      if (type === 'resume') {
        if (mission.status === 'CANCELLED') {
          return send(res, 409, { error: 'This mission was cancelled; start a new mission instead.' });
        }
        mission.cancelRequested = false;
        await store.save(mission);
        factory.start(mission);
        return send(res, 200, { world: roomWorld(mission) });
      }
      if (type === 'stop') {
        factory.cancel(mission);
        await store.save(mission);
        return send(res, 200, { world: roomWorld(mission) });
      }
      if (type === 'preview') {
        const opened = await preview.open(mission);
        return send(res, 202, { preview: opened, world: roomWorld(mission) });
      }
      return send(res, 400, { error: 'Unknown command' });
    }
    return send(res, 404, { error: 'Not found' });
  }

  if (method === 'GET' && pathname === '/api/health') {
    return send(res, 200, {
      status: 'ok',
      service: 'autonomous-software-factory',
      missions: store.list().length,
      recovered: recovered.length,
      uptimeSeconds: Math.round(process.uptime()),
    });
  }

  if (method === 'GET' && pathname === '/api/blueprints') {
    return send(res, 200, {
      blueprints: blueprints.map((blueprint) => ({
        id: blueprint.id,
        name: blueprint.name,
        summary: blueprint.summary,
        stack: blueprint.stack,
        capabilities: blueprint.capabilities.length,
        keywords: blueprint.keywords.slice(0, 8),
      })),
    });
  }

  if (pathname === '/api/settings') {
    const settings = await store.getSettings();
    if (method === 'GET') {
      const provider = providerInForce(settings.provider);
      const key = settings.provider.apiKey || config.provider.apiKey;
      return send(res, 200, {
        settings: store.publicSettings(settings),
        providerHelp: PROVIDER_HELP,
        // How many keys the pool carries and how many are ready — never a key.
        pool: poolStatus({ ...provider, apiKey: key }),
      });
    }
    if (method === 'PUT') {
      const body = await readBody(req);
      const patch = {};
      if (body.concurrency !== undefined) patch.concurrency = Math.max(1, Math.min(8, Number(body.concurrency) || 1));
      if (body.maxRetries !== undefined) patch.maxRetries = Math.max(0, Math.min(6, Number(body.maxRetries) || 0));
      if (body.agentDriver !== undefined) patch.agentDriver = String(body.agentDriver);
      if (body.githubToken !== undefined) patch.githubToken = String(body.githubToken);
      if (body.researchOffline !== undefined) patch.researchOffline = Boolean(body.researchOffline);
      if (body.provider !== undefined) {
        patch.provider = {
          label: String(body.provider.label || settings.provider.label || ''),
          baseUrl: String(body.provider.baseUrl || ''),
          model: String(body.provider.model || ''),
          apiKey: body.provider.apiKey === undefined ? '' : String(body.provider.apiKey),
        };
      }
      if (body.remote !== undefined) {
        const remote = body.remote || {};
        patch.remote = {
          host: String(remote.host || '').trim(),
          port: Number(remote.port) || 22,
          user: String(remote.user || '').trim(),
          keyPath: String(remote.keyPath || '').trim(),
          key: remote.key === undefined ? '' : String(remote.key),
          password: remote.password === undefined ? '' : String(remote.password),
        };
      }
      const saved = await store.saveSettings(patch);
      return send(res, 200, { settings: store.publicSettings(saved) });
    }
    return send(res, 405, { error: 'Method not allowed' });
  }

  if (method === 'POST' && pathname === '/api/remote/test') {
    const result = await testConnection(await remoteServer());
    return send(res, result.kind === 'invalid' ? 400 : 200, result);
  }

  if (method === 'POST' && pathname === '/api/remote/run') {
    const body = await readBody(req);
    const command = String(body.command || '').trim();
    if (command.length < 1 || command.length > 2000) return send(res, 400, { error: 'A command is required' });
    // Running a command on the server is an explicit, visible action of the user.
    const result = await runRemote(await remoteServer(), command);
    return send(res, result.kind === 'invalid' ? 400 : 200, result);
  }

  if (method === 'POST' && pathname === '/api/remote/read') {
    const body = await readBody(req);
    const result = await readRemoteFile(await remoteServer(), String(body.file || ''));
    return send(res, result.kind === 'invalid' ? 400 : result.ok ? 200 : 404, result);
  }

  if (method === 'POST' && pathname === '/api/remote/patch') {
    const body = await readBody(req);
    const result = await applyPatch(await remoteServer(), {
      file: body.file,
      content: body.content,
      check: body.check || 'none',
    });
    return send(res, result.kind === 'invalid' ? 400 : 200, result);
  }

  if (method === 'POST' && pathname === '/api/remote/send') {
    const body = await readBody(req);
    const result = await sendFile(await remoteServer(), {
      file: body.file,
      from: body.from,
      check: body.check || 'none',
    });
    return send(res, result.kind === 'invalid' ? 400 : 200, result);
  }

  if (method === 'POST' && pathname === '/api/chat') {
    const body = await readBody(req);
    const intent = parseIntent(String(body.text || ''));
    const answer = await handleIntent(intent, {
      remote: await remoteServer(),
      getSettings: () => store.getSettings(),
      saveRemote: (remote) => store.saveSettings({ remote }),
    });
    return send(res, 200, { intent: intent.kind, reply: answer.reply, steps: answer.steps || [] });
  }

  if (method === 'POST' && pathname === '/api/remote/loop') {
    const body = await readBody(req);
    const result = await runRepairLoop(await remoteServer(), body.spec || {}, {
      maxCycles: Math.max(1, Math.min(6, Number(body.maxCycles) || 3)),
    });
    return send(res, result.kind === 'invalid' ? 400 : 200, result);
  }

  // Audit an existing repository: does it install, build and pass its own tests?
  if (method === 'POST' && pathname === '/api/audit') {
    const body = await readBody(req);
    const slug = String(body.slug || 'audit').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    const report = await auditRepo({
      url: String(body.url || ''),
      commit: String(body.commit || ''),
      workspace: path.join(config.dataDir, 'audits', slug),
      log: () => {},
    });
    return send(res, 200, { report, summary: auditSummary(report) });
  }

  // The tools this factory carries: what it can run, and running one of them.
  if (method === 'GET' && pathname === '/api/tools') {
    return send(res, 200, await toolCatalogue());
  }

  if (method === 'POST' && pathname === '/api/tools/run') {
    const body = await readBody(req);
    const result = await runTool({
      id: body.id,
      args: body.args,
      timeoutMs: body.timeoutMs,
    });
    const status = result.kind === 'invalid' ? 400 : result.kind === 'blocked' ? 503 : 200;
    return send(res, status, result);
  }

  // Two improvement plans from the two newest models the router can call: two
  // different models (different makers first), each asked for one concrete plan.
  if (method === 'POST' && pathname === '/api/proposals') {
    const body = await readBody(req);
    const prompt = String(body.prompt || '').replace(/\s+/g, ' ').trim();
    if (prompt.length < 6) return send(res, 400, { error: 'Describe the improvement you want in a sentence.' });
    await ensureLocalModels().catch(() => {});
    if (config.aiFree !== false) await ensureAiFreeModels().catch(() => {});
    const settings = await store.getSettings();
    const provider = await providerNow();
    const result = await improvementPlans({
      prompt,
      target: String(body.target || '').replace(/\s+/g, ' ').trim(),
      count: Math.max(1, Math.min(4, Number(body.count) || 2)),
      settings: { ...settings, provider },
    });
    // The request itself was handled: `ok` says whether both models proposed a
    // plan, and `error` says why not — never a 502 page over the JSON answer.
    return send(res, 200, result);
  }

  // The model endpoint the operator set, asked for one real word: the answer is
  // the endpoint's own, and a failure says exactly why the endpoint failed.
  if (method === 'POST' && pathname === '/api/provider/test') {
    const current = await store.getSettings();
    const provider = {
      ...current.provider,
      baseUrl: current.provider.baseUrl || config.provider.baseUrl,
      model: current.provider.model || config.provider.model,
      apiKey: current.provider.apiKey || config.provider.apiKey,
    };
    if (!provider.baseUrl || !provider.model) {
      return send(res, 200, {
        ok: false,
        error: 'No model endpoint is set: add its base URL and model in Settings first.',
      });
    }
    try {
      const { completeJson } = await import('./agents/llm.js');
      const answer = await completeJson({
        provider,
        maxTokens: 120,
        timeoutMs: 45000,
        system: 'Answer with JSON only: {"ok": true}.',
        user: 'Say ok.',
      });
      const { _usage, ...rest } = answer;
      return send(res, 200, {
        ok: true,
        model: provider.model,
        baseUrl: provider.baseUrl,
        answer: truncate(JSON.stringify(rest), 600),
      });
    } catch (error) {
      return send(res, 200, {
        ok: false,
        model: provider.model,
        baseUrl: provider.baseUrl,
        error: error.message || 'The endpoint did not answer.',
      });
    }
  }

  // Firecrawl: one page as Markdown, for the documentation a plan has to reuse.
  if (method === 'GET' && pathname === '/api/firecrawl') {
    return send(res, 200, firecrawlStatus());
  }

  // Firecrawl's web search: the pages that answer a query, for the advisor.
  if (method === 'POST' && pathname === '/api/firecrawl/search') {
    const body = await readBody(req);
    const result = await searchWeb(String(body.query || ''), { limit: body.limit });
    return send(res, result.ok ? 200 : 502, result);
  }

  if (method === 'POST' && pathname === '/api/firecrawl/scrape') {
    const body = await readBody(req);
    const result = await scrapePage(String(body.url || ''), {
      maxAge: body.maxAge,
      timeoutMs: body.timeoutMs,
    });
    return send(res, result.kind === 'invalid' ? 400 : result.ok ? 200 : 502, result);
  }

  // Heretic: a model the factory refurbishes on its own GPU server, no training.
  if (method === 'GET' && pathname === '/api/refurbish') {
    return send(res, 200, refurbishStatus(await remoteServer()));
  }

  if (method === 'POST' && pathname === '/api/refurbish/plan') {
    const body = await readBody(req);
    const plan = refurbishCommand({
      model: body.model,
      config: body.config,
      mode: body.mode,
      manifest: body.manifest,
    });
    return send(res, plan.ok ? 200 : 400, plan);
  }

  if (method === 'POST' && pathname === '/api/refurbish/run') {
    const body = await readBody(req);
    const result = await refurbish(await remoteServer(), {
      model: body.model,
      config: body.config,
      mode: body.mode,
      manifest: body.manifest,
      timeoutMs: body.timeoutMs,
    });
    const status = result.kind === 'invalid' ? 400 : result.kind === 'blocked' ? 503 : 200;
    return send(res, status, result);
  }

  if (method === 'GET' && pathname === '/api/system') {
    const settings = await store.getSettings();
    const drivers = await detectDrivers();
    const missions = store.list();
    const server = remoteSession(settings.remote, config.remote);
    return send(res, 200, {
      node: process.version,
      // The model servers running on this machine: they need no external API.
      localModels: localModels(),
      // The founder's own free site: the router picks its best, newest model from this list.
      aiFree: {
        baseUrl: AIFREE_BASE,
        models: aiFreeModels().map((model) => ({ model: model.id, name: model.name, endpoint: model.endpoint })),
      },
      git: await which('git'),
      npm: await which('npm'),
      python: await which('python3'),
      // What the factory can run itself: the Replica tools in tools/replica.
      tools: TOOLS.map((tool) => tool.id),
      // The skill packs the factory carries: pinned to one commit in server/skills.js.
      skillPacks: packCatalogue().map((pack) => pack.id),
      // Where web data comes from: Firecrawl's page scrape, and whether it is keyed.
      firecrawl: firecrawlStatus(),
      // A model the factory refurbishes itself: the GPU server, never this container.
      heretic: refurbishStatus(server),
      // The factory learns: how many task specs an earlier mission proved.
      learned: (await factory.learning.list('aigameria-site')).length,
      dataDir: config.dataDir,
      concurrency: settings.concurrency,
      maxRetries: settings.maxRetries,
      agentDriver: settings.agentDriver,
      // The endpoint in force: the stored one, with the environment filling what
      // a publish cannot keep. The key itself is never returned.
      provider: providerInForce(settings.provider),
      // A site task runs on this server; the credential itself is never returned.
      remote: {
        host: server.host,
        user: server.user,
        port: server.port,
        configured: Boolean(server.host && server.user && (server.password || server.key || server.keyPath)),
      },
      telegram: { running: Boolean(telegram) },
      drivers,
      blueprints: blueprints.map((blueprint) => ({ id: blueprint.id, name: blueprint.name })),
      missions: missions.length,
      running: missions.filter((mission) => factory.isRunning(mission.id)).length,
      previews: preview.list(),
      recovered,
      nodeChecks: { platform: process.platform, arch: process.arch, pid: process.pid },
    });
  }

  if (method === 'POST' && pathname === '/api/system/self-test') {
    // collectTestFiles answers paths relative to the directory it is given, so the
    // runner gets 'tests/x.test.js' while running from the application root.
    const allFiles = (await collectTestFiles(path.join(appRoot, 'tests'))).map((file) => path.join('tests', file));
    // An optional body { files: ['tests/x.test.js'] } runs only those files of the
    // suite, so a long suite can be read one part at a time; no body runs all.
    let testFiles = allFiles;
    try {
      const body = await readBody(req);
      if (Array.isArray(body?.files) && body.files.length) {
        const wanted = new Set(body.files.map((file) => String(file).replace(/^\.\//, '')));
        testFiles = allFiles.filter((file) => wanted.has(file));
        if (!testFiles.length) return send(res, 400, { error: `No test file matched: ${[...wanted].join(', ')}` });
      }
    } catch {
      // A missing or unreadable body runs the whole suite, as before.
    }
    const result = testFiles.length
      ? await runCommand(process.execPath, ['--test', ...testFiles], { cwd: appRoot, timeoutMs: 600_000 })
      : { command: 'node --test', exitCode: 1, durationMs: 0, output: 'No test files were found in the image.' };
    return send(res, 200, {
      command: result.command,
      files: testFiles,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      counts: parseTestCounts(result.output),
      passed: result.exitCode === 0,
      output: truncate(result.output, 30_000),
    });
  }

  // Sends one report to the configured chat now, so delivery can be checked
  // without waiting for the 30-minute timer. Only the report text is returned.
  if (method === 'POST' && pathname === '/api/telegram/report') {
    if (!telegram) return send(res, 503, { sent: false, error: 'The Telegram bot is not running (no token or chat id).' });
    const text = await telegram.report();
    const sent = await telegram.send(text);
    return send(res, sent ? 200 : 502, { sent, text });
  }

  if (pathname === '/api/missions') {
    if (method === 'GET') {
      return send(res, 200, { missions: store.list().map(missionSummary) });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const prompt = String(body.prompt || '').replace(/\s+/g, ' ').trim();
      const lang = /[\u0600-\u06FF]/.test(prompt) ? 'fa' : 'en';
      if (!prompt) {
        return send(res, 400, { error: 'Describe the software you want in a sentence or two.' });
      }
      // The model endpoint in the chat: “مدل” explains it, “مدل <url> <model>” sets it.
      if (/^(?:مدل|model)\s*[:：]?$/i.test(prompt)) {
        const provider = await providerNow();
        const best = pickAiFreeModel('standard');
        const mission = await adviceMission(prompt, {
          lang,
          checked: 'the model setting in effect',
          answer: [
            provider.baseUrl && provider.model
              ? `مدل تنظیم است: ${provider.model} · ${provider.baseUrl}${provider.apiKey ? ' · کلید دارد' : ' · کلید ندارد'}`
              : 'هنوز مدلی وصل نیست؛ جواب‌ها فقط از صفحه‌های واقعی وب است.',
            best
              ? `روتر الان از aifreeforever.com مدل ${best.name} را برای کار معمولی برمی‌دارد (${best.id}).`
              : 'فهرست مدل‌های aifreeforever.com هنوز خوانده نشده؛ اگر در دسترس نباشد، مدل تنظیم‌شده جواب می‌دهد.',
            MODEL_HELP,
          ].join('\n\n'),
        });
        return send(res, 201, { mission: publicMission(mission) });
      }
      const setup = prompt.match(/^(?:مدل|model)\s*[:：]?\s*(https?:\/\/\S+)\s+(.+)$/i);
      if (setup) {
        const names = [...new Set(String(setup[2]).split(/[,\s]+/).map((name) => name.trim()).filter(Boolean))];
        const [model, ...rest] = names;
        const settings = await store.getSettings();
        const saved = await store.saveSettings({
          provider: { ...settings.provider, baseUrl: setup[1], model, models: rest.join(',') },
        });
        const hasKey = Boolean(saved.provider.apiKey || config.provider.apiKey);
        const rotation = [model, ...rest];
        const mission = await adviceMission(prompt, {
          lang,
          checked: 'the model setting saved',
          answer: [
            `مدل تنظیم شد: ${saved.provider.model} · ${saved.provider.baseUrl}`,
            rotation.length > 1
              ? `مدلها نوبتی میآیند: ${rotation.join(' · ')}`
              : 'برای گردش بین چند مدل، نامهایشان را با ویرگول بنویس: مدل <آدرس> model1, model2',
            hasKey
              ? 'کلید هم هست. سؤال بعدی‌ات را بپرس تا مثل مشاور جواب دهم.'
              : 'کلید (PROVIDER_API_KEY) هنوز وارد نشده؛ آن را در کارت بالای پیام وارد کن و بعد سؤال بعدی را بپرس.',
          ].join('\n'),
        });
        return send(res, 201, { mission: publicMission(mission) });
      }
      // A question is answered in the chat as a consultant answers it: the web
      // is searched, and the answer is written from what the pages really say.
      if (isQuestion(prompt)) {
        // A model server running on this machine answers with no external API:
        // it is looked for first, and the route takes it when one is running.
        await ensureLocalModels().catch(() => {});
        // The founder's own free site is read for its list: the best, newest
        // model it offers for this question takes the call.
        if (config.aiFree !== false) await ensureAiFreeModels().catch(() => {});
        const provider = await providerNow();
        // The model the question goes to is chosen by the route: the best,
        // newest model on aifreeforever.com first, and with no model from the
        // site the cheaper model and the models in turn.
        const route = routeForQuestion(prompt, { provider });
        const chosen = providerForRoute(route, provider);
        const answer = await consult(prompt, { provider: chosen });
        const mission = await adviceMission(prompt, {
          ...answer,
          route: { tier: route.tier, model: route.model || null, why: route.reason },
        });
        return send(res, 201, { mission: publicMission(mission) });
      }
      if (prompt.length < 12) {
        return send(res, 400, { error: 'Describe the software you want in a sentence or two.' });
      }
      const settings = await store.getSettings();
      const mission = store.createMission({
        prompt,
        title: String(body.title || '').trim() || prompt.split(/[.!?\n]/)[0].slice(0, 70),
        settings: {
          concurrency: Math.max(1, Math.min(8, Number(body.concurrency) || settings.concurrency)),
          maxRetries: Math.max(0, Math.min(6, Number.isFinite(Number(body.maxRetries)) ? Number(body.maxRetries) : settings.maxRetries)),
          agentDriver: settings.agentDriver,
        },
      });
      store.addMessage(mission, 'user', prompt);
      await store.save(mission);
      factory.start(mission);
      return send(res, 201, { mission: publicMission(mission) });
    }
    return send(res, 405, { error: 'Method not allowed' });
  }

  const missionMatch = pathname.match(/^\/api\/missions\/([\w-]+)(\/[\w-]+)?(\/[\w-]+)?$/);
  if (missionMatch) {
    const mission = findMission(missionMatch[1]);
    const action = [missionMatch[2], missionMatch[3]].filter(Boolean).join('');

    if (method === 'GET' && !action) {
      return send(res, 200, { mission: publicMission(mission), report: mission.report || null });
    }

    if (method === 'GET' && action === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const write = (event) => {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      };
      write({ type: 'snapshot', mission: publicMission(mission) });
      const unsubscribe = store.subscribe(mission.id, write);
      const heartbeat = setInterval(() => {
        res.write(': keep-alive\n\n');
      }, 20000);
      req.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
      return undefined;
    }

    if (method === 'POST' && action === '/messages') {
      const body = await readBody(req);
      return send(res, 200, { mission: await submitMessage(mission, body.text) });
    }

    if (method === 'POST' && action === '/cancel') {
      factory.cancel(mission);
      await store.save(mission);
      return send(res, 200, { mission: publicMission(mission) });
    }

    if (method === 'POST' && action === '/resume') {
      if (mission.status === 'CANCELLED') {
        return send(res, 409, { error: 'This mission was cancelled; start a new mission instead.' });
      }
      mission.cancelRequested = false;
      await store.save(mission);
      factory.start(mission);
      return send(res, 200, { mission: publicMission(mission) });
    }

    // The project the mission built: started as it declares itself, and shown
    // from here so the user tries it inside the app, not in a separate tab.
    if (method === 'GET' && action === '/preview') {
      return send(res, 200, { preview: preview.status(mission) });
    }

    if (method === 'POST' && action === '/preview') {
      return send(res, 202, { preview: await preview.open(mission) });
    }

    if (method === 'POST' && action === '/preview/stop') {
      preview.stop(mission.id);
      return send(res, 200, { preview: preview.status(mission) });
    }

    if (method === 'GET' && action === '/report') {
      if (!mission.report) return send(res, 404, { error: 'This mission has no report yet.' });
      return send(res, 200, { report: mission.report });
    }

    if (method === 'GET' && action === '/files') {
      const tree = await factory.workspaces.missionTree(mission);
      const workspace = await factory.workspaces.ensure(mission);
      return send(res, 200, { files: tree, workspace: { mode: workspace.mode } });
    }

    if (method === 'GET' && action === '/file') {
      const relative = url.searchParams.get('path') || '';
      const contents = await factory.workspaces.readMissionFile(mission, relative);
      if (contents === null) return send(res, 404, { error: 'File not found' });
      return send(res, 200, { path: relative, contents: truncate(contents, 200_000) });
    }

    return send(res, 405, { error: 'Method not allowed' });
  }

  return send(res, 404, { error: 'Not found' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function sendStaticFile(res, target) {
  const body = await fsp.readFile(target);
  res.writeHead(200, { 'content-type': MIME[path.extname(target)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(body);
}

async function serveStatic(res, pathname) {
  // The social page: its own folder, its own scripts and styles, held in public
  // paths (/social/, /social/app.js, /social/app.css) so the preview opens it.
  if (pathname === '/social' || pathname.startsWith('/social/')) {
    const relative = pathname.replace(/^\/+/, '').replace(/^social\/?/, '') || 'index.html';
    const target = safeJoin(socialDir, relative);
    try {
      if (!target) throw new Error('forbidden');
      await sendStaticFile(res, target);
    } catch {
      await sendStaticFile(res, path.join(socialDir, 'index.html'));
    }
    return;
  }
  // ONE ROOM is the product: its world is the page at the root.
  if (pathname === '/' || pathname === '/room' || pathname === '/room/') {
    await sendStaticFile(res, path.join(publicDir, 'room', 'index.html'));
    return;
  }
  // The chat is still here, at /chat, on the same server and the same mission API.
  if (pathname === '/chat' || pathname === '/chat/') {
    await sendStaticFile(res, path.join(publicDir, 'index.html'));
    return;
  }
  const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  const target = safeJoin(publicDir, relative);
  try {
    if (!target) throw new Error('forbidden');
    await sendStaticFile(res, target);
  } catch {
    try {
      await sendStaticFile(res, path.join(publicDir, 'room', 'index.html'));
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  try {
    // The built project itself: /preview/<mission>/… answers from the project's
    // own server or its own static page, never from this app's files.
    const previewMatch = url.pathname.match(/^\/preview\/([\w-]+)(\/.*)?$/);
    if (previewMatch) {
      const mission = store.get(previewMatch[1]);
      if (!mission) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Mission not found');
        return;
      }
      await preview.handle(mission, req, res, `${previewMatch[2] || '/'}${url.search}`);
      return;
    }
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await serveStatic(res, url.pathname);
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    send(res, error.status || 500, { error: error.message || 'Server error' });
  }
});

server.listen(config.port, '0.0.0.0', async () => {
  console.log(`Autonomous software factory listening on http://0.0.0.0:${config.port}`);
  console.log(`Data directory: ${config.dataDir} · recovered ${recovered.length} in-flight task(s)`);
  // Reports every 5 minutes; a plain sentence from the bot becomes a mission.
  telegram = startTelegram({
    store,
    chatId: config.telegram.chatId || '86871707',
    token: config.telegram.token || process.env.TELEGRAM_BOT_TOKEN,
    intervalMs: 5 * 60 * 1000,
    log: (line) => console.log(line),
    onMessage: async (text) => {
      if (text.length < 12) return 'Describe the software you want, in one sentence.';
      const settings = await store.getSettings();
      const mission = store.createMission({
        prompt: text,
        title: text.split(/[.!?\n]/)[0].slice(0, 70),
        settings: {
          concurrency: settings.concurrency,
          maxRetries: settings.maxRetries,
          agentDriver: settings.agentDriver,
        },
      });
      store.addMessage(mission, 'user', text);
      await store.save(mission);
      factory.start(mission);
      return `Mission ${mission.id} started: ${mission.title}\nI report here every 5 minutes; /status shows it now.`;
    },
  });
  // Every task is reported on its own, not only in the five-minute digest.
  if (telegram) {
    store.onEvent(({ missionId, event }) => {
      if (event.type !== 'task') return;
      const mission = store.get(missionId);
      const task = mission?.tasks?.[event.task?.id];
      const line = taskLine(mission, task);
      if (line) telegram.send(`Task report\n${line}`);
    });
  }
  if (process.env.FACTORY_AUTO_RESUME !== '0') {
    for (const mission of store.list()) {
      if (mission.status === 'PAUSED' && !mission.cancelRequested) {
        store.addMessage(mission, 'factory', 'The server restarted. Resuming this mission from its persisted state.');
        await store.save(mission);
        factory.start(mission);
      }
    }
  }
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    // The projects the preview started are stopped with the app that started them.
    preview.closeAll();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
