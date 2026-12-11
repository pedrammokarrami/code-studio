import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('projects are created, listed and fetched with counts', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const owner = await app.signUp('owner@example.com');

  const created = await app.api('POST', '/api/projects', { name: 'Website rebuild', description: 'Q3 launch' }, owner.cookie);
  assert.equal(created.status, 201);
  assert.equal(created.body.project.name, 'Website rebuild');
  assert.equal(created.body.project.status, 'active');

  const list = await app.api('GET', '/api/projects', undefined, owner.cookie);
  assert.equal(list.body.projects.length, 1);
  assert.equal(list.body.projects[0].counts.total, 0);

  const detail = await app.api('GET', `/api/projects/${created.body.project.id}`, undefined, owner.cookie);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.project.name, 'Website rebuild');
  assert.deepEqual(detail.body.tasks, []);
  assert.equal(detail.body.members.length, 1);
});

test('a project needs a real name', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const owner = await app.signUp('owner@example.com');
  const response = await app.api('POST', '/api/projects', { name: 'x' }, owner.cookie);
  assert.equal(response.status, 400);
});

test('projects are invisible to people without access', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const owner = await app.signUp('owner@example.com');
  const outsider = await app.signUp('outsider@example.com');
  const created = await app.api('POST', '/api/projects', { name: 'Private plan' }, owner.cookie);

  const list = await app.api('GET', '/api/projects', undefined, outsider.cookie);
  assert.equal(list.body.projects.length, 0);

  const direct = await app.api('GET', `/api/projects/${created.body.project.id}`, undefined, outsider.cookie);
  assert.equal(direct.status, 404);
});

test('owner updates and deletes a project, members cannot', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const owner = await app.signUp('owner@example.com');
  await app.signUp('member@example.com');
  const created = await app.api('POST', '/api/projects', { name: 'Roadmap' }, owner.cookie);
  const projectId = created.body.project.id;

  const invited = await app.api('POST', `/api/projects/${projectId}/members`, { email: 'member@example.com' }, owner.cookie);
  assert.equal(invited.status, 200);
  assert.equal(invited.body.project.memberIds.length, 2);

  const memberLogin = await app.api('POST', '/api/auth/login', { email: 'member@example.com', password: 'password123' });
  const forbidden = await app.api('PATCH', `/api/projects/${projectId}`, { name: 'Hijacked' }, memberLogin.cookie);
  assert.equal(forbidden.status, 403);

  const updated = await app.api('PATCH', `/api/projects/${projectId}`, { status: 'archived' }, owner.cookie);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.project.status, 'archived');

  const removed = await app.api('DELETE', `/api/projects/${projectId}`, undefined, owner.cookie);
  assert.equal(removed.status, 200);
  const gone = await app.api('GET', `/api/projects/${projectId}`, undefined, owner.cookie);
  assert.equal(gone.status, 404);
});

test('the project list needs a session', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  await app.signUp('owner@example.com');
  const anonymous = await app.api('GET', '/api/projects');
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.body.error, /Sign in required/);
});

test('an unknown email cannot be added as a member', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const owner = await app.signUp('owner@example.com');
  const created = await app.api('POST', '/api/projects', { name: 'Team space' }, owner.cookie);
  const response = await app.api('POST', `/api/projects/${created.body.project.id}/members`, { email: 'nobody@example.com' }, owner.cookie);
  assert.equal(response.status, 404);
});
