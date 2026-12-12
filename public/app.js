const $ = (selector) => document.querySelector(selector);

const nodes = {
  thread: $('#thread'),
  bar: $('#mission-bar'),
  title: $('#mission-title'),
  meta: $('#mission-meta'),
  dot: $('#status-dot'),
  ringValue: $('#ring-value'),
  ringLabel: $('#ring-label'),
  input: $('#input'),
  send: $('#send'),
  hints: $('#hints'),
  sheet: $('#sheet'),
  sheetBody: $('#sheet-body'),
  sheetTitle: $('#sheet-title'),
  backdrop: $('#sheet-backdrop'),
  toast: $('#toast'),
  brandSub: $('#brand-sub'),
  runner: $('#btn-runner'),
};

const state = {
  mission: null,
  missions: [],
  settings: null,
  system: null,
  selfTest: null,
  stream: null,
  sheet: null,
  busy: false,
  error: '',
  refreshTimer: null,
  files: null,
  fileContent: null,
};

const STATUS_LABEL = {
  PLANNING: 'Planning',
  RESEARCHING: 'Researching',
  EXECUTING: 'Building',
  INTEGRATING: 'Integrating',
  VERIFYING: 'Verifying',
  COMPLETED: 'Complete',
  FAILED: 'Stopped',
  BLOCKED: 'Blocked',
  PAUSED: 'Paused',
  CANCELLED: 'Cancelled',
};

const SUGGESTIONS = [
  'Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.',
  'Build a task tracker for a small studio: projects, assignments, notifications and an admin dashboard.',
];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function timeOf(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function toast(message) {
  nodes.toast.textContent = message;
  nodes.toast.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    nodes.toast.hidden = true;
  }, 3600);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  // Surface the server's own reason, not just the status code.
  if (!response.ok) {
    throw new Error((payload && (payload.error || payload.reason)) || `Request failed (${response.status})`);
  }
  return payload || {};
}

/* ---------- rendering ---------- */

function setRing(percent) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const circumference = 2 * Math.PI * 17;
  nodes.ringValue.style.strokeDasharray = String(circumference);
  nodes.ringValue.style.strokeDashoffset = String(circumference * (1 - clamped / 100));
  nodes.ringLabel.textContent = `${clamped}%`;
}

