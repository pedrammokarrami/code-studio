import { truncate } from '../util.js';

/**
 * Reverse API engineer, inside the chat router.
 *
 * Same idea as reverse-api-engineer: read a site's own pages and scripts, find
 * the JSON endpoints the site itself calls, probe them, infer the response
 * types and keep a callable client per site. A site that has no public API then
 * becomes usable from the chat, with no browser, no key and no dependency:
 * Node's own fetch does the network and the router only reports real results.
 */

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
];

const STATIC_SUFFIXES = [
  '.js', '.mjs', '.css', '.map', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp',
  '.ico', '.woff', '.woff2', '.ttf', '.eot', '.mp4', '.webm', '.mp3', '.pdf', '.wasm',
];
const NOISE_HINTS = [
  'google-analytics', 'googletagmanager', 'doubleclick', '/analytics', '/collect', '/pixel',
  '/beacon', '/gtag', '/hotjar', 'sentry', 'clarity.ms', 'intercom', 'facebook.net', '/cdn-cgi/',
];
const ENDPOINT_HINTS = [
  '/api', '/graphql', '/wp-json', '/rest/', '/v1/', '/v2/', '/v3/', '/_next/data/',
  '/feed', '/rss', '/atom', '/search', '/query', '.json',
];
const CHAT_PATH_HINTS = [
  'chat', 'completion', 'generate', 'ask', 'prompt', 'message', 'converse', 'reply', 'stream',
];
const PROMPT_BODY_KEYS = [
  'message', 'messages', 'prompt', 'query', 'q', 'input', 'text', 'content', 'question',
  'search', 'term', 'keyword', 'user_input',
];
const PROMPT_QUERY_KEYS = ['q', 'query', 'prompt', 'message', 'search', 'term', 'keyword', 'input', 'text'];
const TEXT_RESPONSE_KEYS = [
  'reply', 'answer', 'response', 'text', 'content', 'message', 'output', 'completion',
  'result', 'data', 'generations', 'candidates', 'choices',
];
const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue',
  'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import',
  'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while',
  'with', 'yield',
]);
const TTL_MS = 6 * 60 * 60 * 1000;
const specs = new Map();

