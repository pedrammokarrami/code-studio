const view = document.getElementById('view');
const drawer = document.getElementById('notifications');
const unreadBadge = document.getElementById('unread');
const toastNode = document.getElementById('toast');

const state = {
  user: null,
  route: 'projects',
  authMode: 'login',
  projects: [],
  project: null,
  tasks: [],
  members: [],
  notifications: [],
  unread: 0,
  stats: null,
  users: [],
  busy: false,
  error: '',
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

function when(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: 'same-origin',
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) throw new Error((payload && payload.error) || `Request failed (${response.status})`);
  return payload || {};
}

function flash(message) {
  toastNode.textContent = message;
  toastNode.hidden = false;
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => {
    toastNode.hidden = true;
  }, 3200);
}

async function guard(task) {
  state.busy = true;
  state.error = '';
  try {
    await task();
  } catch (error) {
    state.error = error.message;
    flash(error.message);
  } finally {
    state.busy = false;
    render();
  }
}

function setUnread(count) {
  state.unread = count;
  unreadBadge.textContent = String(count);
  unreadBadge.hidden = count === 0;
}

async function loadNotifications() {
  if (!state.user) return;
  const data = await api('/api/notifications');
  state.notifications = data.notifications;
  setUnread(data.unread);
}

async function loadProjects() {
  const data = await api('/api/projects');
  state.projects = data.projects;
  state.route = 'projects';
  state.project = null;
}

async function openProject(projectId) {
  const data = await api(`/api/projects/${projectId}`);
  state.project = data.project;
  state.tasks = data.tasks;
  state.members = data.members;
  state.route = 'project';
}

async function loadAdmin() {
  const [stats, users] = await Promise.all([api('/api/admin/stats'), api('/api/admin/users')]);
  state.stats = stats.stats;
  state.users = users.users;
  state.route = 'admin';
}

async function openTask(taskId) {
  await api(`/api/tasks/${taskId}`, { method: 'PATCH', body: { status: 'in_progress' } });
  await openProject(state.project.id);
}

function renderAuth() {
  const isLogin = state.authMode === 'login';
  view.innerHTML = `
    <div class="panel" style="max-width:460px;margin:8vh auto;padding:26px">
      <h1>${isLogin ? 'Welcome back' : 'Create your workspace'}</h1>
      <p>${isLogin ? 'Sign in to your projects, tasks and notifications.' : 'The first account becomes the administrator of this workspace.'}</p>
      <form class="form" data-form="${isLogin ? 'login' : 'register'}" style="max-width:none">
        ${isLogin ? '' : '<label for="name">Name</label><input id="name" name="name" autocomplete="name" />'}
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required />
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" minlength="8" required />
        <div class="error">${escapeHtml(state.error)}</div>
        <button class="primary" type="submit" ${state.busy ? 'disabled' : ''}>${isLogin ? 'Sign in' : 'Create account'}</button>
        <button class="ghost" type="button" data-action="toggle-auth-mode">
          ${isLogin ? 'Need an account?' : 'Already have an account?'}
        </button>
      </form>
    </div>
  `;
}

function renderProjects() {
  view.innerHTML = `
    <div class="panel" style="margin-bottom:16px">
      <div class="row">
        <div class="grow">
          <h1>Projects</h1>
          <p>Everything you can see, with live task counts.</p>
        </div>
        <button class="primary" type="button" data-action="new-project">New project</button>
      </div>
      <form class="row" data-form="project" id="project-form" hidden>
        <input class="grow" name="name" placeholder="Project name" required />
        <input class="grow" name="description" placeholder="Short description" />
        <button class="primary" type="submit">Create</button>
      </form>
    </div>
    ${state.projects.length === 0
      ? '<section class="empty">No projects yet. Create the first one.</section>'
      : `<div class="grid">${state.projects
          .map(
            (project) => `
        <article class="card" data-action="open-project" data-id="${project.id}" tabindex="0">
          <div class="row" style="justify-content:space-between">
            <strong>${escapeHtml(project.name)}</strong>
            <span class="pill ${project.status === 'archived' ? 'neutral' : ''}">${escapeHtml(project.status)}</span>
          </div>
          <div class="meta">${escapeHtml(project.description || 'No description')}</div>
          <div class="row" style="gap:6px">
            <span class="pill">${project.counts.todo} todo</span>
            <span class="pill neutral">${project.counts.in_progress} active</span>
            <span class="pill neutral">${project.counts.done} done</span>
          </div>
        </article>`,
          )
          .join('')}</div>`}
  `;
}

const COLUMNS = [
  ['todo', 'To do'],
  ['in_progress', 'In progress'],
  ['review', 'Review'],
  ['done', 'Done'],
];

