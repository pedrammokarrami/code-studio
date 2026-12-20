import assert from 'node:assert/strict';
import test from 'node:test';
import { setAiFreeModels } from '../server/agents/aifree.js';
import { improvementPlans, isImprovementRequest, normalizePlan, proposalMessages } from '../server/proposals.js';
import { newestModels, resetRouting } from '../server/routing.js';

const LIST = [
  { id: 'gpt-6-3-astra', name: 'GPT-6.3 Astra', endpoint: '/api/generate-ai-answer-openai', baseUrl: 'http://aiff.test' },
  { id: 'gpt-6-2-astra-openai', name: 'GPT-6.2 Astra', endpoint: '/api/generate-ai-answer-openai', baseUrl: 'http://aiff.test' },
  { id: 'claude-opus-5-5-anthropic', name: 'Claude Opus 5.5', endpoint: '/api/generate-ai-answer-anthropic', baseUrl: 'http://aiff.test' },
  { id: 'claude-fable-5-2-anthropic', name: 'Claude Fable 5.2', endpoint: '/api/generate-ai-answer-anthropic', baseUrl: 'http://aiff.test' },
  { id: 'deepseek-v4-1-flash-1214', name: 'DeepSeek V4.1 Flash 1214', endpoint: '/api/generate-ai-answer-openrouter', baseUrl: 'http://aiff.test' },
];

test('an improvement request is recognised and a build order is not', () => {
  assert.equal(isImprovementRequest('کل ui ux قسمت سوشیال میخوام عوض کنم'), true);
  assert.equal(isImprovementRequest('make the social page better'), true);
  assert.equal(isImprovementRequest('redesign the checkout flow'), true);
  assert.equal(
    isImprovementRequest('Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.'),
    false,
  );
});

test('the two newest models are picked from two different makers', () => {
  resetRouting();
  setAiFreeModels(LIST);
  const models = newestModels({ provider: {} }, 2);
  assert.equal(models.length, 2);
  assert.deepEqual(models.map((entry) => entry.model), ['gpt-6-3-astra', 'claude-opus-5-5-anthropic']);
  assert.deepEqual(models.map((entry) => entry.source), ['aifreeforever', 'aifreeforever']);
  assert.equal(new Set(models.map((entry) => entry.model)).size, 2, 'two different models');
  assert.notEqual(models[0].model, models[1].model);
  resetRouting();
});

test('two different models each answer with one improvement plan, and a failing one is kept with its reason', async () => {
  resetRouting();
  setAiFreeModels(LIST);
  const seen = [];
  const complete = async ({ provider, system, user }) => {
    seen.push({ provider, system, user });
    if (provider.model === 'claude-opus-5-5-anthropic') throw new Error('rate limited');
    return {
      title: 'Sunset room, raised keys',
      summary: 'Turn the social page into one evening room with raised three-dimensional keys.',
      changes: ['Raised 3D dock keys', 'Glass lounge cards', 'Synthesised sounds'],
      steps: ['Restyle the dock', 'Add the tilt and the sounds', 'Test the page'],
      files: ['site/social/app.css', 'site/social/app.js'],
      risks: ['Audio needs one tap on iOS'],
      effort: 'one session',
      extra: 'never kept',
    };
  };
  const result = await improvementPlans({
    prompt: 'redesign the social page ui/ux with 3d buttons',
    target: 'the social page',
    count: 2,
    settings: { provider: { baseUrl: '', model: '' } },
    complete,
  });
  assert.equal(result.ok, true);
  assert.equal(result.plans.length, 2);
  assert.deepEqual(seen.map((entry) => entry.provider.model), ['gpt-6-3-astra', 'claude-opus-5-5-anthropic']);
  assert.equal(seen[0].provider.aiff, true, 'the site is called through its own chat');
  assert.equal(seen[0].provider.aiffEndpoint, '/api/generate-ai-answer-openai');
  assert.equal(seen[0].provider.apiKey, '', 'no key is sent to the free site');
  assert.match(seen[0].user, /redesign the social page ui\/ux with 3d buttons/);
  assert.match(seen[0].system, /Answer with JSON only/);

  const gpt = result.plans[0];
  const claude = result.plans[1];
  assert.equal(gpt.model, 'gpt-6-3-astra');
  assert.equal(gpt.plan.title, 'Sunset room, raised keys');
  assert.deepEqual(gpt.plan.changes, ['Raised 3D dock keys', 'Glass lounge cards', 'Synthesised sounds']);
  assert.equal(gpt.plan.extra, undefined, 'only the plan fields are kept');
  assert.equal(claude.plan, null);
  assert.match(claude.error, /rate limited/);

  const [message] = proposalMessages(result);
  assert.match(message, /GPT-6\.3 Astra/);
  assert.match(message, /Claude Opus 5\.5/);
  assert.match(message, /Sunset room, raised keys/);
  assert.match(message, /did not answer: rate limited/);
  resetRouting();
});

test('with no model the outcome says so instead of inventing a plan', async () => {
  resetRouting();
  const result = await improvementPlans({ prompt: 'improve the social page', settings: { provider: {} } });
  assert.equal(result.ok, false);
  assert.deepEqual(result.plans, []);
  assert.match(result.error, /No model is available/);
  assert.match(proposalMessages(result)[0], /not proposed/);
  assert.deepEqual(normalizePlan(null), {
    title: 'Improvement plan',
    summary: '',
    changes: [],
    steps: [],
    files: [],
    risks: [],
    effort: '',
  });
  resetRouting();
});
