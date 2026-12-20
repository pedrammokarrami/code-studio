import crypto from 'node:crypto';

/**
 * AIFreeForever (https://aifreeforever.com): the factory's own free AI site.
 *
 * Every request takes the best, newest model the site offers for the work: the
 * site's own list (`GET /api/chat-models`) is read, the models it marks
 * available are ranked for the task's tier (simple, standard, complex), and the
 * best one — the newest in its family when the site lists several — is chosen.
 * The prompt is then put into the site's own chat (`POST /api/generate-ai-answer-*`
 * or `/api/chat`) and the answer is read back: a JSON answer, an SSE stream of
 * tokens, or a queued request (202 with a ticket, sent again with it).
 *
 * No key, no account and no subscription: the site is free and it is the
 * founder's own. Nothing is invented here — an answer the site does not give is
 * an explicit error, and a site that does not answer keeps the last list it gave.
 */

export const AIFREE_BASE = String(process.env.AIFREE_BASE_URL || 'https://aifreeforever.com').replace(/\/+$/, '');

/** The list of models is probed again after five minutes; a failed probe keeps the last list. */
const MODELS_MAX_AGE_MS = 5 * 60_000;
const CHAT_TIMEOUT_MS = 180_000;
const MAX_QUEUE_TRIES = 30;

export class AiFreeError extends Error {
  constructor(message, { status = null, retryable = true } = {}) {
    super(message);
    this.name = 'AiFreeError';
    this.status = status;
    this.retryable = retryable;
  }
}

const state = { models: [], at: 0, base: AIFREE_BASE, chatId: '' };

/**
 * The models the site's own list puts first for each kind of work, by the
 * names it uses on its "Best AI models" table (everyday questions, writing
 * and long documents, coding and reasoning). A family is named rather than one
 * exact model, so a newer one the site adds is taken without a change here;
 * the newest matched model wins, and with no match the newest model overall.
 */
const BEST_FOR = {
  simple: [
    /gpt[- ]?\d+(?:\.\d+)? luna/i,
    /gemini \d+(?:\.\d+)? flash/i,
    /gpt[- ]?\d+(?:\.\d+)?/i,
    /gemini \d+/i,
    /qwen ?\d/i,
    /claude haiku/i,
  ],
  standard: [
    /gpt[- ]?\d+(?:\.\d+)? astra/i,
    /gpt[- ]?\d+(?:\.\d+)?/i,
    /claude (?:sonnet|haiku) ?\d/i,
    /gemini \d+/i,
    /deepseek v?\d/i,
    /glm \d/i,
    /qwen ?\d/i,
    /kimi k\d/i,
  ],
  complex: [
    /claude (?:opus|fable)/i,
    /deepseek v?\d+(?:\.\d+)? pro/i,
    /deepseek v?\d/i,
    /gpt[- ]?\d+(?:\.\d+)? astra/i,
    /gpt[- ]?\d/i,
    /gemini \d+ carbon/i,
    /glm \d/i,
    /kimi k\d/i,
    /grok \d/i,
  ],
};

function cleanBase(base) {
  return String(base || AIFREE_BASE).replace(/\/+$/, '');
}

/** What a browser sends to the site's own API: the free API needs no key. */
function browserHeaders(base) {
  const site = cleanBase(base);
  return {
    'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    'accept-language': 'en-US,en;q=0.9',
    origin: site,
    referer: `${site}/chat`,
  };
}

function cleanModels(body, base) {
  const site = cleanBase(base);
  const known = new Map();
  for (const item of Array.isArray(body?.models) ? body.models : []) {
    const id = String(item?.id || '').trim();
    if (id) known.set(id, item);
  }
  const seen = new Set();
  const found = [];
  for (const page of Array.isArray(body?.pages) ? body.pages : []) {
    const id = String(page?.id || '').trim();
    const endpoint = String(page?.endpoint || '').trim();
    if (!id || !endpoint || page?.available === false || seen.has(id)) continue;
    const info = known.get(id) || null;
    if (info && info.available === false) continue;
    seen.add(id);
    const pageName = String(page?.page || '').trim();
    found.push({
      id,
      model: id,
      name: String(info?.name || page?.name || id).trim(),
      page: pageName,
      href: String(page?.href || (pageName ? `/chat/${pageName}` : '')).trim(),
      endpoint,
      baseUrl: site,
      available: true,
      why: String(info?.why || page?.why || 'page-route'),
    });
  }
  return found;
}

