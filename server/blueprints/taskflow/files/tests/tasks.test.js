import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

async function seed(app) {
  const owner = await app.signUp('owner@example.com');
  const project = await app.api('POST', '/api/projects', { name: 'Delivery' }, owner.cookie);
  return { owner, projectId: project.body.project.id };
}

test('tasks are created inside a project and can be updated', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, projectId } = await seed(app);

  const created = await app.api('POST', `/api/projects/${projectId}/tasks`, { title: 'Draft the schema', priority: 'high' }, owner.cookie);
  assert.equal(created.status, 201);
  assert.equal(created.body.task.status, 'todo');
  assert.equal(created.body.task.priority, 'high');

  const patched = await app.api('PATCH', `/api/tasks/${created.body.task.id}`, { status: 'in_progress' }, owner.cookie);
  assert.equal(patched.status, 200);
  assert.equal(patched.body.task.status, 'in_progress');

  const done = await app.api('PATCH', `/api/tasks/${created.body.task.id}`, { status: 'done' }, owner.cookie);
  assert.equal(done.body.task.status, 'done');

  const list = await app.api('GET', `/api/projects/${projectId}/tasks`, undefined, owner.cookie);
  assert.equal(list.body.tasks.length, 1);
  assert.equal(list.body.tasks[0].title, 'Draft the schema');
});

test('task input is validated', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, projectId } = await seed(app);

  const shortTitle = await app.api('POST', `/api/projects/${projectId}/tasks`, { title: 'x' }, owner.cookie);
  assert.equal(shortTitle.status, 400);

  const created = await app.api('POST', `/api/projects/${projectId}/tasks`, { title: 'Write tests' }, owner.cookie);
  const badStatus = await app.api('PATCH', `/api/tasks/${created.body.task.id}`, { status: 'someday' }, owner.cookie);
  assert.equal(badStatus.status, 400);

  const badPriority = await app.api('PATCH', `/api/tasks/${created.body.task.id}`, { priority: 'urgent' }, owner.cookie);
  assert.equal(badPriority.status, 400);

  const badAssignee = await app.api('PATCH', `/api/tasks/${created.body.task.id}`, { assigneeId: 'usr_missing' }, owner.cookie);
  assert.equal(badAssignee.status, 400);
});

test('assignees must be project members', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, projectId } = await seed(app);
  const outsider = await app.signUp('outsider@example.com');

  const created = await app.api('POST', `/api/projects/${projectId}/tasks`, { title: 'Review the API' }, owner.cookie);
  const response = await app.api(
    'PATCH',
    `/api/tasks/${created.body.task.id}`,
    { assigneeId: outsider.body.user.id },
    owner.cookie,
  );
  assert.equal(response.status, 400);
});

test('the mine filter returns only my tasks', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, projectId } = await seed(app);
  const member = await app.signUp('member@example.com');
  await app.api('POST', `/api/projects/${projectId}/members`, { email: 'member@example.com' }, owner.cookie);

  const mine = await app.api(
    'POST',
    `/api/projects/${projectId}/tasks`,
    { title: 'Own task', assigneeId: owner.body.user.id },
    owner.cookie,
  );
  await app.api('POST', `/api/projects/${projectId}/tasks`, { title: 'Mine', assigneeId: member.body.user.id }, owner.cookie);

  const response = await app.api('GET', '/api/tasks?mine=1', undefined, member.cookie);
  assert.equal(response.body.tasks.length, 1);
  assert.equal(response.body.tasks[0].title, 'Mine');

  const ownerTasks = await app.api('GET', '/api/tasks?mine=1', undefined, owner.cookie);
  assert.equal(ownerTasks.body.tasks.length, 1);
  assert.equal(ownerTasks.body.tasks[0].id, mine.body.task.id);
});

test('tasks can be deleted', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const { owner, projectId } = await seed(app);
  const created = await app.api('POST', `/api/projects/${projectId}/tasks`, { title: 'Remove me' }, owner.cookie);
  const removed = await app.api('DELETE', `/api/tasks/${created.body.task.id}`, undefined, owner.cookie);
  assert.equal(removed.status, 200);
  const list = await app.api('GET', `/api/projects/${projectId}/tasks`, undefined, owner.cookie);
  assert.equal(list.body.tasks.length, 0);
});
