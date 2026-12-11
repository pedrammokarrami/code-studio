import assert from 'node:assert/strict';
import test from 'node:test';
import { HELP, handleIntent, parseIntent } from '../server/chat/router.js';

test('a server line carries host, user, port and password', () => {
  const intent = parseIntent('سرور 193.239.84.138 root 6579 SI_SECRET_PASSWORD_P8S7GH2Z');
  assert.equal(intent.kind, 'connect');
  assert.equal(intent.host, '193.239.84.138');
  assert.equal(intent.user, 'root');
  assert.equal(intent.port, 6579);
  assert.equal(intent.password, 'SI_SECRET_PASSWORD_P8S7GH2Z');
});

test('plain-language requests map to real actions', () => {
  assert.equal(parseIntent('اتصال رو تست کن').kind, 'test');
  assert.equal(parseIntent('وضعیت').kind, 'status');
  assert.equal(parseIntent('اجرا: ls /opt').kind, 'run');
  assert.equal(parseIntent('اجرا: ls /opt').command, 'ls /opt');
  assert.equal(parseIntent('https://aigameria.com/api/v1/menu رو چک کن').kind, 'check');
  assert.equal(parseIntent('حلقه: https://aigameria.com').kind, 'loop');
  assert.equal(parseIntent('').kind, 'empty');
  assert.equal(parseIntent('سلام خوبی').kind, 'unknown');
});

test('an unknown message is answered with what it can do, not a fake action', async () => {
  const answer = await handleIntent(parseIntent('سلام خوبی'), { remote: {}, getSettings: async () => ({ remote: {} }) });
  assert.match(answer.reply, /نفهمیدم/);
  assert.equal(answer.steps.length, 0);
});

test('an action without a server asks for the connection line first', async () => {
  const answer = await handleIntent(parseIntent('اتصال رو تست کن'), { remote: {}, getSettings: async () => ({ remote: {} }) });
  assert.match(answer.reply, /اول باید وصل شویم/);
});

test('the help text lists the chat commands', () => {
  assert.match(HELP, /سرور/);
  assert.match(HELP, /حلقه/);
});