/**
 * Read the site's own list of chat models: every page the site marks available
 * with the endpoint it answers on. The list is kept for five minutes; a probe
 * that fails keeps the last list, and a site that answers with nothing gives an
 * empty list (an empty list never makes a model up).
 */
export async function probeAiFreeModels({ base = AIFREE_BASE, timeoutMs = 8000, now = Date.now() } = {}) {
  const site = cleanBase(base);
  let response;
  try {
    response = await fetch(`${site}/api/chat-models`, {
      headers: { accept: 'application/json', ...browserHeaders(site) },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch (error) {
    throw new AiFreeError(`aifreeforever is unreachable: ${error.message}`);
  }
  if (!response.ok) {
    throw new AiFreeError(`aifreeforever answered ${response.status}`, {
      status: response.status,
      retryable: response.status === 429 || response.status >= 500,
    });
  }
  const body = await response.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new AiFreeError('aifreeforever answered with a body that is not JSON.');
  state.models = cleanModels(body, site);
  state.at = now;
  state.base = site;
  return state.models;
}

/** The models already found by a probe. */
export function aiFreeModels() {
  return state.models;
}

/** Set the models (a test puts its own list here). */
export function setAiFreeModels(models = []) {
  state.models = (Array.isArray(models) ? models : [])
    .map((entry) => {
      const id = String(entry?.id || entry?.model || '').trim();
      const endpoint = String(entry?.endpoint || '/api/chat').trim();
      const baseUrl = cleanBase(entry?.baseUrl || state.base || AIFREE_BASE);
      const pageName = String(entry?.page || '').trim();
      return {
        id,
        model: id,
        name: String(entry?.name || id).trim(),
        page: pageName,
        href: String(entry?.href || (pageName ? `/chat/${pageName}` : '')).trim(),
        endpoint,
        baseUrl,
        available: true,
        why: String(entry?.why || 'test'),
      };
    })
    .filter((entry) => entry.id && entry.endpoint && entry.baseUrl);
  state.at = Date.now();
  return state.models;
}

/** Probe the site again when the list is old: one probe every five minutes at most. */
export async function ensureAiFreeModels({ maxAgeMs = MODELS_MAX_AGE_MS, now = Date.now(), ...options } = {}) {
  if (state.at && now - state.at < maxAgeMs) return state.models;
  return probeAiFreeModels(options);
}

/**
 * The version of a model's name (or its id when it has no name), newest last:
 * a version number is one or two digits (optionally with a minor) that is not a
 * parameter count ("20B", "120B") and not a four-digit date ("2502").
 */
function versionOf(model) {
  const pattern = /(?:^|[^\d])(?:v(?:ersion)?\.?\s*|r|k|m)?(\d{1,2})(?:\.(\d{1,2}))?(?![\dB])/i;
  const name = String(model?.name || '');
  const id = String(model?.id || '').replace(/[-_]/g, ' ');
  const fromName = name.match(pattern);
  const fromId = id.match(pattern);
  const date = String(`${model?.name || ''} ${model?.id || ''}`).match(/\b(1[0-2]\d{2})\b/);
  return [
    Number(fromName?.[1] ?? fromId?.[1] ?? 0) || 0,
    Number(fromName?.[2] ?? fromId?.[2] ?? 0) || 0,
    date ? Number(date[1]) : 0,
  ];
}

function compareVersions(a, b) {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] || 0) - (b[index] || 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * The best, newest model the site offers for this kind of work: the site's own
 * best list for the tier first, and the newest version inside it; with no
 * match, the newest model the site offers. Never a model the site marks off.
 */
export function pickAiFreeModel(tier = 'standard', models = state.models) {
  const list = (Array.isArray(models) ? models : [])
    .filter((model) => model && model.id && model.endpoint && model.available !== false);
  if (!list.length) return null;
  const patterns = BEST_FOR[tier] || BEST_FOR.standard;
  const scored = list.map((model) => {
    const text = `${model.name || ''} ${model.id || ''}`;
    const at = patterns.findIndex((pattern) => pattern.test(text));
    return { model, best: at === -1 ? patterns.length : at, version: versionOf(model) };
  });
  scored.sort((a, b) => a.best - b.best || compareVersions(b.version, a.version));
  const top = scored[0];
  return { ...top.model, best: top.best < patterns.length };
}

/** The maker family a model belongs to (claude, gpt, gemini…), from its name or id. */
function familyOf(model) {
  const text = `${model?.name || ''} ${model?.id || ''}`.toLowerCase();
  const families = ['claude', 'gpt', 'gemini', 'gemma', 'grok', 'deepseek', 'qwen', 'kimi', 'glm', 'llama', 'mistral', 'minimax', 'nemotron', 'amazon', 'seed', 'hy4', 'phi', 'command', 'granite', 'reka', 'inkling', 'mimo', 'nex', 'muse', 'pixtral'];
  for (const family of families) if (text.includes(family)) return family;
  return String(text).trim().split(/[\s-]/)[0] || 'unknown';
}

/**
 * The newest models the site offers, one per maker family first (so two
 * different makers and two different models), newest version first; a family
 * with nothing left is filled from the rest of the list.
 */
export function newestAiFreeModels(limit = 2) {
  const wanted = Math.max(1, Math.min(8, Number(limit) || 2));
  const list = (state.models || []).filter((model) => model && model.id && model.endpoint && model.available !== false);
  const ranked = list
    .map((model) => ({ model, version: versionOf(model), family: familyOf(model) }))
    .sort((a, b) => compareVersions(b.version, a.version));
  const picked = [];
  const seenModels = new Set();
  const seenFamilies = new Set();
  for (const entry of ranked) {
    if (picked.length >= wanted) break;
    if (seenFamilies.has(entry.family)) continue;
    seenFamilies.add(entry.family);
    seenModels.add(entry.model.id);
    picked.push(entry.model);
  }
  for (const entry of ranked) {
    if (picked.length >= wanted) break;
    if (seenModels.has(entry.model.id)) continue;
    seenModels.add(entry.model.id);
    picked.push(entry.model);
  }
  return picked;
}

/** A provider that talks to the site's chosen model, on top of what was configured. */
export function aiFreeProvider(tier = 'standard', base = {}) {
  const picked = pickAiFreeModel(tier);
  if (!picked) return null;
  const source = base || {};
  // The configured endpoint stays behind the site, for a call the site does not answer.
  const rest = source.baseUrl && source.model ? { ...source, aiff: false, aiffEndpoint: '' } : null;
  return {
    ...source,
    baseUrl: picked.baseUrl,
    model: picked.id,
    aiff: true,
    aiffEndpoint: picked.endpoint,
    apiKey: '',
    ...(rest ? { aiffFallback: rest } : {}),
  };
}

/** Forget the list the site gave (a test starts from a clean state). */
export function resetAiFree() {
  state.models = [];
  state.at = 0;
  state.base = AIFREE_BASE;
  state.chatId = '';
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiFreeError('aifreeforever was aborted.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    function onAbort() {
      clearTimeout(timer);
      reject(new AiFreeError('aifreeforever was aborted.'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function readNonce(base, { timeoutMs = CHAT_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
  try {
    const response = await fetchImpl(`${base}/api/chat-nonce`, {
      headers: { accept: 'application/json', ...browserHeaders(base) },
      signal: AbortSignal.timeout(Math.min(timeoutMs, 8000)),
      cache: 'no-store',
    });
    if (!response.ok) return '';
    const body = await response.json().catch(() => null);
    return String(body?.nonce || '');
  } catch {
    // The nonce is a proof of a typed prompt: no nonce is sent rather than a fake one.
    return '';
  }
}

/** The answer inside a JSON body, whichever field the site puts it in. */
function answerOf(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  try {
    const payload = JSON.parse(text);
    if (typeof payload === 'string') return payload.trim();
    for (const key of ['answer', 'text', 'content', 'markdown', 'message']) {
      if (typeof payload?.[key] === 'string' && payload[key].trim()) return payload[key].trim();
    }
    const choice = payload?.choices?.[0];
    if (typeof choice?.message?.content === 'string' && choice.message.content.trim()) return choice.message.content.trim();
    if (typeof payload?.data?.answer === 'string' && payload.data.answer.trim()) return payload.data.answer.trim();
    return '';
  } catch {
    return text;
  }
}

/** The answer streamed token by token as `data: {"token": "…"}` lines. */
function streamAnswer(raw) {
  let out = '';
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const part = JSON.parse(data);
      if (typeof part?.token === 'string') out += part.token;
      else if (typeof part?.delta === 'string') out += part.delta;
      else if (typeof part?.content === 'string') out += part.content;
      else if (typeof part?.answer === 'string') out += part.answer;
      else if (typeof part?.choices?.[0]?.delta?.content === 'string') out += part.choices[0].delta.content;
    } catch {
      // A keep-alive or comment line is skipped.
    }
  }
  return out.trim();
}

/** The site asking a new visitor to connect an email before it answers. */
function isEmailGate(text) {
  return /(?:connect|verify|confirm) your email|email confirmation|check your inbox/i.test(String(text || ''));
}

/**
 * Put the prompt into the site's own chat and take the answer back.
 *
 * The request carries the model the router chose, the prompt as the question,
 * the site's own tone and format defaults ("friendly", "paragraph"), the empty
 * conversation history and the interaction proof. A queued request (202 with a
 * `tk` ticket) is sent again with the ticket once the site says when; a JSON
 * answer and a streamed answer are both read. No key and no account are used,
 * and every failure is an error that says what the site answered.
 */
export async function askAiFree({
  baseUrl = state.base || AIFREE_BASE,
  endpoint = '/api/chat',
  model,
  prompt,
  history = [],
  timeoutMs = CHAT_TIMEOUT_MS,
  now = Date.now(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const base = cleanBase(baseUrl);
  const question = String(prompt || '').trim();
  const chosen = String(model || '').trim();
  if (!chosen) throw new AiFreeError('No aifreeforever model was chosen.', { retryable: false });
  if (!question) throw new AiFreeError('No prompt was given.', { retryable: false });
  const path = String(endpoint || '/api/chat');
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;
  const chatId = state.chatId || (state.chatId = `c_${crypto.randomBytes(8).toString('hex')}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const nonce = await readNonce(base, { timeoutMs, fetchImpl });
    const messages = (Array.isArray(history) ? history : [])
      .filter((entry) => entry && (entry.role === 'user' || entry.role === 'assistant') && typeof entry.content === 'string' && entry.content.trim())
      .slice(-20)
      .map((entry) => ({ role: entry.role, content: entry.content.slice(0, 12_000) }));
    let body = {
      model: chosen,
      question,
      tone: 'friendly',
      format: 'paragraph',
      file: null,
      conversationHistory: messages,
      interactionProof: {
        nonce,
        keystrokeCount: 0,
        pasteEvents: 1,
        totalTypingTime: 0,
        startTime: now,
        submitTime: now,
      },
      timeZone: 'UTC',
    };
    const sendOnce = async () => {
      for (let attempt = 0; attempt < MAX_QUEUE_TRIES; attempt += 1) {
        let response;
        try {
          response = await fetchImpl(url, {
            method: 'POST',
            headers: {
              ...browserHeaders(base),
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
              'x-chat-id': chatId,
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        } catch (error) {
          throw new AiFreeError(`aifreeforever is unreachable: ${error.message}`);
        }
        if (response.status === 202) {
          const queued = await response.json().catch(() => null);
          const ticket = String(queued?.tk || '');
          if (!ticket) throw new AiFreeError('aifreeforever queued the question without a ticket.', { status: 202 });
          body = { ...body, tk: ticket };
          await sleep(Math.max(0, Math.min(Number(queued?.ms) || 1500, 5000)), controller.signal);
          continue;
        }
        const raw = await response.text().catch(() => '');
        if (!response.ok) {
          throw new AiFreeError(`aifreeforever answered ${response.status}: ${raw.replace(/\s+/g, ' ').slice(0, 300)}`, {
            status: response.status,
            retryable: response.status === 429 || response.status >= 500,
          });
        }
        const type = String(response.headers.get('content-type') || '').toLowerCase();
        const answer = type.includes('text/event-stream') ? streamAnswer(raw) : answerOf(raw);
        if (!answer) throw new AiFreeError('aifreeforever answered with no text.', { status: response.status });
        return answer;
      }
      throw new AiFreeError('aifreeforever kept the question queued for too long.');
    };
    let answer = await sendOnce();
    // The site may ask a new visitor to connect an email before it answers:
    // its own "Not now" answer (`declineEmail`) is sent and the question is
    // asked again, so the free site still answers without an account.
    if (!body.declineEmail && isEmailGate(answer)) {
      body = { ...body, declineEmail: true };
      const next = await sendOnce().catch(() => '');
      if (next) answer = next;
    }
    if (isEmailGate(answer)) {
      throw new AiFreeError(
        `aifreeforever asked to connect an email before answering: ${String(answer).replace(/\s+/g, ' ').slice(0, 160)}`,
        { retryable: false },
      );
    }
    return answer;
  } finally {
    clearTimeout(timer);
  }
}
