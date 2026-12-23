/**
 * The AIGAMERIA Universal Free Token Vault adapter.
 *
 * When TOKEN_VAULT_BASE_URL and TOKEN_VAULT_PROJECT_KEY are set, the factory
 * asks the Vault instead of calling a provider directly: this project stores
 * no NVIDIA or DeepSeek key, chooses no model and implements no provider
 * fallback. It configures only the Vault base URL and its own project
 * credential; provider names, models and routing stay inside the Vault.
 */
import { ProviderError } from './agents/llm.js';

export function vaultConfig(env = process.env) {
  const baseUrl = String(env.TOKEN_VAULT_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const projectKey = String(env.TOKEN_VAULT_PROJECT_KEY || '').trim();
  const projectId = String(env.TOKEN_VAULT_PROJECT_ID || 'code-studio')
    .trim()
    .toLowerCase();
  return { baseUrl, projectKey, projectId, enabled: Boolean(baseUrl && projectKey && projectId) };
}

function vaultHeaders(vault, { idempotencyKey } = {}) {
  const headers = {
    authorization: `Bearer ${vault.projectKey}`,
    'content-type': 'application/json',
  };
  if (idempotencyKey) headers['idempotency-key'] = String(idempotencyKey);
  return headers;
}

async function callVault(vault, body, options = {}) {
  let response;
  try {
    response = await fetch(`${vault.baseUrl}/api/v1/token-vault/execute`, {
      method: 'POST',
      headers: vaultHeaders(vault, options),
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new ProviderError(`Token Vault unreachable: ${error.message}`);
  }
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  return { response, payload };
}

/** The public request body of one chat task; no model or provider is named. */
export function vaultRequestBody({ vault, system, user, maxTokens = 4000, task = 'chat', preferences = [] }) {
  const input = [system, user].filter(Boolean).join('\n\n');
  const body = {
    project_id: vault.projectId,
    task,
    input,
    generation_parameters: {
      max_tokens: Math.max(16, Math.min(4096, Number(maxTokens) || 4000)),
    },
  };
  if (preferences.length) body.model_preferences = preferences;
  return body;
}

export async function completeWithVault({
  vault,
  system,
  user,
  maxTokens = 4000,
  task = 'chat',
  preferences = [],
  idempotencyKey,
} = {}) {
  if (!vault || !vault.enabled) {
    throw new ProviderError('The Token Vault is not configured.', { retryable: false });
  }
  const body = vaultRequestBody({ vault, system, user, maxTokens, task, preferences });
  const { response, payload } = await callVault(vault, body, { idempotencyKey });
  if (!response.ok || !payload || payload.status !== 'ok') {
    const code = (payload && payload.error_code) || `http_${response.status}`;
    const retryable = response.status === 429 || response.status >= 500;
    throw new ProviderError(`Token Vault refused the request: ${code}`, { retryable });
  }
  const result = payload.result && typeof payload.result === 'object' ? payload.result : {};
  const text = typeof result.text === 'string' ? result.text : '';
  if (!text.trim()) {
    throw new ProviderError('The Token Vault answered without visible text.', { retryable: false });
  }
  return { text, usage: payload.usage_metadata || null, requestId: payload.request_id || null };
}

/** The Vault's sanitized availability for this project (no provider names). */
export async function vaultStatus(vault) {
  if (!vault || !vault.enabled) return { configured: false };
  const response = await fetch(
    `${vault.baseUrl}/api/v1/token-vault/status?project_id=${encodeURIComponent(vault.projectId)}`,
    { headers: { authorization: `Bearer ${vault.projectKey}`, accept: 'application/json' } },
  );
  const payload = await response.json().catch(() => null);
  return { configured: true, ok: response.ok, status: payload && payload.status, errorCode: payload && payload.error_code };
}
