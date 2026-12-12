import { capabilitiesOf, renderFiles, selectBlueprint } from './blueprints/index.js';
import { uid } from './util.js';

function titleCase(value = '') {
  return String(value)
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function headline(prompt) {
  const cleaned = String(prompt).replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').slice(0, 12).join(' ');
  return words.length < cleaned.length ? `${words}…` : words;
}

export class NeedsProviderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NeedsProviderError';
  }
}

/**
 * Build the execution plan for a mission.
 *
 * With a matching blueprint the plan is deterministic and every task carries its
 * own file contract, test files and acceptance criteria: it can be executed
 * without a model provider and verified with real commands.
 *
 * Without one, the plan is created by the provider (an OpenAI-compatible
 * endpoint); if no provider is configured the mission is blocked with an explicit
 * reason instead of guessing at an architecture.
 */
export async function planMission({ prompt, provider }) {
  const selection = selectBlueprint(prompt);
  if (isSiteMission(prompt)) {
    // A site-completion mission is measured on the live site; no provider needed.
    return { ...buildSitePlan({ prompt }), selection, providerUsed: false };
  }
  if (selection.blueprint) {
    return { ...buildBlueprintPlan({ prompt, blueprint: selection.blueprint }), selection, providerUsed: false };
  }
  if (!provider?.baseUrl || !provider?.model) {
    throw new NeedsProviderError(
      'No blueprint covers this mission yet, and no model provider is connected. ' +
        'Add an OpenAI-compatible endpoint in Settings and send the mission again.',
    );
  }
  const plan = await planWithProvider({ prompt, provider });
  return { ...plan, selection, providerUsed: true };
}

/**
 * A mission about finishing a running web site does not need an architecture: each
 * task is one job on the server itself, described by the commands it runs over ssh
 * and the live route it measures afterwards. So this plan needs no model provider
 * and no new code in the site.
 */
export function isSiteMission(prompt) {
  return /(سایتم|سایت من|سایت.?رو|my site|my website|aigameria|aigamria|وب.?سایتم)/i.test(String(prompt || ''));
}

