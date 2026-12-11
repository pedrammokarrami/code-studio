import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from './helpers.js';

test('the first account becomes the administrator', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const created = await app.signUp('owner@example.com');
  assert.equal(created.status, 201);
  assert.equal(created.body.user.role, 'admin');
  assert.match(created.cookie, /session=/);
});

test('the second account is a member', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  await app.signUp('owner@example.com');
  const second = await app.signUp('member@example.com');
  assert.equal(second.body.user.role, 'member');
});

test('duplicate email addresses are refused', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  await app.signUp('owner@example.com');
  const duplicate = await app.signUp('owner@example.com');
  assert.equal(duplicate.status, 409);
});

test('short passwords are refused', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await app.api('POST', '/api/auth/register', {
    email: 'weak@example.com',
    password: 'short',
    name: 'Weak',
  });
  assert.equal(response.status, 400);
});

test('login, session lookup and logout', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  await app.signUp('owner@example.com');

  const wrong = await app.api('POST', '/api/auth/login', { email: 'owner@example.com', password: 'wrong-password' });
  assert.equal(wrong.status, 401);

  const login = await app.api('POST', '/api/auth/login', { email: 'owner@example.com', password: 'password123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.email, 'owner@example.com');

  const me = await app.api('GET', '/api/auth/me', undefined, login.cookie);
  assert.equal(me.body.user.email, 'owner@example.com');

  const logout = await app.api('POST', '/api/auth/logout', {}, login.cookie);
  assert.equal(logout.status, 200);

  const after = await app.api('GET', '/api/auth/me', undefined, login.cookie);
  assert.equal(after.body.user, null);
});

test('a request without a session resolves to no user', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await app.api('GET', '/api/auth/me');
  assert.equal(response.status, 200);
  assert.equal(response.body.user, null);
});
