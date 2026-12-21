import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, buildWorld, departmentOfTask, hqLayout } from '../server/hq.js';
import { runCommand } from '../server/util.js';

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
  assert.equal(launched.approvals.length, 1);
  assert.equal(launched.approvals[0].blocking, false);
  assert.ok(launched.artifacts.some((artifact) => artifact.id === 'report'));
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
  for (const name of ['room.css', 'room.js', 'world.js']) {
    const stat = await fsp.stat(path.join(root, 'public', 'room', name));
    assert.ok(stat.size > 0, `${name} exists`);
  }
  // The engine is the ES module build of three that carries the AAA people.
  assert.ok(page.includes('"three": "/room/characters/vendor/three/three.module.js"'), 'the page maps three to the module build');
  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes("from './world.js'"), 'the room builds its world in world.js');
  assert.ok(!page.includes('/room/three.min.js'), 'the old r128 bundle is not loaded by the room page');
  // The world is drawn by the page itself, never by a page that is not there.
  assert.match(page, /id="stage"/);
  assert.match(page, /id="plan"/);
  assert.match(page, /id="rail"/);
  assert.match(page, /id="inspector"/);
  assert.match(page, /id="camera-toggle"/);
  assert.match(page, /id="world-loading"/);

  for (const file of ['room.js', 'world.js']) {
    const checked = await runCommand(process.execPath, ['--check', path.join(root, 'public', 'room', file)], { cwd: root, timeoutMs: 30000 });
    assert.equal(checked.exitCode, 0, checked.output);
  }
  const server = await runCommand(process.execPath, ['--check', path.join(root, 'server', 'hq.js')], { cwd: root, timeoutMs: 30000 });
  assert.equal(server.exitCode, 0, server.output);
});