function renderBar() {
  const mission = state.mission;
  if (!mission) {
    nodes.bar.hidden = true;
    nodes.brandSub.textContent = 'autonomous · find first, code last';
    return;
  }
  nodes.bar.hidden = false;
  const label = STATUS_LABEL[mission.status] || mission.status;
  const progress = mission.progress || { completed: 0, total: 0, percent: 0 };
  nodes.title.textContent = mission.title;
  nodes.meta.textContent = `${label} · ${progress.completed}/${progress.total} tasks · ${mission.stats?.agentsUsed || 0} agent run(s)`;
  nodes.dot.className = `status-dot ${
    ['FAILED', 'BLOCKED'].includes(mission.status) ? 'bad' : mission.status === 'COMPLETED' ? 'good' : mission.running ? 'running' : ''
  }`;
  setRing(progress.percent || 0);
  const finished = ['COMPLETED', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(mission.status);
  nodes.runner.hidden = finished;
  nodes.runner.textContent = mission.running ? 'Pause' : 'Resume';
  nodes.brandSub.textContent = mission.blueprint ? mission.blueprint.name : 'autonomous · find first, code last';
}

function emptyState() {
  return `
    <div class="empty-state">
      <h1>What should I build?</h1>
      <p>Describe the software. I plan it, research existing implementations, build it with parallel agents and hand you one tested project.</p>
      <div class="suggestions">
        ${SUGGESTIONS.map((text) => `<button class="suggestion" type="button" data-action="suggest" data-text="${escapeHtml(text)}">${escapeHtml(text)}</button>`).join('')}
      </div>
    </div>
  `;
}

function renderThread() {
  const mission = state.mission;
  if (!mission) {
    nodes.thread.innerHTML = emptyState();
    return;
  }
  const bubbles = mission.chat
    .map(
      (message) => `
      <div class="bubble ${message.role === 'user' ? 'user' : 'factory'}">
        ${escapeHtml(message.text)}
        <span class="stamp">${timeOf(message.at)}</span>
      </div>`,
    )
    .join('');

  const chips = [];
  if (mission.research?.status === 'done') {
    chips.push(`<span class="chip">research: ${(mission.research.findings || []).length} candidate(s), ${(mission.research.selected || []).length} reused</span>`);
  }
  const done = (mission.tasks || []).filter((task) => task.status === 'COMPLETED').length;
  const failed = (mission.tasks || []).filter((task) => ['FAILED', 'BLOCKED'].includes(task.status)).length;
  if (done) chips.push(`<span class="chip ok">${done} task(s) verified</span>`);
  if (failed) chips.push(`<span class="chip bad">${failed} task(s) failed or blocked</span>`);
  if (mission.verification) {
    const failing = (mission.checks || []).filter((check) => check.exitCode !== 0).length;
    chips.push(
      `<span class="chip ${mission.verification.verified ? 'ok' : 'bad'}">checks: ${failing ? `${failing} failing` : 'all passed'} · ${mission.verification.tests?.passed || 0}/${mission.verification.tests?.total || 0} test(s)</span>`,
    );
  }
  if (mission.reportReady) chips.push('<span class="chip">report ready</span>');

  const typing = mission.running
    ? `<div class="bubble factory"><span class="typing"><i></i><i></i><i></i></span></div>`
    : '';

  nodes.thread.innerHTML = `${bubbles}${chips.length ? `<div class="chip-row">${chips.join('')}</div>` : ''}${typing}`;
  nodes.thread.scrollTop = nodes.thread.scrollHeight;
}

function renderHints() {
  const mission = state.mission;
  const hints = [];
  if (!mission) {
    hints.push('The chat is the only interface you need.');
  } else {
    hints.push(`Mission ${mission.id}`);
    if (mission.blueprint) hints.push(mission.blueprint.stack?.runtime || '');
    if (mission.planning?.providerUsed) hints.push('planned by provider');
  }
  nodes.hints.innerHTML = hints.filter(Boolean).map((hint) => `<span class="hint-chip">${escapeHtml(hint)}</span>`).join('');
}

function render() {
  renderBar();
  renderThread();
  renderHints();
  if (state.sheet) renderSheet();
}

/* ---------- markdown (report) ---------- */

function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function renderMarkdown(markdown) {
  const lines = String(markdown || '').split('\n');
  const out = [];
  let inTable = false;
  let inList = false;
  const closeBlocks = () => {
    if (inTable) {
      out.push('</tbody></table>');
      inTable = false;
    }
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };
  for (const line of lines) {
    if (!line.trim()) {
      closeBlocks();
      continue;
    }
    if (/^\|/.test(line)) {
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      if (cells.every((cell) => /^-{2,}$/.test(cell) || cell === '')) continue;
      if (!inTable) {
        out.push(`<table><thead><tr>${cells.map((cell) => `<th>${inline(cell)}</th>`).join('')}</tr></thead><tbody>`);
        inTable = true;
      } else {
        out.push(`<tr>${cells.map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`);
      }
      continue;
    }
    closeBlocks();
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inline(line.replace(/^[-*]\s+/, ''))}</li>`);
      continue;
    }
    if (/^---+$/.test(line)) {
      out.push('<hr />');
      continue;
    }
    out.push(`<p>${inline(line)}</p>`);
  }
  closeBlocks();
  return out.join('\n');
}

/* ---------- sheets ---------- */

function openSheet(kind, title) {
  state.sheet = kind;
  state.sheetTitle = title;
  nodes.sheet.hidden = false;
  nodes.backdrop.hidden = false;
  nodes.sheetTitle.textContent = title;
  renderSheet();
  if (kind === 'report' && state.mission) loadReport();
  if (kind === 'missions') loadMissions();
  if (kind === 'settings') loadSettings();
  if (kind === 'files' && state.mission) loadFiles();
}

function closeSheet() {
  state.sheet = null;
  nodes.sheet.hidden = true;
  nodes.backdrop.hidden = true;
  nodes.sheetBody.innerHTML = '';
}

function taskBadge(status) {
  return `<span class="badge ${status}">${escapeHtml(String(status).toLowerCase())}</span>`;
}

function evidenceBlock(task) {
  const evidence = task.evidence;
  if (!evidence) return '<div class="task-sub">No evidence recorded yet.</div>';
  const commands = (evidence.commands || [])
    .map((command) => `${command.command} → exit ${command.exitCode} (${command.durationMs}ms)\n${command.output || ''}`)
    .join('\n\n');
  // A site task works on the server: its own commands are shown as they ran there.
  const serverCommands = evidence.serverCommands || [];
  const server = serverCommands
    .map((command) => {
      const status = command.exitCode === null ? 'not run' : `exit ${command.exitCode} · ${command.ok ? 'PASS' : 'FAIL'}`;
      return `${command.id} → ${status}${command.expect ? ` (expected ${command.expect})` : ''}\n${command.command}\n${command.output || ''}${command.note ? `\n${command.note}` : ''}`;
    })
    .join('\n\n');
  const serverSummary = serverCommands.length
    ? ` · ${serverCommands.filter((command) => command.ok).length}/${serverCommands.length} command(s) on the server`
    : '';
  // A site task changes the server: every file it wrote there is listed with its backup.
  const serverPatches = evidence.serverPatches || [];
  const changes = serverPatches
    .map((patch) => `${patch.file}\n${patch.action} · ${patch.ok ? 'PASS' : 'FAIL'}${patch.backup ? ` · backup ${patch.backup}` : ''}${patch.note ? `\n${patch.note}` : ''}`)
    .join('\n\n');
  const tests = evidence.tests ? `tests ${evidence.tests.passed}/${evidence.tests.total} passed` : 'no tests declared';
  return `
    <div class="task-sub">
      ${escapeHtml(evidence.agent || 'agent')} · ${escapeHtml(tests)} ·
      ${evidence.verified ? 'verified' : 'not verified'} ·
      ${evidence.filesChanged || (evidence.files || []).length} file(s)
      ${evidence.commit ? `· commit ${escapeHtml(String(evidence.commit).slice(0, 10))}` : ''}${escapeHtml(serverSummary)}
    </div>
    ${
      serverPatches.length
        ? `<details class="evidence">
      <summary>Changes on the server (${serverPatches.filter((patch) => patch.ok).length}/${serverPatches.length} applied)</summary>
      <pre>${escapeHtml(changes)}</pre>
    </details>`
        : ''
    }
    ${
      serverCommands.length
        ? `<details class="evidence">
      <summary>Commands on the server (${serverCommands.filter((command) => command.ok).length}/${serverCommands.length} passed)</summary>
      <pre>${escapeHtml(server)}</pre>
    </details>`
        : ''
    }
    <details class="evidence">
      <summary>Commands and output</summary>
      <pre>${escapeHtml(commands || 'none')}</pre>
    </details>
    <details class="evidence">
      <summary>Files produced</summary>
      <pre>${escapeHtml((evidence.files || []).map((file) => `${file.path} (${file.lines || 0} lines)`).join('\n') || 'none')}</pre>
    </details>
  `;
}

function missionSheet() {
  const mission = state.mission;
  if (!mission) return '<div class="empty">No mission selected.</div>';
  const progress = mission.progress || {};
  const modules = mission.modules || [];
  const tasksByModule = (moduleId) => (mission.tasks || []).filter((task) => task.moduleId === moduleId);
  const research = mission.research;
  const integrations = mission.integrations || [];

  return `
    <section class="section">
      <h3>Overview</h3>
      <dl class="kv">
        <dt>Status</dt><dd>${escapeHtml(mission.status)} · ${escapeHtml(mission.phase)}</dd>
        <dt>Progress</dt><dd>${progress.completed || 0} / ${progress.total || 0} tasks (${progress.percent || 0}%)</dd>
        <dt>Architecture</dt><dd>${escapeHtml(mission.blueprint?.name || 'not planned yet')}</dd>
        <dt>Runtime</dt><dd>${escapeHtml(mission.blueprint?.stack?.runtime || '—')}</dd>
        <dt>Dependencies</dt><dd>${escapeHtml((mission.blueprint?.stack?.dependencies || []).join(', ') || 'none')}</dd>
        <dt>Agents</dt><dd>${mission.agentRuns?.length || 0} run(s) · retries ${mission.stats?.retries || 0}</dd>
        <dt>Integration</dt><dd>${integrations.filter((entry) => entry.status === 'merged').length} merged branch(es)</dd>
        ${mission.error ? `<dt>Error</dt><dd>${escapeHtml(mission.error)}</dd>` : ''}
      </dl>
      <div class="row" style="margin-top:12px">
        <button class="ghost-btn" type="button" data-action="open-files">Open project files</button>
        <button class="ghost-btn" type="button" data-action="open-report">Open report</button>
      </div>
    </section>

    <section class="section">
      <h3>Task tree</h3>
      ${modules
        .map((module) => {
          const tasks = tasksByModule(module.id);
          if (!tasks.length) return '';
          return `
            <div style="margin-bottom:14px">
              <div class="task-sub" style="margin-bottom:6px">${escapeHtml(module.name)}</div>
              <div class="task-list">
                ${tasks
                  .map(
                    (task) => `
                  <div class="task-item">
                    <div class="task-head">
                      <span class="task-name">${escapeHtml(task.title)}</span>
                      ${taskBadge(task.status)}
                    </div>
                    <div class="task-sub">${escapeHtml(task.id)} · level ${task.level} · depends on ${escapeHtml((task.deps || []).join(', ') || '—')} · complexity ${task.complexity}${task.attempts ? ` · attempts ${task.attempts}` : ''}</div>
                    ${task.note ? `<div class="task-sub">${escapeHtml(task.note)}</div>` : ''}
                    ${task.subtasks?.length ? `<div class="task-sub">${task.subtasks.filter((subtask) => subtask.status !== 'pending').length}/${task.subtasks.length} acceptance checks cleared</div>` : ''}
                    ${evidenceBlock(task)}
                  </div>`,
                  )
                  .join('')}
              </div>
            </div>`;
        })
        .join('') || '<div class="task-sub">No tasks yet.</div>'}
    </section>

    <section class="section">
      <h3>Research</h3>
      ${
        research
          ? `
        <div class="task-sub" style="margin-bottom:8px">
          ${escapeHtml((research.queries || []).join(' · '))} — ${research.network ? 'live registries' : 'offline mode'}
        </div>
        <div class="list">
          ${(research.findings || [])
            .slice(0, 12)
            .map(
              (item) => `<div class="list-item">
                ${escapeHtml(item.name)} <span class="badge">${escapeHtml(item.source)}</span>
                <div class="meta">${escapeHtml(item.license || 'unknown licence')} · ${escapeHtml(item.licenseRisk || '')}</div>
                <div class="meta"><a href="${escapeHtml(item.url || '#')}" target="_blank" rel="noreferrer">${escapeHtml(item.url || '')}</a></div>
              </div>`,
            )
            .join('') || '<div class="task-sub">No live candidates were returned; see the curated catalogue in the report.</div>'}
        </div>`
          : '<div class="task-sub">Research has not started.</div>'
      }
    </section>

    <section class="section">
      <h3>Integration and checks</h3>
      <div class="task-list">
        ${integrations
          .slice(-8)
          .map(
            (entry) => `<div class="task-item">
              <div class="task-head">
                <span class="task-name">${escapeHtml(entry.taskId)}</span>
                ${taskBadge(entry.status === 'merged' ? 'COMPLETED' : 'FAILED')}
              </div>
              <div class="task-sub">${escapeHtml(entry.commit ? String(entry.commit).slice(0, 12) : 'no commit')}${entry.conflicts?.length ? ` · conflicts: ${escapeHtml(entry.conflicts.join(', '))}` : ''}</div>
            </div>`,
          )
          .join('') || '<div class="task-sub">Nothing merged yet.</div>'}
      </div>
      <div class="task-list" style="margin-top:10px">
        ${(mission.checks || [])
          .map(
            (check) => `<div class="task-item">
              <div class="task-head">
                <span class="task-name">${escapeHtml(check.name)}</span>
                ${taskBadge(check.exitCode === 0 ? 'COMPLETED' : 'FAILED')}
              </div>
              <div class="task-sub">${escapeHtml(check.command)}</div>
              <details class="evidence"><summary>Output</summary><pre>${escapeHtml(check.output || '')}</pre></details>
            </div>`,
          )
          .join('') || '<div class="task-sub">Checks run after the build phase.</div>'}
      </div>
    </section>
  `;
}

function settingsSheet() {
  const settings = state.settings || { provider: {}, concurrency: 3, maxRetries: 2 };
  const system = state.system || {};
  const drivers = system.drivers || [];
  const options = ['auto', 'builtin', ...drivers.map((driver) => driver.id)];
  return `
    <section class="section">
      <h3>Pipeline</h3>
      <form id="settings-form">
        <div class="field">
          <label for="concurrency">Parallel agents (1–8)</label>
          <input id="concurrency" name="concurrency" type="number" min="1" max="8" value="${settings.concurrency ?? 3}" />
          <small>Each agent works in its own git worktree, so parallel tasks never edit the same directory.</small>
        </div>
        <div class="field">
          <label for="maxRetries">Retries per failing task (0–6)</label>
          <input id="maxRetries" name="maxRetries" type="number" min="0" max="6" value="${settings.maxRetries ?? 2}" />
        </div>
        <div class="field">
          <label for="agentDriver">Coding agent</label>
          <select id="agentDriver" name="agentDriver">
            ${options
              .map((id) => {
                const driver = drivers.find((item) => item.id === id);
                const suffix = driver ? (driver.installed ? ' — installed' : ' — not installed') : '';
                return `<option value="${id}" ${settings.agentDriver === id ? 'selected' : ''}>${escapeHtml(id + suffix)}</option>`;
              })
              .join('')}
          </select>
          <small>auto uses the built-in blueprint agent for blueprint tasks and the provider agent for planned tasks. External CLIs must be installed in the image.</small>
        </div>
        <div class="field">
          <label for="baseUrl">Model provider base URL</label>
          <input id="baseUrl" name="baseUrl" placeholder="https://your-provider/v1" value="${escapeHtml(settings.provider?.baseUrl || '')}" />
          <small>Any OpenAI-compatible chat-completions endpoint. Leave empty to use the built-in agents only.</small>
        </div>
        <div class="field">
          <label for="model">Model</label>
          <input id="model" name="model" placeholder="model name" value="${escapeHtml(settings.provider?.model || '')}" />
        </div>
        <div class="field">
          <label for="apiKey">API key ${settings.provider?.hasApiKey ? '(stored)' : ''}</label>
          <input id="apiKey" name="apiKey" type="password" placeholder="${settings.provider?.hasApiKey ? 'keep the stored key' : 'optional'}" autocomplete="off" />
          <small>The key never leaves the server and is never returned to this page.</small>
        </div>
        <div class="field">
          <label for="researchOffline">Research</label>
          <select id="researchOffline" name="researchOffline">
            <option value="false" ${settings.researchOffline ? '' : 'selected'}>Search live registries</option>
            <option value="true" ${settings.researchOffline ? 'selected' : ''}>Offline (curated catalogue only)</option>
          </select>
        </div>
        <div class="row">
          <button class="primary-btn" type="submit">Save settings</button>
          <button class="ghost-btn" type="button" data-action="self-test">Run factory self-test</button>
        </div>
      </form>
      ${state.selfTest ? selfTestBlock() : ''}
    </section>
    <section class="section">
      <h3>Remote Linux server</h3>
      <form id="remote-form">
        <div class="field">
          <label for="remoteHost">Host or IP address</label>
          <input id="remoteHost" name="host" value="${escapeHtml(settings.remote?.host || '')}" placeholder="192.168.1.20" />
        </div>
        <div class="field">
          <label for="remoteUser">User name</label>
          <input id="remoteUser" name="user" value="${escapeHtml(settings.remote?.user || '')}" placeholder="root" autocomplete="off" />
        </div>
        <div class="field">
          <label for="remotePort">SSH port</label>
          <input id="remotePort" name="port" type="number" min="1" max="65535" value="${settings.remote?.port || 22}" />
        </div>
        <div class="field">
          <label for="remotePassword">Password ${settings.remote?.hasPassword ? '(stored — leave empty to keep it)' : ''}</label>
          <input id="remotePassword" name="password" type="password" autocomplete="new-password" placeholder="SSH password, stored on the server only" />
          <small>Change it on the server after the first login. It is sent to sshpass through the environment, never in a command or a log.</small>
        </div>
        <div class="field">
          <label for="remoteKey">Private key ${settings.remote?.hasKey ? '(stored — leave empty to keep it)' : ''}</label>
          <textarea id="remoteKey" name="key" placeholder="Paste the private key. It is stored on the server and never shown again."></textarea>
          <small>The key only lives in this app's settings file, never in a log or in this page.</small>
        </div>
        <div class="row">
          <button class="primary-btn" type="submit">Save remote server</button>
          <button class="ghost-btn" type="button" data-action="test-ssh">Test SSH connection</button>
        </div>
      </form>
      ${
        state.sshTest
          ? `<div class="task-item" style="margin-top:12px">
              <div class="task-head">
                <span class="task-name">SSH connection</span>
                ${taskBadge(state.sshTest.running ? 'RUNNING' : state.sshTest.ok ? 'COMPLETED' : 'FAILED')}
              </div>
              <div class="task-sub">${escapeHtml(state.sshTest.command || '')}${
                state.sshTest.exitCode !== undefined && state.sshTest.exitCode !== null ? ` · exit ${state.sshTest.exitCode}` : ''
              }</div>
              ${state.sshTest.reason ? `<div class="task-sub">${escapeHtml(state.sshTest.reason)}</div>` : ''}
              <details class="evidence"><summary>Output</summary><pre>${escapeHtml(state.sshTest.output || '')}</pre></details>
            </div>`
          : ''
      }
      ${
        state.remoteRun
          ? `<div class="task-item" style="margin-top:12px">
              <div class="task-head">
                <span class="task-name">Server command</span>
                ${taskBadge(state.remoteRun.running ? 'RUNNING' : state.remoteRun.ok ? 'COMPLETED' : 'FAILED')}
              </div>
              <div class="task-sub">${escapeHtml(state.remoteRun.command || '')}${
                state.remoteRun.exitCode !== undefined && state.remoteRun.exitCode !== null ? ` · exit ${state.remoteRun.exitCode}` : ''
              }</div>
              ${state.remoteRun.reason ? `<div class="task-sub">${escapeHtml(state.remoteRun.reason)}</div>` : ''}
              <details class="evidence" open><summary>Output</summary><pre>${escapeHtml(state.remoteRun.output || '')}</pre></details>
            </div>`
          : ''
      }
      <form id="remote-command-form" style="margin-top:14px">
        <div class="field">
          <label for="remoteCommand">Run a command on the server</label>
          <input id="remoteCommand" name="command" placeholder="ls -la /var/www" autocomplete="off" spellcheck="false" />
          <small>Nothing is installed or changed by this box; it only reads what you ask and shows the real output.</small>
        </div>
        <div class="row"><button class="primary-btn" type="submit">Run on server</button></div>
      </form>
    </section>
    <section class="section">
      <h3>Runtime</h3>
      <dl class="kv">
        <dt>Node</dt><dd>${escapeHtml(system.node || '—')}</dd>
        <dt>git</dt><dd>${system.git ? 'available' : 'missing — workspaces fall back to directories'}</dd>
        <dt>npm</dt><dd>${system.npm ? 'available' : 'missing'}</dd>
        <dt>Missions</dt><dd>${system.missions ?? 0} · running ${system.running ?? 0}</dd>
        <dt>Data</dt><dd>${escapeHtml(system.dataDir || '')}</dd>
        <dt>Blueprints</dt><dd>${escapeHtml((system.blueprints || []).map((blueprint) => blueprint.id).join(', ') || 'none')}</dd>
        <dt>Providers</dt><dd>${escapeHtml((drivers || []).map((driver) => `${driver.id}${driver.installed ? ' ✓' : ' ✗'}`).join(' · ') || 'none')}</dd>
      </dl>
    </section>
  `;
}

function selfTestBlock() {
  const result = state.selfTest;
  return `
    <div class="task-item" style="margin-top:12px">
      <div class="task-head">
        <span class="task-name">Factory self-test</span>
        ${taskBadge(result.exitCode === 0 ? 'COMPLETED' : 'FAILED')}
      </div>
      <div class="task-sub">${result.counts?.passed || 0} passed · ${result.counts?.failed || 0} failed · ${Math.round((result.durationMs || 0) / 100) / 10}s</div>
      <details class="evidence"><summary>Output</summary><pre>${escapeHtml(result.output || '')}</pre></details>
    </div>
  `;
}

function missionsSheet() {
  if (!state.missions.length) return '<div class="empty">No missions yet.</div>';
  return `<div class="list">${state.missions
    .map(
      (mission) => `<div class="list-item" data-action="open-mission" data-id="${mission.id}">
        <div class="task-head">
          <span class="task-name">${escapeHtml(mission.title)}</span>
          <span class="badge ${mission.status}">${escapeHtml((STATUS_LABEL[mission.status] || mission.status).toLowerCase())}</span>
        </div>
        <div class="meta">${mission.progress.completed}/${mission.progress.total} tasks · ${escapeHtml(mission.blueprint || 'no architecture')} · ${timeOf(mission.createdAt)}</div>
      </div>`,
    )
    .join('')}</div>`;
}

function filesSheet() {
  const files = state.files;
  if (!files) return '<div class="empty"><span class="spin"></span> Reading the workspace…</div>';
  if (state.fileContent) {
    return `
      <div class="row" style="margin-bottom:10px">
        <button class="ghost-btn" type="button" data-action="close-file">Back</button>
        <span class="task-sub">${escapeHtml(state.fileContent.path)}</span>
      </div>
      <pre>${escapeHtml(state.fileContent.contents)}</pre>
    `;
  }
  return `<div class="list">${files
    .map(
      (file) => `<div class="list-item" ${file.type === 'file' ? `data-action="open-file" data-path="${escapeHtml(file.path)}"` : ''}>
        ${escapeHtml(file.path)}
        <div class="meta">${file.type === 'file' ? `${file.size || 0} bytes` : 'folder'}</div>
      </div>`,
    )
    .join('')}</div>`;
}

function reportSheet() {
  if (!state.report) return '<div class="empty"><span class="spin"></span> Loading the report…</div>';
  return `<div class="report">${renderMarkdown(state.report.markdown || '')}</div>`;
}

function renderSheet() {
  if (!state.sheet) return;
  nodes.sheetTitle.textContent = state.sheetTitle || 'Mission';
  const body = {
    mission: missionSheet,
    settings: settingsSheet,
    missions: missionsSheet,
    files: filesSheet,
    report: reportSheet,
  }[state.sheet];
  nodes.sheetBody.innerHTML = body ? body() : '';
}

/* ---------- data ---------- */

function scheduleRefresh() {
  clearTimeout(state.refreshTimer);
  state.refreshTimer = setTimeout(() => {
    if (state.mission) refreshMission(state.mission.id).catch(() => {});
  }, 400);
}

async function refreshMission(id) {
  const data = await api(`/api/missions/${id}`);
  if (!state.mission || state.mission.id !== id) return;
  state.mission = data.mission;
  render();
}

async function loadMissions() {
  const data = await api('/api/missions');
  state.missions = data.missions;
  if (state.sheet === 'missions') renderSheet();
}

async function loadSettings() {
  const [settings, system] = await Promise.all([api('/api/settings'), api('/api/system')]);
  state.settings = settings.settings;
  state.system = system;
  if (state.sheet === 'settings') renderSheet();
}

async function loadReport() {
  if (!state.mission) return;
  try {
    const data = await api(`/api/missions/${state.mission.id}/report`);
    state.report = data.report;
  } catch {
    // No final report yet is not a dead end: say where the mission really is.
    const mission = state.mission;
    const failed = (mission?.tasks || []).filter((task) => ['FAILED', 'BLOCKED'].includes(task.status)).length;
    state.report = {
      markdown: mission
        ? [
            '# Mission report',
            `There is no final report yet: the mission is **${mission.status}** in phase \`${mission.phase}\`.`,
            `- Progress: ${mission.progress.completed} / ${mission.progress.total} tasks (${mission.progress.percent}%)`,
            `- Running now: ${mission.running ? 'yes' : 'no'}`,
            failed ? `- ${failed} task(s) failed or blocked; their commands are in the mission sheet.` : '',
            mission.error ? `- Stopped because: ${mission.error}` : '',
            'The unified report is written when the mission finishes.',
          ]
            .filter(Boolean)
            .join('\n')
        : 'This mission has no report yet.',
    };
  }
  if (state.sheet === 'report') renderSheet();
}

