import { HttpError } from '../auth.js';
import { canView } from '../access.js';
import { notify } from '../notify.js';

const STATUSES = ['todo', 'in_progress', 'review', 'done'];
const PRIORITIES = ['low', 'normal', 'high'];

export default function register({ routes, db, auth }) {
  const projects = db.collection('projects');
  const tasks = db.collection('tasks');
  const users = db.collection('users');

  function project(projectId, user) {
    const record = projects.get(projectId);
    if (!record || !canView(record, user)) throw new HttpError(404, 'Project not found');
    return record;
  }

  function task(taskId, user) {
    const record = tasks.get(taskId);
    if (!record) throw new HttpError(404, 'Task not found');
    project(record.projectId, user);
    return record;
  }

  function assigneeFor(projectRecord, assigneeId) {
    if (!assigneeId) return null;
    const member = users.get(assigneeId);
    if (!member) throw new HttpError(400, 'Assignee does not exist');
    const allowed = projectRecord.ownerId === member.id || (projectRecord.memberIds || []).includes(member.id);
    if (!allowed) throw new HttpError(400, 'Assignee must be a project member');
    return member;
  }

  routes.push({
    method: 'GET',
    pattern: /^\/api\/tasks$/,
    handler: async ({ req, url }) => {
      const user = auth.requireUser(req);
      const mine = url.searchParams.get('mine') === '1';
      const items = tasks
        .all()
        .filter((item) => (mine ? item.assigneeId === user.id : true))
        .filter((item) => {
          const record = projects.get(item.projectId);
          return record ? canView(record, user) : false;
        });
      return { status: 200, body: { tasks: items } };
    },
  });

  routes.push({
    method: 'GET',
    pattern: /^\/api\/projects\/([\w-]+)\/tasks$/,
    handler: async ({ req, params }) => {
      const user = auth.requireUser(req);
      const record = project(params[0], user);
      return { status: 200, body: { tasks: tasks.find((item) => item.projectId === record.id) } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/projects\/([\w-]+)\/tasks$/,
    handler: async ({ req, params, body }) => {
      const user = auth.requireUser(req);
      const record = project(params[0], user);
      const title = String(body.title || '').trim();
      if (title.length < 2) throw new HttpError(400, 'Task title must be at least 2 characters');
      if (body.status !== undefined && !STATUSES.includes(body.status)) throw new HttpError(400, 'Unknown task status');
      if (body.priority !== undefined && !PRIORITIES.includes(body.priority)) throw new HttpError(400, 'Unknown task priority');
      const assignee = assigneeFor(record, body.assigneeId || null);
      const task = tasks.insert({
        projectId: record.id,
        title,
        description: String(body.description || '').trim(),
        status: body.status || 'todo',
        priority: body.priority || 'normal',
        dueDate: body.dueDate || null,
        assigneeId: assignee ? assignee.id : null,
        createdBy: user.id,
      });
      if (assignee && assignee.id !== user.id) {
        notify(db, assignee.id, `${user.name} assigned you “${task.title}” in ${record.name}`, {
          taskId: task.id,
          projectId: record.id,
        });
      }
      return { status: 201, body: { task } };
    },
  });

  routes.push({
    method: 'PATCH',
    pattern: /^\/api\/tasks\/([\w-]+)$/,
    handler: async ({ req, params, body }) => {
      const user = auth.requireUser(req);
      const record = task(params[0], user);
      const owner = projects.get(record.projectId);
      // Capture the prior state: tasks.update mutates the record in place.
      const previousStatus = record.status;
      const previousAssignee = record.assigneeId;
      const patch = {};
      if (body.title !== undefined) {
        const title = String(body.title).trim();
        if (title.length < 2) throw new HttpError(400, 'Task title must be at least 2 characters');
        patch.title = title;
      }
      if (body.description !== undefined) patch.description = String(body.description).trim();
      if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) throw new HttpError(400, 'Unknown task status');
        patch.status = body.status;
      }
      if (body.priority !== undefined) {
        if (!PRIORITIES.includes(body.priority)) throw new HttpError(400, 'Unknown task priority');
        patch.priority = body.priority;
      }
      if (body.dueDate !== undefined) patch.dueDate = body.dueDate || null;
      if (body.assigneeId !== undefined) {
        const assignee = body.assigneeId ? assigneeFor(owner, body.assigneeId) : null;
        patch.assigneeId = assignee ? assignee.id : null;
        if (assignee && assignee.id !== previousAssignee && assignee.id !== user.id) {
          notify(db, assignee.id, `${user.name} assigned you “${record.title}” in ${owner.name}`, {
            taskId: record.id,
            projectId: owner.id,
          });
        }
      }
      const updated = tasks.update(record.id, patch);
      if (patch.status === 'done' && previousStatus !== 'done' && owner.ownerId !== user.id) {
        notify(db, owner.ownerId, `${user.name} completed “${updated.title}” in ${owner.name}`, {
          taskId: updated.id,
          projectId: owner.id,
        });
      }
      return { status: 200, body: { task: updated } };
    },
  });

  routes.push({
    method: 'DELETE',
    pattern: /^\/api\/tasks\/([\w-]+)$/,
    handler: async ({ req, params }) => {
      const user = auth.requireUser(req);
      const record = task(params[0], user);
      tasks.remove(record.id);
      return { status: 200, body: { ok: true } };
    },
  });
}
