import { HttpError } from '../auth.js';
import { canEdit, canView, projectCounts } from '../access.js';

export default function register({ routes, db, auth }) {
  const projects = db.collection('projects');
  const tasks = db.collection('tasks');
  const users = db.collection('users');

  function load(projectId) {
    const project = projects.get(projectId);
    if (!project) throw new HttpError(404, 'Project not found');
    return project;
  }

  routes.push({
    method: 'GET',
    pattern: /^\/api\/projects$/,
    handler: async ({ req }) => {
      const user = auth.requireUser(req);
      const visible = projects
        .all()
        .filter((project) => canView(project, user))
        .map((project) => ({ ...project, counts: projectCounts(tasks.find((task) => task.projectId === project.id)) }));
      return { status: 200, body: { projects: visible } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/projects$/,
    handler: async ({ req, body }) => {
      const user = auth.requireUser(req);
      const name = String(body.name || '').trim();
      if (name.length < 2) throw new HttpError(400, 'Project name must be at least 2 characters');
      const project = projects.insert({
        name,
        description: String(body.description || '').trim(),
        status: 'active',
        ownerId: user.id,
        memberIds: [user.id],
      });
      return { status: 201, body: { project } };
    },
  });

  routes.push({
    method: 'GET',
    pattern: /^\/api\/projects\/([\w-]+)$/,
    handler: async ({ req, params }) => {
      const user = auth.requireUser(req);
      const project = load(params[0]);
      if (!canView(project, user)) throw new HttpError(404, 'Project not found');
      const items = tasks.find((task) => task.projectId === project.id);
      const members = (project.memberIds || [])
        .map((id) => users.get(id))
        .filter(Boolean)
        .map((member) => auth.publicUser(member));
      return { status: 200, body: { project, tasks: items, members, counts: projectCounts(items) } };
    },
  });

  routes.push({
    method: 'PATCH',
    pattern: /^\/api\/projects\/([\w-]+)$/,
    handler: async ({ req, params, body }) => {
      const user = auth.requireUser(req);
      const project = load(params[0]);
      if (!canEdit(project, user)) throw new HttpError(403, 'Only the project owner can change it');
      const patch = {};
      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (name.length < 2) throw new HttpError(400, 'Project name must be at least 2 characters');
        patch.name = name;
      }
      if (body.description !== undefined) patch.description = String(body.description).trim();
      if (body.status !== undefined) {
        if (!['active', 'archived'].includes(body.status)) throw new HttpError(400, 'Unknown project status');
        patch.status = body.status;
      }
      return { status: 200, body: { project: projects.update(project.id, patch) } };
    },
  });

  routes.push({
    method: 'DELETE',
    pattern: /^\/api\/projects\/([\w-]+)$/,
    handler: async ({ req, params }) => {
      const user = auth.requireUser(req);
      const project = load(params[0]);
      if (!canEdit(project, user)) throw new HttpError(403, 'Only the project owner can delete it');
      for (const task of tasks.find((item) => item.projectId === project.id)) tasks.remove(task.id);
      projects.remove(project.id);
      return { status: 200, body: { ok: true } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/projects\/([\w-]+)\/members$/,
    handler: async ({ req, params, body }) => {
      const user = auth.requireUser(req);
      const project = load(params[0]);
      if (!canEdit(project, user)) throw new HttpError(403, 'Only the project owner can add members');
      const email = String(body.email || '').trim().toLowerCase();
      const member = users.find((candidate) => candidate.email === email)[0];
      if (!member) throw new HttpError(404, 'No account with that email address');
      const memberIds = [...new Set([...(project.memberIds || []), member.id])];
      return { status: 200, body: { project: projects.update(project.id, { memberIds }) } };
    },
  });
}