async function loadFiles() {
  state.files = null;
  state.fileContent = null;
  if (state.sheet === 'files') renderSheet();
  try {
    const data = await api(`/api/missions/${state.mission.id}/files`);
    state.files = data.files;
  } catch (error) {
    state.files = [];
    toast(error.message);
  }
  if (state.sheet === 'files') renderSheet();
}

function connectStream(id) {
  if (state.stream) state.stream.close();
  if (typeof EventSource === 'undefined') return;
  const stream = new EventSource(`/api/missions/${id}/events`);
  state.stream = stream;
  stream.onmessage = (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload.type === 'snapshot') {
      state.mission = payload.mission;
      render();
      return;
    }
    if (payload.type === 'chat') {
      if (state.mission) {
        state.mission.chat = [...state.mission.chat, payload.message];
        renderThread();
      }
      return;
    }
    if (payload.type === 'mission') {
      if (state.mission) {
        state.mission.status = payload.mission.status;
        state.mission.phase = payload.mission.phase;
        state.mission.progress = payload.mission.progress;
        renderBar();
      }
      scheduleRefresh();
      return;
    }
    scheduleRefresh();
  };
  stream.onerror = () => {
    // EventSource retries on its own; nothing to do here.
  };
}

async function openMission(id) {
  closeSheet();
  const data = await api(`/api/missions/${id}`);
  state.mission = data.mission;
  state.report = null;
  if (state.stream) state.stream.close();
  connectStream(id);
  render();
}