const FETCH_RE = /fetch\(\s*["'`]([^"'`]+)["'`]\s*(?:,\s*\{([\s\S]{0,400}?)\})?\s*\)/g;
const AXIOS_WRITE_RE = /axios\.(?:post|put|patch)\(\s*["'`]([^"'`]+)["'`]\s*(?:,\s*\{([\s\S]{0,400}?)\})?/g;
const AXIOS_READ_RE = /axios\.(?:get|delete)\(\s*["'`]([^"'`]+)["'`]/g;
const METHOD_RE = /method\s*:\s*["'`](GET|POST|PUT|PATCH|DELETE)["'`]/i;
const BODY_OBJECT_RE = /JSON\.stringify\(\s*\{([\s\S]{0,400}?)\}\s*\)/;
const BODY_KEY_RE = /["']?([A-Za-z_][A-Za-z0-9_]*)["']?\s*:/g;
const QUOTED_RE = /["'`]([^"'`\s]{2,300})["'`]/g;

function collapse(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function decodeEntities(value = '') {
  return String(value).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, name) => {
    const key = name.toLowerCase();
    if (key === 'amp') return '&';
    if (key === 'lt') return '<';
    if (key === 'gt') return '>';
    if (key === 'quot') return '"';
    if (key === 'apos') return "'";
    if (key === 'nbsp') return ' ';
    const code = key.startsWith('#x')
      ? Number.parseInt(key.slice(2), 16)
      : key.startsWith('#')
        ? Number.parseInt(key.slice(1), 10)
        : Number.NaN;
    return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : whole;
  });
}

function parseAttributes(source = '') {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = re.exec(source))) {
    attrs[match[1].toLowerCase()] = decodeEntities(match[3] ?? match[4] ?? match[5] ?? '');
  }
  return attrs;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Only an http(s) site without credentials in its address is read. */
export function validateSite(url) {
  const value = String(url || '').trim();
  if (!value) return { ok: false, reason: 'A site URL is required.' };
  if (value.length > 500) return { ok: false, reason: 'A site URL cannot be longer than 500 characters.' };
  if (!/^https?:\/\//i.test(value)) return { ok: false, reason: 'Only http:// or https:// sites are read.' };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, reason: `"${value}" is not a URL.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'A site URL cannot carry a user name or a password.' };
  }
  parsed.hash = '';
  const host = parsed.hostname.toLowerCase();
  return {
    ok: true,
    url: parsed.toString(),
    host: host.startsWith('www.') ? host.slice(4) : host,
    origin: parsed.origin,
  };
}

function hostKey(url) {
  try {
    const parsed = url instanceof URL ? url : new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return '';
  }
}

function requestHeaders(accept, url) {
  let origin = '';
  try {
    origin = new URL(url).origin;
  } catch {
    origin = '';
  }
  return {
    'user-agent': USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)],
    accept,
    'accept-language': 'en-US,en;q=0.9',
    'cache-control': 'no-cache',
    ...(origin ? { origin, referer: url } : {}),
  };
}

async function fetchWithTimeout(url, options = {}, { fetchImpl = fetch, timeoutMs } = {}) {
  const limit = clamp(Number(timeoutMs) || 8000, 1000, 30000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limit);
  try {
    return await fetchImpl(url, { redirect: 'follow', ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function hasStaticSuffix(path = '') {
  const lower = String(path).toLowerCase();
  return STATIC_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function looksLikeEndpoint(raw) {
  const value = String(raw || '').trim();
  if (value.length < 2 || value.length > 300) return false;
  if (/^(?:mailto:|javascript:|tel:|#|data:|blob:)/i.test(value)) return false;
  let parsed;
  try {
    if (/^(?:https?:)?\/\//i.test(value)) parsed = new URL(value.startsWith('//') ? `https:${value}` : value);
    else if (value.startsWith('/')) parsed = new URL(value, 'https://placeholder.invalid');
    else return false;
  } catch {
    return false;
  }
  const path = parsed.pathname.toLowerCase();
  if (!path || path === '/') return false;
  if (/\s/.test(path)) return false;
  if (hasStaticSuffix(path)) return false;
  const haystack = `${path}?${parsed.search.replace(/^\?/, '')}`.toLowerCase();
  if (NOISE_HINTS.some((hint) => haystack.includes(hint))) return false;
  return ENDPOINT_HINTS.some((hint) => path.includes(hint));
}

function resolveUrl(raw, baseUrl) {
  let value = String(raw || '').trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!value) return '';
  if (value.startsWith('//')) value = `https:${value}`;
  value = value.replace(/\$\{[^}]+\}/g, '1').replace(/\{[^}]+\}/g, '1');
  try {
    const resolved = new URL(value, baseUrl);
    if (!/^https?:$/.test(resolved.protocol)) return '';
    resolved.hash = '';
    return resolved.toString();
  } catch {
    return '';
  }
}

function sameSite(url, host) {
  return hostKey(url) === host;
}

function queryKeys(url) {
  try {
    return [...new URL(url).searchParams.keys()];
  } catch {
    return [];
  }
}

function scanText(text, baseUrl, source) {
  const found = [];
  const value = String(text || '');
  if (!value) return found;
  if (source === 'inline-script' || source === 'script-bundle') {
    found.push(...detectCalls(value, baseUrl, source));
  }
  const score = source === 'inline-script' ? 4 : source === 'script-bundle' ? 3 : 2;
  QUOTED_RE.lastIndex = 0;
  let match;
  let examined = 0;
  while ((match = QUOTED_RE.exec(value)) && examined < 2500 && found.length < 80) {
    examined += 1;
    const raw = match[1];
    if (!looksLikeEndpoint(raw)) continue;
    const resolved = resolveUrl(raw, baseUrl);
    if (!resolved) continue;
    found.push({
      url: resolved,
      method: 'GET',
      source,
      score,
      bodyKeys: [],
      queryKeys: queryKeys(resolved),
    });
  }
  return found;
}

function detectCalls(text, baseUrl, source) {
  const found = [];
  const value = String(text || '');
  const patterns = [
    { re: AXIOS_WRITE_RE, method: 'POST' },
    { re: AXIOS_READ_RE, method: 'GET' },
    { re: FETCH_RE, method: 'GET' },
  ];
  for (const { re, method: defaultMethod } of patterns) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(value))) {
      const rawUrl = String(match[1] || '').trim();
      if (!rawUrl || !looksLikeEndpoint(rawUrl)) continue;
      const options = String(match[2] || '');
      let method = defaultMethod;
      const methodMatch = METHOD_RE.exec(options);
      if (methodMatch) method = methodMatch[1].toUpperCase();
      const resolved = resolveUrl(rawUrl, baseUrl);
      if (!resolved) continue;
      const bodyKeys = [];
      if (method !== 'GET') {
        const bodyMatch = BODY_OBJECT_RE.exec(options);
        const scope = bodyMatch ? bodyMatch[1] : options;
        BODY_KEY_RE.lastIndex = 0;
        let keyMatch;
        while ((keyMatch = BODY_KEY_RE.exec(scope)) && bodyKeys.length < 20) {
          if (!bodyKeys.includes(keyMatch[1])) bodyKeys.push(keyMatch[1]);
        }
      }
      let score = method !== 'GET' ? 5 : 4.5;
      if (CHAT_PATH_HINTS.some((hint) => resolved.toLowerCase().includes(hint))) score += 1.5;
      if (bodyKeys.some((key) => PROMPT_BODY_KEYS.includes(key))) score += 1;
      found.push({
        url: resolved,
        method,
        source: `${source}-call`,
        score,
        bodyKeys,
        queryKeys: queryKeys(resolved),
      });
    }
  }
  return found;
}

function scanJson(data, baseUrl, source) {
  const found = [];
  const seen = new Set();
  let visited = 0;
  const walk = (value, depth) => {
    if (depth > 6 || visited > 600 || found.length >= 60) return;
    visited += 1;
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 40)) walk(item, depth + 1);
      return;
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) walk(item, depth + 1);
      return;
    }
    if (typeof value !== 'string' || !looksLikeEndpoint(value)) return;
    const resolved = resolveUrl(value, baseUrl);
    if (!resolved || seen.has(resolved)) return;
    seen.add(resolved);
    found.push({
      url: resolved,
      method: 'GET',
      source,
      score: 3,
      bodyKeys: [],
      queryKeys: queryKeys(resolved),
    });
  };
  walk(data, 0);
  return found;
}

