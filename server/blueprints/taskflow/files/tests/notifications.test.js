import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

async function seedAssignment(app) {
  const owner = await app.signUp('owner@example.com');
  const member = await app.signUp('member@example.com');
  const project = await app.api('POST', '/api/projects', { name: 'Launch plan' }, owner.cookie);
  const projectId = project.body.project.id;
  await app.api('POST', `/api/projects/${projectId}/members`, { email: 'member@example.com' }, owner.cookie);
  const task = await app.api(
    'POST',
    `/api/projects/${projectId}/tasks`,
    { title: 'Prepare release notes', assigneeId: member.body.user.id },
    owner.cookie,
  );
  return { owner, member, projectId, taskId: task.body.task.id };
}

test('assigning a task notifies the assignee', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { member, projectId, taskId } = await seedAssignment(app);

  const list = await app.api('GET', '/api/notifications', undefined, member.cookie);
  assert.equal(list.status, 200);
  assert.equal(list.body.unread, 1);
  assert.match(list.body.notifications[0].text, /Prepare release notes/);
  assert.equal(list.body.notifications[0].taskId, taskId);
  assert.equal(list.body.notifications[0].projectId, projectId);
});

test('notifications can be marked read', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { member } = await seedAssignment(app);
  const list = await app.api('GET', '/api/notifications', undefined, member.cookie);
  const id = list.body.notifications[0].id;

  const read = await app.api('POST', `/api/notifications/${id}/read`, {}, member.cookie);
  assert.equal(read.status, 200);

  const after = await app.api('GET', '/api/notifications', undefined, member.cookie);
  assert.equal(after.body.unread, 0);

  const all = await app.api('POST', '/api/notifications/read-all', {}, member.cookie);
  assert.equal(all.status, 200);
  assert.equal(typeof all.body.updated, 'number');
});

test('completing a task notifies the project owner', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, member, taskId } = await seedAssignment(app);

  await app.api('PATCH', `/api/tasks/${taskId}`, { status: 'done' }, member.cookie);
  const list = await app.api('GET', '/api/notifications', undefined, owner.cookie);
  assert.equal(list.body.unread, 1);
  assert.match(list.body.notifications[0].text, /completed/);
});

test('someone else’s notification is not readable', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, member } = await seedAssignment(app);
  const list = await app.api('GET', '/api/notifications', undefined, member.cookie);
  const id = list.body.notifications[0].id;

  const response = await app.api('POST', `/api/notifications/${id}/read`, {}, owner.cookie);
  assert.equal(response.status, 404);
});
