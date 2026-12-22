import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, buildWorld, departmentOfTask, hqLayout } from '../server/hq.js';
import { runCommand } from '../server/util.js';
import {
  ACTIVITIES,
  activityOf,
  activityWord,
  clipFor,
  fingerFor,
  founderActivityOf,
  founderClipFor,
  ringFor,
  roomActivity,
  waitingActors,
} from '../public/room/activity.js';
import { approvalCards, isOlderWorld, missionChanged, previewCard } from '../public/room/mission-state.js';
import { MaterialSlot } from '../public/room/characters/aaa/src/textures.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

function mission(overrides = {}) {
  return {
    id: 'msn_room',
    title: 'Room venture',
    prompt: 'build a booking system for dental clinics',
    status: 'EXECUTING',
    phase: 'build',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    chat: [],
    tasks: {},
    agentRuns: [],
    ...overrides,
  };
}

test('the HQ has thirteen rooms: doors onto the hall and desks inside', () => {
  const layout = hqLayout();
  assert.equal(layout.rooms.length, 13);
  assert.deepEqual(
    layout.rooms.map((room) => room.id),
    DEPARTMENTS.map((department) => department.id),
  );
  assert.equal(new Set(layout.rooms.map((room) => room.id)).size, 13);

  for (const room of layout.rooms) {
    // Every door opens onto the hall, never away from it.
    if (room.side === 'north') assert.ok(room.door[2] > room.z, `${room.id} door faces the hall`);
    else assert.ok(room.door[2] < room.z, `${room.id} door faces the hall`);
    assert.ok(Math.abs(room.door[2]) <= layout.corridor.z1 + 0.001, `${room.id} door is on the hallway edge`);

    for (const at of [...room.desks, room.head]) {
      assert.ok(Math.abs(at[0] - room.x) < room.w / 2, `${room.id} desk is inside the room`);
      assert.ok(Math.abs(at[2] - room.z) < room.d / 2, `${room.id} desk is inside the room`);
    }
  }
});

test('a mission with no work has a dark HQ: every room locked, nobody walking', () => {
  const world = buildWorld(mission({ phase: 'intake', status: 'PLANNING' }));
  assert.equal(world.rooms.length, 13);
  assert.equal(
    world.rooms.filter((room) => room.state === 'locked').length,
    13,
  );
  assert.equal(world.actors.length, 0, 'no work, no movement');
  assert.equal(world.deliveries.length, 0);
  assert.equal(world.artifacts.length, 0);
  assert.equal(world.approvals.length, 0);
  assert.equal(world.stage, 'IDEA');
});

test('a room opens only when its department really produced something', () => {
  const world = buildWorld(
    mission({
      tasks: {
        'T-research': {
          id: 'T-research',
          moduleId: 'research',
          title: 'Market research with sources',
          status: 'COMPLETED',
          role: 'researcher',
          roleName: 'Market analyst',
          evidence: { files: [{ path: 'docs/market_map.json', bytes: 240 }], filesChanged: 1 },
        },
      },
    }),
  );
  const research = world.rooms.find((room) => room.id === 'research');
  assert.equal(research.state, 'idle');
  assert.equal(research.artifacts, 1);
  assert.equal(
    world.rooms.filter((room) => room.state !== 'locked').length,
    1,
  );
  assert.equal(world.artifacts.length, 1);
  assert.equal(world.artifacts[0].path, 'docs/market_map.json');
  assert.equal(world.artifacts[0].kind, 'json');

  // The department head stands behind the desks of the room that exists; nobody
  // stands in a locked room, and the employee who finished is sitting idle.
  const chief = world.actors.find((actor) => actor.id === 'chief_research');
  assert.ok(chief);
  assert.deepEqual(chief.at, research.head);
  assert.equal(chief.state, 'idle');
  const employee = world.actors.find((actor) => actor.id === 'emp_T-research');
  assert.ok(employee);
  assert.equal(employee.state, 'idle');
  assert.ok(research.desks.some((desk) => desk[0] === employee.at[0] && desk[2] === employee.at[2]));
  assert.equal(world.actors.length, 2, 'one head and one employee, and nobody else');
  assert.ok(world.actors.every((actor) => actor.dept === 'research'));
});

