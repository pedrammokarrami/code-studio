import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../server/config.js';
import { Factory } from '../server/scheduler.js';
import { Store } from '../server/store.js';

const ACCEPTANCE =
  'Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.';

/**
 * End-to-end acceptance test: a mission submitted as a prompt is planned,
 * researched, built by several agents in isolated worktrees, merged, verified
 * with real commands and reported. Nothing here is stubbed.
 */
test('a mission is planned, built, integrated, verified and reported', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-mission-'));
  t.after(() => fsp.rm(dataDir, { recursive: true, force: true }));

  const store = new Store({ dataDir });
  await store.init();
  await store.saveSettings({ concurrency: 3, maxRetries: 1, researchOffline: true, agentDriver: 'builtin' });

  const factory = new Factory({ store, config: { ...loadConfig({}), dataDir } });
  const mission = store.createMission({
    prompt: ACCEPTANCE,
    title: 'TaskFlow mission',
    settings: { concurrency: 3, maxRetries: 1, agentDriver: 'builtin' },
  });
  store.addMessage(mission, 'user', ACCEPTANCE);
  await store.save(mission);

  await factory.start(mission);

  // With no model endpoint no question is asked in advance: the mission starts
  // from the request as it is. When a model wrote questions, they are answered here.
  if (mission.status === 'CLARIFYING') {
    const asked = mission.chat[mission.chat.length - 1];
    assert.equal(asked.role, 'factory');
    assert.ok(mission.clarify.questions.length >= 1, 'the mission asked no questions');
    for (const question of mission.clarify.questions) {
      assert.ok(question.options.length >= 2, `${question.id} has no options to pick`);
    }
    const answer = 'Projects with owners and due dates, sign-in with accounts, an admin dashboard.';
    mission.clarify = { ...(mission.clarify || {}), answers: [answer] };
    store.addMessage(mission, 'user', answer);
    await store.save(mission);
    await factory.start(mission);
  }

  assert.equal(mission.status, 'COMPLETED', `mission stopped: ${mission.error || ''}`);
  assert.ok(mission.blueprint, 'no architecture was selected');
  assert.equal(mission.blueprint.id, 'taskflow');
  assert.equal(mission.research.status, 'done');

  const tasks = Object.values(mission.tasks);
  assert.equal(tasks.length, 8, 'the plan must contain every capability');
  for (const task of tasks) {
    assert.equal(task.status, 'COMPLETED', `${task.id} is ${task.status}: ${task.note}`);
    assert.ok(task.evidence?.verified, `${task.id} has no verified evidence`);
    assert.ok((task.evidence?.tests?.total || 0) > 0, `${task.id} ran no tests`);
    assert.ok((task.evidence?.commands || []).length > 0, `${task.id} recorded no command`);
    assert.ok(task.evidence.commands.every((command) => command.exitCode === 0), `${task.id} has a failing command`);
    assert.ok(task.evidence.filesChanged > 0, `${task.id} changed no files`);
  }

  const merged = (mission.integrations || []).filter((entry) => entry.status === 'merged');
  assert.equal(merged.length, tasks.length, 'every completed task must be merged into the mission branch');

  const check = (name) => (mission.checks || []).find((entry) => entry.name === name);
  assert.ok(check('Unit and integration tests'), 'the project test suite was not run');
  assert.equal(check('Unit and integration tests').exitCode, 0, check('Unit and integration tests').output);
  assert.equal(check('Syntax check of every JavaScript file').exitCode, 0);
  assert.ok(check('Production boot and health request'), 'the built application was not booted');
  assert.equal(check('Production boot and health request').exitCode, 0);
  assert.equal(mission.verification.verified, true);

  assert.ok(mission.report, 'no report was written');
  assert.match(mission.report.markdown, /Mission report/);
  assert.equal(mission.report.numbers.completed, 8);
  assert.equal(mission.report.numbers.failed, 0);
  assert.ok(mission.report.markdown.includes('Remaining limitations'));

  const repo = path.join(dataDir, 'workspaces', mission.id, 'repo');
  const readme = await fsp.readFile(path.join(repo, 'README.md'), 'utf8');
  assert.match(readme, /TaskFlow/);
  const server = await fsp.readFile(path.join(repo, 'src', 'server.js'), 'utf8');
  assert.match(server, /createApp/);
  const ui = await fsp.readFile(path.join(repo, 'public', 'index.html'), 'utf8');
  assert.match(ui, /id="app"/);
});


test('two tasks of one mission never merge at the same moment', async () => {
  const factory = new Factory({ store: {}, config: loadConfig({ FACTORY_CONCURRENCY: '3' }) });
  const order = [];
  let running = 0;
  let peak = 0;
  factory.workspaces = {
    async mergeTask(mission, task) {
      running += 1;
      peak = Math.max(peak, running);
      order.push(`start ${task.id}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(`end ${task.id}`);
      running -= 1;
      return { status: 'merged', commit: task.id };
    },
  };

  const mission = { id: 'msn_merge' };
  const merged = await Promise.all([
    factory.mergeTask(mission, { id: 'T-one' }),
    factory.mergeTask(mission, { id: 'T-two' }),
  ]);

  assert.equal(peak, 1);
  assert.deepEqual(order, ['start T-one', 'end T-one', 'start T-two', 'end T-two']);
  assert.deepEqual(
    merged.map((result) => result.status),
    ['merged', 'merged'],
  );
});
