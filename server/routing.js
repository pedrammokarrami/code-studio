/**
 * Model routing and cost.
 *
 * Every task is classified by what it asks of a model, and the model is chosen
 * for it from the models the endpoint carries: the configured model, the cheaper
 * model and the list in `PROVIDER_MODELS`. The choice is round-robin — each
 * call takes the next model in turn, so work spreads over the models instead of
 * piling on one — and a simple task starts with the cheaper model when one is
 * set.
 *
 * Nothing here needs an external API: with no model configured the factory’s own
 * agent takes the task and no model call is made at all. Nothing is estimated
 * into a fake price: tokens are read from the provider’s own usage (or estimated
 * from the prompt size) and the cost stays null until a pricing table is set.
 * The route, the model and the cost are recorded on each agent run.
 */

// The rotation: how many turns the models of one endpoint have taken.
const cursors = new Map();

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
  const candidates = candidatesFor(task, settings);
  if (!candidates.length) {
    return {
      tier,
      model: null,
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
  const model = candidates[index];
  const source = tier === 'simple' && model === cheapModel ? 'cheap-model' : 'configured-model';
  return {
    tier,
    model,
    defaultModel,
    source,
    turn: { index, of: candidates.length },
    reason:
      candidates.length > 1
        ? `${reason}: turn ${index + 1} of ${candidates.length} in the rotation`
        : `${reason}: ${source === 'cheap-model' ? 'the cheaper model takes it' : 'the configured model takes it'}`,
  };
}

/** Forget the rotation (a test starts from the first model again). */
export function resetRouting() {
  cursors.clear();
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
