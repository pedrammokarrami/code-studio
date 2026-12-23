import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { complete, ProviderError } from '../server/agents/llm.js';
import { completeWithVault, vaultConfig, vaultRequestBody } from '../server/token-vault.js';

const ENV_NAMES = [
  'TOKEN_VAULT_BASE_URL',
  'TOKEN_VAULT_PROJECT_KEY',
  'TOKEN_VAULT_PROJECT_ID',
  'PETROS_BASE_URL',
  'PETROS_API_KEY',
  'PETROS_MODEL',
];

function withEnv(values) {
  const previous = {};
  for (const name of ENV_NAMES) {
    previous[name] = process.env[name];
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  }
  return () => {
    for (const name of ENV_NAMES) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  };
}

async function startStub(handler) {
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    const result = handler({ request, body });
    const payload = JSON.stringify(result.body);
    response.writeHead(result.status, { 'content-type': 'application/json' });
    response.end(payload);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return { server, url: `http://127.0.0.1:${address.port}` };
}

test('vaultConfig reads only the three TOKEN_VAULT values and needs base URL and key', () => {
  const configured = vaultConfig({
    TOKEN_VAULT_BASE_URL: 'https://vault.example/',
    TOKEN_VAULT_PROJECT_KEY: 'tva_project_credential',
    TOKEN_VAULT_PROJECT_ID: 'code-studio',
    PROVIDER_API_KEY: 'not-read-here',
  });
  assert.equal(configured.enabled, true);
  assert.equal(configured.baseUrl, 'https://vault.example');
  assert.equal(configured.projectId, 'code-studio');
  assert.equal(configured.projectKey, 'tva_project_credential');
  assert.equal(vaultConfig({ TOKEN_VAULT_BASE_URL: 'https://vault.example' }).enabled, false);
  assert.equal(vaultConfig({ TOKEN_VAULT_PROJECT_KEY: 'tva_only' }).enabled, false);
  assert.equal(vaultConfig({}).enabled, false);
});

test('the Vault request body names no model or provider', () => {
  const body = vaultRequestBody({
    vault: { projectId: 'code-studio' },
    system: 'system words',
    user: 'user words',
    maxTokens: 128,
    preferences: ['fast'],
  });
  assert.deepEqual(body, {
    project_id: 'code-studio',
    task: 'chat',
    input: 'system words\n\nuser words',
    generation_parameters: { max_tokens: 128 },
    model_preferences: ['fast'],
  });
  assert.equal(JSON.stringify(body).toLowerCase().includes('nvidia'), false);
  assert.equal(JSON.stringify(body).toLowerCase().includes('model"'), false);
});

test('complete() asks Petros Token Pools first when it is configured', async () => {
  const seen = [];
  const stub = await startStub(({ request, body }) => {
    seen.push({ method: request.method, url: request.url, headers: request.headers, body });
    return {
      status: 200,
      body: {
        choices: [{ message: { role: 'assistant', content: 'answer from petros' } }],
        usage: { prompt_tokens: 7, completion_tokens: 4, total_tokens: 11 },
      },
    };
  });
  const restore = withEnv({
    PETROS_BASE_URL: stub.url,
    PETROS_API_KEY: 'pk_live_code_studio_test',
    TOKEN_VAULT_BASE_URL: 'http://127.0.0.1:9',
    TOKEN_VAULT_PROJECT_KEY: 'tva_should_not_be_called',
  });
  try {
    const answer = await complete({
      provider: { baseUrl: '', model: '', apiKey: '' },
      system: 'system line',
      user: 'user line',
      maxTokens: 96,
    });
    assert.equal(answer.text, 'answer from petros');
    assert.equal(answer.usage.total_tokens, 11);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].method, 'POST');
    assert.equal(seen[0].url, '/v1/chat/completions');
    assert.equal(seen[0].headers.authorization, 'Bearer pk_live_code_studio_test');
    assert.equal(seen[0].body.model, 'petros-auto');
    assert.equal(seen[0].body.max_tokens, 96);
    assert.equal(seen[0].body.messages[0].role, 'system');
    assert.equal(seen[0].body.messages[1].content, 'user line');
  } finally {
    restore();
    stub.server.close();
  }
});

