import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { clearKey, keysFor, nextKey, poolStatus, resetPool, restKey } from '../server/agents/pool.js';
import { complete } from '../server/agents/llm.js';

test('the pool carries every key once: settings, the list and the numbered keys', () => {
  const env = { PROVIDER_API_KEYS: 'key-b, key-c', PROVIDER_API_KEY_1: 'key-d', PROVIDER_API_KEY_2: 'key-b' };
  const keys = keysFor({ apiKey: 'key-a' }, env);
  assert.deepEqual(keys, ['key-a', 'key-b', 'key-c', 'key-d']);
  // One key is a pool of one; no key is an empty pool.
  assert.deepEqual(keysFor({ apiKey: 'only' }, {}), ['only']);
  assert.deepEqual(keysFor({}, {}), []);
});

test('the keys are used in turn and a refused key rests while the next one takes the call', () => {
  resetPool();
  const provider = { baseUrl: 'http://pool.test/v1', apiKey: 'key-a' };
  const env = { PROVIDER_API_KEYS: 'key-b,key-c' };

  assert.equal(nextKey(provider, { env, now: 1000 }), 'key-a');
  assert.equal(nextKey(provider, { env, now: 1001 }), 'key-b');
  assert.equal(nextKey(provider, { env, now: 1002 }), 'key-c');
  assert.equal(nextKey(provider, { env, now: 1003 }), 'key-a');

  // The provider rate-limits key-b: it rests and the next key takes the call.
  const until = restKey(provider, 'key-b', { cooldownMs: 1000, now: 2000 });
  assert.equal(until, 3000);
  const status = poolStatus(provider, { env, now: 2000 });
  assert.deepEqual(status, { size: 3, ready: 2, resting: 1, nextInMs: 1000 });

  for (const now of [2001, 2002, 2003, 2004]) {
    assert.notEqual(nextKey(provider, { env, now }), 'key-b', `key-b was used while resting at ${now}`);
  }
  // After its cooldown the key is ready again; a key that answered is healthy.
  assert.equal(poolStatus(provider, { env, now: 3001 }).ready, 3);
  clearKey(provider, 'key-b');
  assert.deepEqual(poolStatus(provider, { env, now: 3001 }), { size: 3, ready: 3, resting: 0, nextInMs: 0 });

  // A key that keeps failing rests longer, but never for ever.
  restKey(provider, 'key-c', { cooldownMs: 1000, now: 4000 });
  restKey(provider, 'key-c', { cooldownMs: 1000, now: 4000 });
  assert.equal(poolStatus(provider, { env, now: 4000 }).nextInMs, 2000);
});

test('a key the provider refuses rests and the next key in the pool answers', async (t) => {
  resetPool();
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const key = String(req.headers.authorization || '').replace(/^Bearer /, '');
    seen.push(key);
    if (key === 'key-a') {
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'rate limited' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'answer from key-b' } }], usage: { total_tokens: 12 } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const previous = process.env.PROVIDER_API_KEYS;
  process.env.PROVIDER_API_KEYS = 'key-b';
  t.after(() => {
    if (previous === undefined) delete process.env.PROVIDER_API_KEYS;
    else process.env.PROVIDER_API_KEYS = previous;
  });

  const provider = { baseUrl: `http://127.0.0.1:${port}/v1`, model: 'stub-model', apiKey: 'key-a' };
  const result = await complete({ provider, system: 's', user: 'u' });
  assert.equal(result.text, 'answer from key-b');
  assert.deepEqual(seen, ['key-a', 'key-b']);
  const status = poolStatus(provider);
  assert.equal(status.size, 2);
  assert.equal(status.resting, 1);
  assert.equal(status.ready, 1);
});
