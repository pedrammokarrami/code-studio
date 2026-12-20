/**
 * Model routing and cost.
 *
 * Every task is classified by what it asks of a model, and the model is chosen
 * for it first from the free AI site the factory owns (https://aifreeforever.com):
 * the site's own list is read, and the best, newest model it offers for that
 * kind of work (simple, standard, complex) takes the call — the prompt goes into
 * the site's chat and its answer comes back. With no model from the site (it did
 * not answer, or its list is empty) the task falls back to the models the
 * factory carries: the models of the endpoint (`PROVIDER_MODELS` and the
 * endpoint's own model and cheap model) and the models of a model server
 * running on this machine (Ollama, LM Studio, vLLM, llama.cpp — found by the
 * probe, no key and no external API), taken in turn.
 *
 * Nothing here needs an external API: with no model at all the factory’s own
 * agent takes the task and no model call is made. Nothing is estimated into a
 * fake price: tokens are read from the provider’s own usage (or estimated from
 * the prompt size) and the cost stays null until a pricing table is set. The
 * route, the model and the cost are recorded on each agent run.
 */

import { aiFreeModels, newestAiFreeModels, pickAiFreeModel, resetAiFree } from './agents/aifree.js';

// The rotation: how many turns the models of one endpoint have taken.
const cursors = new Map();

// The model servers running on this machine: found by a probe of /models, no key.
const local = { models: [], at: 0 };

/** The local inference servers probed on this machine (OpenAI-compatible /models, no key). */
export const LOCAL_MODEL_URLS = [
  'http://127.0.0.1:11434/v1',
  'http://127.0.0.1:1234/v1',
  'http://127.0.0.1:8000/v1',
  'http://127.0.0.1:8080/v1',
];

/**
 * A model server running on this machine — Ollama, LM Studio, vLLM, llama.cpp —
 * answers its own `/models` without a key and without calling anything outside
 * the container: the models it offers join the rotation. A server that does not
 * answer is skipped, and LOCAL_MODEL_URLS (comma separated) overrides the list.
 */
export async function probeLocalModels({ urls = null, timeoutMs = 1200 } = {}) {
  const fromEnv = String(process.env.LOCAL_MODEL_URLS || '')
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const targets = urls || (fromEnv.length ? fromEnv : LOCAL_MODEL_URLS);
  const found = [];
  for (const baseUrl of targets) {
    try {
      const response = await fetch(`${String(baseUrl).replace(/\/+$/, '')}/models`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) continue;
      const payload = await response.json();
      for (const item of payload?.data || []) {
        const model = String(item?.id || '').trim();
        if (model) found.push({ baseUrl, model });
      }
    } catch {
      // Not running here: the next one is tried.
    }
  }
  local.models = found;
  local.at = Date.now();
  return found;
}

/** The local models already found by a probe. */
export function localModels() {
  return local.models;
}

/** Set the local models (a test puts its own list here). */
export function setLocalModels(models = []) {
  local.models = (Array.isArray(models) ? models : [])
    .map((entry) => ({ baseUrl: String(entry?.baseUrl || ''), model: String(entry?.model || '') }))
    .filter((entry) => entry.baseUrl && entry.model);
  local.at = Date.now();
}

/** Probe the local servers again when the list is old: one probe a minute at most. */
export async function ensureLocalModels({ maxAgeMs = 60_000, ...options } = {}) {
  if (local.at && Date.now() - local.at < maxAgeMs) return local.models;
  return probeLocalModels(options);
}

export function classifyTask(task) {
  const complexity = Number(task?.complexity) || 2;
  const files = (task?.files || []).length;
  const tests = (task?.tests || []).length;
  if (complexity <= 1 && files <= 3) return { tier: 'simple', reason: 'low complexity and a few files' };
  if (complexity >= 3 || files >= 6) return { tier: 'complex', reason: 'high complexity or six or more files' };
  return { tier: 'standard', reason: 'a normal unit of work' };
}