function discover(html, baseUrl, headers) {
  const candidates = [];
  const scriptUrls = [];
  const baseHost = hostKey(baseUrl);
  const add = (rawUrl, extra = {}) => {
    const resolved = resolveUrl(rawUrl, baseUrl);
    if (!resolved) return;
    candidates.push({
      url: resolved,
      method: extra.method || 'GET',
      source: extra.source || '',
      score: extra.score ?? 1,
      bodyKeys: extra.bodyKeys || [],
      queryKeys: extra.queryKeys || queryKeys(resolved),
    });
  };

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let scriptMatch;
  while ((scriptMatch = scriptRe.exec(html))) {
    const attrs = parseAttributes(scriptMatch[1]);
    const src = String(attrs.src || '').trim();
    if (src) {
      const resolved = resolveUrl(src, baseUrl);
      if (resolved && sameSite(resolved, baseHost) && !scriptUrls.includes(resolved)) scriptUrls.push(resolved);
      continue;
    }
    const text = scriptMatch[2] || '';
    if (!text.trim()) continue;
    const id = String(attrs.id || '').toLowerCase();
    const type = String(attrs.type || '').toLowerCase();
    if (id === '__next_data__' || type.includes('application/json') || type.includes('ld+json')) {
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      if (data !== null) {
        if (id === '__next_data__' && data && typeof data === 'object') {
          const build = String(data.buildId || '').trim();
          const page = String(data.page || '/').trim() || '/';
          if (build) {
            const route = page === '/' || page === '' ? '/index' : page.replace(/\/+$/, '');
            add(`/_next/data/${build}${route}.json`, { source: 'next-data', score: 6.5 });
          }
        }
        candidates.push(...scanJson(data, baseUrl, 'embedded-json'));
        continue;
      }
    }
    candidates.push(...scanText(text, baseUrl, 'inline-script'));
  }

  const linkRe = /<link\b([^>]*)>/gi;
  let linkMatch;
  while ((linkMatch = linkRe.exec(html))) {
    const attrs = parseAttributes(linkMatch[1]);
    const href = String(attrs.href || '').trim();
    if (!href) continue;
    const rel = String(attrs.rel || '').toLowerCase();
    const type = String(attrs.type || '').toLowerCase();
    if (rel.includes('https://api.w.org/') || href.includes('wp-json')) {
      add(href, { source: 'wp-json', score: 7 });
    } else if (rel.includes('alternate') && /(json|rss|atom|xml)/.test(type)) {
      add(href, { source: 'link-feed', score: 5.5 });
    }
  }

  const linkHeader = String(headers?.get?.('link') || '');
  for (const match of linkHeader.matchAll(/<([^>]+)>\s*;\s*rel="([^"]+)"/g)) {
    if (match[2].includes('api.w.org') || match[1].includes('wp-json')) {
      add(match[1], { source: 'link-header', score: 7 });
    }
  }

  const lowerHtml = html.slice(0, 400_000).toLowerCase();
  if (lowerHtml.includes('wp-content') || lowerHtml.includes('wp-json') || lowerHtml.includes('content="wordpress')) {
    add('/wp-json/', { source: 'well-known', score: 5 });
  }
  if (lowerHtml.includes('graphql')) add('/graphql', { source: 'well-known', score: 4.5 });
  candidates.push(...scanText(html.slice(0, 400_000), baseUrl, 'page'));
  return { candidates, scriptUrls };
}

