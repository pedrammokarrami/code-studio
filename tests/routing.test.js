import assert from 'node:assert/strict';
import test from 'node:test';
import { candidatesFor, modelsFor, resetRouting, routeForQuestion, routeForTask } from '../server/routing.js';

test('the router rotates between the models of the endpoint', () => {
  resetRouting();
  const settings = {
    provider: { baseUrl: 'http://r.test/v1', model: 'big', models: 'mid, small2', cheapModel: 'small', apiKey: 'k' },
  };
  assert.deepEqual(modelsFor(settings), ['big', 'mid', 'small2', 'small']);

  const work = { complexity: 3, files: ['a', 'b', 'c', 'd', 'e', 'f'] };
  assert.deepEqual(candidatesFor(work, settings), ['big', 'mid', 'small2']);
  const picks = [0, 1, 2, 3].map(() => routeForTask(work, settings));
  assert.deepEqual(picks.map((route) => route.model), ['big', 'mid', 'small2', 'big']);
  assert.deepEqual(picks[0].turn, { index: 0, of: 3 });
  assert.match(picks[2].reason, /turn 3 of 3 in the rotation/);

  // A simple task starts with the cheaper model and then also takes its turn.
  const simple = { complexity: 1, files: ['a.js'] };
  assert.deepEqual(candidatesFor(simple, settings), ['small', 'big', 'mid', 'small2']);
  const turns = [0, 1, 2, 3, 4].map(() => routeForTask(simple, settings));
  assert.deepEqual(turns.map((route) => route.model), ['small', 'big', 'mid', 'small2', 'small']);
  assert.equal(turns[0].source, 'cheap-model');
  assert.equal(turns[1].source, 'configured-model');
});

test('with no model the router needs no external API: the factory’s own agent does the work (regression)', () => {
  resetRouting();
  const route = routeForTask({ complexity: 2, files: ['a'] }, { provider: {} });
  assert.equal(route.model, null);
  assert.equal(route.source, 'no-model');
  assert.match(route.reason, /needs no external API/);
  // A question is routed the same way.
  const question = routeForQuestion('قیمت‌گذاری SaaS چطوره؟', { provider: {} });
  assert.equal(question.model, null);
  assert.match(question.reason, /no external API/);
});