export function buildSitePlan({ prompt }) {
  // One change the factory can make on the hub: show the arena feed in the panel.
  const arenaSummary = [
    '/* code-studio: arena summary */',
    '(function () {',
    '  function refresh() {',
    "    fetch('/api/v1/arena/matches').then(function (r) { return r.json(); }).then(function (j) {",
    '      var data = (j && j.data) || {};',
    '      var matches = data.matches || [];',
    "      var live = matches.filter(function (m) { return String(m.status || '').toLowerCase() === 'active'; }).length;",
    "      var note = document.getElementById('panelNote');",
    '      if (!note) return;',
    "      var base = String(note.textContent || '').split(' · ')[0];",
    "      note.textContent = live ? base + ' · ' + live + ' live now' : (matches.length ? base + ' · ' + matches.length + ' match' + (matches.length === 1 ? '' : 'es') : base);",
    '    }).catch(function () {});',
    '  }',
    "  if (document.readyState !== 'loading') refresh();",
    "  else window.addEventListener('load', function () { setTimeout(refresh, 1500); });",
    '})();',
  ].join('\n');

  const spec = (id, title, objective, checks, commands, patches, deps = []) => ({
    id,
    level: 3,
    moduleId: 'site',
    title,
    objective,
    deps,
    inputs: [],
    outputs: [],
    files: [],
    tests: [],
    packages: [],
    references: [],
    acceptance: [objective],
    subtasks: [{ id: `${id}.1`, objective, status: 'pending' }],
    complexity: 1,
    agentRole: 'remote',
    status: 'PLANNED',
    attempts: 0,
    history: [],
    evidence: null,
    branch: null,
    workspace: null,
    note: '',
    lease: null,
    generator: 'site',
    remoteSpec: { slug: 'aigameria', checks, commands, patches },
  });

  const tasks = {
    'T-site-routes': spec(
      'T-site-routes',
      'Read the live site from the server',
      'The home page and the menu API answer 200 when the server itself asks for them.',
      [
        { id: 'home', url: 'https://aigameria.com/', expect: 200 },
        { id: 'menu', url: 'https://aigameria.com/api/v1/menu', expect: 200 },
      ],
      [
        { id: 'home', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/", expect: '200' },
        { id: 'menu', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/api/v1/menu", expect: '200' },
      ],
    ),
    'T-site-arena': spec(
      'T-site-arena',
      'The arena feed lists the real matches',
      'The arena API returns its matches and the arena page loads the script that draws them.',
      [{ id: 'matches', url: 'https://aigameria.com/api/v1/arena/matches', expect: 200 }],
      [
        { id: 'matches', run: "curl -s --max-time 10 https://aigameria.com/api/v1/arena/matches | head -c 400", expect: 'matches' },
        { id: 'feed', run: "grep -c '/api/v1/arena/matches' /var/www/aigameria-hub/arena/cs-arena.js", expect: '1' },
      ],
    ),
    'T-site-search': spec(
      'T-site-search',
      'Search answers a two-character query',
      'The search API answers a two-letter query on the server and the API service is running.',
      [{ id: 'search', url: 'https://aigameria.com/api/v1/search?q=gt', expect: 200 }],
      [
        {
          id: 'search',
          run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 'https://aigameria.com/api/v1/search?q=gt'",
          expect: '200',
        },
        { id: 'service', run: 'systemctl is-active aigameria-api', expect: 'active' },
      ],
    ),
    'T-site-live': spec(
      'T-site-live',
      'The hub shows the live arena feed',
      'The hub panel names how many matches the arena holds, and the page serves the new script.',
      [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
      [
        { id: 'script', run: "grep -c 'code-studio: arena summary' /var/www/aigameria-hub/js/app.js", expect: '1' },
        { id: 'version', run: "grep -c 'app.js?v=12' /var/www/aigameria-hub/index.html", expect: '1' },
      ],
      [
        { file: '/var/www/aigameria-hub/js/app.js', find: '/* code-studio: arena summary */', append: arenaSummary, check: 'node' },
        {
          file: '/var/www/aigameria-hub/index.html',
          find: 'app.js?v=12',
          replace: { from: 'app.js?v=11', to: 'app.js?v=12' },
          check: 'html',
        },
      ],
    ),
    'T-site-service': spec(
      'T-site-service',
      'nginx and the arena page are healthy',
      'nginx accepts its configuration, both services run and the arena page answers 200.',
      [{ id: 'arena', url: 'https://aigameria.com/arena/', expect: 200 }],
      [
        { id: 'nginx-config', run: 'nginx -t 2>&1 | tail -1', expect: 'successful' },
        { id: 'nginx', run: 'systemctl is-active nginx', expect: 'active' },
        { id: 'arena', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/arena/", expect: '200' },
      ],
    ),
  };

  return {
    title: 'Aigameria — complete the live site',
    blueprint: {
      id: 'aigameria-site',
      name: 'Aigameria site completion',
      summary: 'One task per job on the server: it changes the site over ssh, verifies the change with a command and the live route, and every task is reported to Telegram. No model provider needed.',
      stack: { runtime: 'Node.js over SSH', dependencies: [], database: 'the site backend', tests: 'curl and systemctl on the server', ui: 'the existing Aigameria site' },
      reuse: [
        { name: 'OpenSSH client', url: 'https://www.openssh.com', license: 'BSD', reason: 'The remote checks run over the same ssh client the app already uses.' },
      ],
    },
    modules: [{ id: 'site', name: 'Live site', objective: 'Keep every public route answering and say what is missing' }],
    tasks,
    variables: {},
  };
}

export function buildBlueprintPlan({ prompt, blueprint }) {
  const dag = blueprint.dag || {};
  const modules = [];
  for (const capability of blueprint.capabilities) {
    let module = modules.find((item) => item.id === capability.module);
    if (!module) {
      module = { id: capability.module, name: titleCase(capability.module), objective: capability.objective.slice(0, 140) };
      modules.push(module);
    }
  }

  const tasks = {};
  for (const capability of blueprint.capabilities) {
    const taskId = `T-${capability.id}`;
    const deps = (dag[capability.id] || []).map((id) => `T-${id}`);
    const inputs = capabilitiesOf(blueprint, dag[capability.id] || []).flatMap((dependency) => dependency.files);
    tasks[taskId] = {
      id: taskId,
      level: 3,
      moduleId: capability.module,
      title: capability.title,
      objective: capability.objective,
      deps,
      inputs,
      outputs: capability.files,
      files: capability.files,
      tests: capability.tests || [],
      packages: capability.packages || [],
      references: capability.references || [],
      acceptance: capability.acceptance || [],
      subtasks: (capability.acceptance || []).map((text, index) => ({
        id: `${taskId}.${index + 1}`,
        objective: text,
        status: 'pending',
      })),
      complexity: capability.complexity || 2,
      agentRole: capability.agentRole || 'coding',
      status: 'PLANNED',
      attempts: 0,
      history: [],
      evidence: null,
      branch: null,
      workspace: null,
      note: '',
      lease: null,
      generator: 'blueprint',
    };
  }

  return {
    title: `${blueprint.appName} — ${headline(prompt)}`,
    blueprint: {
      id: blueprint.id,
      name: blueprint.name,
      summary: blueprint.summary,
      stack: blueprint.stack,
      reuse: blueprint.reuse,
    },
    modules,
    tasks,
    variables: { APP_NAME: blueprint.appName, APP_SLUG: blueprint.slug },
  };
}

async function planWithProvider({ prompt, provider }) {
  const { completeJson } = await import('./agents/llm.js');
  const schema = {
    title: 'short product name',
    modules: [{ id: 'kebab-case id', name: 'Module name', objective: 'one sentence' }],
    tasks: [
      {
        id: 'T-slug',
        moduleId: 'kebab-case id',
        title: 'Task title',
        objective: 'what this unit of work delivers, one or two sentences',
        deps: ['T-other'],
        outputs: ['relative/file/path'],
        tests: ['relative/test/file'],
        packages: ['name@range'],
        acceptance: ['verifiable criterion'],
        complexity: 1,
      },
    ],
  };
  const result = await completeJson({
    provider,
    system:
      'You are the planning agent of an autonomous software factory. Decompose the mission into modules and independently ' +
      'executable tasks. Every task must produce real files and its own automated tests. Prefer reusing existing open-source ' +
      'components over new code. Tasks whose work does not overlap files may run in parallel; express ordering with deps.',
    user: `Mission: ${prompt}\n\nAnswer with JSON exactly matching this shape:\n${JSON.stringify(schema, null, 2)}`,
  });

  if (!result || !Array.isArray(result.tasks) || !result.tasks.length) {
    throw new NeedsProviderError('The planning provider returned no usable task tree.');
  }

  const modules = (result.modules || []).map((module) => ({
    id: String(module.id || uid('mod')),
    name: String(module.name || 'Module'),
    objective: String(module.objective || ''),
  }));

  const tasks = {};
  result.tasks.forEach((task, index) => {
    const id = String(task.id || `T-task-${index + 1}`).replace(/[^\w-]/g, '');
    const outputs = Array.isArray(task.outputs) ? task.outputs.map(String) : [];
    const acceptance = Array.isArray(task.acceptance) ? task.acceptance.map(String) : [];
    tasks[id] = {
      id,
      level: 3,
      moduleId: String(task.moduleId || modules[0]?.id || 'core'),
      title: String(task.title || id),
      objective: String(task.objective || ''),
      deps: (Array.isArray(task.deps) ? task.deps : []).map(String).filter((dep) => dep !== id),
      inputs: [],
      outputs,
      files: outputs,
      tests: Array.isArray(task.tests) ? task.tests.map(String) : [],
      packages: Array.isArray(task.packages) ? task.packages.map(String) : [],
      references: [],
      acceptance,
      subtasks: acceptance.map((text, subtaskIndex) => ({ id: `${id}.${subtaskIndex + 1}`, objective: text, status: 'pending' })),
      complexity: Number(task.complexity) || 2,
      agentRole: 'coding',
      status: 'PLANNED',
      attempts: 0,
      history: [],
      evidence: null,
      branch: null,
      workspace: null,
      note: '',
      lease: null,
      generator: 'provider',
    };
  });

  return {
    title: String(result.title || headline(prompt)),
    blueprint: { id: 'provider-plan', name: String(result.title || 'Mission'), summary: 'Architecture created by the planning agent.', reuse: [] },
    modules: modules.length ? modules : [{ id: 'core', name: 'Core', objective: 'Mission deliverables' }],
    tasks,
    variables: {},
  };
}

/** Generate the files of one blueprint capability, with variables applied. */
export function generateCapabilityFiles(blueprint, capability) {
  return renderFiles(blueprint, capability.files, { APP_NAME: blueprint.appName, APP_SLUG: blueprint.slug });
}

export function rankTasksByLevel(tasks) {
  return Object.values(tasks).sort((a, b) => (a.complexity || 1) - (b.complexity || 1) || a.id.localeCompare(b.id));
}
