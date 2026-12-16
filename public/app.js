const $ = (selector) => document.querySelector(selector);

const nodes = {
  statusDot: $('#status-dot'),
  statusText: $('#status-text'),
  thread: $('#thread'),
  messages: $('#messages'),
  input: $('#input'),
  send: $('#send'),
  composer: $('#composer'),
  toast: $('#toast'),
  siteCard: $('#site-card'),
  siteDot: $('#site-dot'),
  siteName: $('#site-name'),
  siteMeta: $('#site-meta'),
  siteWait: $('#site-wait'),
  siteWaitText: $('#site-wait-text'),
  siteError: $('#site-error'),
  siteFrame: $('#site-frame'),
  askCard: $('#ask-card'),
  askList: $('#ask-list'),
};

const state = {
  mission: null,
  busy: false,
  // The site shown in the chat: the mission's preview as the server has it.
  preview: null,
  previewAutoFor: null,
  // The options picked for the questions (or the approval) the mission waits on.
  ask: { missionId: null, key: '', chosen: {}, sent: false },
  stream: null,
  refreshTimer: null,
};

const STATUS_LABEL = {
  VENTURING: 'Checking the idea',
  CLARIFYING: 'Waiting for your answers',
  PLANNING: 'Planning',
  RESEARCHING: 'Researching',
  EXECUTING: 'Building',
  INTEGRATING: 'Integrating',
  VERIFYING: 'Verifying',
  COMPLETED: 'Live',
  ANSWERED: 'Answered',
  FAILED: 'Stopped',
  BLOCKED: 'Blocked',
  PAUSED: 'Paused',
  CANCELLED: 'Cancelled',
};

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

function scrollThread() {
  nodes.thread.scrollTop = nodes.thread.scrollHeight;
}

/* ---------- the chat ---------- */

let messagesSignature = '';

function renderHeader() {
  const mission = state.mission;
  if (!mission) {
    nodes.statusText.textContent = 'say what you want, see it live';
    nodes.statusDot.className = 'dot';
    return;
  }
  const progress = mission.progress || { completed: 0, total: 0 };
  const approvalPending = Boolean(mission.venture?.approval?.required && mission.venture.approval.decision == null);
  const label = approvalPending
    ? 'Waiting for your approval'
    : STATUS_LABEL[mission.status] || mission.status;
  const tone = ['FAILED', 'BLOCKED'].includes(mission.status)
    ? 'bad'
    : mission.status === 'COMPLETED' || mission.status === 'ANSWERED'
      ? 'good'
      : mission.running || mission.status === 'CLARIFYING' || mission.status === 'VENTURING'
        ? 'running'
        : '';
  nodes.statusText.textContent = progress.total ? `${label} · ${progress.completed}/${progress.total}` : label;
  nodes.statusDot.className = `dot ${tone}`;
}

function renderMessages() {
  const mission = state.mission;
  if (!mission) {
    if (messagesSignature !== 'empty') {
      messagesSignature = 'empty';
      nodes.messages.innerHTML = `
        <div class="empty-state">
          <h1>Ask, or say what to build</h1>
          <p>Ask a question and it is answered here from what the real pages say, or say what you want and it is built and shown live, in this chat.</p>
        </div>`;
    }
    return;
  }
  const signature = `${mission.id}:${(mission.chat || []).length}:${mission.running ? 'run' : 'idle'}`;
  if (signature === messagesSignature) return;
  messagesSignature = signature;
  const bubbles = (mission.chat || [])
    .map(
      (message) => `
      <div class="bubble ${message.role === 'user' ? 'user' : 'factory'}">
        ${escapeHtml(message.text)}
        <span class="stamp">${timeOf(message.at)}</span>
      </div>`,
    )
    .join('');
  const typing = mission.running
    ? `<div class="bubble factory"><span class="typing"><i></i><i></i><i></i></span></div>`
    : '';
  nodes.messages.innerHTML = `${bubbles}${typing}`;
  scrollThread();
}

/* ---------- what the mission is waiting to hear, with options to pick ---------- */

let askSignature = '';