function renderBoard() {
  return `<div class="board">${COLUMNS.map(([status, label]) => {
    const items = state.tasks.filter((task) => task.status === status);
    return `<section class="column">
      <h3>${label} · ${items.length}</h3>
      ${items
        .map(
          (task) => `
        <article class="task ${task.status === 'done' ? 'done' : ''}">
          <div class="task-title">${escapeHtml(task.title)}</div>
          <div class="meta">${escapeHtml(task.description || 'No description')} · ${escapeHtml(task.priority)}</div>
          <div class="meta">${task.assigneeId ? 'Assigned' : 'Unassigned'}${task.dueDate ? ` · due ${escapeHtml(task.dueDate)}` : ''}</div>
          <div class="inline-actions">
            ${task.status !== 'done' ? `<button data-action="advance" data-id="${task.id}">Advance</button>` : ''}
            <button data-action="assign-me" data-id="${task.id}">Assign to me</button>
            <button class="danger" data-action="delete-task" data-id="${task.id}">Delete</button>
          </div>
        </article>`,
        )
        .join('') || '<div class="meta">Nothing here.</div>'}
    </section>`;
  }).join('')}</div>`;
}

function renderProject() {
  const project = state.project;
  view.innerHTML = `
    <div class="panel" style="margin-bottom:16px">
      <div class="row">
        <div class="grow">
          <button class="ghost" type="button" data-action="back">‹ Projects</button>
          <h1>${escapeHtml(project.name)}</h1>
          <p>${escapeHtml(project.description || 'No description')} · ${state.members.length} member(s)</p>
        </div>
        <button type="button" data-action="archive">${project.status === 'archived' ? 'Reactivate' : 'Archive'}</button>
      </div>
      <form class="row" data-form="task">
        <input class="grow" name="title" placeholder="New task" required />
        <select name="priority" class="grow" style="max-width:140px">
          <option value="low">Low</option>
          <option value="normal" selected>Normal</option>
          <option value="high">High</option>
        </select>
        <select name="assigneeId" class="grow" style="max-width:180px">
          <option value="">Unassigned</option>
          ${state.members.map((member) => `<option value="${member.id}">${escapeHtml(member.name)}</option>`).join('')}
        </select>
        <button class="primary" type="submit">Add task</button>
      </form>
      <form class="row" data-form="member" style="margin-top:8px">
        <input class="grow" name="email" type="email" placeholder="Invite member by email" required />
        <button type="submit">Invite</button>
      </form>
    </div>
    ${renderBoard()}
  `;
}

