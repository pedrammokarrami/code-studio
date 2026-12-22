import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../server/config.js';
import { receiveAnswer } from '../server/interview.js';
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

  const factory = new Factory({ store, config: { ...loadConfig({ FACTORY_AIFREE: '0' }), dataDir } });
  const mission = store.createMission({
    prompt: ACCEPTANCE,
    title: 'TaskFlow mission',
    settings: { concurrency: 3, maxRetries: 1, agentDriver: 'builtin' },
  });
  store.addMessage(mission, 'user', ACCEPTANCE);
  await store.save(mission);

  await factory.start(mission);

  // The founder interview asks one question at a time; answer it like the chat does.
  if (mission.status === 'CLARIFYING') {
    assert.ok(mission.interview?.current, 'the interview asked no question');
    const question = mission.interview.current;
    assert.ok(question.options.length >= 2, `${question.id} has no options to pick`);
    const answerText = `1. ${question.text} → ${question.options[0]}`;
    const outcome = receiveAnswer(mission, answerText);
    assert.equal(outcome.turn.source, 'founder');
    store.addMessage(mission, 'user', answerText);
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


test('COMPLETED is saved once, with its report, and only when every task is done', async () => {
  const mission = {
    id: 'msn_report_state',
    title: 'Report state',
    prompt: 'Build a small application',
    status: 'VERIFYING',
    phase: 'verify',
    tasks: { 'T-one': { id: 'T-one', title: 'One task', status: 'COMPLETED' } },
    chat: [],
    stats: {},
    checks: [],
    modules: [],
    planning: { providerUsed: true },
    research: { selected: [], findings: [], errors: [] },
  };
  const saves = [];
  const store = {
    async save(value) {
      saves.push({ status: value.status, hasReport: Boolean(value.report), phase: value.phase, error: value.error });
      return value;
    },
    addMessage(value, role, text) {
      value.chat.push({ id: `msg_${value.chat.length + 1}`, role, text });
      return value.chat[value.chat.length - 1];
    },
  };
  const factory = new Factory({
    store,
    config: { dataDir: path.join(os.tmpdir(), 'factory-report-state'), provider: {}, aiFree: false, concurrency: 1, maxRetries: 0 },
  });
  factory.workspaces = { async log() { return { commits: [] }; } };
  factory.learning = { async learnFrom() { return []; } };

  await factory.reportPhase(mission, { verified: true, tests: { total: 1, passed: 1, failed: 0 }, checks: [] });
  assert.equal(mission.status, 'COMPLETED');
  assert.equal(saves.length, 1, 'the finished status and its report are one snapshot');
  assert.deepEqual(saves[0], { status: 'COMPLETED', hasReport: true, phase: 'done', error: null });

  const incomplete = {
    ...mission,
    id: 'msn_report_incomplete',
    status: 'VERIFYING',
    phase: 'verify',
    report: null,
    chat: [],
    tasks: {
      ...mission.tasks,
      'T-two': { id: 'T-two', title: 'Two task', status: 'PLANNED' },
    },
  };
  saves.length = 0;
  await factory.reportPhase(incomplete, { verified: true, tests: { total: 1, passed: 1, failed: 0 }, checks: [] });
  assert.equal(incomplete.status, 'FAILED', 'one unfinished task keeps the mission from COMPLETED');
  assert.equal(saves.length, 1);
  assert.equal(saves[0].status, 'FAILED');
  assert.equal(saves[0].hasReport, true, 'even the open-items report is saved with its status');

  const interrupted = {
    ...mission,
    id: 'msn_report_interrupted',
    status: 'VERIFYING',
    phase: 'verify',
    report: null,
    chat: [],
  };
  saves.length = 0;
  factory.workspaces = {
    async log() {
      throw new Error('git history is unavailable');
    },
  };
  await assert.rejects(() => factory.reportPhase(interrupted, { verified: true, tests: { total: 1, passed: 1, failed: 0 }, checks: [] }), /git history is unavailable/);
  assert.equal(interrupted.status, 'VERIFYING', 'a report that was not built never marks the mission COMPLETED');
  assert.equal(interrupted.report, null);
  assert.equal(saves.length, 0, 'nothing is persisted until the report really exists');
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
