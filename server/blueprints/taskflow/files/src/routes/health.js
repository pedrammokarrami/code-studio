export default function register({ routes, db }) {
  routes.push({
    method: 'GET',
    pattern: /^\/api\/health$/,
    handler: async () => ({
      status: 200,
      body: {
        status: 'ok',
        service: '{{APP_SLUG}}',
        users: db.data.users.length,
        projects: db.data.projects.length,
        tasks: db.data.tasks.length,
      },
    }),
  });
}
