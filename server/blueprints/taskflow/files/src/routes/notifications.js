import { HttpError } from '../auth.js';

export default function register({ routes, db, auth }) {
  const notifications = db.collection('notifications');

  routes.push({
    method: 'GET',
    pattern: /^\/api\/notifications$/,
    handler: async ({ req }) => {
      const user = auth.requireUser(req);
      const mine = notifications
        .find((item) => item.userId === user.id)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return { status: 200, body: { notifications: mine, unread: mine.filter((item) => !item.read).length } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/notifications\/([\w-]+)\/read$/,
    handler: async ({ req, params }) => {
      const user = auth.requireUser(req);
      const record = notifications.get(params[0]);
      if (!record || record.userId !== user.id) throw new HttpError(404, 'Notification not found');
      return { status: 200, body: { notification: notifications.update(record.id, { read: true }) } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/notifications\/read-all$/,
    handler: async ({ req }) => {
      const user = auth.requireUser(req);
      const mine = notifications.find((item) => item.userId === user.id && !item.read);
      for (const record of mine) notifications.update(record.id, { read: true });
      return { status: 200, body: { ok: true, updated: mine.length } };
    },
  });
}