function dedupeCandidates(candidates, host) {
  const ranked = [...candidates].sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
  const seen = new Set();
  const out = [];
  for (const item of ranked) {
    let parsed;
    try {
      parsed = new URL(item.url);
    } catch {
      continue;
    }
    if (!sameSite(item.url, host)) continue;
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    if (path === '/' && (item.source === 'page' || item.source === 'inline-script')) continue;
    const key = `${item.method} ${path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function countItems(data) {
  if (Array.isArray(data)) return data.length;
  if (data && typeof data === 'object') return Object.keys(data).length;
  return 0;
}

function inferSchema(value, depth = 0) {
  if (depth >= 4) return { type: 'unknown' };
  if (value === null || value === undefined) return { type: 'null' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' };
  if (typeof value === 'string') return { type: 'string' };
  if (Array.isArray(value)) {
    let items = { type: 'unknown' };
    for (const entry of value.slice(0, 3)) {
      if (entry !== null && entry !== undefined) {
        items = inferSchema(entry, depth + 1);
        break;
      }
    }
    return { type: 'array', items };
  }
  if (typeof value === 'object') {
    const fields = {};
    for (const key of Object.keys(value).slice(0, 40)) fields[key] = inferSchema(value[key], depth + 1);
    return { type: 'object', fields };
  }
  return { type: 'unknown' };
}

function sampleText(value) {
  if (typeof value === 'string') return value.slice(0, 800);
  try {
    return truncate(JSON.stringify(value), 800);
  } catch {
    return truncate(String(value), 800);
  }
}

function responseRank(candidate, path, kind, data) {
  const lower = path.toLowerCase();
  let score = 10 + candidate.score;
  if (kind === 'json') score += 3;
  const count = countItems(data);
  if (count) score += Math.min(2, 0.2 * count);
  if (['/api', '/graphql', '/wp-json', '.json'].some((hint) => lower.includes(hint))) score += 2;
  if (CHAT_PATH_HINTS.some((hint) => lower.includes(hint))) score += 1;
  if (['next-data', 'wp-json', 'link-header'].includes(candidate.source)) score += 1;
  if (queryKeys(candidate.url).length) score -= 0.2;
  return score;
}

async function endpointFromResponse(candidate, url, response) {
  const rawText = await response.text();
  const raw = rawText.length > 2_000_000 ? rawText.slice(0, 2_000_000) : rawText;
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  let data = null;
  let kind = '';
  if (contentType.includes('json') || /^[\[{]/.test(raw.trim())) {
    try {
      data = JSON.parse(raw);
      kind = 'json';
    } catch {
      data = null;
    }
  }
  if (!kind && (/(?:xml|rss|atom)/.test(contentType) || raw.trim().startsWith('<?xml'))) {
    if (raw.trim().length >= 40) kind = 'xml';
  }
  if (!kind) return null;
  const parsed = new URL(url);
  const path = parsed.pathname || '/';
  return {
    id: '',
    name: `${candidate.method} ${path}`,
    method: candidate.method,
    url,
    path,
    query: [...new Set(queryKeys(url))].sort(),
    kind,
    status: response.status,
    contentType: contentType.split(';')[0].trim(),
    authRequired: false,
    verified: true,
    source: candidate.source,
    count: countItems(data),
    schema: kind === 'json' ? inferSchema(data) : { type: 'string' },
    sample: sampleText(data !== null ? data : raw),
    rank: responseRank(candidate, path, kind, data),
  };
}

async function probeCandidate(candidate, options) {
  let authRequired = false;
  const urls = [candidate.url];
  try {
    const bare = new URL(candidate.url);
    bare.search = '';
    if (bare.toString() !== candidate.url) urls.push(bare.toString());
  } catch {
    // keep the one URL
  }
  for (const url of urls) {
    try {
      const response = await fetchWithTimeout(
        url,
        { headers: requestHeaders('application/json,text/plain;q=0.9,*/*;q=0.5', url) },
        options,
      );
      if (response.status === 401 || response.status === 403) authRequired = true;
      if (!response.ok) continue;
      const endpoint = await endpointFromResponse(candidate, url, response);
      if (endpoint) {
        endpoint.verified = true;
        return { endpoint, authRequired };
      }
      return { endpoint: null, authRequired };
    } catch {
      return { endpoint: null, authRequired };
    }
  }
  return { endpoint: null, authRequired };
}

function detectedEndpoint(candidate) {
  const path = new URL(candidate.url).pathname || '/';
  return {
    id: '',
    name: `${candidate.method} ${path}`,
    method: candidate.method,
    url: candidate.url,
    path,
    query: [...new Set(candidate.queryKeys || [])].sort(),
    kind: 'detected',
    status: null,
    contentType: '',
    authRequired: false,
    verified: false,
    source: candidate.source,
    bodyKeys: [...(candidate.bodyKeys || [])],
    promptKey: promptKey(candidate.bodyKeys || [], candidate.queryKeys || []),
    count: 0,
    schema: {},
    sample: '',
    rank: candidate.score + 2,
  };
}

function isCallCandidate(candidate) {
  const path = new URL(candidate.url).pathname.toLowerCase();
  if ((candidate.bodyKeys || []).some((key) => PROMPT_BODY_KEYS.includes(key))) return true;
  return CHAT_PATH_HINTS.some((hint) => path.includes(hint));
}

function promptKey(bodyKeys = [], queryKeysList = []) {
  for (const key of PROMPT_BODY_KEYS) if (bodyKeys.includes(key)) return key;
  for (const key of PROMPT_QUERY_KEYS) if (queryKeysList.includes(key)) return key;
  return bodyKeys.length ? 'message' : 'q';
}

function endpointId(method, path) {
  const cleaned = String(path || '/').replace(/\$\{[^}]+\}|\{[^}]+\}/g, '');
  let slug = cleaned.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_').toLowerCase();
  slug = slug || 'root';
  let identifier = `${String(method || 'GET').toLowerCase()}_${slug}`;
  if (!/^[a-zA-Z]/.test(identifier)) identifier = `call_${identifier}`;
  return identifier.slice(0, 60);
}

function uniqueId(base, used) {
  let candidate = base;
  let index = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${index}`;
    index += 1;
  }
  used.add(candidate);
  return candidate;
}