test('an employee at work is standing at a desk of its own room, bound to its task', () => {
  const world = buildWorld(
    mission({
      tasks: {
        'T-product': {
          id: 'T-product',
          moduleId: 'product',
          title: 'Write the product specification',
          status: 'RUNNING',
          role: 'product-manager',
          roleName: 'Product manager',
        },
      },
      agentRuns: [{ taskId: 'T-product', model: 'small', tokens: 1200, cost: 0.004 }],
    }),
  );
  const product = world.rooms.find((room) => room.id === 'product');
  assert.equal(product.state, 'active');
  const actor = world.actors.find((item) => item.id === 'emp_T-product');
  assert.ok(actor);
  assert.equal(actor.state, 'working');
  assert.equal(actor.taskId, 'T-product');
  assert.equal(actor.taskStatus, 'RUNNING');
  assert.ok(product.desks.some((desk) => desk[0] === actor.at[0] && desk[2] === actor.at[2]));
  assert.equal(world.cost.tokens, 1200);
  assert.equal(world.cost.usd, 0.004);
  assert.deepEqual(world.cost.models, ['small']);
});

test('a finished dependency is delivered by hand to the room that needs it', () => {
  const base = {
    'T-research': {
      id: 'T-research',
      moduleId: 'research',
      title: 'Market research with sources',
      status: 'COMPLETED',
      role: 'researcher',
      roleName: 'Market analyst',
      evidence: { files: [{ path: 'docs/market_map.json' }], filesChanged: 1 },
    },
    'T-product': {
      id: 'T-product',
      moduleId: 'product',
      title: 'Write the product specification',
      status: 'RUNNING',
      deps: ['T-research'],
      role: 'product-manager',
      roleName: 'Product manager',
    },
  };
  const world = buildWorld(mission({ tasks: base }));
  assert.equal(world.deliveries.length, 1);
  assert.equal(world.deliveries[0].from, 'research');
  assert.equal(world.deliveries[0].to, 'product');
  assert.equal(world.deliveries[0].artifact, 'docs/market_map.json');
  assert.equal(world.deliveries[0].carrier, 'Market analyst');

  // Once the task that needed it is done, the delivery is gone.
  const done = buildWorld(
    mission({
      tasks: { ...base, 'T-product': { ...base['T-product'], status: 'COMPLETED' } },
    }),
  );
  assert.equal(done.deliveries.length, 0);
});

test('the founder is asked only what the mission really waits on', () => {
  const approval = buildWorld(
    mission({
      status: 'VENTURING',
      phase: 'venture',
      venture: {
        approval: {
          required: true,
          question: 'How should I continue?',
          acceptLabel: 'Build the differentiated option',
          keepLabel: 'Build my idea as it is',
          proposal: 'A booking system for one clinic, not all of them',
          decision: null,
        },
      },
    }),
  );
  assert.equal(approval.approvals.length, 1);
  const card = approval.approvals[0];
  assert.equal(card.id, 'approval');
  assert.equal(card.level, 2);
  assert.equal(card.blocking, true);
  assert.equal(card.dept, 'strategy');
  assert.deepEqual(card.options, ['Build the differentiated option', 'Build my idea as it is']);
  // The department waiting on the answer is the one that shows it.
  assert.equal(approval.rooms.find((room) => room.id === 'strategy').state, 'waiting');

  const interview = buildWorld(
    mission({
      prompt: 'یک سامانهٔ نوبت‌دهی برای کلینیک بساز',
      status: 'CLARIFYING',
      phase: 'clarify',
      interview: { lang: 'fa', done: false, current: { id: 'kind', text: 'چه نوع کسب‌وکاری؟', options: ['کلینیک', 'فروشگاه'] }, turns: [] },
    }),
  );
  assert.equal(interview.approvals.length, 1);
  assert.equal(interview.approvals[0].kind, 'question');
  assert.equal(interview.approvals[0].id, 'interview:kind');
  assert.equal(interview.lang, 'fa');

  const paused = buildWorld(mission({ status: 'PAUSED', phase: 'build' }));
  assert.equal(paused.approvals.length, 1);
  assert.equal(paused.approvals[0].kind, 'resume');
  assert.equal(paused.stage, 'PAUSED');

  const launched = buildWorld(
    mission({ status: 'COMPLETED', phase: 'done', report: { generatedAt: '2026-01-01T00:00:00.000Z', numbers: {} } }),
  );
  assert.equal(launched.stage, 'LAUNCH');
  assert.equal(launched.approvals.length, 0, 'a completed mission keeps no approval card');
  assert.ok(!launched.approvals.some((item) => item.kind === 'preview'), 'its preview is a result, not an approval');
  assert.ok(launched.artifacts.some((artifact) => artifact.id === 'report'));
});

