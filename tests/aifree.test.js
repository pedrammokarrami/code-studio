import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {
  aiFreeModels,
  askAiFree,
  pickAiFreeModel,
  probeAiFreeModels,
  setAiFreeModels,
} from '../server/agents/aifree.js';
import { complete, hasProvider } from '../server/agents/llm.js';
import { providerForRoute, resetRouting, routeForQuestion, routeForTask } from '../server/routing.js';

const LIST = {
  models: [
    { id: 'gpt-6-luna', name: 'GPT-6 Luna', available: true },
    { id: 'gpt-6-luna-pro', name: 'GPT-6 Luna Pro', available: false },
    { id: 'claude-opus-5-5-anthropic', name: 'Claude Opus 5.5', available: true },
    { id: 'claude-fable-5-2-anthropic', name: 'Claude Fable 5.2', available: true },
    { id: 'gpt-6-2-astra-openai', name: 'GPT-6.2 Astra', available: true },
    { id: 'gpt-6-3-astra', name: 'GPT-6.3 Astra', available: true },
    { id: 'gemini-3-5-openrouter', name: 'Gemini 3.5 Flash', available: true },
  ],
  pages: [
    { page: 'gpt-6-luna', id: 'gpt-6-luna', name: 'GPT-6 Luna', endpoint: '/api/generate-ai-answer-openai', available: true },
    { page: 'gpt-6-luna', id: 'gpt-6-luna-pro', name: 'GPT-6 Luna Pro', endpoint: '/api/generate-ai-answer-openai', available: true },
    { page: 'claude-opus-5-5', id: 'claude-opus-5-5-anthropic', name: 'Claude Opus 5.5', endpoint: '/api/generate-ai-answer-anthropic', available: true },
    { page: 'claude-fable-5-2', id: 'claude-fable-5-2-anthropic', name: 'Claude Fable 5.2', endpoint: '/api/generate-ai-answer-anthropic', available: true },
    { page: 'gpt-6-2-astra', id: 'gpt-6-2-astra-openai', name: 'GPT-6.2 Astra', endpoint: '/api/generate-ai-answer-openai', available: true },
    { page: 'gpt-6-3-astra', id: 'gpt-6-3-astra', name: 'GPT-6.3 Astra', endpoint: '/api/generate-ai-answer-openai', available: true },
    { page: 'gemini-3-5', id: 'gemini-3-5-openrouter', name: 'Gemini 3.5 Flash', endpoint: '/api/generate-ai-answer-openrouter', available: true },
  ],
};

async function aifreeStub(t) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    if (String(req.url).startsWith('/api/chat-models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(LIST));
      return;
    }
    if (String(req.url).startsWith('/api/chat-nonce')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ nonce: 'nonce-1' }));
      return;
    }
    if (req.method === 'POST' && String(req.url).startsWith('/api/generate-ai-answer')) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      seen.push({ url: req.url, headers: req.headers, body });
      // The site queues the first call with a ticket and answers when it is sent again with it.
      if (!body.tk) {
        res.writeHead(202, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ queued: true, tk: 'ticket-1', ms: 1 }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ answer: 'the stub answer' }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ detail: 'Not Found' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  return { seen, base: `http://127.0.0.1:${port}` };
}

test('the site list is read and the best, newest model is picked for each kind of work', async (t) => {
  resetRouting();
  const stub = await aifreeStub(t);

  const found = await probeAiFreeModels({ base: stub.base });
  assert.ok(found.some((model) => model.id === 'claude-opus-5-5-anthropic'));
  assert.equal(found.some((model) => model.id === 'gpt-6-luna-pro'), false, 'a model the site marks off is not picked');
  assert.ok(aiFreeModels().length >= 6);

  // Everyday work: the site's everyday best.
  assert.equal(pickAiFreeModel('simple').id, 'gpt-6-luna');
  // Hard work: coding and reasoning best, the newest of that family.
  assert.equal(pickAiFreeModel('complex').id, 'claude-opus-5-5-anthropic');
  // Writing and documents: the newest GPT-6 Astra the site lists.
  assert.equal(pickAiFreeModel('standard').id, 'gpt-6-3-astra');

  // A newer model the site adds is taken without a change: the newest wins.
  setAiFreeModels([
    { id: 'gpt-7-astra', name: 'GPT-7 Astra', endpoint: '/api/generate-ai-answer-openai', baseUrl: stub.base },
    { id: 'gpt-6-3-astra', name: 'GPT-6.3 Astra', endpoint: '/api/generate-ai-answer-openai', baseUrl: stub.base },
  ]);
  assert.equal(pickAiFreeModel('standard').id, 'gpt-7-astra');
  resetRouting();
});