/** Every model the endpoint carries: the main model, the list and the cheaper one. */
export function modelsFor(settings = {}) {
  const provider = settings?.provider || {};
  const models = [];
  const push = (value) => {
    const model = String(value || '').trim();
    if (model) models.push(model);
  };
  push(provider.model);
  for (const entry of String(provider.models || '').split(/[,\n]/)) push(entry);
  push(provider.cheapModel);
  return [...new Set(models)];
}

/** The models a task of this tier may take, in the order they are offered. */
export function candidatesFor(task, settings = {}) {
  const provider = settings?.provider || {};
  const { tier } = classifyTask(task);
  const models = modelsFor(settings);
  const cheap = String(provider.cheapModel || '').trim();
  const main = String(provider.model || '').trim();
  if (tier === 'simple') return [...new Set([...(cheap ? [cheap] : []), ...models])];
  return models.filter((model) => model !== cheap || !main);
}

/** The model this task is routed to, with why. */
export function routeForTask(task, settings = {}) {
  const provider = settings?.provider || {};
  const { tier, reason } = classifyTask(task);
  const defaultModel = provider.model || null;
  const cheapModel = provider.cheapModel || null;
  // The founder's own site first: the best, newest model it offers for this
  // kind of work takes the call, and the prompt goes into its own chat.
  const best = pickAiFreeModel(tier, aiFreeModels());
  if (best) {
    return {
      tier,
      model: best.id,
      baseUrl: best.baseUrl,
      endpoint: best.endpoint,
      defaultModel,
      source: 'aifreeforever',
      turn: null,
      reason: `${reason}: ${best.best ? 'the best and newest' : 'the newest'} model on aifreeforever.com is ${best.name}`,
    };
  }
  const configured = candidatesFor(task, settings).map((model) => ({ baseUrl: null, model }));
  // The models of this machine need no external API: they join the rotation
  // after the endpoint's models, and with no endpoint they are the models.
  const here = local.models.map((entry) => ({ baseUrl: entry.baseUrl, model: entry.model }));
  const candidates = [...configured, ...here];
  if (!candidates.length) {
    return {
      tier,
      model: null,
      baseUrl: null,
      defaultModel: null,
      source: 'no-model',
      turn: null,
      reason: `${reason}: no model is configured, so the factory’s own agent does it — it needs no external API`,
    };
  }
  // The models take the work in turn: each call takes the next model.
  const endpoint = String(provider.baseUrl || '') || 'default';
  const key = `${endpoint}|${tier === 'simple' ? 'simple' : 'work'}`;
  const cursor = cursors.get(key) || 0;
  const index = cursor % candidates.length;
  cursors.set(key, cursor + 1);
  const picked = candidates[index];
  const source = !picked.baseUrl
    ? tier === 'simple' && picked.model === cheapModel
      ? 'cheap-model'
      : 'configured-model'
    : 'local-model';
  return {
    tier,
    model: picked.model,
    baseUrl: picked.baseUrl,
    defaultModel,
    source,
    turn: { index, of: candidates.length },
    reason:
      source === 'local-model'
        ? `${reason}: the local model ${picked.model} takes it — no external API`
        : candidates.length > 1
          ? `${reason}: turn ${index + 1} of ${candidates.length} in the rotation`
          : `${reason}: ${source === 'cheap-model' ? 'the cheaper model takes it' : 'the configured model takes it'}`,
  };
}

/** Forget the rotation (a test starts from the first model again). */
export function resetRouting() {
  cursors.clear();
  resetAiFree();
}

/**
 * The newest models the factory can call, two of them by default: the newest
 * the founder's own site offers (a different maker for each), then the
 * configured endpoint's models and the local servers of this machine.
 */
export function newestModels(settings = {}, count = 2) {
  const wanted = Math.max(1, Math.min(4, Number(count) || 2));
  const found = [];
  const seen = new Set();
  const add = (entry) => {
    if (found.length >= wanted) return;
    const model = String(entry?.model || '').trim();
    if (!model || seen.has(model)) return;
    seen.add(model);
    found.push({
      baseUrl: String(entry?.baseUrl || ''),
      model,
      name: String(entry?.name || model),
      endpoint: String(entry?.endpoint || ''),
      source: String(entry?.source || 'configured-model'),
    });
  };
  for (const model of newestAiFreeModels(wanted)) {
    add({ baseUrl: model.baseUrl, model: model.id, name: model.name, endpoint: model.endpoint, source: 'aifreeforever' });
  }
  const provider = settings?.provider || {};
  if (provider.baseUrl) {
    for (const model of modelsFor(settings)) add({ baseUrl: provider.baseUrl, model, name: model, source: 'configured-model' });
  }
  for (const entry of local.models) {
    add({ baseUrl: entry.baseUrl, model: entry.model, name: entry.model, source: 'local-model' });
  }
  return found;
}