test('an approval leaves the room when it is answered, and a completed mission has none', () => {
  const venture = {
    approval: {
      required: true,
      question: 'Which direction?',
      acceptLabel: 'Build the new direction',
      keepLabel: 'Keep my idea',
      proposal: 'A focused product',
      decision: null,
    },
  };
  const waiting = buildWorld(mission({ status: 'VENTURING', phase: 'venture', venture }));
  assert.equal(waiting.approvals.length, 1);

  const decided = buildWorld(
    mission({
      status: 'VENTURING',
      phase: 'venture',
      venture: { approval: { ...venture.approval, decision: 'accept', answer: 'Build the new direction' } },
    }),
  );
  assert.equal(decided.approvals.length, 0);
  assert.ok(!decided.approvals.some((item) => item.id === 'approval'));

  const question = buildWorld(
    mission({
      status: 'CLARIFYING',
      phase: 'clarify',
      interview: {
        lang: 'en',
        done: false,
        current: { id: 'kind', text: 'What should it be called?', options: ['Reps', 'Workout'] },
        turns: [],
      },
    }),
  );
  assert.equal(question.approvals.length, 1);
  const answered = buildWorld(
    mission({
      status: 'PLANNING',
      phase: 'plan',
      interview: {
        lang: 'en',
        done: true,
        current: null,
        asked: ['kind'],
        turns: [{ id: 'kind', question: 'What should it be called?', answer: 'Reps' }],
      },
    }),
  );
  assert.equal(answered.approvals.length, 0);

  const paused = buildWorld(mission({ status: 'PAUSED', phase: 'build' }));
  assert.equal(paused.approvals.length, 1);
  const resumed = buildWorld(mission({ status: 'EXECUTING', phase: 'build' }));
  assert.equal(resumed.approvals.length, 0);

  const completed = buildWorld(
    mission({
      status: 'COMPLETED',
      phase: 'done',
      report: { generatedAt: '2026-01-01T00:00:00.000Z', numbers: {} },
      venture,
      interview: { lang: 'en', done: false, current: { id: 'stale', text: 'A stale question' }, turns: [] },
      clarify: { questions: [{ id: 'stale', text: 'A stale question' }] },
    }),
  );
  assert.equal(completed.approvals.length, 0, 'closed means no approval card, even from stale fields');
  assert.equal(completed.rooms.filter((room) => room.state === 'waiting').length, 0);
});

test('a failed mission asks to resume and never says COMPLETED', () => {
  const failed = buildWorld(
    mission({
      status: 'FAILED',
      phase: 'verify',
      error: 'The checks failed.',
      venture: {
        approval: { required: true, question: 'A stale direction?', acceptLabel: 'Accept', keepLabel: 'Keep', proposal: 'P', decision: null },
      },
      interview: { lang: 'en', done: false, current: { id: 'stale', text: 'A stale question?' }, turns: [] },
    }),
  );
  assert.equal(failed.mission.status, 'FAILED');
  assert.equal(failed.mission.running, false);
  assert.equal(failed.stage, 'PAUSED');
  assert.equal(failed.approvals.length, 1, 'a stopped mission asks only to resume, not a stale approval');
  assert.equal(failed.approvals[0].id, 'resume');
  assert.equal(failed.approvals[0].kind, 'resume');
  assert.equal(founderActivityOf(failed), 'error');

  const resumed = buildWorld(mission({ status: 'EXECUTING', phase: 'build' }));
  assert.equal(resumed.approvals.length, 0);
});

