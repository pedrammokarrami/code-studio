import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {
  candidatesFor,
  modelsFor,
  probeLocalModels,
  resetRouting,
  routeForQuestion,
  routeForTask,
  setLocalModels,
} from '../server/routing.js';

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

test('a model server on this machine joins the rotation with no external API (regression)', async (t) => {
  resetRouting();
  setLocalModels([]);

  // A fake model server on this machine: its own /models answers without a key.
  const server = http.createServer((req, res) => {
    if (String(req.url).endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'llama3.1:8b' }, { id: 'qwen2.5-coder:7b' }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/v1`;

  const found = await probeLocalModels({ urls: [baseUrl] });
  assert.deepEqual(found, [
    { baseUrl, model: 'llama3.1:8b' },
    { baseUrl, model: 'qwen2.5-coder:7b' },
  ]);

  // With no endpoint configured the local models take the work in turn.
  const work = { complexity: 3, files: ['a', 'b', 'c', 'd', 'e', 'f'] };
  const first = routeForTask(work, { provider: {} });
  assert.equal(first.model, 'llama3.1:8b');
  assert.equal(first.baseUrl, baseUrl);
  assert.equal(first.source, 'local-model');
  assert.match(first.reason, /no external API/);
  const second = routeForTask(work, { provider: {} });
  assert.equal(second.model, 'qwen2.5-coder:7b');
  assert.equal(second.baseUrl, baseUrl);

  // A question in the chat is routed to them as well.
  const question = routeForQuestion('قیمت‌گذاری SaaS چطوره؟', { provider: {} });
  assert.equal(question.baseUrl, baseUrl);
  assert.ok(['llama3.1:8b', 'qwen2.5-coder:7b'].includes(question.model));

  // A server that does not answer is skipped, and an empty list means no model.
  setLocalModels([]);
  const none = await probeLocalModels({ urls: ['http://127.0.0.1:9/v1'], timeoutMs: 400 });
  assert.deepEqual(none, []);
  const route = routeForTask(work, { provider: {} });
  assert.equal(route.model, null);
  assert.equal(route.source, 'no-model');
});