function pickChat(endpoints) {
  let best = null;
  let bestScore = 0;
  for (const endpoint of endpoints) {
    const path = String(endpoint.path || '').toLowerCase();
    const method = String(endpoint.method || 'GET').toUpperCase();
    const bodyKeys = endpoint.bodyKeys || [];
    const queryKeysList = endpoint.query || [];
    const key = String(endpoint.promptKey || promptKey(bodyKeys, queryKeysList));
    const chatLike = CHAT_PATH_HINTS.some((hint) => path.includes(hint));
    if (!chatLike && !(method !== 'GET' && bodyKeys.some((item) => PROMPT_BODY_KEYS.includes(item)))) continue;
    let score = 0;
    if (method !== 'GET') score += 3;
    if (chatLike) score += 4;
    if (key) score += 2;
    if (endpoint.verified) score += 1;
    if (score > bestScore) {
      best = endpoint;
      bestScore = score;
    }
  }
  if (!best) return null;
  return {
    endpoint: best.id,
    method: best.method,
    path: best.path,
    promptKey: String(best.promptKey || promptKey(best.bodyKeys || [], best.query || [])),
  };
}

function tryJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractText(value, depth = 0) {
  if (depth > 6) return '';
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return '';
  if (Array.isArray(value)) {
    return value
      .slice(0, 5)
      .map((item) => extractText(item, depth + 1))
      .filter(Boolean)
      .join('\n')
      .slice(0, 8000);
  }
  for (const key of TEXT_RESPONSE_KEYS) {
    if (!(key in value)) continue;
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    if (candidate && typeof candidate === 'object') {
      const text = extractText(candidate, depth + 1);
      if (text) return text;
    }
  }
  for (const nested of Object.values(value)) {
    if (nested && typeof nested === 'object') {
      const text = extractText(nested, depth + 1);
      if (text) return text;
    }
  }
  return '';
}

function sseText(raw) {
  const pieces = [];
  for (const line of String(raw || '').split(/\r?\n/)) {
    const stripped = line.trim();
    if (!stripped.startsWith('data:')) continue;
    const payload = stripped.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    const event = tryJson(payload);
    if (event === null) continue;
    const text = extractText(event);
    if (text) pieces.push(text);
  }
  return pieces.join('').slice(0, 8000);
}

async function discoverSite(startUrl, host, options = {}) {
  const origin = new URL(startUrl).origin;
  const errors = [];
  const spec = {
    kind: 'failed',
    ok: false,
    site: host,
    origin,
    startUrl,
    title: '',
    learnedAt: new Date().toISOString(),
    auth: { required: false, cookies: false },
    endpoints: [],
    chat: null,
    probed: 0,
    candidates: 0,
    errors,
  };
  const fetchImpl = options.fetchImpl || fetch;
  const requestOptions = { fetchImpl, timeoutMs: options.timeoutMs };
  let response;
  try {
    response = await fetchWithTimeout(
      startUrl,
      { headers: requestHeaders('text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', startUrl) },
      requestOptions,
    );
  } catch (error) {
    const reason = error.name === 'AbortError' ? 'it did not answer in time' : error.message;
    spec.error = `Could not reach the site: ${reason}`;
    errors.push(reason);
    return spec;
  }
  if (!response.ok) {
    spec.error = `The site answered HTTP ${response.status}.`;
    errors.push(`start page: HTTP ${response.status}`);
    return spec;
  }
  spec.startUrl = response.url || startUrl;
  spec.origin = new URL(spec.startUrl).origin;
  spec.auth.cookies = Boolean(response.headers.get('set-cookie'));
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  const endpoints = [];

  if (contentType.includes('json')) {
    const candidate = { url: spec.startUrl, method: 'GET', source: 'start-url', score: 9, bodyKeys: [], queryKeys: [] };
    const endpoint = await endpointFromResponse(candidate, spec.startUrl, response);
    if (endpoint) endpoints.push(endpoint);
  } else {
    const html = await response.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    spec.title = titleMatch ? collapse(decodeEntities(titleMatch[1])) : '';
    const { candidates: rawCandidates, scriptUrls } = discover(html, spec.startUrl, response.headers);
    const candidates = [...rawCandidates];
    const maxScripts = clamp(Number(options.maxScripts) || 4, 0, 12);
    const scripts = await Promise.all(
      scriptUrls.slice(0, maxScripts).map(async (scriptUrl) => {
        try {
          const scriptResponse = await fetchWithTimeout(
            scriptUrl,
            { headers: requestHeaders('application/javascript,text/javascript,*/*;q=0.5', scriptUrl) },
            requestOptions,
          );
          if (!scriptResponse.ok) return null;
          const text = await scriptResponse.text();
          if (!text.trim() || text.length > 1_500_000) return null;
          return text.slice(0, 400_000);
        } catch {
          return null;
        }
      }),
    );
    for (const scriptText of scripts) {
      if (!scriptText) continue;
      for (const candidate of scanText(scriptText, spec.startUrl, 'script-bundle')) {
        if (!candidate.url) continue;
        candidates.push({ ...candidate, score: Math.max(1, candidate.score - 0.5) });
      }
    }
    const deduped = dedupeCandidates(candidates, host);
    spec.candidates = deduped.length;
    const maxProbes = clamp(Number(options.maxProbes) || 10, 1, 24);
    const probeTargets = deduped.filter((item) => item.method === 'GET').slice(0, maxProbes);
    spec.probed = probeTargets.length;
    const probed = await Promise.all(probeTargets.map((item) => probeCandidate(item, requestOptions)));
    for (let index = 0; index < probeTargets.length; index += 1) {
      const outcome = probed[index];
      if (outcome.authRequired) spec.auth.required = true;
      if (outcome.endpoint) endpoints.push(outcome.endpoint);
      else errors.push(`${probeTargets[index].url}: no JSON answer`);
    }
    let detected = 0;
    for (const item of deduped) {
      if (item.method === 'GET' || detected >= 4) continue;
      if (!isCallCandidate(item)) continue;
      endpoints.push(detectedEndpoint(item));
      detected += 1;
    }
  }

  endpoints.sort((a, b) => (b.rank || 0) - (a.rank || 0));
  const maxEndpoints = clamp(Number(options.maxEndpoints) || 12, 1, 24);
  const kept = endpoints.slice(0, maxEndpoints);
  const used = new Set();
  for (const endpoint of kept) {
    endpoint.id = uniqueId(endpointId(endpoint.method, endpoint.path), used);
    delete endpoint.rank;
    if (endpoint.method !== 'GET') {
      endpoint.promptKey = promptKey(endpoint.bodyKeys || [], endpoint.query || []);
    }
  }
  spec.endpoints = kept;
  spec.ok = kept.length > 0;
  spec.chat = pickChat(kept);
  spec.kind = spec.ok ? 'done' : 'failed';
  if (!spec.ok) spec.error = 'No callable API endpoint was found on this site.';
  if (spec.ok && options.clients !== false) {
    spec.clients = {
      python: generateClient(spec, 'python'),
      typescript: generateClient(spec, 'typescript'),
    };
  }
  return spec;
}

