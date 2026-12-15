const $ = (selector) => document.querySelector(selector);

const nodes = {
  form: $('#new-item'),
  title: $('#title'),
  notes: $('#notes'),
  status: $('#status'),
  due: $('#due'),
  search: $('#search'),
  filter: $('#filter'),
  list: $('#list'),
  empty: $('#empty'),
  counts: $('#counts'),
  toast: $('#toast'),
  refresh: $('#refresh'),
};

const STATUSES = ['todo', 'doing', 'done'];
const state = { items: [], overview: null, loading: false };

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
  nodes.list.innerHTML = state.items
    .map(
      (item) => `
    <article class="item ${escapeHtml(item.status)}">
      <div class="item-head">
        <h2>${escapeHtml(item.title)}</h2>
        <button class="ghost small" type="button" data-action="delete" data-id="${escapeHtml(item.id)}">Delete</button>
      </div>
      ${item.notes ? `<p class="notes">${escapeHtml(item.notes)}</p>` : ''}
      <div class="meta">
        <span class="badge ${escapeHtml(item.status)}">${escapeHtml(item.status)}</span>
        ${item.due ? `<span>due ${escapeHtml(item.due)}</span>` : ''}
        ${(item.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}
      </div>
      <div class="move">
        ${STATUSES.map(
          (status) =>
            `<button type="button" data-action="move" data-id="${escapeHtml(item.id)}" data-status="${status}"${
              item.status === status ? ' disabled' : ''
            }>${status}</button>`,
        ).join('')}
      </div>
    </article>`,
    )
    .join('');
  nodes.empty.hidden = state.items.length > 0;
}

function renderCounts() {
  const overview = state.overview;
  if (!overview) {
    nodes.counts.textContent = 'loading…';
    return;
  }
  const byStatus = overview.byStatus || {};
  const tags = (overview.tags || [])
    .slice(0, 3)
    .map((entry) => `${entry.tag} ${entry.count}`)
    .join(' · ');
  nodes.counts.textContent =
    `${overview.total} record(s) · ${byStatus.todo || 0} to do · ${byStatus.doing || 0} doing · ${byStatus.done || 0} done` +
    (tags ? ` · ${tags}` : '');
}

async function load() {
  if (state.loading) return;
  state.loading = true;
  const query = new URLSearchParams();
  const text = nodes.search.value.trim();
  if (text) query.set('q', text);
  if (nodes.filter.value) query.set('status', nodes.filter.value);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  try {
    const [list, overview] = await Promise.all([api(`/api/items${suffix}`), api('/api/overview')]);
    state.items = list.items || [];
    state.overview = overview;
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
  const title = String(data.get('title') || '').trim();
  if (title.length < 2) {
    toast('A title of at least two characters is needed');
    return;
  }
  try {
    await api('/api/items', {
      method: 'POST',
      body: {
        title,
        notes: String(data.get('notes') || ''),
        status: String(data.get('status') || 'todo'),
        due: String(data.get('due') || ''),
      },
    });
    form.reset();
    nodes.title.focus();
    await load();
    toast('Record added');
  } catch (error) {
    toast(error.message);
  }
}

async function move(id, status) {
  try {
    await api(`/api/items/${id}`, { method: 'PATCH', body: { status } });
    await load();
  } catch (error) {
    toast(error.message);
  }
}

async function remove(id) {
  try {
    await api(`/api/items/${id}`, { method: 'DELETE' });
    await load();
    toast('Record deleted');
  } catch (error) {
    toast(error.message);
  }
}

let searchTimer = null;

nodes.form.addEventListener('submit', (event) => {
  event.preventDefault();
  add(nodes.form);
});

nodes.list.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const id = button.dataset.id;
  if (button.dataset.action === 'move') move(id, button.dataset.status);
  if (button.dataset.action === 'delete') remove(id);
});

nodes.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(load, 220);
});

nodes.filter.addEventListener('change', () => load());
nodes.refresh.addEventListener('click', () => load());

load();
