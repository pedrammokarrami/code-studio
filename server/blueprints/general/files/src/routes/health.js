export default function register({ routes, db }) {
  routes.push({
    method: 'GET',
    pattern: /^\/api\/health$/,
    handler: () => ({
      status: 200,
      body: { status: 'ok', items: db.collection('items').all().length },
    }),
  });
}