test('two missions never carry the dismissed card, the selection or the old world across', () => {
  const first = buildWorld(mission({ id: 'msn_first', status: 'PAUSED', phase: 'build' }));
  const second = buildWorld(mission({ id: 'msn_second', status: 'PAUSED', phase: 'build' }));
  assert.equal(missionChanged(first.mission.id, second.mission.id), true);
  assert.equal(missionChanged(second.mission.id, second.mission.id), false);

  // A card dismissed in mission one hides that id only for that mission: the
  // room clears the dismissed set when the mission changes, so the same resume
  // card of the next mission is shown again.
  const dismissed = new Set(approvalCards(first).map((item) => item.id));
  assert.equal(approvalCards(first, dismissed).length, 0, 'Later hides the card for this mission');
  assert.equal(approvalCards(second, dismissed).length, 0, 'a stale dismissed set would hide the next mission too');
  assert.equal(approvalCards(second, new Set()).length, 1, 'after the mission change clears it, the card is back');

  const older = { ...second, generatedAt: 2000, revision: 4 };
  const newer = { ...second, generatedAt: 2000, revision: 5 };
  assert.equal(isOlderWorld(newer, older), true, 'a late response never overwrites a newer world');
  assert.equal(isOlderWorld(older, newer), false);
  assert.equal(isOlderWorld(newer, { ...older, generatedAt: 2001 }), false, 'a newer timestamp wins even after a restart');
  assert.equal(isOlderWorld(newer, first), false, 'another mission is never ordered against this one');
});

test('COMPLETED shows the built project as a result, never as an approval', () => {
  const completed = buildWorld(
    mission({ status: 'COMPLETED', phase: 'done', report: { generatedAt: '2026-01-01T00:00:00.000Z', numbers: {} } }),
  );
  const live = previewCard({ ...completed, preview: { state: 'live', url: `/preview/${completed.mission.id}/` } });
  assert.equal(live.ready, true);
  assert.equal(live.live, true);
  assert.equal(live.show, true);
  assert.equal(live.action, 'open-preview');

  const starting = previewCard({
    ...completed,
    preview: { state: 'starting', url: `/preview/${completed.mission.id}/`, error: null },
  });
  assert.equal(starting.show, false, 'a starting preview is not an approval card');
  assert.equal(starting.busy, true);
  assert.equal(starting.canOpen, true);
  assert.equal(starting.action, 'preview');

  const running = buildWorld(mission({ status: 'EXECUTING', phase: 'build' }));
  assert.equal(previewCard({ ...running, preview: { state: 'closed' } }).canOpen, false);
});

test('the founder waves only when the mission is really COMPLETED', () => {
  assert.equal(founderClipFor('completed'), 'wave');
  for (const activity of [
    'research',
    'coding',
    'planning',
    'meeting',
    'discussion',
    'analysis',
    'presentation',
    'testing',
    'waiting',
    'error',
    'offline',
    'unknown',
    'idle',
  ]) {
    assert.equal(founderClipFor(activity), 'sit', `${activity} never waves`);
  }
  const completed = buildWorld(mission({ status: 'COMPLETED', phase: 'done' }));
  assert.equal(founderActivityOf(completed), 'completed');
  assert.equal(founderClipFor(founderActivityOf(completed)), 'wave');
  const working = buildWorld(
    mission({
      status: 'EXECUTING',
      phase: 'build',
      tasks: { 'T-one': { id: 'T-one', title: 'Build it', status: 'COMPLETED' } },
    }),
  );
  assert.equal(founderActivityOf(working), 'coding');
  assert.equal(founderClipFor(founderActivityOf(working)), 'sit', 'a finished task is not a finished mission');
});

test('a department is chosen from what the task writes, not from a guess', () => {
  assert.equal(departmentOfTask({ title: 'Invoice and pricing model', moduleId: 'records' }), 'finance');
  assert.equal(departmentOfTask({ title: 'Privacy policy and terms', moduleId: 'site' }), 'legal');
  assert.equal(departmentOfTask({ title: 'Landing page and campaign copy', moduleId: 'site' }), 'marketing');
  assert.equal(departmentOfTask({ title: 'HTTP application foundation', moduleId: 'platform' }), 'engineering');
  assert.equal(departmentOfTask({ title: 'Anything else at all', moduleId: 'unknown-module' }), 'engineering');
});

test('the world is read from the mission, never stored: the same mission gives the same HQ', () => {
  const one = mission({
    tasks: {
      'T-research': {
        id: 'T-research',
        moduleId: 'research',
        title: 'Market research with sources',
        status: 'COMPLETED',
        evidence: { files: [{ path: 'docs/market_map.json' }], filesChanged: 1 },
      },
      'T-finance': { id: 'T-finance', moduleId: 'finance', title: 'Pricing model and unit economics', status: 'QUEUED' },
    },
  });
  const first = JSON.stringify(buildWorld(one));
  const second = JSON.stringify(buildWorld(JSON.parse(JSON.stringify(one))));
  assert.equal(first, second);
});

