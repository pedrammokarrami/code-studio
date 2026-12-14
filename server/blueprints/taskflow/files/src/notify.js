/** Create an in-app notification for a user. */
export function notify(db, userId, text, meta = {}) {
  if (!userId) return null;
  return db.collection('notifications').insert({ userId, text, read: false, ...meta });
}