test('a request chooses the best, newest model of the site and takes the answer back', async (t) => {
  resetRouting();
  const stub = await aifreeStub(t);
  await probeAiFreeModels({ base: stub.base });

  const work = { complexity: 3, files: ['a', 'b', 'c', 'd', 'e', 'f'] };
  const route = routeForTask(work, { provider: { baseUrl: 'http://configured.test/v1', model: 'configured-model', apiKey: 'secret' } });
  assert.equal(route.source, 'aifreeforever');
  assert.equal(route.model, 'claude-opus-5-5-anthropic');
  assert.equal(route.baseUrl, stub.base);
  assert.equal(route.endpoint, '/api/generate-ai-answer-anthropic');
  assert.match(route.reason, /best and newest model on aifreeforever\.com/);

  // A short question takes the site's everyday best as well.
  const question = routeForQuestion('قیمت‌گذاری SaaS چطوره؟', { provider: {} });
  assert.equal(question.source, 'aifreeforever');
  assert.equal(question.model, 'gpt-6-luna');

  // The provider the route is called with: the site's endpoint, no key.
  const provider = providerForRoute(route, { baseUrl: 'http://configured.test/v1', model: 'configured-model', apiKey: 'secret' });
  assert.equal(provider.aiff, true);
  assert.equal(provider.model, 'claude-opus-5-5-anthropic');
  assert.equal(provider.aiffEndpoint, '/api/generate-ai-answer-anthropic');
  assert.equal(provider.apiKey, '');
  assert.equal(hasProvider(provider), true);

  const result = await complete({ provider, system: 'Answer briefly.', user: 'Say hello.', timeoutMs: 5000 });
  assert.equal(result.text, 'the stub answer');

  // The first call was queued with a ticket, the second carried the ticket back.
  assert.equal(stub.seen.length, 2);
  assert.equal(stub.seen[0].body.model, 'claude-opus-5-5-anthropic');
  assert.match(stub.seen[0].body.question, /Answer briefly\.\n\nSay hello\./);
  assert.equal(stub.seen[0].body.tone, 'friendly');
  assert.equal(stub.seen[0].body.format, 'paragraph');
  assert.equal(stub.seen[0].body.interactionProof.nonce, 'nonce-1');
  assert.equal(stub.seen[1].body.tk, 'ticket-1');
  assert.equal(stub.seen[0].headers.authorization, undefined, 'the free site is asked with no key');
  assert.ok(String(stub.seen[0].headers['x-chat-id'] || '').length >= 4);
  resetRouting();
});

test('a site that does not answer leaves the configured model in force', async () => {
  resetRouting();
  const settings = { provider: { baseUrl: 'http://configured.test/v1', model: 'configured-model', models: 'second-model', apiKey: 'k' } };
  const work = { complexity: 3, files: ['a', 'b', 'c', 'd', 'e', 'f'] };
  const route = routeForTask(work, settings);
  assert.equal(route.source, 'configured-model');
  assert.equal(route.model, 'configured-model');

  // A site that does not answer is an explicit error, and the last list is kept.
  await assert.rejects(() => probeAiFreeModels({ base: 'http://127.0.0.1:9', timeoutMs: 400 }), /aifreeforever/);
  assert.deepEqual(aiFreeModels(), []);
  resetRouting();
});

test('an email gate answer is asked again with declineEmail, and nothing is invented', async (t) => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    if (String(req.url).startsWith('/api/chat-nonce')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ nonce: 'nonce-2' }));
      return;
    }
    if (req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      seen.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ answer: body.declineEmail ? 'a real answer' : 'Please connect your email to keep chatting.' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const answer = await askAiFree({
    baseUrl: `http://127.0.0.1:${port}`,
    endpoint: '/api/chat',
    model: 'gpt-6-3-astra',
    prompt: 'hello',
    timeoutMs: 5000,
  });
  assert.equal(answer, 'a real answer');
  assert.equal(seen.length, 2);
  assert.equal(seen[0].declineEmail, undefined);
  assert.equal(seen[1].declineEmail, true);
  assert.equal(seen[1].interactionProof.nonce, 'nonce-2');
});
