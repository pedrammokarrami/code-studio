export default function register({ routes, auth }) {
  routes.push({
    method: 'POST',
    pattern: /^\/api\/auth\/register$/,
    handler: async ({ body }) => {
      const user = auth.register(body);
      return { status: 201, body: { user: auth.publicUser(user) }, token: auth.createSession(user) };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/auth\/login$/,
    handler: async ({ body }) => {
      const user = auth.login(body);
      return { status: 200, body: { user: auth.publicUser(user) }, token: auth.createSession(user) };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/auth\/logout$/,
    handler: async ({ req }) => {
      auth.logout(req);
      return { status: 200, body: { ok: true }, clearCookie: true };
    },
  });

  routes.push({
    method: 'GET',
    pattern: /^\/api\/auth\/me$/,
    handler: async ({ req }) => ({ status: 200, body: { user: auth.publicUser(auth.sessionUser(req)) } }),
  });
}