test('the room page loads its own files, and its script parses', async () => {
  const page = await fsp.readFile(path.join(root, 'public', 'room', 'index.html'), 'utf8');
  for (const asset of ['/room/room.css', '/room/room.js']) {
    assert.ok(page.includes(asset), `${asset} is loaded by the page`);
  }
  for (const name of ['room.css', 'room.js', 'world.js', 'activity.js', 'performance.js', 'mission-state.js']) {
    const stat = await fsp.stat(path.join(root, 'public', 'room', name));
    assert.ok(stat.size > 0, `${name} exists`);
  }
  // The engine is the ES module build of three that carries the AAA people.
  assert.ok(page.includes('"three": "/room/characters/vendor/three/three.module.js"'), 'the page maps three to the module build');
  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes("from './world.js'"), 'the room builds its world in world.js');
  // Phase 3: the pure performance module is what the room measures with.
  assert.ok(room.includes("from './performance.js'"), 'the room measures with performance.js');
  assert.ok(room.includes("from './mission-state.js'"), 'the room reads the mission state rules from mission-state.js');
  for (const name of ['summarizeFrames', 'overdrawSummary', 'gpuTimerSupported', 'nextRenderScale', 'summarizeLongTasks']) {
    assert.ok(room.includes(name), `the room uses ${name}`);
  }
  // Mission state: a closed mission has no approval, another mission starts
  // clean, an old world never overwrites a newer one, and the journal returns.
  assert.match(room, /state\.dismissed\.clear\(\)/, 'a mission change clears dismissed approvals');
  assert.match(room, /approvalCards\(world, state\.dismissed\)/, 'the room shows only approval cards of this mission');
  assert.match(room, /missionChanged\(state\.missionId, nextMission\)/, 'the room resets state per mission');
  assert.match(room, /isOlderWorld\(state\.world, world\)/, 'a late response never overwrites a newer state');
  assert.match(room, /if \(state\.source !== source \|\| state\.missionId !== missionId\) return;/, 'a journal of an earlier mission is ignored');
  assert.match(room, /state\.source\.readyState === 2/, 'a closed journal is opened again on refetch');
  assert.match(room, /visibilitychange/, 'returning to the room syncs its state');
  assert.match(room, /function setConnected\(connected\)/, 'the HUD and the screens share one connection state');
  assert.match(room, /previewCard\(world\)/, 'the built project is read as a result, not an approval');
  assert.ok(!room.includes("preview.state === 'ready'"), 'the preview is read in the live state the server sends');
  const worldSource = await fsp.readFile(path.join(root, 'public', 'room', 'world.js'), 'utf8');
  assert.match(worldSource, /founderClipFor\(world\.founderActivity\)/, 'the founder starts in the clip of the real state');
  assert.match(worldSource, /if \(changed && world\.founder\) world\.founder\.play\(founderClipFor\(next\), 0\.35\)/, 'the founder waves only when COMPLETED begins');
  assert.ok(!worldSource.includes("person.play('sit', 0.4)"), 'the founder is never fixed to sit after the mission completes');
  assert.ok(!page.includes('/room/three.min.js'), 'the old r128 bundle is not loaded by the room page');
  // The world is drawn by the page itself, never by a page that is not there.
  assert.match(page, /id="stage"/);
  assert.match(page, /id="plan"/);
  assert.match(page, /id="rail"/);
  assert.match(page, /id="inspector"/);
  assert.match(page, /id="camera-toggle"/);
  assert.match(page, /id="world-loading"/);

  for (const file of ['room.js', 'world.js', 'activity.js', 'performance.js', 'mission-state.js']) {
    const checked = await runCommand(process.execPath, ['--check', path.join(root, 'public', 'room', file)], { cwd: root, timeoutMs: 30000 });
    assert.equal(checked.exitCode, 0, checked.output);
  }
  const server = await runCommand(process.execPath, ['--check', path.join(root, 'server', 'hq.js')], { cwd: root, timeoutMs: 30000 });
  assert.equal(server.exitCode, 0, server.output);
});

