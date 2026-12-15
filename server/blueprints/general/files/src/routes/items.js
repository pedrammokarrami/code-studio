import { HttpError } from '../errors.js';

const STATUSES = ['todo', 'doing', 'done'];

function cleanTitle(value) {
  const title = String(value ?? '').trim();
  if (title.length < 2 || title.length > 120) {
    throw new HttpError(400, 'A title of 2 to 120 characters is required.');
  }
  return title;
}

function cleanStatus(value) {
  const status = String(value ?? '').trim();
  if (!STATUSES.includes(status)) {
    throw new HttpError(400, `Status must be one of ${STATUSES.join(', ')}.`);
  }
  return status;
}

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  const tags = [];
  for (const tag of value) {
    const clean = String(tag ?? '').trim().toLowerCase().slice(0, 24);
    if (clean && !tags.includes(clean)) tags.push(clean);
    if (tags.length >= 8) break;
  }
  return tags;
}

export default function register({ routes, db }) {
  const items = () => db.collection('items');

  routes.push({
    method: 'GET',
    pattern: /^\/api\/items$/,
    handler: ({ url }) => {
      const query = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const status = String(url.searchParams.get('status') || '').trim();
      const tag = String(url.searchParams.get('tag') || '').trim().toLowerCase();
      const found = items()
        .all()
        .filter((item) => {
          if (status && item.status !== status) return false;
          if (tag && !(item.tags || []).includes(tag)) return false;
          if (!query) return true;
          return `${item.title} ${item.notes || ''}`.toLowerCase().includes(query);
        });
      return { status: 200, body: { items: found } };
    },
  });

  routes.push({
    method: 'POST',
    pattern: /^\/api\/items$/,
    handler: ({ body }) => {
      const item = items().insert({
        title: cleanTitle(body.title),
        notes: String(body.notes ?? '').slice(0, 2000),
        status: body.status === undefined ? 'todo' : cleanStatus(body.status),
        tags: cleanTags(body.tags),
        due: String(body.due ?? '').slice(0, 32),
      });
      return { status: 201, body: { item } };
    },
  });

  routes.push({
    method: 'GET',
    pattern: /^\/api\/items\/([\w-]+)$/,
    handler: ({ params }) => {
      const item = items().get(params[0]);
      if (!item) throw new HttpError(404, 'Record not found');
      return { status: 200, body: { item } };
    },
  });

  routes.push({
    method: 'PATCH',
    pattern: /^\/api\/items\/([\w-]+)$/,
    handler: ({ params, body }) => {
      const patch = {};
      if (body.title !== undefined) patch.title = cleanTitle(body.title);
      if (body.status !== undefined) patch.status = cleanStatus(body.status);
      if (body.notes !== undefined) patch.notes = String(body.notes ?? '').slice(0, 2000);
      if (body.tags !== undefined) patch.tags = cleanTags(body.tags);
      if (body.due !== undefined) patch.due = String(body.due ?? '').slice(0, 32);
      const item = items().update(params[0], patch);
      if (!item) throw new HttpError(404, 'Record not found');
      return { status: 200, body: { item } };
    },
  });

  routes.push({
    method: 'DELETE',
    pattern: /^\/api\/items\/([\w-]+)$/,
    handler: ({ params }) => {
      if (!items().remove(params[0])) throw new HttpError(404, 'Record not found');
      return { status: 200, body: { deleted: params[0] } };
    },
  });
}