async function send(text) {
  const prompt = String(text || '').trim();
  if (!prompt || state.busy) return;
  state.busy = true;
  nodes.send.disabled = true;
  nodes.input.value = '';
  nodes.input.style.height = 'auto';
  try {
    const finished =
      state.mission && ['COMPLETED', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(state.mission.status);
    if (!state.mission || finished) {
      const data = await api('/api/missions', { method: 'POST', body: { prompt } });
      state.mission = data.mission;
      connectStream(data.mission.id);
      render();
    } else {
      await api(`/api/missions/${state.mission.id}/messages`, { method: 'POST', body: { text: prompt } });
      scheduleRefresh();
    }
  } catch (error) {
    toast(error.message);
    nodes.input.value = prompt;
  } finally {
    state.busy = false;
    nodes.send.disabled = false;
    nodes.input.focus();
  }
}

/* ---------- events ---------- */

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.id === 'composer') {
    event.preventDefault();
    send(nodes.input.value);
    return;
  }
  if (form.id === 'remote-command-form') {
    event.preventDefault();
    const command = String(document.getElementById('remoteCommand')?.value || '').trim();
    if (!command) return;
    api('/api/remote/run', { method: 'POST', body: { command } })
      .then((result) => {
        state.remoteRun = result;
        renderSheet();
      })
      .catch((error) => {
        state.remoteRun = { ok: false, command, output: error.message };
        renderSheet();
      });
    return;
  }
  if (form.id === 'remote-form') {
    event.preventDefault();
    // Read the fields by id: a number input must keep exactly what was typed.
    const field = (id) => String(document.getElementById(id)?.value ?? '');
    api('/api/settings', {
      method: 'PUT',
      body: {
        remote: {
          host: field('remoteHost').trim(),
          user: field('remoteUser').trim(),
          port: Number(field('remotePort')) || 22,
          password: field('remotePassword'),
          key: field('remoteKey'),
        },
      },
    })
      .then(() => {
        rememberRemote({
          host: field('remoteHost').trim(),
          user: field('remoteUser').trim(),
          port: Number(field('remotePort')) || 22,
          password: field('remotePassword'),
        });
        toast('Remote server saved');
        return loadSettings();
      })
      .catch((error) => toast(error.message));
    return;
  }
  if (form.id === 'settings-form') {
    event.preventDefault();
    const data = new FormData(form);
    api('/api/settings', {
      method: 'PUT',
      body: {
        concurrency: Number(data.get('concurrency')),
        maxRetries: Number(data.get('maxRetries')),
        agentDriver: data.get('agentDriver'),
        researchOffline: data.get('researchOffline') === 'true',
        provider: {
          label: state.settings?.provider?.label || 'OpenAI-compatible endpoint',
          baseUrl: data.get('baseUrl'),
          model: data.get('model'),
          apiKey: data.get('apiKey'),
        },
      },
    })
      .then(() => {
        toast('Settings saved');
        return loadSettings();
      })
      .catch((error) => toast(error.message));
  }
});

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-action]');
  if (nodes.backdrop === event.target) {
    closeSheet();
    return;
  }
  if (!trigger) return;
  const action = trigger.dataset.action;
  const run = (fn) => Promise.resolve(fn()).catch((error) => toast(error.message));
  switch (action) {
    case 'send-mission':
      run(() => send(nodes.input.value));
      break;
    case 'suggest':
      run(() => send(trigger.dataset.text));
      break;
    case 'open-mission':
      run(() => openMission(trigger.dataset.id));
      break;
    case 'open-files':
      openSheet('files', 'Project files');
      break;
    case 'open-report':
      openSheet('report', 'Mission report');
      break;
    case 'close-file':
      state.fileContent = null;
      renderSheet();
      break;
    case 'open-file':
      run(async () => {
        const data = await api(`/api/missions/${state.mission.id}/file?path=${encodeURIComponent(trigger.dataset.path)}`);
        state.fileContent = data;
        renderSheet();
      });
      break;
    case 'test-ssh':
      run(async () => {
        state.sshTest = { running: true, command: 'ssh', output: 'Connecting…' };
        renderSheet();
        state.sshTest = await api('/api/remote/test', { method: 'POST' });
        renderSheet();
        toast(state.sshTest.ok ? 'SSH connected' : 'SSH did not connect — see the output');
      });
      break;
    case 'self-test':
      run(async () => {
        state.selfTest = { running: true, counts: {}, output: 'Running node --test tests/ …', durationMs: 0 };
        renderSheet();
        state.selfTest = await api('/api/system/self-test', { method: 'POST' });
        renderSheet();
        toast(state.selfTest.exitCode === 0 ? 'Self-test passed' : 'Self-test failed');
      });
      break;
    default:
      break;
  }
});

