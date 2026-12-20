import { clearKey, keysFor, nextKey, restKey } from './pool.js';
import { askAiFree } from './aifree.js';

/**
 * Provider adapter for any OpenAI-compatible chat-completions endpoint, and for
 * the factory's own free AI site (aifreeforever.com), whose chat is called
 * directly with no key.
 *
 * Nothing here assumes a specific vendor. freecode.sh or any other service is
 * used only through an endpoint and key the operator configures in Settings;
 * the factory never guesses at an undocumented API.
 */
export class ProviderError extends Error {
  constructor(message, { retryable = true, status = null, keyRefused = false } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.retryable = retryable;
    this.status = status;
    this.keyRefused = keyRefused;
  }
}

export function hasProvider(provider) {
  return Boolean(provider && provider.model && (provider.aiff || provider.baseUrl));
}

function endpoint(baseUrl) {
  const trimmed = String(baseUrl).replace(/\/+$/, '');
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`;
}

async function once(provider, key, body, { timeoutMs = 180000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(endpoint(provider.baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ model: provider.model, temperature: 0.2, ...body }),
      signal: controller.signal,
    });
  } catch (error) {
    throw new ProviderError(`Provider unreachable: ${error.message}`);
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    // A refused or rate-limited key rests in the pool and the next key takes
    // the call; a 5xx is the endpoint's own problem, not the key's.
    const keyRefused = response.status === 401 || response.status === 403 || response.status === 429;
    throw new ProviderError(`Provider answered ${response.status}: ${text.slice(0, 400)}`, {
      retryable,
      status: response.status,
      keyRefused,
    });
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ProviderError('Provider answered with a body that is not JSON.');
  }
  const message = payload?.choices?.[0]?.message;
  // Some endpoints answer with content parts instead of one string.
  const content = Array.isArray(message?.content)
    ? message.content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
    : message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new ProviderError('Provider answered without message content.');
  }
  return { text: content, usage: payload.usage || null };
}

async function post(provider, body, { timeoutMs = 180000 } = {}) {
  const keys = keysFor(provider);
  if (!keys.length) return once(provider, '', body, { timeoutMs });
  // Every key in the pool is tried in turn: one that the provider refuses or
  // rate-limits rests while the next key takes the call.
  let lastError = null;
  for (let attempt = 0; attempt < keys.length; attempt += 1) {
    const key = nextKey(provider);
    if (!key) break;
    try {
      const result = await once(provider, key, body, { timeoutMs });
      clearKey(provider, key);
      return result;
    } catch (error) {
      if (!error?.keyRefused) throw error;
      restKey(provider, key);
      lastError = error;
    }
  }
  throw lastError || new ProviderError('Every key in the token pool is resting. Try again later.');
}

export async function complete({ provider, system, user, maxTokens = 4000, timeoutMs = 180000 }) {
  if (!hasProvider(provider)) throw new ProviderError('No model provider is configured.', { retryable: false });
  if (provider.aiff) {
    // The founder's own free site: the prompt goes into its chat and the
    // answer comes back. No key is used and no key is sent.
    try {
      const text = await askAiFree({
        baseUrl: provider.baseUrl,
        endpoint: provider.aiffEndpoint || '/api/chat',
        model: provider.model,
        prompt: [String(system || '').trim(), String(user || '').trim()].filter(Boolean).join('\n\n'),
        history: provider.aiffHistory || [],
        timeoutMs,
      });
      return { text, usage: null };
    } catch (error) {
      // The configured endpoint behind the site takes the call when the site
      // did not answer; a fallback that also fails says both reasons.
      const fallback = provider.aiffFallback;
      if (fallback && hasProvider(fallback)) {
        try {
          return await post(
            fallback,
            {
              max_tokens: maxTokens,
              messages: [
                { role: 'system', content: system },
                { role: 'user', content: user },
              ],
            },
            { timeoutMs },
          );
        } catch (fallbackError) {
          throw new ProviderError(`aifreeforever: ${error.message}; fallback: ${fallbackError.message}`, {
            retryable: fallbackError.retryable !== false,
            status: fallbackError.status || null,
          });
        }
      }
      throw new ProviderError(`aifreeforever: ${error.message}`, {
        retryable: error.retryable !== false,
        status: error.status || null,
      });
    }
  }
  return post(
    provider,
    {
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    },
    { timeoutMs },
  );
}

export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  const start = candidate.search(/[[{]/);
  if (start === -1) throw new ProviderError('Provider answer contains no JSON.', { retryable: false });
  const slice = candidate.slice(start);
  const lastBrace = Math.max(slice.lastIndexOf('}'), slice.lastIndexOf(']'));
  const body = lastBrace === -1 ? slice : slice.slice(0, lastBrace + 1);
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new ProviderError(`Provider JSON did not parse: ${error.message}`, { retryable: false });
  }
}

export async function completeJson(options) {
  const { text, usage } = await complete(options);
  return { ...extractJson(text), _usage: usage };
}

/**
 * Ask the provider to implement one task and return a file map plus evidence.
 * The factory writes the files itself, so nothing generated by the model is ever
 * executed on the host implicitly.
 */
export async function generateFiles({ provider, task, context = [] }) {
  const { text, usage } = await complete({
    provider,
    maxTokens: 8000,
    system:
      'You are a coding agent inside an autonomous software factory. Implement exactly one task. ' +
      'Reuse existing packages and conventions from the context instead of introducing new frameworks. ' +
      'Answer with JSON only: {"summary": string, "files": {"relative/path": "complete file contents"}, "testCommand": string}. ' +
      'Every file you return is written verbatim, so it must be complete and runnable — no placeholders, no ellipses.',
    user: [
      `Task: ${task.title}`,
      `Objective: ${task.objective}`,
      `Expected outputs: ${(task.outputs || []).join(', ') || 'whatever the objective needs'}`,
      `Acceptance criteria:\n${(task.acceptance || []).map((item) => `- ${item}`).join('\n') || '- behaves as described'}`,
      `Existing files (do not rewrite them):\n${(task.inputs || []).join('\n') || '(none)'}`,
      context.length ? `Repository context:\n${context.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  });

  let payload;
  try {
    payload = extractJson(text);
  } catch (error) {
    throw new ProviderError(error.message, { retryable: false });
  }
  const files = payload?.files;
  if (!files || typeof files !== 'object' || !Object.keys(files).length) {
    throw new ProviderError('The coding agent returned no files.', { retryable: false });
  }
  for (const [filePath, contents] of Object.entries(files)) {
    if (typeof contents !== 'string') throw new ProviderError(`Agent returned non-text contents for ${filePath}.`, { retryable: false });
    if (filePath.includes('..')) throw new ProviderError(`Agent returned an unsafe path: ${filePath}`, { retryable: false });
  }
  return { files, summary: String(payload.summary || 'Implemented by the coding agent.'), testCommand: payload.testCommand || null, usage };
}
