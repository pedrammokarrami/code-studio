import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildArchitecturePlan,
  isArchitectureMission,
  isSiteMission,
  planMission,
} from '../server/planner.js';

test('the architecture order is its own mission, and a site order stays one', () => {
  assert.equal(isArchitectureMission('ساختار aigameria v5 را روی گیت اجرا کن'), true);
  assert.equal(isArchitectureMission('aigameria v5 architecture'), true);
  assert.equal(isArchitectureMission('سایت من را منتشر کن'), false);
  assert.equal(isSiteMission('سایت من را منتشر کن'), true);
  assert.equal(isArchitectureMission('best sensitivity in Valorant'), false);
});

test('the architecture mission needs no model provider', async () => {
  const plan = await planMission({ prompt: 'ساختار aigameria v5 را روی گیت اجرا کن' });
  assert.equal(plan.providerUsed, false);
  assert.deepEqual(Object.keys(plan.tasks), ['T-v5-tree', 'T-v5-syntax', 'T-v5-live']);
  assert.equal(plan.tasks['T-v5-tree'].generator, 'site');
  assert.deepEqual(plan.tasks['T-v5-tree'].deps, []);
  assert.deepEqual(plan.tasks['T-v5-syntax'].deps, ['T-v5-tree']);
  assert.deepEqual(plan.tasks['T-v5-live'].deps, ['T-v5-syntax']);
});

test('the repository is the page and the coach, and nothing of code-studio', () => {
  const plan = buildArchitecturePlan({ prompt: 'aigameria v5' });
  const layout = plan.tasks['T-v5-tree'].remoteSpec.commands.find((command) => command.id === 'layout');
  assert.equal(layout.expect, 'apps/web apps/api packages/contracts');
  assert.equal(layout.run.includes('apps/studio'), false);
});

test('the page parses and the coach compiles on the server', () => {
  const plan = buildArchitecturePlan({ prompt: 'aigameria v5' });
  const commands = plan.tasks['T-v5-syntax'].remoteSpec.commands;
  const page = commands.find((command) => command.id === 'page');
  const coach = commands.find((command) => command.id === 'coach');
  assert.ok(page.run.includes('node --check apps/web/src/main.js'));
  assert.equal(page.expect, 'PARSED');
  assert.ok(coach.run.includes('python3 -m compileall -q apps/api/app'));
  assert.equal(coach.expect, 'COMPILED');
});

test('the tree task keeps the repository in git on the server', () => {
  const plan = buildArchitecturePlan({ prompt: 'aigameria v5' });
  const git = plan.tasks['T-v5-tree'].remoteSpec.commands.find((command) => command.id === 'git');
  assert.ok(git.run.includes('git add -A'));
  assert.ok(git.run.includes('commit -qm'));
  assert.ok(git.run.includes('git checkout -q -B main'));
  assert.equal(git.expect, 'the repository as it was merged');
});

test('the live task measures the published coach through the site', () => {
  const plan = buildArchitecturePlan({ prompt: 'aigameria v5' });
  const live = plan.tasks['T-v5-live'].remoteSpec;
  assert.deepEqual(live.checks, [{ id: 'coach', url: 'https://aigameria.com/aigameria-ai/health', expect: 200 }]);
  assert.equal(live.checks[0].expect, 200);
});