$('#composer').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    send(nodes.input.value);
  }
});

nodes.input.addEventListener('input', () => {
  nodes.input.style.height = 'auto';
  nodes.input.style.height = `${Math.min(nodes.input.scrollHeight, 132)}px`;
});

$('#btn-missions').addEventListener('click', () => openSheet('missions', 'Missions'));
$('#btn-settings').addEventListener('click', () => openSheet('settings', 'Settings'));
$('#btn-report').addEventListener('click', () => {
  if (!state.mission) {
    toast('No mission yet');
    return;
  }
  openSheet('report', 'Mission report');
});
$('#btn-mission').addEventListener('click', () => {
  if (!state.mission) return;
  openSheet('mission', state.mission.title);
});
$('#sheet-close').addEventListener('click', closeSheet);
nodes.runner.addEventListener('click', () => {
  const mission = state.mission;
  if (!mission) return;
  const run = async () => {
    if (mission.running) {
      await api(`/api/missions/${mission.id}/cancel`, { method: 'POST' });
      toast('Cancelling after the running tasks finish');
    } else if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(mission.status)) {
      openSheet('report', 'Mission report');
      return;
    } else {
      await api(`/api/missions/${mission.id}/resume`, { method: 'POST' });
      toast('Resuming');
    }
    scheduleRefresh();
  };
  run().catch((error) => toast(error.message));
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.sheet) closeSheet();
});

