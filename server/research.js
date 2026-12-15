import path from 'node:path';
import { readJson, truncate, writeJsonAtomic } from './util.js';

/**
 * Research and resource-discovery engine.
 *
 * FIND FIRST. REUSE FIRST. CODE LAST. Every capability of a plan is looked up in
 * real registries before an agent writes anything: GitHub repositories, npm,
 * PyPI, crates.io and an MCP registry, plus a curated catalogue of components
 * the factory already knows how to reuse. Each record keeps its source, licence
 * and version so the decision can be audited. Unreachable registries are reported
 * as unavailable — never substituted with invented results.
 */

export const CURATED = [
  {
    name: 'OpenHands',
    url: 'https://github.com/All-Hands-AI/OpenHands',
    license: 'MIT',
    kind: 'coding-agent',
    why: 'Full autonomous coding agent with its own sandbox runtime; the factory drives its CLI inside task worktrees.',
  },
  {
    name: 'Goose',
    url: 'https://github.com/block/goose',
    license: 'Apache-2.0',
    kind: 'coding-agent',
    why: 'Local coding agent from Block; runs headless against a worktree with any OpenAI-compatible model.',
  },
  {
    name: 'OpenCode',
    url: 'https://github.com/sst/opencode',
    license: 'MIT',
    kind: 'coding-agent',
    why: 'Terminal coding agent with provider-agnostic model configuration.',
  },
  {
    name: 'LangGraph',
    url: 'https://github.com/langchain-ai/langgraph',
    license: 'MIT',
    kind: 'orchestration',
    why: 'Durable graph execution for agent workflows. Reused conceptually for the dependency graph; the factory keeps its own small scheduler to avoid a Python runtime.',
  },
  {
    name: 'Temporal',
    url: 'https://github.com/temporalio/temporal',
    license: 'MIT',
    kind: 'workflow-engine',
    why: 'Durable workflow engine. Out of scope for a single-container deployment, so task state is persisted as an atomic snapshot plus an append-only event log with the same recovery semantics.',
  },
  {
    name: 'Repomix',
    url: 'https://github.com/yamadashy/repomix',
    license: 'MIT',
    kind: 'context',
    why: 'Packs a repository into model-friendly context; useful as a context source for provider-backed coding tasks.',
  },
  {
    name: 'Sourcegraph',
    url: 'https://github.com/sourcegraph/sourcegraph',
    license: 'Apache-2.0',
    kind: 'code-search',
    why: 'Cross-repository code search for finding existing implementations before writing new code.',
  },
  {
    name: 'Playwright',
    url: 'https://github.com/microsoft/playwright',
    license: 'Apache-2.0',
    kind: 'testing',
    why: 'End-to-end browser testing for generated web applications.',
  },
  {
    name: 'Vitest',
    url: 'https://github.com/vitest-dev/vitest',
    license: 'MIT',
    kind: 'testing',
    why: 'Fast unit test runner for generated JavaScript and TypeScript projects.',
  },
  {
    name: 'pytest',
    url: 'https://github.com/pytest-dev/pytest',
    license: 'MIT',
    kind: 'testing',
    why: 'Test runner for generated Python projects.',
  },
  {
    name: 'MCP Registry',
    url: 'https://modelcontextprotocol.io',
    license: 'Specification',
    kind: 'registry',
    why: 'Registry of MCP servers, searched for ready-made integrations before any adapter is written.',
  },
  {
    name: 'node:test',
    url: 'https://nodejs.org/api/test.html',
    license: 'MIT',
    kind: 'testing',
    why: 'Built-in test runner: no dependency, no supply chain, real TAP evidence for every task.',
  },
  {
    name: 'Firecrawl',
    url: 'https://github.com/firecrawl/firecrawl',
    license: 'AGPL-3.0',
    kind: 'web-data',
    why: 'Turns the documentation of a reused project into Markdown, so a plan reads the real API before a task is written; its build skills ship in .agents/skills and its scrape route is server/firecrawl.js.',
  },
  {
    name: 'Heretic',
    url: 'https://github.com/p-e-w/heretic',
    license: 'AGPL-3.0',
    kind: 'model-modification',
    why: 'Refurbishes a model the factory can run without training it: refusal suppression, less slop, less sycophancy. It needs a GPU, so it runs on the server through server/refurbish.js and its skill is .agents/skills/heretic.',
  },
];