test('an activity is read from the real state: offline and empty never pretend work', () => {
  const world = buildWorld(
    mission({
      tasks: {
        'T-research': {
          id: 'T-research',
          moduleId: 'research',
          title: 'Competitor research with sources',
          status: 'RUNNING',
          role: 'researcher',
          roleName: 'Researcher',
        },
        'T-done': {
          id: 'T-done',
          moduleId: 'research',
          title: 'Market map',
          status: 'COMPLETED',
          role: 'researcher',
          roleName: 'Researcher',
        },
        'T-app': { id: 'T-app', moduleId: 'platform', title: 'Build the HTTP app', status: 'RUNNING', role: 'backend' },
        'T-test': { id: 'T-test', moduleId: 'platform', title: 'Test the API', status: 'VALIDATING', role: 'qa' },
        'T-ui': { id: 'T-ui', moduleId: 'frontend', title: 'Landing page design', status: 'RUNNING', role: 'designer' },
        'T-data': { id: 'T-data', moduleId: 'analytics', title: 'Metrics dashboard', status: 'RUNNING', role: 'analyst' },
        'T-plan': { id: 'T-plan', moduleId: 'platform', title: 'Plan the HTTP request flow', status: 'PLANNED', role: 'architect' },
      },
    }),
  );
  const actorOf = (id) => world.actors.find((actor) => actor.id === `emp_${id}`);
  assert.equal(activityOf(actorOf('T-research'), world), 'research');
  assert.equal(activityOf(actorOf('T-done'), world), 'completed');
  assert.equal(activityOf(actorOf('T-app'), world), 'coding');
  assert.equal(activityOf(actorOf('T-test'), world), 'testing');
  assert.equal(activityOf(actorOf('T-ui'), world), 'presentation');
  assert.equal(activityOf(actorOf('T-data'), world), 'analysis');
  assert.equal(activityOf(actorOf('T-plan'), world), 'planning', 'a task that is only planned is planning, never coding');

  const offline = world.actors.map((actor) => activityOf(actor, world, { connected: false }));
  assert.deepEqual(offline, world.actors.map(() => 'offline'), 'a disconnected journal shows offline, never a stale work state');
  assert.equal(founderActivityOf(world, { connected: false }), 'offline');
  assert.equal(activityOf(null, null), 'unknown');
  assert.equal(founderActivityOf(null), 'unknown');

  const failed = buildWorld(mission({ status: 'FAILED', error: 'Tests failed.' }));
  for (const actor of failed.actors) assert.equal(activityOf(actor, failed), 'error');
  assert.equal(founderActivityOf(failed), 'error');
  const completed = buildWorld(mission({ status: 'COMPLETED', tasks: { 'T-app': { id: 'T-app', title: 'App', status: 'COMPLETED' } } }));
  for (const actor of completed.actors) assert.equal(activityOf(actor, completed), 'completed');
  assert.equal(founderActivityOf(completed), 'completed');
});

test('the waiting heads make one discussion or a meeting, and the lead is one of the real heads', () => {
  const single = buildWorld(
    mission({
      tasks: {
        'T-design': { id: 'T-design', moduleId: 'frontend', title: 'Design the screen', status: 'RUNNING', role: 'frontend' },
      },
      interview: {
        lang: 'en',
        current: { id: 'q1', text: 'What should the app be called?', options: ['Reps', 'Workout'] },
      },
    }),
  );
  const waitingOne = waitingActors(single);
  assert.equal(waitingOne.length, 1);
  assert.equal(activityOf(waitingOne[0], single), 'discussion');
  assert.equal(founderActivityOf(single), 'discussion');

  const two = buildWorld(
    mission({
      status: 'PAUSED',
      tasks: {
        'T-design': { id: 'T-design', moduleId: 'frontend', title: 'Design the screen', status: 'COMPLETED', role: 'frontend' },
        'T-finance': { id: 'T-finance', moduleId: 'finance', title: 'Pricing model', status: 'COMPLETED', role: 'finance' },
      },
      venture: {
        approval: { required: true, question: 'Change the direction?', proposal: 'Keep the plan', acceptLabel: 'Accept', keepLabel: 'Keep' },
      },
    }),
  );
  const waitingTwo = waitingActors(two);
  assert.equal(waitingTwo.length, 2, 'the strategy head and the operations head both wait');
  for (const actor of waitingTwo) assert.equal(activityOf(actor, two), 'meeting');
  assert.equal(founderActivityOf(two), 'meeting');
});