test('complete() asks the Token Vault with only the project credential when configured', async () => {
  const seen = [];
  const stub = await startStub(({ request, body }) => {
    seen.push({ method: request.method, url: request.url, headers: request.headers, body });
    return {
      status: 200,
      body: {
        request_id: 'req_stub_1',
        status: 'ok',
        result: { text: 'answer from the vault', visible_chars: 20, reasoning_only: false, finish_reason: 'stop' },
        usage_metadata: { prompt_tokens: 9, completion_tokens: 5, reasoning_tokens: 0, cached_tokens: 0, total_tokens: 14 },
      },
    };
  });
  const restore = withEnv({
    TOKEN_VAULT_BASE_URL: stub.url,
    TOKEN_VAULT_PROJECT_KEY: 'tva_code_studio_credential',
    TOKEN_VAULT_PROJECT_ID: 'code-studio',
  });
  try {
    const answer = await complete({
      provider: { baseUrl: '', model: '', apiKey: '' },
      system: 'system line',
      user: 'user line',
      maxTokens: 96,
    });
    assert.equal(answer.text, 'answer from the vault');
    assert.equal(answer.usage.total_tokens, 14);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].method, 'POST');
    assert.equal(seen[0].url, '/api/v1/token-vault/execute');
    assert.equal(seen[0].headers.authorization, 'Bearer tva_code_studio_credential');
    assert.equal(seen[0].body.project_id, 'code-studio');
    assert.equal(seen[0].body.task, 'chat');
    assert.equal(seen[0].body.input, 'system line\n\nuser line');
    assert.deepEqual(seen[0].body.generation_parameters, { max_tokens: 96 });
    assert.equal('model' in seen[0].body, false);
  } finally {
    restore();
    stub.server.close();
  }
});

test('the Vault refusal carries its sanitized code and only 429/5xx are retryable', async () => {
  let status = 429;
  let code = 'rate_limited';
  const stub = await startStub(() => ({
    status,
    body: { request_id: 'req_stub_2', status: 'error', result: null, usage_metadata: {}, error_code: code },
  }));
  const vault = {
    enabled: true,
    baseUrl: stub.url,
    projectKey: 'tva_code_studio_credential',
    projectId: 'code-studio',
  };
  try {
    await assert.rejects(
      () => completeWithVault({ vault, system: 's', user: 'u', maxTokens: 64 }),
      (error) => {
        assert.ok(error instanceof ProviderError);
        assert.match(error.message, /rate_limited/);
        assert.equal(error.retryable, true);
        return true;
      },
    );
    status = 401;
    code = 'credential_invalid';
    await assert.rejects(
      () => completeWithVault({ vault, system: 's', user: 'u', maxTokens: 64 }),
      (error) => {
        assert.ok(error instanceof ProviderError);
        assert.match(error.message, /credential_invalid/);
        assert.equal(error.retryable, false);
        return true;
      },
    );
  } finally {
    stub.server.close();
  }
});

test('the direct OpenAI-compatible provider still works when the Vault is not configured', async () => {
  const seen = [];
  const stub = await startStub(({ request, body }) => {
    seen.push({ url: request.url, headers: request.headers, body });
    return {
      status: 200,
      body: {
        choices: [{ message: { role: 'assistant', content: 'direct answer' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
      },
    };
  });
  const restore = withEnv({});
  try {
    const answer = await complete({
      provider: { baseUrl: stub.url, model: 'direct-model', apiKey: 'direct-key' },
      system: 'system line',
      user: 'user line',
      maxTokens: 64,
    });
    assert.equal(answer.text, 'direct answer');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/chat/completions');
    assert.equal(seen[0].headers.authorization, 'Bearer direct-key');
    assert.equal(seen[0].body.model, 'direct-model');
  } finally {
    restore();
    stub.server.close();
  }
});
