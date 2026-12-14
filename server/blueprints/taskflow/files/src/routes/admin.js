import { HttpError } from '../auth.js';

export default function register({ routes, db, auth }) {
  const users = db.collection('users');
  const projects = db.collection('projects');
  const tasks = db.collection('tasks');

  routes.push({
    method: 'GET',
    pattern: /^\/api\/admin\/stats$/,
    handler: async ({ req }) => {
      auth.requireAdmin(auth.requireUser(req));
      const allTasks = tasks.all();
      const byStatus = { todo: 0, in_progress: 0, review: 0, done: 0 };
      for (const task of allTasks) if (task.status in byStatus) byStatus[task.status] += 1;
      const unassigned = allTasks.filter((task) => !task.assigneeId).length;
      return {
        status: 200,
        body: {
          stats: {
            users: users.all().length,
            admins: users.find((user) => user.role === 'admin').length,
            projects: projects.all().length,
            activeProjects: projects.find((project) => project.status === 'active').length,
            tasks: allTasks.length,
            unassigned,
            byStatus,
          },
        },
      };
    },
  });

  routes.push({
    method: 'GET',
    pattern: /^\/api\/admin\/users$/,
    handler: async ({ req }) => {
      auth.requireAdmin(auth.requireUser(req));
      const accounts = users.all().map((user) => ({
        ...auth.publicUser(user),
        projects: projects.find((project) => project.ownerId === user.id).length,
        assigned: tasks.find((task) => task.assigneeId === user.id).length,
      }));
      return { status: 200, body: { users: accounts } };
    },
  });

  routes.push({
    method: 'PATCH',
    pattern: /^\/api\/admin\/users\/([\w-]+)\/role$/,
    handler: async ({ req, params, body }) => {
      const admin = auth.requireAdmin(auth.requireUser(req));
      if (!['admin', 'member'].includes(body.role)) throw new HttpError(400, 'Role must be admin or member');
      const target = users.get(params[0]);
      if (!target) throw new HttpError(404, 'User not found');
      if (target.id === admin.id && body.role !== 'admin') throw new HttpError(400, 'You cannot demote yourself');
      return { status: 200, body: { user: auth.publicUser(users.update(target.id, { role: body.role })) } };
    },
  });
}
