import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlueprint, selectBlueprint } from '../server/blueprints/index.js';
import { buildBlueprintPlan, planMission } from '../server/planner.js';

const ACCEPTANCE = 'Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.';

test('the acceptance mission selects the task-management blueprint', () => {
  const selection = selectBlueprint(ACCEPTANCE);
  assert.equal(selection.blueprint?.id, 'taskflow');
  assert.ok(selection.score > 0);
});

test('unrelated missions match no blueprint', () => {
  assert.equal(selectBlueprint('Train a chess engine in Rust with a neural network').blueprint, null);
});

test('the plan is a real dependency graph over independent units', () => {
  const blueprint = getBlueprint('taskflow');
  const plan = buildBlueprintPlan({ prompt: ACCEPTANCE, blueprint });
  const tasks = Object.values(plan.tasks);

  assert.equal(tasks.length, blueprint.capabilities.length);
  assert.ok(plan.modules.length >= 5);

  const foundation = plan.tasks['T-foundation'];
  assert.deepEqual(foundation.deps, []);
  assert.ok(foundation.files.includes('src/app.js'));
  assert.ok(foundation.tests.includes('tests/app.test.js'));

  const interfaceTask = plan.tasks['T-interface'];
  assert.ok(interfaceTask.deps.includes('T-foundation'));
  assert.ok(interfaceTask.deps.includes('T-tasks'));

  // Accounts and projects can run at the same time once the foundation is in.
  assert.deepEqual(plan.tasks['T-accounts'].deps, ['T-foundation']);
  assert.deepEqual(plan.tasks['T-projects'].deps, ['T-foundation', 'T-accounts']);

  for (const task of tasks) {
    assert.ok(task.files.length > 0, `${task.id} declares no files`);
    for (const file of task.files) assert.ok(file in blueprint.files, `${task.id} declares unknown file ${file}`);
    assert.ok(task.acceptance.length > 0, `${task.id} has no acceptance criteria`);
    assert.ok(task.subtasks.length === task.acceptance.length);
  }
});

test('file ownership is disjoint so parallel tasks cannot collide', () => {
  const plan = buildBlueprintPlan({ prompt: ACCEPTANCE, blueprint: getBlueprint('taskflow') });
  const owners = new Map();
  for (const task of Object.values(plan.tasks)) {
    for (const file of task.files) {
      assert.equal(owners.has(file), false, `${file} is owned by both ${owners.get(file)} and ${task.id}`);
      owners.set(file, task.id);
    }
  }
});

test('blueprint files are rendered with the project variables', () => {
  const blueprint = getBlueprint('taskflow');
  const plan = buildBlueprintPlan({ prompt: ACCEPTANCE, blueprint });
  assert.equal(plan.variables.APP_NAME, 'TaskFlow');
  assert.ok(plan.tasks['T-foundation'].files.includes('package.json'));
  assert.equal(blueprint.files['package.json'].includes('{{APP_SLUG}}'), true);
});

test('a mission without a blueprint is blocked instead of guessed', async () => {
  await assert.rejects(
    () => planMission({ prompt: 'Train a chess engine in Rust', provider: { baseUrl: '', model: '', apiKey: '' } }),
    (error) => error.name === 'NeedsProviderError',
  );
});
