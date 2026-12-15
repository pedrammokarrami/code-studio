import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('a record is created with its defaults and read back', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const created = await app.api('POST', '/api/items', { title: 'First sketch' });
  assert.equal(created.status, 201);
  assert.equal(created.body.item.status, 'todo');
  assert.ok(created.body.item.id);

  const read = await app.api('GET', `/api/items/${created.body.item.id}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.item.title, 'First sketch');
});

test('a title and a status are validated', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const short = await app.api('POST', '/api/items', { title: 'a' });
  assert.equal(short.status, 400);
  assert.match(short.body.error, /2 to 120/);

  const status = await app.api('POST', '/api/items', { title: 'Valid title', status: 'later' });
  assert.equal(status.status, 400);
  assert.match(status.body.error, /todo, doing, done/);
});

test('tags are trimmed, lower-cased and kept unique', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const created = await app.api('POST', '/api/items', {
    title: 'A tagged record',
    status: 'doing',
    tags: [' Home ', 'home', 'Work'],
  });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.item.tags, ['home', 'work']);
});

test('the list filters by text, status and tag', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  await app.api('POST', '/api/items', { title: 'Write the brief', tags: ['work'] });
  await app.api('POST', '/api/items', { title: 'Book the studio', status: 'doing', tags: ['home'] });
  await app.api('POST', '/api/items', { title: 'Send the invoice', status: 'done', tags: ['work'] });

  const text = await app.api('GET', '/api/items?q=invoice');
  assert.equal(text.body.items.length, 1);
  assert.equal(text.body.items[0].title, 'Send the invoice');

  const doing = await app.api('GET', '/api/items?status=doing');
  assert.equal(doing.body.items.length, 1);

  const work = await app.api('GET', '/api/items?tag=work');
  assert.equal(work.body.items.length, 2);
});

test('a record moves to another status and reports what changed', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const created = await app.api('POST', '/api/items', { title: 'Move me' });
  const moved = await app.api('PATCH', `/api/items/${created.body.item.id}`, { status: 'done' });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.item.status, 'done');

  const rejected = await app.api('PATCH', `/api/items/${created.body.item.id}`, { status: 'someday' });
  assert.equal(rejected.status, 400);
});

test('a missing record answers 404, and a deleted one is gone', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const missing = await app.api('GET', '/api/items/ite_missing');
  assert.equal(missing.status, 404);

  const created = await app.api('POST', '/api/items', { title: 'Temporary record' });
  const id = created.body.item.id;
  const deleted = await app.api('DELETE', `/api/items/${id}`);
  assert.equal(deleted.status, 200);
  assert.equal((await app.api('GET', `/api/items/${id}`)).status, 404);

  const list = await app.api('GET', '/api/items');
  assert.equal(list.body.items.length, 0);
});
