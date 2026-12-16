/**
 * Model routing and cost.
 *
 * Every task is classified by what it asks of a model, and the route is chosen
 * for that class: a simple task goes to the cheaper model when one is configured
 * (`PROVIDER_CHEAP_MODEL`), a standard or complex task goes to the configured
 * model. No model call is made without a configured endpoint, and nothing is
 * estimated into a fake price: tokens are read from the provider's own usage
 * (or estimated from the prompt size) and the cost stays null until a pricing
 * table is configured. The route, the model and the cost are recorded on each
 * agent run.
 */

export function classifyTask(task) {
  const complexity = Number(task?.complexity) || 2;
  const files = (task?.files || []).length;
  const tests = (task?.tests || []).length;
  if (complexity <= 1 && files <= 3) return { tier: 'simple', reason: 'low complexity and a few files' };
  if (complexity >= 3 || files >= 6) return { tier: 'complex', reason: 'high complexity or six or more files' };
  return { tier: 'standard', reason: 'a normal unit of work' };
}

/** The model this task is routed to, with why. */
export function routeForTask(task, settings = {}) {
  const provider = settings?.provider || {};
  const { tier, reason } = classifyTask(task);
  const defaultModel = provider.model || null;
  const cheapModel = provider.cheapModel || null;
  if (tier === 'simple' && cheapModel) {
    return { tier, model: cheapModel, defaultModel, source: 'cheap-model', reason: `${reason}: the cheaper model takes it` };
  }
  if (!defaultModel) {
    return { tier, model: null, defaultModel: null, source: 'no-model', reason: 'no model endpoint is configured; the built-in agent does the work' };
  }
  return { tier, model: defaultModel, defaultModel, source: 'configured-model', reason: `${reason}: the configured model takes it` };
}

/** The model a question in the chat goes to: a short question takes the cheaper model. */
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