/** Learn one site's own API, cache it and return the endpoints and clients. */
export async function learnSiteApi(url, options = {}) {
  const checked = validateSite(url);
  if (!checked.ok) return { kind: 'invalid', ok: false, error: checked.reason };
  const cached = specs.get(checked.origin);
  if (!options.refresh && cached && cached.expiresAt > Date.now()) return cached.spec;
  const spec = await discoverSite(checked.url, checked.host, options);
  const ttl = spec.ok ? TTL_MS : Math.min(TTL_MS, 5 * 60 * 1000);
  specs.set(checked.origin, { expiresAt: Date.now() + ttl, spec });
  return spec;
}

function findEndpoint(spec, wanted) {
  const endpoints = Array.isArray(spec.endpoints) ? spec.endpoints : [];
  if (!endpoints.length) return null;
  const target = String(wanted || '').trim();
  if (target) {
    const exact = endpoints.find((item) => item.id === target);
    if (exact) return exact;
    if (target.startsWith('/')) {
      const byPath = endpoints.find((item) => item.path === target || item.path.replace(/\/+$/, '') === target.replace(/\/+$/, ''));
      if (byPath) return byPath;
    }
    return null;
  }
  const chat = spec.chat || {};
  return endpoints.find((item) => item.id === chat.endpoint) || endpoints[0];
}

async function invokeEndpoint(endpoint, options = {}) {
  const started = Date.now();
  const method = String(endpoint.method || 'GET').toUpperCase();
  let url = String(endpoint.url || '');
  for (const [key, value] of Object.entries(options.pathParams || {})) {
    url = url.replace(`{${key}}`, encodeURIComponent(String(value)));
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { ok: false, endpoint: endpoint.id, method, url, error: 'The endpoint URL is not valid.' };
  }
  for (const [key, value] of Object.entries(options.params || {})) {
    parsedUrl.searchParams.set(key, String(value));
  }
  let payload = options.body === undefined ? null : options.body;
  if (method === 'GET') {
    if (options.prompt) {
      const key = String(endpoint.promptKey || promptKey([], endpoint.query || [])) || 'q';
      if (!parsedUrl.searchParams.has(key)) parsedUrl.searchParams.set(key, options.prompt);
    }
  } else {
    if (payload === null || typeof payload !== 'object') payload = {};
    if (options.prompt) {
      const copy = { ...payload };
      const key = String(endpoint.promptKey || promptKey(endpoint.bodyKeys || [], [])) || 'message';
      if (!(key in copy)) copy[key] = options.prompt;
      payload = copy;
    }
  }
  const headers = requestHeaders('application/json, text/plain;q=0.9, */*;q=0.5', parsedUrl.toString());
  if (method !== 'GET') headers['content-type'] = 'application/json';
  try {
    const response = await fetchWithTimeout(
      parsedUrl.toString(),
      {
        method,
        headers,
        ...(method !== 'GET' ? { body: JSON.stringify(payload ?? {}) } : {}),
      },
      { fetchImpl: options.fetchImpl || fetch, timeoutMs: options.timeoutMs },
    );
    const rawText = await response.text();
    const raw = rawText.length > 2_000_000 ? rawText.slice(0, 2_000_000) : rawText;
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    let data = null;
    let text = '';
    if (contentType.includes('text/event-stream')) {
      text = sseText(raw);
      data = tryJson(raw);
    } else {
      data = tryJson(raw);
      if (data !== null) text = extractText(data);
      else if (!contentType.includes('html')) text = collapse(raw).slice(0, 4000);
    }
    const result = {
      ok: response.ok,
      status: response.status,
      endpoint: endpoint.id,
      method,
      url: parsedUrl.toString(),
      contentType: contentType.split(';')[0].trim(),
      elapsedMs: Date.now() - started,
      data,
      text,
    };
    if (!response.ok) result.error = `HTTP ${response.status}`;
    return result;
  } catch (error) {
    const reason = error.name === 'AbortError' ? 'it did not answer in time' : error.message;
    return { ok: false, endpoint: endpoint.id, method, url: parsedUrl.toString(), error: `Could not reach the site: ${reason}` };
  }
}