/** The question the chat card shows: an approval of the venture's direction, or the founder interview's next one. */
function pendingQuestions(mission) {
  if (!mission) return [];
  const approval = mission.venture?.approval;
  if (approval?.required && approval.decision == null && approval.question) {
    const options = [approval.acceptLabel, approval.keepLabel].filter(Boolean);
    if (options.length) return [{ id: 'approval', text: approval.question, options }];
  }
  const current = mission.interview?.current;
  if (current?.text && (current.options || []).length) return [current];
  // A mission from before the interview still carries its one-shot questions.
  if (mission.status === 'CLARIFYING' && mission.clarify?.questions?.length) return mission.clarify.questions;
  return [];
}

function questionsKey(mission, questions) {
  return `${mission?.id || ''}:${questions
    .map((question) => `${question.id}:${question.text}:${(question.options || []).join(',')}`)
    .join('|')}`;
}

function renderAsk() {
  const mission = state.mission;
  const questions = pendingQuestions(mission);
  const key = questionsKey(mission, questions);
  if (state.ask.missionId !== (mission?.id || null) || state.ask.key !== key) {
    state.ask = { missionId: mission?.id || null, key, chosen: {}, sent: false };
    askSignature = '';
  }
  if (!questions.length || state.ask.sent) {
    nodes.askCard.hidden = true;
    askSignature = '';
    return;
  }
  nodes.askCard.hidden = false;
  const signature = `${key}:${JSON.stringify(state.ask.chosen)}`;
  if (signature === askSignature) return;
  askSignature = signature;
  nodes.askList.innerHTML = questions
    .map(
      (question, index) => `
      <div class="ask-item">
        <p class="ask-text">${index + 1}. ${escapeHtml(question.text)}</p>
        <div class="ask-options">
          ${(question.options || [])
            .map(
              (option) =>
                `<button class="option${state.ask.chosen[question.id] === option ? ' chosen' : ''}" type="button" data-action="answer" data-question="${escapeHtml(question.id)}" data-option="${escapeHtml(option)}">${escapeHtml(option)}</button>`,
            )
            .join('')}
        </div>
      </div>`,
    )
    .join('');
  scrollThread();
}

function chooseAnswer(questionId, option) {
  const mission = state.mission;
  const questions = pendingQuestions(mission);
  if (!questions.length || state.busy || state.ask.sent) return;
  const key = questionsKey(mission, questions);
  if (state.ask.missionId !== mission.id || state.ask.key !== key) {
    state.ask = { missionId: mission.id, key, chosen: {}, sent: false };
  }
  state.ask.chosen[questionId] = option;
  renderAsk();
  // Every question has its answer: the answers go as one message and the work goes on.
  if (questions.every((question) => state.ask.chosen[question.id])) {
    const lines = questions.map((question, index) => `${index + 1}. ${question.text} → ${state.ask.chosen[question.id]}`);
    state.ask.sent = true;
    nodes.askCard.hidden = true;
    send(lines.join('\n')).catch((error) => toast(error.message));
  }
}

/* ---------- the site, live, in the chat ---------- */

function siteName(view) {
  if (view?.kind === 'site' && view.origin) {
    try {
      return new URL(view.origin).host;
    } catch {
      return String(view.origin);
    }
  }
  if (view && state.mission?.title) return state.mission.title;
  return 'Live site';
}

function renderSite() {
  const view = state.preview?.view || null;
  nodes.siteCard.hidden = !view;
  if (!view) return;
  const live = view.state === 'live';
  const starting = view.state === 'starting';
  const failed = view.state === 'failed';
  const tone = live ? 'good' : failed ? 'bad' : starting ? 'running' : '';
  nodes.siteDot.className = `dot ${tone}`;
  nodes.siteName.textContent = siteName(view);
  nodes.siteMeta.textContent = live ? 'live' : failed ? 'not running' : starting ? 'starting…' : '';
  nodes.siteWait.hidden = !starting;
  nodes.siteError.hidden = !failed;
  if (failed) nodes.siteError.textContent = [view.error, view.output].filter(Boolean).join('\n\n') || 'The site did not start.';
  nodes.siteFrame.hidden = !live;
}

function showPreviewPage(preview) {
  const view = preview.view || {};
  if (view.state === 'live' && view.url) {
    // The frame is only pointed at a page once, not on every status refresh.
    if (nodes.siteFrame.dataset.url !== view.url) {
      nodes.siteFrame.dataset.url = view.url;
      nodes.siteFrame.src = view.url;
      scrollThread();
    }
    return;
  }
  if (nodes.siteFrame.dataset.url) {
    nodes.siteFrame.dataset.url = '';
    nodes.siteFrame.src = 'about:blank';
  }
}

