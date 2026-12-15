const $ = (selector) => document.querySelector(selector);

const nodes = {
  form: $('#new-workout'),
  exercise: $('#exercise'),
  sets: $('#sets'),
  reps: $('#reps'),
  weight: $('#weight'),
  date: $('#date'),
  focus: $('#focus'),
  minutes: $('#minutes'),
  notes: $('#notes'),
  list: $('#list'),
  empty: $('#empty'),
  counts: $('#counts'),
  toast: $('#toast'),
  refresh: $('#refresh'),
};

const state = { workouts: [], summary: null, loading: false };

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

let toastTimer = null;

function toast(message) {
  nodes.toast.textContent = message;
  nodes.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    nodes.toast.hidden = true;
  }, 3200);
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
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) throw new Error((payload && payload.error) || `Request failed (${response.status})`);
  return payload || {};
}

function renderList() {
  nodes.list.innerHTML = state.workouts
    .map(
      (workout) => `
    <article class="item">
      <div class="item-head">
        <h2>${escapeHtml(workout.exercise)}</h2>
        <button class="ghost small" type="button" data-action="delete" data-id="${escapeHtml(workout.id)}">Delete</button>
      </div>
      <div class="meta">
        <span class="badge todo">${workout.sets} × ${workout.reps}</span>
        <span class="tag">${workout.weight ? `${workout.weight} kg` : 'bodyweight'}</span>
        <span class="tag">${escapeHtml(workout.focus)}</span>
        <span>${escapeHtml(workout.date)}</span>
        ${workout.minutes ? `<span>${workout.minutes} min</span>` : ''}
      </div>
      ${workout.notes ? `<p class="notes">${escapeHtml(workout.notes)}</p>` : ''}
    </article>`,
    )
    .join('');
  nodes.empty.hidden = state.workouts.length > 0;
}

function renderCounts() {
  const summary = state.summary;
  if (!summary) {
    nodes.counts.textContent = 'loading…';
    return;
  }
  const totals = summary.totals || {};
  nodes.counts.textContent =
    `${totals.workouts || 0} record(s) · ${totals.sets || 0} set(s) · ${totals.volume || 0} kg volume · ` +
    `${totals.minutes || 0} min · ${summary.last7 || 0} in the last seven days`;
}

async function load() {
  if (state.loading) return;
  state.loading = true;
  try {
    const [list, summary] = await Promise.all([api('/api/workouts'), api('/api/summary')]);
    state.workouts = (list.workouts || [])
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)))
      .reverse();
    state.summary = summary;
    renderList();
    renderCounts();
  } catch (error) {
    toast(error.message);
  } finally {
    state.loading = false;
  }
}

async function add(form) {
  if (typeof FormData === 'undefined') return;
  const data = new FormData(form);
  const exercise = String(data.get('exercise') || '').trim();
  if (exercise.length < 2) {
    toast('Name the exercise');
    return;
  }
  try {
    await api('/api/workouts', {
      method: 'POST',
      body: {
        exercise,
        sets: Number(data.get('sets')),
        reps: Number(data.get('reps')),
        weight: Number(data.get('weight')),
        date: String(data.get('date') || ''),
        focus: String(data.get('focus') || 'full'),
        minutes: Number(data.get('minutes')),
        notes: String(data.get('notes') || ''),
      },
    });
    nodes.exercise.value = '';
    nodes.notes.value = '';
    nodes.exercise.focus();
    await load();
    toast('Logged');
  } catch (error) {
    toast(error.message);
  }
}

async function remove(id) {
  try {
    await api(`/api/workouts/${id}`, { method: 'DELETE' });
    await load();
    toast('Record deleted');
  } catch (error) {
    toast(error.message);
  }
}

nodes.form.addEventListener('submit', (event) => {
  event.preventDefault();
  add(nodes.form);
});

nodes.list.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'delete') remove(button.dataset.id);
});

nodes.refresh.addEventListener('click', () => load());

nodes.date.value = new Date().toISOString().slice(0, 10);

load();