/** Call one endpoint discovered on a site, learning the site first if needed. */
export async function callSiteApi(url, endpointName = '', options = {}) {
  const spec = await learnSiteApi(url, options);
  if (!spec.ok) {
    return {
      kind: spec.kind === 'invalid' ? 'invalid' : 'failed',
      ok: false,
      site: spec.site || '',
      error: spec.error || 'No API was found on this site.',
      endpoints: [],
    };
  }
  const endpoint = findEndpoint(spec, endpointName);
  if (!endpoint) {
    return {
      kind: 'invalid',
      ok: false,
      site: spec.site,
      error: `Unknown endpoint: ${endpointName}`,
      endpoints: spec.endpoints.map((item) => item.id),
    };
  }
  const result = await invokeEndpoint(endpoint, options);
  return { kind: result.ok ? 'done' : 'failed', ...result };
}

export function knownSites() {
  const sites = [];
  for (const item of specs.values()) {
    const spec = item.spec;
    if (!spec || typeof spec !== 'object') continue;
    sites.push({
      site: spec.site || '',
      origin: spec.origin || '',
      endpoints: Array.isArray(spec.endpoints) ? spec.endpoints.length : 0,
      chat: Boolean(spec.chat),
    });
  }
  return sites.sort((a, b) => a.site.localeCompare(b.site));
}

function pythonType(schema) {
  if (!schema || typeof schema !== 'object') return 'Any';
  if (schema.type === 'string') return 'str';
  if (schema.type === 'integer') return 'int';
  if (schema.type === 'number') return 'float';
  if (schema.type === 'boolean') return 'bool';
  if (schema.type === 'array') return `List[${pythonType(schema.items)}]`;
  if (schema.type === 'object') return 'Dict[str, Any]';
  return 'Any';
}

function typescriptType(schema) {
  if (!schema || typeof schema !== 'object') return 'unknown';
  if (schema.type === 'string') return 'string';
  if (schema.type === 'integer' || schema.type === 'number') return 'number';
  if (schema.type === 'boolean') return 'boolean';
  if (schema.type === 'array') return `Array<${typescriptType(schema.items)}>`;
  if (schema.type === 'object') return 'Record<string, unknown>';
  if (schema.type === 'null') return 'null';
  return 'unknown';
}

function typeNameFor(endpointName) {
  const name = String(endpointName || 'endpoint')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  const safe = name || 'Endpoint';
  return `${/^\d/.test(safe) ? `Endpoint${safe}` : safe}Response`;
}

