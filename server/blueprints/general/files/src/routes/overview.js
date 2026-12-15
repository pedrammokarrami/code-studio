export default function register({ routes, db }) {
  routes.push({
    method: 'GET',
    pattern: /^\/api\/overview$/,
    handler: () => {
      const all = db.collection('items').all();
      const byStatus = { todo: 0, doing: 0, done: 0 };
      const tags = new Map();
      for (const item of all) {
        byStatus[item.status] = (byStatus[item.status] || 0) + 1;
        for (const tag of item.tags || []) tags.set(tag, (tags.get(tag) || 0) + 1);
      }
      return {
        status: 200,
        body: {
          total: all.length,
          byStatus,
          tags: [...tags.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([tag, count]) => ({ tag, count })),
          latest: all.slice(-3).reverse(),
        },
      };
    },
  });
}
