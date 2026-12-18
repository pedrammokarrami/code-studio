// The Console Store launch check: a small, allowlisted status probe.
//
// The runtime preflight in the browser can detect a TLS, DNS or network
// failure, but an opaque no-cors response cannot reveal HTTP 404/500 or
// framing headers. This server-side check answers those questions for the
// known game hosts, follows redirects only inside the same allowlist, and
// never returns the page body. It is not an open proxy.

const EXACT_HOSTS = new Set([
  'peter.tilde.team',
  'adarkroom.doublespeakgames.com',
  'blockly.games',
  'chromedino.com',
  'hexgl.bkcore.com',
  'hextris.io',
  'battle-city.berrry.app',
  'pacman.platzh1rsch.ch',
  'raw.githack.com',
  'raw.githubusercontent.com',
]);
const SUFFIXES = ['.github.io'];
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const CACHE_MS = 2 * 60 * 1000;
const ERROR_CACHE_MS = 20 * 1000;
const MAX_URL_LENGTH = 2048;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_REDIRECTS = 5;
const PREVIEW_BYTES = 8192;

const cache = new Map();
const inflight = new Map();

function text(value) {
  return value == null ? '' : String(value);
}

function hostSets(options = {}) {
  const exact = options.exactHosts instanceof Set
    ? options.exactHosts
    : new Set(Array.isArray(options.exactHosts) ? options.exactHosts : EXACT_HOSTS);
  const suffixes = Array.isArray(options.suffixes)
    ? options.suffixes.map((suffix) => text(suffix).toLowerCase()).filter(Boolean)
    : SUFFIXES;
  return { exact, suffixes };
}

function originOf(value) {
  if (!value) return '';
  try {
    const url = new URL(text(value));
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url.origin;
  } catch (error) {
    /* not an origin */
  }
  return '';
}

export function parseLaunchUrl(raw, options = {}) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  const invalid = (reason, error) => ({
    valid: false,
    allowed: false,
    skipped: false,
    ok: false,
    reason,
    status: 0,
    finalUrl: value.slice(0, 300),
    error,
  });
  if (!value) return invalid('invalid-url', 'The launch URL is empty.');
  if (value.length > MAX_URL_LENGTH) return invalid('invalid-url', 'The launch URL is too long.');
  if (/[\u0000-\u001f\u007f]/.test(value)) return invalid('invalid-url', 'The launch URL contains control characters.');
  let url;
  try {
    url = new URL(value);
  } catch (error) {
    return invalid('invalid-url', 'The launch URL is not an absolute URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return invalid('invalid-url', 'Only http and https launch URLs are allowed.');
  }
  if (!url.hostname) return invalid('invalid-url', 'The launch URL has no host.');
  if (url.username || url.password) {
    return invalid('invalid-url', 'The launch URL must not embed credentials.');
  }
  const host = url.hostname.toLowerCase();
  const { exact, suffixes } = hostSets(options);
  const allowed = exact.has(host) || suffixes.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
  return {
    valid: true,
    allowed,
    skipped: !allowed,
    ok: allowed,
    reason: allowed ? 'ok' : 'host-not-allowlisted',
    status: 0,
    finalUrl: url.href,
    host,
    url,
  };
}

function sourceAllowsParent(source, parentOrigin, targetOrigin) {
  const raw = text(source).trim();
  if (!raw) return false;
  if (raw === '*') return true;
  if (raw === "'none'") return false;
  if (raw === "'self'") return parentOrigin === targetOrigin;
  let parent;
  try {
    parent = new URL(parentOrigin);
  } catch (error) {
    return false;
  }
  if (/^[a-z][a-z0-9+.-]*:$/i.test(raw)) return parent.protocol === raw.toLowerCase();
  let url;
  try {
    url = new URL(raw.includes('://') ? raw : `${parent.protocol}//${raw}`);
  } catch (error) {
    return false;
  }
  if (url.protocol !== parent.protocol) return false;
  const host = url.hostname.toLowerCase();
  const parentHost = parent.hostname.toLowerCase();
  if (host.startsWith('*.')) {
    const base = host.slice(2);
    return parentHost === base || parentHost.endsWith(`.${base}`);
  }
  return host === parentHost && (!url.port || url.port === parent.port);
}

export function frameBlocked(targetOrigin, parentOrigin, xFrameOptions, contentSecurityPolicy) {
  const xfo = text(xFrameOptions).toLowerCase();
  if (xfo.includes('deny')) return true;
  if (xfo.includes('sameorigin') && parentOrigin && targetOrigin !== parentOrigin) return true;
  const directives = text(contentSecurityPolicy)
    .split(';')
    .map((directive) => directive.trim())
    .filter(Boolean);
  const ancestors = directives.find((directive) => /^frame-ancestors(?:\s|$)/i.test(directive));
  if (!ancestors) return false;
  const sources = ancestors.split(/\s+/).slice(1);
  if (!sources.length) return false;
  if (!parentOrigin) return false;
  return !sources.some((source) => sourceAllowsParent(source, parentOrigin, targetOrigin));
}

