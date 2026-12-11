import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createDb } from '../src/db.js';
import { startApp } from './helpers.js';

test('GET /api/health reports ok', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await app.api('GET', '/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.users, 0);
});

test('unknown API route answers 404 JSON', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await app.api('GET', '/api/does-not-exist');
  assert.equal(response.status, 404);
  assert.match(response.body.error, /No route/);
});

test('invalid JSON body is rejected with 400', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await fetch(`${app.base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not json',
  });
  assert.equal(response.status, 400);
});

test('the database is written atomically and reloads from disk', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  app.db.collection('projects').insert({ name: 'persisted' });
  await app.db.flush();

  const reopened = createDb(path.join(app.dir, 'data', 'app.json'));
  assert.equal(reopened.data.projects.length, 1);
  assert.equal(reopened.data.projects[0].name, 'persisted');
});