function renderAdmin() {
  const stats = state.stats || { byStatus: {}, users: 0, projects: 0, tasks: 0, admins: 0, activeProjects: 0, unassigned: 0 };
  view.innerHTML = `
    <div class="panel" style="margin-bottom:16px">
      <button class="ghost" type="button" data-action="back-admin">‹ Projects</button>
      <h1>Administration</h1>
      <p>Workspace health, accounts and roles.</p>
      <div class="stats">
        <div class="stat"><div class="value">${stats.users}</div><div class="label">Users</div></div>
        <div class="stat"><div class="value">${stats.admins}</div><div class="label">Admins</div></div>
        <div class="stat"><div class="value">${stats.projects}</div><div class="label">Projects</div></div>
        <div class="stat"><div class="value">${stats.tasks}</div><div class="label">Tasks</div></div>
        <div class="stat"><div class="value">${stats.unassigned}</div><div class="label">Unassigned</div></div>
        <div class="stat"><div class="value">${stats.byStatus.done || 0}</div><div class="label">Completed</div></div>
      </div>
    </div>
    <div class="panel">
      <h2>Accounts</h2>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Projects</th><th>Assigned</th><th></th></tr></thead>
        <tbody>
          ${state.users
            .map(
              (user) => `<tr>
              <td>${escapeHtml(user.name)}</td>
              <td>${escapeHtml(user.email)}</td>
              <td><span class="pill ${user.role === 'admin' ? '' : 'neutral'}">${escapeHtml(user.role)}</span></td>
              <td>${user.projects}</td>
              <td>${user.assigned}</td>
              <td>${
                user.id === state.user.id
                  ? '<span class="meta">you</span>'
                  : `<button data-action="set-role" data-id="${user.id}" data-role="${user.role === 'admin' ? 'member' : 'admin'}">
                       ${user.role === 'admin' ? 'Make member' : 'Make admin'}
                     </button>`
              }</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderNotifications() {
  drawer.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center">
      <h2 style="margin:0">Notifications</h2>
      <button class="ghost" type="button" data-action="close-notifications">Close</button>
    </div>
    ${state.notifications.length === 0
      ? '<section class="empty">Nothing yet.</section>'
      : state.notifications
          .map(
            (item) => `<div class="notification ${item.read ? '' : 'unread'}">
              <div>${escapeHtml(item.text)}</div>
              <div class="when">${when(item.createdAt)}</div>
              ${item.read ? '' : `<button data-action="read" data-id="${item.id}">Mark read</button>`}
            </div>`,
          )
          .join('')}
    <button class="ghost" type="button" data-action="read-all" style="margin-top:14px">Mark all read</button>
  `;
}

function render() {
  if (!state.user) {
    renderAuth();
    return;
  }
  if (state.route === 'project' && state.project) renderProject();
  else if (state.route === 'admin') renderAdmin();
  else renderProjects();
  if (!drawer.hidden) renderNotifications();
}

async function refreshUser() {
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
  } catch {
    state.user = null;
  }
  if (state.user) {
    await loadNotifications().catch(() => {});
    await loadProjects().catch(() => {});
  }
}

document.addEventListener('submit', (event) => {
  const form = event.target.closest('form');
  if (!form || !form.dataset.form) return;
  event.preventDefault();
  const data = new FormData(form);
  guard(async () => {
    switch (form.dataset.form) {
      case 'login': {
        await api('/api/auth/login', {
          method: 'POST',
          body: { email: data.get('email'), password: data.get('password') },
        });
        await refreshUser();
        flash('Signed in');
        break;
      }
      case 'register': {
        await api('/api/auth/register', {
          method: 'POST',
          body: { email: data.get('email'), password: data.get('password'), name: data.get('name') },
        });
        await refreshUser();
        flash('Workspace created');
        break;
      }
      case 'project': {
        await api('/api/projects', { method: 'POST', body: { name: data.get('name'), description: data.get('description') } });
        await loadProjects();
        flash('Project created');
        break;
      }
      case 'task': {
        await api(`/api/projects/${state.project.id}/tasks`, {
          method: 'POST',
          body: {
            title: data.get('title'),
            priority: data.get('priority'),
            assigneeId: data.get('assigneeId') || null,
          },
        });
        await openProject(state.project.id);
        await loadNotifications();
        flash('Task added');
        break;
      }
      case 'member': {
        await api(`/api/projects/${state.project.id}/members`, {
          method: 'POST',
          body: { email: data.get('email') },
        });
        await openProject(state.project.id);
        flash('Member invited');
        break;
      }
      default:
        break;
    }
  });
});

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const id = trigger.dataset.id;
  guard(async () => {
    switch (trigger.dataset.action) {
      case 'toggle-auth-mode':
        state.authMode = state.authMode === 'login' ? 'register' : 'login';
        break;
      case 'new-project': {
        const form = document.getElementById('project-form');
        form.hidden = !form.hidden;
        if (!form.hidden) form.querySelector('input').focus();
        break;
      }
      case 'open-project':
        await openProject(id);
        break;
      case 'back':
        await loadProjects();
        break;
      case 'back-admin':
        await loadProjects();
        break;
      case 'archive':
        await api(`/api/projects/${state.project.id}`, {
          method: 'PATCH',
          body: { status: state.project.status === 'archived' ? 'active' : 'archived' },
        });
        await openProject(state.project.id);
        break;
      case 'advance': {
        const task = state.tasks.find((item) => item.id === id);
        const order = ['todo', 'in_progress', 'review', 'done'];
        const next = order[Math.min(order.indexOf(task.status) + 1, order.length - 1)];
        await api(`/api/tasks/${id}`, { method: 'PATCH', body: { status: next } });
        await openProject(state.project.id);
        await loadNotifications();
        break;
      }
      case 'assign-me':
        await api(`/api/tasks/${id}`, { method: 'PATCH', body: { assigneeId: state.user.id } });
        await openProject(state.project.id);
        break;
      case 'delete-task':
        await api(`/api/tasks/${id}`, { method: 'DELETE' });
        await openProject(state.project.id);
        break;
      case 'toggle-notifications':
        drawer.hidden = !drawer.hidden;
        if (!drawer.hidden) {
          await loadNotifications();
          renderNotifications();
        }
        break;
      case 'close-notifications':
        drawer.hidden = true;
        break;
      case 'read':
        await api(`/api/notifications/${id}/read`, { method: 'POST' });
        await loadNotifications();
        renderNotifications();
        break;
      case 'read-all':
        await api('/api/notifications/read-all', { method: 'POST' });
        await loadNotifications();
        renderNotifications();
        break;
      case 'show-admin':
        if (state.user.role !== 'admin') {
          flash('Administrator access is required');
          break;
        }
        await loadAdmin();
        break;
      case 'set-role':
        await api(`/api/admin/users/${id}/role`, { method: 'PATCH', body: { role: trigger.dataset.role } });
        await loadAdmin();
        flash('Role updated');
        break;
      case 'logout':
        await api('/api/auth/logout', { method: 'POST' });
        state.user = null;
        state.projects = [];
        state.project = null;
        state.route = 'projects';
        drawer.hidden = true;
        flash('Signed out');
        break;
      case 'open-task':
        await openTask(id);
        break;
      default:
        break;
    }
  });
});

refreshUser()
  .catch(() => {
    state.user = null;
  })
  .finally(() => render());