function applyPreview(preview, view) {
  if (view.state === 'closed') {
    // The server closed this site (it restarted): the page lets it go, and the
    // mission's own state decides whether it is opened again.
    if (state.preview === preview) leavePreview();
    render();
    return;
  }
  const before = preview.view?.state;
  preview.view = view;
  showPreviewPage(preview);
  renderSite();
  clearTimeout(preview.timer);
  if (view.state === 'starting') pollPreview(preview);
  if (view.state !== before) scrollThread();
}

function pollPreview(preview) {
  clearTimeout(preview.timer);
  preview.polls += 1;
  if (preview.polls > 40) {
    applyPreview(preview, { ...(preview.view || {}), state: 'failed', error: 'The site did not start within 40 seconds.' });
    return;
  }
  preview.timer = setTimeout(async () => {
    if (state.preview !== preview) return;
    try {
      const data = await api(`/api/missions/${preview.missionId}/preview`);
      if (state.preview !== preview) return;
      applyPreview(preview, data.preview);
    } catch (error) {
      if (state.preview !== preview) return;
      applyPreview(preview, { ...(preview.view || {}), state: 'failed', error: error.message });
    }
  }, 900);
}

async function openPreview() {
  const mission = state.mission;
  if (!mission) return;
  if (state.preview?.missionId === mission.id) {
    renderSite();
    return;
  }
  const preview = { missionId: mission.id, title: mission.title, view: { state: 'starting' }, polls: 0, timer: null };
  state.preview = preview;
  applyPreview(preview, preview.view);
  try {
    const data = await api(`/api/missions/${mission.id}/preview`, { method: 'POST' });
    if (state.preview !== preview) return;
    applyPreview(preview, data.preview);
  } catch (error) {
    if (state.preview !== preview) return;
    applyPreview(preview, { state: 'failed', error: error.message });
  }
}

function leavePreview() {
  if (state.preview) clearTimeout(state.preview.timer);
  state.preview = null;
  state.previewAutoFor = null;
  nodes.siteFrame.dataset.url = '';
  nodes.siteFrame.src = 'about:blank';
}

/** A preview the server already opened is shown as it is, without asking. */
function adoptPreview(mission) {
  const view = mission?.preview;
  const mine = state.preview;
  if (mine && mine.missionId === mission?.id) {
    // The server no longer has the site this page was showing (it restarted):
    // the page forgets it, and the site is opened again from the mission itself.
    if (!view?.missionId || view.state === 'closed') leavePreview();
    else if (view.state !== mine.view?.state) applyPreview(mine, view);
    return;
  }
  if (!view?.missionId || view.state === 'closed') return;
  const preview = { missionId: view.missionId, title: mission.title, view, polls: 0, timer: null };
  state.preview = preview;
  state.previewAutoFor = view.missionId;
  applyPreview(preview, view);
}

function maybeAutoPreview() {
  const mission = state.mission;
  if (!mission || state.preview) return;
  if (state.previewAutoFor === mission.id) return;
  // A site mission publishes to the live server and builds nothing locally, so
  // what it published is shown as soon as the plan names it — while its tasks
  // run and after they end, whatever their outcome.
  const site = (mission.tasks || []).some((task) => task.generator === 'site');
  if (site) {
    if (mission.status === 'PLANNING') return;
    state.previewAutoFor = mission.id;
    openPreview().catch(() => {});
    return;
  }
  // The build is done: what was built is shown at once.
  if (!['VERIFYING', 'COMPLETED', 'FAILED', 'BLOCKED'].includes(mission.status)) return;
  if (!(mission.progress?.completed > 0)) return;
  state.previewAutoFor = mission.id;
  openPreview().catch(() => {});
}

function render() {
  renderHeader();
  renderMessages();
  renderAsk();
  renderSite();
  maybeAutoPreview();
}

/* ---------- missions ---------- */

function scheduleRefresh() {
  clearTimeout(state.refreshTimer);
  state.refreshTimer = setTimeout(() => {
    if (state.mission) refreshMission(state.mission.id).catch(() => {});
  }, 350);
}