function camelName(endpointName) {
  const parts = String(endpointName || 'endpoint').split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const head = (parts[0] || 'call').toLowerCase();
  const tail = parts.slice(1).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  const name = `${head}${tail}`;
  return /^[A-Za-z_$]/.test(name) ? name : `call${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

function pythonClient(spec) {
  const endpoints = Array.isArray(spec.endpoints) ? spec.endpoints : [];
  const baseUrl = String(spec.origin || spec.startUrl || '');
  const registry = {};
  for (const endpoint of endpoints) {
    registry[endpoint.id] = {
      method: endpoint.method || 'GET',
      url: endpoint.url || '',
      path: endpoint.path || '',
      prompt_key: endpoint.promptKey || '',
    };
  }
  const lines = [
    `"""Typed client for ${spec.site || baseUrl}.`,
    '',
    "Generated by Code Studio's chat router from the site's own pages and scripts.",
    'No API key is required: the endpoints were discovered and probed on the site.',
    '"""',
    'from __future__ import annotations',
    '',
    'import json',
    'from typing import Any, Dict, List, Optional, TypedDict',
    'from urllib.parse import urlencode',
    'from urllib.request import Request, urlopen',
    '',
    `BASE_URL = ${JSON.stringify(baseUrl)}`,
    `ENDPOINTS = ${JSON.stringify(registry, null, 2)}`,
    '',
    '',
    'def call(',
    '    endpoint_id: str,',
    '    *,',
    '    params: Optional[Dict[str, Any]] = None,',
    '    path_params: Optional[Dict[str, Any]] = None,',
    '    body: Optional[Any] = None,',
    '    timeout: float = 20.0,',
    ') -> Any:',
    '    """Call one discovered endpoint and return its parsed JSON or text."""',
    '    endpoint = ENDPOINTS[endpoint_id]',
    '    url = str(endpoint["url"])',
    '    for key, value in (path_params or {}).items():',
    '        url = url.replace("{" + str(key) + "}", str(value))',
    '    query = dict(params or {})',
    '    headers = {"Accept": "application/json, text/plain, */*"}',
    '    data = None',
    '    if endpoint["method"] == "GET":',
    '        if query:',
    '            url = url + ("&" if "?" in url else "?") + urlencode(query)',
    '    else:',
    '        payload = body if body is not None else {}',
    '        data = json.dumps(payload).encode("utf-8")',
    '        headers["Content-Type"] = "application/json"',
    '    request = Request(url, data=data, headers=headers, method=endpoint["method"])',
    '    with urlopen(request, timeout=timeout) as response:',
    '        raw = response.read().decode("utf-8", "replace")',
    '    try:',
    '        return json.loads(raw)',
    '    except Exception:',
    '        return raw',
    '',
  ];
  for (const endpoint of endpoints) {
    const id = String(endpoint.id || 'endpoint');
    const typeName = typeNameFor(id);
    const schema = endpoint.schema || {};
    let typed = '';
    if (schema && schema.type === 'object' && schema.fields && typeof schema.fields === 'object') {
      const valid = Object.entries(schema.fields).filter(
        ([key]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && !PYTHON_KEYWORDS.has(key),
      );
      if (valid.length) {
        lines.push(`class ${typeName}(TypedDict, total=False):`);
        for (const [key, child] of valid) lines.push(`    ${key}: ${pythonType(child)}`);
        lines.push('');
        typed = typeName;
      }
    } else if (schema && schema.type === 'array') {
      typed = 'List[Any]';
    }
    const docPath = String(endpoint.path || '').replace(/"""/g, "'''");
    const docSource = String(endpoint.source || 'discovered').replace(/"""/g, "'''");
    lines.push(
      `def ${id}(`,
      '    *,',
      '    params: Optional[Dict[str, Any]] = None,',
      '    path_params: Optional[Dict[str, Any]] = None,',
      '    body: Optional[Any] = None,',
      `) -> ${typed || 'Any'}:`,
      `    """${endpoint.method || 'GET'} ${docPath} — ${docSource} endpoint."""`,
      `    return call(${JSON.stringify(id)}, params=params, path_params=path_params, body=body)`,
      '',
      '',
    );
  }
  if (!endpoints.length) lines.push('# No endpoint was discovered for this site.');
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

function typescriptClient(spec) {
  const endpoints = Array.isArray(spec.endpoints) ? spec.endpoints : [];
  const baseUrl = String(spec.origin || spec.startUrl || '');
  const registry = {};
  for (const endpoint of endpoints) {
    registry[endpoint.id] = {
      method: endpoint.method || 'GET',
      url: endpoint.url || '',
      path: endpoint.path || '',
      prompt_key: endpoint.promptKey || '',
    };
  }
  const lines = [
    `/** Typed client for ${spec.site || baseUrl}.`,
    " * Generated by Code Studio's chat router from the site's own pages and scripts.",
    ' */',
    `export const BASE_URL = ${JSON.stringify(baseUrl)};`,
    '',
    `export const ENDPOINTS: Record<string, { method: string; url: string; path: string; prompt_key?: string }> = ${JSON.stringify(registry, null, 2)};`,
    '',
    'export async function call<T = unknown>(',
    '  endpointId: string,',
    '  params?: Record<string, string>,',
    '  body?: unknown,',
    '): Promise<T> {',
    '  const endpoint = ENDPOINTS[endpointId];',
    '  const url = new URL(endpoint.url);',
    '  for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);',
    '  const headers: Record<string, string> = { Accept: "application/json, text/plain, */*" };',
    '  const init: RequestInit = { method: endpoint.method, headers };',
    '  if (endpoint.method !== "GET") {',
    '    headers["Content-Type"] = "application/json";',
    '    init.body = JSON.stringify(body ?? {});',
    '  }',
    '  const response = await fetch(url, init);',
    '  if (!response.ok) throw new Error("HTTP " + response.status + " for " + endpointId);',
    '  const contentType = response.headers.get("content-type") ?? "";',
    '  return (contentType.includes("json") ? response.json() : response.text()) as Promise<T>;',
    '}',
    '',
  ];
  for (const endpoint of endpoints) {
    const id = String(endpoint.id || 'endpoint');
    const fnName = camelName(id);
    const typeName = typeNameFor(id);
    const schema = endpoint.schema || {};
    let resultType = 'unknown';
    if (schema && schema.type === 'object' && schema.fields && typeof schema.fields === 'object') {
      lines.push(`export interface ${typeName} {`);
      for (const [key, child] of Object.entries(schema.fields).slice(0, 40)) {
        const field = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
        lines.push(`  ${field}?: ${typescriptType(child)};`);
      }
      lines.push('}', '');
      resultType = typeName;
    } else if (schema && schema.type === 'array') {
      resultType = 'Array<unknown>';
    }
    lines.push(
      `export async function ${fnName}(`,
      '  params?: Record<string, string>,',
      '  body?: unknown,',
      `): Promise<${resultType}> {`,
      `  return call<${resultType}>(${JSON.stringify(id)}, params, body);`,
      '}',
      '',
    );
  }
  if (!endpoints.length) lines.push('// No endpoint was discovered for this site.');
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

/** A typed client for a learned site, in Python or TypeScript. */
export function generateClient(spec, language = 'python') {
  const lang = String(language || 'python').trim().toLowerCase();
  if (lang === 'typescript' || lang === 'ts') return typescriptClient(spec || {});
  return pythonClient(spec || {});
}

export { collapse, extractText };
