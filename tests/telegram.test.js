import assert from 'node:assert/strict';
import test from 'node:test';
import { factoryReport, siteStatus, taskLine } from '../server/telegram.js';

const emptyStore = { list: () => [] };

test('an empty factory says so and still reports the site', () => {
  const text = factoryReport(emptyStore, 5, 'Aigameria site: home 200');
  assert.match(text, /no mission yet/);
  assert.match(text, /Aigameria site: home 200/);
});

test('a mission line shows its status and task count', () => {
  const store = {
    list: () => [
      {
        title: 'TaskFlow',
        status: 'COMPLETED',
        phase: 'done',
        reportReady: true,
        checks: [{ exitCode: 0 }],
        tasks: { a: { status: 'COMPLETED' }, b: { status: 'COMPLETED' } },
        taskOrder: ['a', 'b'],
      },
    ],
  };
  const text = factoryReport(store, 5, null);
  assert.match(text, /1 mission\(s\), 0 running/);
  assert.match(text, /TaskFlow/);
  assert.match(text, /COMPLETED/);
  assert.match(text, /report ready/);
});

test('site status reports the real HTTP code of each check', async () => {
  const fake = async (url) => {
    if (url.endsWith('/api/v1/menu')) return { status: 200 };
    if (url.includes('/api/v1/search')) return { status: 404 };
    return { status: 200 };
  };
  const line = await siteStatus(fake, 'https://example.test');
  assert.match(line, /home 200/);
  assert.match(line, /menu 200/);
  assert.match(line, /search 404/);
});

test('an unreachable site is reported, not thrown', async () => {
  const down = async () => {
    const error = new Error('down');
    error.name = 'TypeError';
    throw error;
  };
  const line = await siteStatus(down, 'https://example.test');
  assert.match(line, /unreachable/);
});

test('every finished task is reported on its own', () => {
  const mission = { id: 'msn_1', title: 'Aigameria — complete the live site' };
  const done = {
    id: 'T-site-arena',
    status: 'COMPLETED',
    note: '2 live check(s) passed.',
    evidence: {
      agent: 'site-server',
      serverCommands: [
        { exitCode: 0, ok: true },
        { exitCode: 0, ok: true },
      ],
    },
  };
  const line = taskLine(mission, done);
  assert.match(line, /T-site-arena COMPLETED/);
  assert.match(line, /agent site-server/);
  assert.match(line, /2\/2 command\(s\) on the server/);

  assert.equal(taskLine(mission, { ...done, status: 'RUNNING' }), null);
  assert.equal(taskLine(null, done), null);
});