/* ---------- remote server memory ----------
 * A new deployment starts with an empty data directory, so the saved SSH target
 * would be lost on every publish. The browser keeps the last target and puts it
 * back the first time the app sees an empty one. The password stays on this
 * device and on the server, and is never put into the page.
 */
const REMOTE_KEY = 'codeStudio.remote';

function rememberRemote(values) {
  try {
    if (!values.host) return;
    localStorage.setItem(REMOTE_KEY, JSON.stringify(values));
  } catch {
    /* private mode: keep it in memory only */
  }
}

function rememberedRemote() {
  try {
    return JSON.parse(localStorage.getItem(REMOTE_KEY) || 'null');
  } catch {
    return null;
  }
}

async function restoreRemote() {
  const saved = rememberedRemote();
  if (!saved || !saved.host || !saved.user) return false;
  const current = await api('/api/settings');
  if (current.settings?.remote?.host) return false;
  await api('/api/settings', { method: 'PUT', body: { remote: saved } });
  toast('Remote server restored');
  return true;
}

/* ---------- boot ---------- */

(async () => {
  try {
    await restoreRemote().catch(() => {});
    const data = await api('/api/missions');
    state.missions = data.missions;
    if (data.missions.length) {
      await openMission(data.missions[0].id);
    } else {
      render();
      loadSettings().catch(() => {});
    }
  } catch (error) {
    toast(error.message);
    render();
  }
})();