test('the character material slots start with neutral placeholders that streamed maps replace', () => {
  class FakeTexture {
    constructor(bitmap) {
      this.bitmap = bitmap;
      this.disposed = false;
      this.colorSpace = null;
      this.anisotropy = 1;
    }
    dispose() {
      this.disposed = true;
    }
  }
  class FakeDataTexture {
    constructor(data, width, height, format) {
      this.data = data;
      this.width = width;
      this.height = height;
      this.format = format;
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }
  const THREE = {
    Texture: FakeTexture,
    DataTexture: FakeDataTexture,
    RGBAFormat: 1024,
    SRGBColorSpace: 'srgb',
    NoColorSpace: '',
    LinearFilter: 1006,
  };
  const material = {
    map: null,
    normalMap: null,
    roughnessMap: null,
    roughness: 0.75,
    metalness: 0,
    color: { hex: 0x2a2f3a, setHex(value) { this.hex = value; } },
    normalScale: { setScalar() {} },
    needsUpdate: false,
  };
  const slot = new MaterialSlot(THREE, 'body', material, '/textures', 'cloth');
  assert.equal(material.map.width, 1);
  assert.deepEqual(Array.from(material.map.data), [255, 255, 255, 255], 'white albedo multiplies the base colour unchanged');
  assert.equal(material.map.colorSpace, 'srgb');
  assert.deepEqual(Array.from(material.normalMap.data), [128, 128, 255, 255], 'the flat normal adds no perturbation');
  assert.equal(material.normalMap.colorSpace, '');
  assert.deepEqual(Array.from(material.roughnessMap.data), [255, 255, 255, 255], 'white roughness keeps the material roughness');
  assert.equal(material.color.hex, 0x2a2f3a, 'the material keeps its base colour until the real albedo arrives');
  const placeholder = material.map;
  slot.setMap('albedo', { width: 4, height: 4 }, 1024, 2);
  assert.notEqual(material.map, placeholder, 'the streamed albedo replaces the placeholder map in the same slot');
  assert.equal(placeholder.disposed, true);
  assert.equal(material.map.bitmap.width, 4);
  assert.equal(material.map.anisotropy, 2);
  assert.equal(material.color.hex, 0xffffff);
  const hairMaterial = { roughness: 0.75, map: undefined, color: { setHex() {} }, normalScale: { setScalar() {} } };
  const hair = new MaterialSlot(THREE, 'hair', hairMaterial, '/textures', 'cloth');
  assert.equal(hairMaterial.map, undefined, 'the cutout hair slot keeps its own opacity step');
  assert.equal(hair.current.albedo, undefined);
});

test('the completed, failed and offline states each have their own clip and ring', () => {
  assert.equal(ACTIVITIES.includes('meeting'), true);
  for (const activity of ACTIVITIES) assert.ok(activityWord(activity, 'fa').length > 0, `${activity} has a word`);
  assert.equal(activityWord('coding', 'fa'), 'کدنویسی');

  assert.equal(clipFor('coding', { seated: true }), 'sit', 'a Coding employee sits at the keyboard');
  assert.equal(clipFor('coding', { moving: true, seated: true }), 'walk', 'walking always wins');
  assert.equal(clipFor('meeting', { seated: false }), 'talk', 'a meeting head gestures to the desk');
  assert.equal(clipFor('discussion', { seated: false }), 'talk');
  assert.equal(clipFor('completed', { seated: false }), 'wave', 'a department head waves when the work is complete');
  assert.equal(clipFor('completed', { seated: true }), 'sit');
  assert.equal(clipFor('error', { seated: false }), 'idle_look');
  assert.equal(clipFor('offline', { seated: false }), 'idle', 'offline never types');

  assert.equal(fingerFor('coding'), 'typing');
  assert.equal(fingerFor('presentation'), 'point');
  assert.equal(fingerFor('offline'), 'relaxed');
  assert.equal(ringFor('waiting'), 0xf5a524);
  assert.equal(ringFor('error'), 0xe5484d);
  assert.equal(ringFor('completed'), 0x35c28f);
  assert.equal(ringFor('coding'), null);
  assert.equal(roomActivity(null, { state: 'locked' }), 'unknown');
  assert.equal(roomActivity(null, { state: 'locked' }, { connected: false }), 'offline');
});
