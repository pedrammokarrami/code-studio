import { completeJson } from './agents/llm.js';
import { newestModels, providerForModel } from './routing.js';

/**
 * Two improvement plans from two different models.
 *
 * An improvement request (change, redesign, restyle, upgrade an existing part)
 * is read by the two newest models the router can call: each one is asked for
 * one concrete plan — what changes, in what order, which files, what the founder
 * gains, the motion and the sound it adds, and the risk. The plans come from two
 * different makers first, so the founder chooses between two real proposals,
 * never between two restatements of one. A model that fails is recorded with its
 * reason and the other plan still stands; with no model at all the outcome says
 * so and proposes nothing.
 */

const PLAN_SYSTEM = [
  'You are a senior product designer and front-end engineer of an autonomous software factory.',
  'You are given an improvement request for an existing interface. Propose ONE concrete improvement plan.',
  'Be specific to the request: name the interface elements, the interactions, the motion, the sound,',
  'the visual direction and the files that change, and what the founder gains from it.',
  'Never write code and never promise a file that the request does not need.',
  'Answer with JSON only, exactly this shape:',
  '{"title": string, "summary": string, "changes": [string], "steps": [string], "files": [string], "risks": [string], "effort": string}',
].join('\n');

// An order to improve or change something that already exists: a redesign, a restyle, an upgrade.
const IMPROVES =
  /(?:عوض|تغییر|بهتر|بازطراحی|ارتقا|بهینه|redesign|restyl|revamp|improve|improvement|upgrade|refresh|polish|make\s+.+\s+better|\bchange\b)/i;

/** Whether a request asks for an improvement plan for something that already exists. */
export function isImprovementRequest(prompt) {
  const text = String(prompt || '').trim();
  if (text.length < 6) return false;
  return IMPROVES.test(text);
}

function list(value, limit = 12, size = 240) {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => String(entry == null ? '' : entry).replace(/\s+/g, ' ').trim().slice(0, size))
    .filter(Boolean)
    .slice(0, limit);
}

function line(value, size = 400) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, size);
}

/** A model's answer, kept only as the plan's own fields: never a raw dump. */
export function normalizePlan(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    title: line(source.title, 120) || 'Improvement plan',
    summary: line(source.summary || source.idea, 600),
    changes: list(source.changes),
    steps: list(source.steps),
    files: list(source.files, 16),
    risks: list(source.risks, 8),
    effort: line(source.effort, 80),
  };
}

function planBrief({ prompt, target }) {
  return [
    `Improvement request: ${line(prompt, 1200)}`,
    target ? `Target of the improvement: ${line(target, 200)}` : '',
    'Give one plan that makes the target visibly better for its users: the look, the motion, the sound, the interactions and the code files that change.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The chat lines for two plans: the model that wrote each one and what it says. */
export function proposalMessages(result) {
  if (!result || !Array.isArray(result.plans)) return [];
  if (!result.plans.length) {
    return [result.error ? `The improvement plans were not proposed: ${result.error}` : 'No improvement plan was proposed.'];
  }
  const lines = ['Improvement plans from the two newest models the router can call:'];
  result.plans.forEach((entry, index) => {
    const who = `${entry.name || entry.model} (${entry.model}${entry.source ? `, ${entry.source}` : ''})`;
    if (entry.plan) {
      const plan = entry.plan;
      lines.push('');
      lines.push(`${index + 1}. ${who} — ${plan.title}`);
      if (plan.summary) lines.push(`   ${plan.summary}`);
      if (plan.changes.length) lines.push(`   Changes: ${plan.changes.join(' · ')}`);
      if (plan.steps.length) lines.push(`   Steps: ${plan.steps.map((step, at) => `${at + 1}. ${step}`).join(' ')}`);
      if (plan.files.length) lines.push(`   Files: ${plan.files.join(', ')}`);
      if (plan.risks.length) lines.push(`   Risks: ${plan.risks.join(' · ')}`);
      if (plan.effort) lines.push(`   Effort: ${plan.effort}`);
    } else {
      lines.push('');
      lines.push(`${index + 1}. ${who} — did not answer: ${entry.error || 'unknown error'}`);
    }
  });
  lines.push('');
  lines.push('Reply "plan 1" or "plan 2" to choose the direction, or say what to change in them.');
  return [lines.join('\n')];
}

/**
 * Ask the two newest models (two different makers first) for one improvement
 * plan each. `complete` and `models` are injectable so a test can stand in for
 * the models without a network.
 */
export async function improvementPlans({
  prompt,
  target = '',
  count = 2,
  settings = {},
  models = null,
  complete = completeJson,
  timeoutMs = 45000,
} = {}) {
  const request = line(prompt, 2000);
  const chosen = (Array.isArray(models) && models.length ? models : newestModels(settings, count)).slice(0, Math.max(1, Math.min(4, Number(count) || 2)));
  const at = new Date().toISOString();
  if (!request) {
    return { ok: false, target: line(target, 200), at, models: [], plans: [], error: 'No improvement request was given.' };
  }
  if (!chosen.length) {
    return {
      ok: false,
      target: line(target, 200),
      at,
      models: [],
      plans: [],
      error: 'No model is available: connect a model endpoint, a local server or aifreeforever.com.',
    };
  }
  // Both models are asked at the same time: each plan is its own request, so
  // one slow model never holds the other back.
  const plans = await Promise.all(
    chosen.map(async (entry) => {
      const provider = providerForModel(entry, settings.provider || {});
      const named = { model: entry.model, name: entry.name || entry.model, source: entry.source };
      try {
        const answer = await complete({
          provider,
          maxTokens: 1200,
          timeoutMs,
          system: PLAN_SYSTEM,
          user: planBrief({ prompt: request, target }),
        });
        return { ...named, plan: normalizePlan(answer) };
      } catch (error) {
        return { ...named, plan: null, error: line(error?.message || error, 300) };
      }
    }),
  );
  return {
    ok: plans.some((entry) => entry.plan),
    target: line(target, 200),
    at,
    models: chosen.map((entry) => ({ model: entry.model, name: entry.name || entry.model, source: entry.source })),
    plans,
    ...(plans.some((entry) => entry.plan) ? {} : { error: 'Neither model answered with a plan.' }),
  };
}