async function refreshMission(id) {
  const data = await api(`/api/missions/${id}`);
  if (!state.mission || state.mission.id !== id) return;
  state.mission = data.mission;
  adoptPreview(data.mission);
  render();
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
      if (payload.mission?.id !== id) return;
      state.mission = payload.mission;
      adoptPreview(payload.mission);
      render();
      return;
    }
    if (payload.type === 'chat') {
      if (state.mission && state.mission.id === id) {
        state.mission.chat = [...(state.mission.chat || []), payload.message];
        renderMessages();
      }
      return;
    }
    if (payload.type === 'mission') {
      if (state.mission && state.mission.id === id) {
        const before = state.mission.progress?.completed || 0;
        state.mission.status = payload.mission.status;
        state.mission.phase = payload.mission.phase;
        state.mission.progress = payload.mission.progress;
        renderHeader();
        // A published site moves as its tasks finish: the frame follows it.
        if (state.preview?.view?.state === 'live' && (payload.mission.progress?.completed || 0) > before) {
          nodes.siteFrame.src = state.preview.view.url;
        }
      }
      scheduleRefresh();
      return;
    }
    if (payload.type === 'preview') {
      const incoming = payload.preview;
      if (!incoming?.missionId) return;
      if (state.preview && incoming.missionId === state.preview.missionId) {
        applyPreview(state.preview, incoming);
      } else if (state.mission?.id === incoming.missionId && incoming.state !== 'closed') {
        // The server opened this mission's site on its own: show it at once.
        adoptPreview({ preview: incoming, title: state.mission.title });
      }
      return;
    }
    scheduleRefresh();
  };
  stream.onerror = () => {
    // EventSource retries on its own; nothing to do here.
  };
}

async function openMission(id) {
  if (state.mission?.id !== id) leavePreview();
  const data = await api(`/api/missions/${id}`);
  state.mission = data.mission;
  messagesSignature = '';
  state.ask = { missionId: null, key: '', chosen: {}, sent: false };
  adoptPreview(data.mission);
  if (state.stream) state.stream.close();
  connectStream(id);
  render();
}

async function send(text) {
  const prompt = String(text || '').trim();
  if (!prompt || state.busy) return;
  const finished =
    Boolean(state.mission) && ['COMPLETED', 'ANSWERED', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(state.mission.status);
  // A question is answered as it is (a few words are enough); a new request
  // needs a sentence.
  const asks =
    /[?؟]\s*$/.test(prompt) ||
    /^(?:چه|چی|چیه|چیست|چطور|چطوری|چگونه|چرا|کجا|کی|کدام|کدوم|آیا|چقدر|چند|بهتره|مدل|model|what|how|why|when|where|which|who|can|should|is|are|does|do)\b/i.test(
      prompt,
    );
  if ((!state.mission || finished) && prompt.length < 12 && !asks) {
    toast('A few more words, so I know what to build.');
    return;
  }
  state.busy = true;
  nodes.send.disabled = true;
  nodes.input.value = '';
  nodes.input.style.height = 'auto';
  try {
    if (!state.mission || finished) {
      leavePreview();
      const data = await api('/api/missions', { method: 'POST', body: { prompt } });
      state.mission = data.mission;
      messagesSignature = '';
      if (state.stream) state.stream.close();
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
  if (event.target.id === 'composer') {
    event.preventDefault();
    send(nodes.input.value);
  }
});

document.addEventListener('click', (event) => {
  const answer = event.target.closest('[data-action="answer"]');
  if (answer) {
    chooseAnswer(answer.dataset.question, answer.dataset.option);
    return;
  }
  const trigger = event.target.closest('[data-action="send"]');
  if (!trigger) return;
  Promise.resolve(send(nodes.input.value)).catch((error) => toast(error.message));
});

nodes.composer.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    send(nodes.input.value);
  }
});

nodes.input.addEventListener('input', () => {
  nodes.input.style.height = 'auto';
  nodes.input.style.height = `${Math.min(nodes.input.scrollHeight, 132)}px`;
});

// Back to the app after a restart: the mission is read again as it is now, so
// a site that stopped is opened again and what the page shows is the truth.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.mission) return;
  // A stream the browser closed for good is opened again, so the chat stays live.
  if (state.stream && state.stream.readyState === 2) connectStream(state.mission.id);
  refreshMission(state.mission.id).catch(() => {});
});

/* ---------- boot ---------- */

(async () => {
  try {
    const data = await api('/api/missions');
    if (data.missions?.length) {
      await openMission(data.missions[0].id);
    } else {
      render();
    }
  } catch (error) {
    toast(error.message);
    render();
  }
})();
