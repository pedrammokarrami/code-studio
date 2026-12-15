import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyTask, costOf, routeForTask, tokensOf, usageRecord } from '../server/routing.js';
import { getRole, planWorkforce, roleFor, workforceMessage } from '../server/workforce.js';

test('each task is dispatched to a role that owns it', () => {
  assert.equal(roleFor({ id: 'T-foundation', moduleId: 'platform', title: 'HTTP application foundation', files: ['src/app.js'], generator: 'blueprint' }).id, 'architect');
  assert.equal(roleFor({ id: 'T-accounts', moduleId: 'accounts', title: 'Accounts and sessions', files: ['src/routes/auth.js'], generator: 'blueprint' }).id, 'security');
  assert.equal(roleFor({ id: 'T-interface', moduleId: 'frontend', title: 'Responsive interface', files: ['public/index.html'], generator: 'blueprint' }).id, 'frontend');
  assert.equal(roleFor({ id: 'T-delivery', moduleId: 'delivery', title: 'Delivery documentation', files: ['Dockerfile', 'README.md'], generator: 'blueprint' }).id, 'devops');
  assert.equal(roleFor({ id: 'T-site-auth', generator: 'site', agentRole: 'remote', title: 'Players sign in', files: [] }).id, 'devops');

  // Every role in the registry has a responsibility, a quality bar and who it answers to.
  for (const role of ['architect', 'backend', 'database', 'frontend', 'security', 'devops', 'qa', 'reviewer']) {
    const entry = getRole(role);
    assert.equal(entry.id, role);
    assert.ok(entry.responsibility.length > 10);
    assert.ok(entry.qualityBar.length > 10);
    assert.ok(entry.links.answersTo);
    assert.ok(Array.isArray(entry.links.worksWith));
  }
});

test('the workforce is recorded on the mission and tasks carry their role', () => {
  const mission = {
    prompt: 'Build a task tracker for a team',
    tasks: {
      'T-foundation': { id: 'T-foundation', moduleId: 'platform', title: 'Foundation', files: ['src/app.js'], generator: 'blueprint' },
      'T-interface': { id: 'T-interface', moduleId: 'frontend', title: 'Interface', files: ['public/index.html'], generator: 'blueprint' },
    },
  };
  const workforce = planWorkforce(mission);
  assert.deepEqual(Object.keys(workforce.assignments).sort(), ['T-foundation', 'T-interface']);
  assert.equal(mission.tasks['T-interface'].role, 'frontend');
  assert.ok(mission.tasks['T-interface'].roleName.length > 3);
  assert.deepEqual(workforce.used.sort(), ['architect', 'frontend']);
  assert.match(workforceMessage(mission), /Workforce: .*Frontend Engineer/);
});

test('a simple task is routed to the cheaper model and the run records model, tokens and cost', () => {
  const simple = { complexity: 1, files: ['a.js'], tests: ['t.js'], title: 'Small fix', objective: 'tiny', acceptance: ['ok'] };
  const hard = { complexity: 3, files: ['a.js', 'b.js', 'c.js', 'd.js', 'e.js', 'f.js'], tests: ['t.js'], title: 'Big unit', objective: 'big', acceptance: ['ok'] };

  assert.equal(classifyTask(simple).tier, 'simple');
  assert.equal(classifyTask(hard).tier, 'complex');

  const settings = { provider: { baseUrl: 'http://x', model: 'big-model', cheapModel: 'small-model', apiKey: 'k' } };
  const simpleRoute = routeForTask(simple, settings);
  assert.equal(simpleRoute.model, 'small-model');
  assert.equal(simpleRoute.source, 'cheap-model');
  const hardRoute = routeForTask(hard, settings);
  assert.equal(hardRoute.model, 'big-model');

  const noProvider = routeForTask(simple, { provider: {} });
  assert.equal(noProvider.model, null);
  assert.equal(noProvider.source, 'no-model');

  assert.equal(tokensOf({ total_tokens: 123 }, simple), 123);
  assert.ok(tokensOf(null, simple) >= 300);
  assert.equal(costOf('small-model', 1_000_000, { 'small-model': 0.2 }), 0.2);
  assert.equal(costOf('small-model', 1_000_000, null), null);

  const usage = usageRecord({ route: simpleRoute, usage: { total_tokens: 500 }, task: simple });
  assert.equal(usage.model, 'small-model');
  assert.equal(usage.tokens, 500);
  assert.equal(usage.cost, null);
  assert.equal(usage.tier, 'simple');
});
