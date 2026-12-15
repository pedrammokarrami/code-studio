import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('an empty store answers zero counts instead of failing', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  const overview = await app.api('GET', '/api/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.body.total, 0);
  assert.deepEqual(overview.body.byStatus, { todo: 0, doing: 0, done: 0 });
  assert.deepEqual(overview.body.tags, []);
  assert.deepEqual(overview.body.latest, []);
});

test('every record is counted per status', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  await app.api('POST', '/api/items', { title: 'One' });
  await app.api('POST', '/api/items', { title: 'Two' });
  await app.api('POST', '/api/items', { title: 'Three', status: 'doing' });
  await app.api('POST', '/api/items', { title: 'Four', status: 'done' });

  const overview = await app.api('GET', '/api/overview');
  assert.equal(overview.body.total, 4);
  assert.deepEqual(overview.body.byStatus, { todo: 2, doing: 1, done: 1 });
});

test('the busiest tags come first and the newest records lead', async (t) => {
  const app = await startApp();
  t.after(() => app.close());

  await app.api('POST', '/api/items', { title: 'first', tags: ['home'] });
  await app.api('POST', '/api/items', { title: 'second', tags: ['work'] });
  await app.api('POST', '/api/items', { title: 'third', tags: ['work'] });

  const overview = await app.api('GET', '/api/overview');
  assert.equal(overview.body.tags[0].tag, 'work');
  assert.equal(overview.body.tags[0].count, 2);
  assert.equal(overview.body.latest[0].title, 'third');
  assert.equal(overview.body.latest.length, 3);
});
