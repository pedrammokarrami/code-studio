import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('only administrators reach the dashboard', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  await app.signUp('owner@example.com');
  const member = await app.signUp('member@example.com');
  const response = await app.api('GET', '/api/admin/stats', undefined, member.cookie);
  assert.equal(response.status, 403);
});

test('the dashboard reports workspace statistics', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const admin = await app.signUp('owner@example.com');
  const member = await app.signUp('member@example.com');
  const project = await app.api('POST', '/api/projects', { name: 'Ops' }, admin.cookie);
  await app.api('POST', `/api/projects/${project.body.project.id}/members`, { email: 'member@example.com' }, admin.cookie);
  await app.api('POST', `/api/projects/${project.body.project.id}/tasks`, { title: 'First task' }, admin.cookie);
  await app.api(
    'POST',
    `/api/projects/${project.body.project.id}/tasks`,
    { title: 'Second task', assigneeId: member.body.user.id },
    admin.cookie,
  );

  const response = await app.api('GET', '/api/admin/stats', undefined, admin.cookie);
  assert.equal(response.status, 200);
  assert.equal(response.body.stats.users, 2);
  assert.equal(response.body.stats.admins, 1);
  assert.equal(response.body.stats.projects, 1);
  assert.equal(response.body.stats.tasks, 2);
  assert.equal(response.body.stats.byStatus.todo, 2);
  assert.equal(response.body.stats.unassigned, 1);
});

test('accounts can be promoted and demoted', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const admin = await app.signUp('owner@example.com');
  const member = await app.signUp('member@example.com');

  const promote = await app.api('PATCH', `/api/admin/users/${member.body.user.id}/role`, { role: 'admin' }, admin.cookie);
  assert.equal(promote.status, 200);
  assert.equal(promote.body.user.role, 'admin');

  const users = await app.api('GET', '/api/admin/users', undefined, admin.cookie);
  assert.equal(users.body.users.find((user) => user.id === member.body.user.id).role, 'admin');

  const demote = await app.api('PATCH', `/api/admin/users/${member.body.user.id}/role`, { role: 'member' }, admin.cookie);
  assert.equal(demote.body.user.role, 'member');
});

test('invalid roles and self demotion are refused', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const admin = await app.signUp('owner@example.com');
  const member = await app.signUp('member@example.com');

  const invalid = await app.api('PATCH', `/api/admin/users/${member.body.user.id}/role`, { role: 'owner' }, admin.cookie);
  assert.equal(invalid.status, 400);

  const self = await app.api('PATCH', `/api/admin/users/${admin.body.user.id}/role`, { role: 'member' }, admin.cookie);
  assert.equal(self.status, 400);
});