/** The provider one model entry is called with (the site, local, or configured). */
export function providerForModel(entry, provider = {}) {
  const base = provider || {};
  if (!entry) return base;
  if (entry.source === 'aifreeforever') {
    return { ...base, baseUrl: entry.baseUrl, model: entry.model, aiff: true, aiffEndpoint: entry.endpoint || '/api/chat', apiKey: '' };
  }
  if (entry.source === 'local-model') {
    return { ...base, baseUrl: entry.baseUrl, model: entry.model, aiff: false, aiffEndpoint: '', apiKey: '' };
  }
  return { ...base, model: entry.model, aiff: false, aiffEndpoint: '' };
}

/**
 * The provider a route is called with: aifreeforever's own chat endpoint and
 * chosen model when the site took the task, a local model with no key when one
 * on this machine did, or the configured endpoint otherwise. The configured
 * key is never sent to a local model or to the free site.
 */
export function providerForRoute(route, provider = {}, fallback = null) {
  const base = provider || {};
  if (!route || !route.model) return base;
  if (route.source === 'aifreeforever') {
    // The configured endpoint stays behind the site: it takes the call when the
    // free site does not answer (it may be down, blocked or rate-limited).
    const rest = fallback || (base.baseUrl && base.model && base.aiff !== true ? base : null);
    return {
      ...base,
      baseUrl: route.baseUrl,
      model: route.model,
      aiff: true,
      aiffEndpoint: route.endpoint,
      apiKey: '',
      ...(rest ? { aiffFallback: { ...rest, aiff: false, aiffEndpoint: '' } } : {}),
    };
  }
  if (route.baseUrl) {
    return { ...base, baseUrl: route.baseUrl, model: route.model, aiff: false, aiffEndpoint: '', apiKey: '' };
  }
  if (route.model !== base.model) {
    return { ...base, model: route.model, aiff: false, aiffEndpoint: '' };
  }
  return base;
}

/** The model a question in the chat goes to: a short question starts with the cheaper model. */
export function routeForQuestion(question, settings = {}) {
  const text = String(question || '').trim();
  const simple = text.length <= 80;
  return routeForTask({ complexity: simple ? 1 : 3, files: [], tests: [] }, settings);
}

/** Tokens of one provider call: the provider's own usage when it reports it, else a prompt-size estimate. */
export function tokensOf(usage, task = null) {
  const total = Number(usage?.total_tokens);
  if (Number.isFinite(total) && total > 0) return total;
  const prompt = Number(usage?.prompt_tokens) || 0;
  const completion = Number(usage?.completion_tokens) || 0;
  if (prompt + completion > 0) return prompt + completion;
  const size = `${task?.title || ''} ${task?.objective || ''} ${(task?.acceptance || []).join(' ')}`.length;
  return task ? Math.max(300, Math.round(size / 4) + 400) : null;
}

/** The cost of one run: a number only when a pricing table says so, never a guess. */
export function costOf(model, tokens, pricing = null) {
  if (!pricing || !model || !Number.isFinite(tokens)) return null;
  const perMillion = pricing[model];
  if (!Number.isFinite(perMillion)) return null;
  return Number(((tokens / 1_000_000) * perMillion).toFixed(6));
}

/** The usage record kept on the agent run. */
export function usageRecord({ route, usage, task, pricing = null }) {
  const tokens = tokensOf(usage, task);
  return {
    model: route.model,
    tier: route.tier,
    route: route.source,
    routeReason: route.reason,
    tokens: Number.isFinite(tokens) ? tokens : null,
    cost: costOf(route.model, tokens, pricing),
  };
}