const REGISTRIES = [
  { id: 'github', label: 'GitHub', url: (query) => `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=5` },
  { id: 'npm', label: 'npm', url: (query) => `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=5` },
  { id: 'crates', label: 'crates.io', url: (query) => `https://crates.io/api/v1/crates?q=${encodeURIComponent(query)}&per_page=5` },
  {
    id: 'mcp',
    label: 'MCP Registry',
    url: (query) => `${(process.env.MCP_REGISTRY_URL || 'https://registry.modelcontextprotocol.io').replace(/\/+$/, '')}/v0/servers?search=${encodeURIComponent(query)}&limit=5`,
  },
  { id: 'pypi', label: 'PyPI', url: (query) => `https://pypi.org/pypi/${encodeURIComponent(query)}/json` },
];

function licenseRisk(license) {
  const value = String(license || '').toUpperCase();
  if (!value || value === 'NOASSERTION' || value === 'UNKNOWN') return 'unknown';
  if (/AGPL|GPL|SSPL/.test(value)) return 'copyleft';
  if (/MIT|APACHE|BSD|ISC|MPL|UNLICENSE|0BSD/.test(value)) return 'permissive';
  return 'review';
}

function licenseOfRepository(repository) {
  return repository?.license?.spdx_id || repository?.license?.name || 'unknown';
}

async function fetchJson(url, { timeoutMs = 8000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'autonomous-software-factory', ...headers },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function buildQueries(mission) {
  const stops = new Set(['build', 'create', 'complete', 'with', 'that', 'this', 'from', 'into', 'using', 'app', 'application', 'responsive', 'user', 'and', 'for', 'the', 'a', 'of', 'to']);
  // What the founder answered in the interview is part of the request.
  const answered = [
    ...(mission.clarify?.answers || []),
    ...(mission.interview?.turns || []).map((turn) => turn.answer),
  ].filter(Boolean);
  const words = String(answered.length ? `${mission.prompt} ${answered.join(' ')}` : mission.prompt)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stops.has(word));
  const modules = (mission.modules || []).map((module) => module.id.replace(/-/g, ' '));
  const queries = [];
  for (const module of modules.slice(0, 3)) queries.push(`${module} open source`);
  if (words.length) queries.push(words.slice(0, 3).join(' '));
  return [...new Set(queries)].slice(0, 4);
}

function normalizeGithub(items = []) {
  return items.map((item) => ({
    source: 'github',
    name: item.full_name,
    url: item.html_url,
    license: licenseOfRepository(item),
    version: `★ ${item.stargazers_count} · updated ${String(item.pushed_at || '').slice(0, 10)}`,
    description: truncate(item.description || '', 220),
    kind: 'repository',
  }));
}

function normalizeNpm(items = []) {
  return items.map((item) => ({
    source: 'npm',
    name: item.package?.name,
    url: item.package?.links?.repository || item.package?.links?.npm || `https://www.npmjs.com/package/${item.package?.name}`,
    license: item.package?.license || 'unknown',
    version: item.package?.version || '',
    description: truncate(item.package?.description || '', 220),
    kind: 'package',
  }));
}

function normalizeCrates(json = {}) {
  return (json.crates || []).map((item) => ({
    source: 'crates.io',
    name: item.name,
    url: `https://crates.io/crates/${item.name}`,
    license: item.license || 'unknown',
    version: `v${item.max_version} · ${item.downloads} downloads`,
    description: truncate(item.description || '', 220),
    kind: 'crate',
  }));
}