async function cancel(response) {
  try {
    if (response && response.body && typeof response.body.cancel === 'function') await response.body.cancel();
  } catch (error) {
    /* body already closed */
  }
}

async function readPreview(response, limit = PREVIEW_BYTES) {
  if (!response || !response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const bytes = Buffer.from(value);
      const room = limit - size;
      chunks.push(bytes.length > room ? bytes.subarray(0, room) : bytes);
      size += Math.min(bytes.length, room);
    }
  } finally {
    try {
      await reader.cancel();
    } catch (error) {
      /* stream already closed */
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

function failure(parsed, reason, extra = {}) {
  return {
    valid: true,
    allowed: true,
    skipped: false,
    ok: false,
    reason,
    status: 0,
    finalUrl: parsed.url.href,
    host: parsed.host,
    ...extra,
  };
}

async function doCheck(parsed, parentOrigin, options) {
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const maxRedirects = Number.isInteger(options.maxRedirects) && options.maxRedirects >= 0
    ? options.maxRedirects
    : DEFAULT_MAX_REDIRECTS;
  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let current = parsed;
  const visited = new Set();
  try {
    for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
      if (visited.has(current.url.href)) return failure(current, 'redirect-loop', { redirects });
      visited.add(current.url.href);
      const response = await fetchImpl(current.url.href, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (compatible; AIGAMERIA-ConsoleLaunchCheck/1.0; +https://aigameria.com/)',
        },
        signal: controller.signal,
      });
      const status = Number(response.status) || 0;
      if (REDIRECT.has(status)) {
        if (redirects >= maxRedirects) {
          await cancel(response);
          return failure(current, 'redirects', { status, redirects });
        }
        const location = response.headers.get('location') || '';
        if (!location) {
          await cancel(response);
          return failure(current, 'redirect', { status, redirects });
        }
        let nextUrl;
        try {
          nextUrl = new URL(location, current.url).href;
        } catch (error) {
          await cancel(response);
          return failure(current, 'unsafe-redirect', { status, redirects, location: location.slice(0, 200) });
        }
        const next = parseLaunchUrl(nextUrl, options);
        if (!next.valid || !next.allowed) {
          await cancel(response);
          return failure(current, 'unsafe-redirect', { status, redirects, finalUrl: nextUrl });
        }
        await cancel(response);
        current = next;
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      const xFrameOptions = response.headers.get('x-frame-options') || '';
      const contentSecurityPolicy = response.headers.get('content-security-policy') || '';
      const body = await readPreview(response);
      const empty = !body.trim();
      const blocked = parentOrigin
        ? frameBlocked(current.url.origin, parentOrigin, xFrameOptions, contentSecurityPolicy)
        : false;
      const httpOk = status >= 200 && status < 400;
      let reason = 'ok';
      if (blocked) reason = 'blocked';
      else if (empty) reason = 'empty';
      else if (!httpOk) reason = 'http';
      return {
        valid: true,
        allowed: true,
        skipped: false,
        ok: reason === 'ok',
        reason,
        status,
        finalUrl: current.url.href,
        host: current.host,
        contentType,
        blocked,
        empty,
        redirects,
      };
    }
    return failure(current, 'redirects', { redirects: maxRedirects });
  } catch (error) {
    if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      return failure(parsed, 'timeout', { error: 'The launch check timed out.' });
    }
    const code = text(error && error.cause && error.cause.code) || text(error && error.code);
    const message = text((error && error.message) || error).slice(0, 200);
    const combined = `${code} ${message}`;
    let reason = 'network';
    if (/CERT|TLS|SSL/i.test(combined)) reason = 'tls';
    else if (/ENOTFOUND|EAI_AGAIN/i.test(combined)) reason = 'dns';
    return failure(parsed, reason, { error: message, code });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLaunchUrl(raw, options = {}) {
  const parsed = parseLaunchUrl(raw, options);
  if (!parsed.valid) return parsed;
  if (!parsed.allowed) return parsed;
  const parentOrigin = originOf(options.parent);
  const { exact, suffixes } = hostSets(options);
  const allowKey = `${[...exact].sort().join(',')}|${suffixes.join(',')}`;
  const key = `${parentOrigin}|${allowKey}|${parsed.url.href}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < (cached.result.ok ? CACHE_MS : ERROR_CACHE_MS)) {
    return cached.result;
  }
  if (inflight.has(key)) return inflight.get(key);
  const pending = doCheck(parsed, parentOrigin, options)
    .then((result) => {
      cache.set(key, { at: Date.now(), result });
      return result;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, pending);
  return pending;
}

export function clearLaunchCheckCache() {
  cache.clear();
  inflight.clear();
}
