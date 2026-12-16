import { truncate } from './util.js';

/**
 * Firecrawl: the factory's web-data capability.
 *
 * A mission that reuses an existing project needs that project's own
 * documentation, and the documentation lives on the web. Firecrawl turns a page
 * into Markdown, so a planning agent reads the real API instead of guessing at
 * it. The four Firecrawl build skills ship in `.agents/skills`, so the same rules
 * an agent follows when it integrates Firecrawl into a generated project apply
 * here too.
 *
 * https://github.com/firecrawl/firecrawl at
 * 85facdac1ed55ea79d3d15257b3b39c0ac6c2027 · skills are ISC, the server is
 * AGPL-3.0. No npm dependency: Node's own fetch makes the one call, exactly as
 * `server/research.js` reaches the registries.
 */

export const DEFAULT_BASE_URL = 'https://api.firecrawl.dev';
const PAGE = /^https?:\/\/\S+$/i;

/** Where the calls go, and whether they are keyed. The key never leaves here. */
export function firecrawlConfig(env = process.env) {
  const baseUrl = String(env.FIRECRAWL_API_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey = String(env.FIRECRAWL_API_KEY || '');
  return { baseUrl, apiKey, keyed: Boolean(apiKey), selfHosted: Boolean(env.FIRECRAWL_API_URL) };
}

/**
 * Only an http(s) page is scraped, and never one that carries credentials in
 * its address: the URL is stored in the mission evidence as it was given.
 */
export function validatePage(url) {
  const value = String(url || '').trim();
  if (!value) return { ok: false, reason: 'A page URL is required.' };
  if (value.length > 2048) return { ok: false, reason: 'A page URL cannot be longer than 2048 characters.' };
  if (!PAGE.test(value)) return { ok: false, reason: 'Only http:// or https:// pages are scraped.' };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, reason: `"${value}" is not a URL.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'A page URL cannot carry a user name or a password.' };
  }
  return { ok: true, url: parsed.toString() };
}

/**
 * The `/scrape` body: Markdown of the main content, because that is what an agent
 * reads. `maxAge` is the freshness bound in milliseconds; left out, Firecrawl
 * chooses its own window for the domain.
 */
export function scrapeBody({ url, maxAge } = {}) {
  const body = { url: String(url || ''), formats: ['markdown'], onlyMainContent: true };
  const age = Number(maxAge);
  if (maxAge !== undefined && maxAge !== null && Number.isFinite(age) && age >= 0) body.maxAge = age;
  return body;
}

/**
 * The `/scrape` response as the factory keeps it: the Markdown, the page it
 * actually came from and what Firecrawl says about how fresh it is.
 */
export function mapScrape(json, { url } = {}) {
  const data = json && typeof json.data === 'object' ? json.data : null;
  if (!json || json.success === false || !data) {
    return { ok: false, reason: String(json?.error || 'Firecrawl returned no page.') };
  }
  const metadata = data.metadata && typeof data.metadata === 'object' ? data.metadata : {};
  const markdown = typeof data.markdown === 'string' ? data.markdown : '';
  return {
    ok: true,
    url: String(url || ''),
    // A different address means the request was redirected.
    finalUrl: String(metadata.url || metadata.sourceURL || url || ''),
    title: String(metadata.title || ''),
    statusCode: Number.isFinite(Number(metadata.statusCode)) ? Number(metadata.statusCode) : null,
    cacheState: metadata.cacheState ? String(metadata.cacheState) : null,
    characters: markdown.length,
    markdown: truncate(markdown, 40_000),
  };
}

/** Scrape one page. A refused request, a timeout and an HTTP error are told apart. */
export async function scrapePage(url, options = {}) {
  const config = options.config || firecrawlConfig();
  const check = validatePage(url);
  if (!check.ok) return { kind: 'invalid', ok: false, error: check.reason };

  const timeoutMs = Math.max(5_000, Math.min(60_000, Number(options.timeoutMs) || 30_000));
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${config.baseUrl}/v2/scrape`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': 'autonomous-software-factory',
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify(scrapeBody({ url: check.url, maxAge: options.maxAge })),
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const durationMs = Date.now() - started;
    if (!response.ok || !json) {
      const reason = String(json?.error || truncate(text, 300) || 'empty response');
      return {
        kind: 'failed',
        ok: false,
        url: check.url,
        status: response.status,
        durationMs,
        error: `Firecrawl answered ${response.status}: ${reason}`,
      };
    }
    const mapped = mapScrape(json, { url: check.url });
    if (!mapped.ok) return { kind: 'failed', ok: false, url: check.url, durationMs, error: mapped.reason };
    return { kind: 'done', ...mapped, baseUrl: config.baseUrl, durationMs };
  } catch (error) {
    const elapsed = Date.now() - started;
    const reason = error.name === 'AbortError' ? `it did not answer in ${timeoutMs} ms` : error.message;
    return { kind: 'failed', ok: false, url: check.url, durationMs: elapsed, error: `Firecrawl was not reached: ${reason}` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Search the web for pages that answer the query. The results are Firecrawl's
 * own (`data.web`); nothing is filled in when the call fails.
 */
export async function searchWeb(query, options = {}) {
  const config = options.config || firecrawlConfig();
  const text = String(query || '').trim().slice(0, 500);
  if (!text) return { kind: 'invalid', ok: false, error: 'A search query is required.' };
  const timeoutMs = Math.max(5_000, Math.min(60_000, Number(options.timeoutMs) || 45_000));
  const limit = Math.max(1, Math.min(10, Number(options.limit) || 5));
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${config.baseUrl}/v2/search`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': 'autonomous-software-factory',
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({ query: text, limit, sources: [{ type: 'web' }], timeout: timeoutMs }),
      signal: controller.signal,
    });
    const body = await response.text();
    let json = null;
    try {
      json = JSON.parse(body);
    } catch {
      json = null;
    }
    const durationMs = Date.now() - started;
    if (!response.ok || !json || json.success === false) {
      const reason = String(json?.error || truncate(body, 300) || 'empty response');
      return { kind: 'failed', ok: false, status: response.status, durationMs, error: `Firecrawl search answered ${response.status}: ${reason}` };
    }
    const data = json.data && typeof json.data === 'object' ? json.data : {};
    const rows = Array.isArray(data.web) ? data.web : Array.isArray(json.data) ? json.data : [];
    const results = rows
      .map((row) => ({
        title: String(row?.title || row?.metadata?.title || '').replace(/\s+/g, ' ').trim().slice(0, 160),
        url: String(row?.url || row?.metadata?.sourceURL || row?.metadata?.url || ''),
        description: String(row?.description || row?.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 360),
      }))
      .filter((row) => /^https?:\/\//i.test(row.url));
    return { kind: 'done', ok: true, query: text, results, durationMs };
  } catch (error) {
    const elapsed = Date.now() - started;
    const reason = error.name === 'AbortError' ? `it did not answer in ${timeoutMs} ms` : error.message;
    return { kind: 'failed', ok: false, durationMs: elapsed, error: `Firecrawl was not reached: ${reason}` };
  } finally {
    clearTimeout(timer);
  }
}

/** What the factory can call, and which skills teach a project to call it. */
export function firecrawlStatus(config = firecrawlConfig()) {
  return {
    baseUrl: config.baseUrl,
    // The key itself is never returned to the browser, only whether it is set.
    keyed: config.keyed,
    selfHosted: config.selfHosted,
    detail: config.keyed
      ? 'Calls are made with FIRECRAWL_API_KEY.'
      : 'Calls are keyless: Firecrawl Cloud answers them at a limited rate.',
    endpoints: ['POST /v2/search (query → web results)', 'POST /v2/scrape (markdown, onlyMainContent, maxAge)'],
    skills: [
      'firecrawl-build',
      'firecrawl-build-scrape',
      'firecrawl-build-search',
      'firecrawl-build-interact',
    ],
  };
}