function normalizeMcp(json = {}) {
  const servers = json.servers || json.data || [];
  return servers.map((server) => ({
    source: 'mcp',
    name: server.name || server.id || 'MCP server',
    url: server.url || server.repository?.url || 'https://modelcontextprotocol.io',
    license: server.license || 'unknown',
    version: server.version || '',
    description: truncate(server.description || '', 220),
    kind: 'mcp-server',
  }));
}

function normalizePypi(json = {}, query = '') {
  const info = json.info;
  if (!info) return [];
  return [
    {
      source: 'pypi',
      name: info.name,
      url: info.project_url || `https://pypi.org/project/${info.name}/`,
      license: info.license || (info.classifiers || []).find((entry) => entry.startsWith('License ::')) || 'unknown',
      version: info.version ? `v${info.version}` : '',
      description: truncate(info.summary || '', 220),
      kind: 'package',
    },
  ];
}

export async function discover({ mission, settings, emit = () => {} }) {
  const cacheFile = path.join(settings.dataDir || '.', 'research-cache.json');
  const cache = await readJson(cacheFile, {});
  const queries = await buildQueries(mission);
  const resources = [];
  const errors = [];
  const TTL = 1000 * 60 * 60 * 24;

  const offline = Boolean(settings.researchOffline);
  const headers = settings.githubToken ? { authorization: `Bearer ${settings.githubToken}` } : {};

  if (offline) {
    for (const registry of REGISTRIES) {
      errors.push({ registry: registry.id, query: '(offline)', error: 'research is in offline mode' });
    }
  }

  for (const query of queries) {
    for (const registry of REGISTRIES) {
      if (offline) continue;
      const key = `${registry.id}::${query.toLowerCase()}`;
      let payload = cache[key]?.payload;
      if (!payload || Date.now() - (cache[key]?.at || 0) > TTL) {
        try {
          const json = await fetchJson(registry.url(query), { headers: registry.id === 'github' ? headers : {} });
          payload = json;
          cache[key] = { at: Date.now(), payload: json };
        } catch (error) {
          errors.push({ registry: registry.id, query, error: error.message });
          await emit({ type: 'research', registry: registry.id, query, status: 'unavailable', detail: error.message });
          continue;
        }
      }
      let normalized = [];
      if (registry.id === 'github') normalized = normalizeGithub(payload.items);
      else if (registry.id === 'npm') normalized = normalizeNpm(payload.objects);
      else if (registry.id === 'crates') normalized = normalizeCrates(payload);
      else if (registry.id === 'mcp') normalized = normalizeMcp(payload);
      else if (registry.id === 'pypi') normalized = normalizePypi(payload, query);
      resources.push(...normalized.filter((item) => item.name));
      await emit({ type: 'research', registry: registry.id, query, status: 'ok', found: normalized.length });
    }
  }

  if (!offline) await writeJsonAtomic(cacheFile, cache).catch(() => {});

  const seen = new Set();
  const unique = resources.filter((item) => {
    const key = `${item.source}:${item.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const curated = CURATED.map((item) => ({ ...item, source: 'curated', version: 'tracked' }));
  const selected = (mission.blueprint?.reuse || []).map((item) => ({
    source: 'blueprint',
    name: item.name,
    url: item.url,
    license: item.license,
    version: 'selected',
    description: item.reason,
    kind: 'reused',
    decision: 'reuse',
  }));

  return {
    queries,
    network: !offline,
    resources: [...selected, ...unique, ...curated],
    selected,
    errors,
    findings: unique.slice(0, 40).map((item) => ({
      ...item,
      licenseRisk: licenseRisk(item.license),
      security: licenseRisk(item.license) === 'unknown' ? 'licence must be verified before reuse' : 'licence compatible with reuse',
    })),
  };
}

export { licenseRisk };
