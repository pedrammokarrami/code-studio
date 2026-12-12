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
  assert.match(HELP, /ابزار/);
});

const noServer = { remote: {}, getSettings: async () => ({ remote: {} }) };

test('the tools the factory carries are listed and run from the chat', async () => {
  assert.equal(parseIntent('ابزارها').kind, 'tools');
  const listed = await handleIntent(parseIntent('ابزارها'), noServer);
  assert.match(listed.reply, /contrast/);
  assert.match(listed.reply, /sweep/);

  const intent = parseIntent('ابزار contrast #ffffff #000000 --json');
  assert.equal(intent.kind, 'tool');
  assert.equal(intent.id, 'contrast');
  assert.deepEqual(intent.args, ['#ffffff', '#000000', '--json']);

  const answer = await handleIntent(intent, noServer);
  if (!answer.steps.length) {
    // Without python3 in the image the honest answer is why, never a fake run.
    assert.match(answer.reply, /python3/);
    return;
  }
  assert.match(answer.reply, /exit 0/);
});

test('a tool the factory does not carry is refused, with the list', async () => {
  const answer = await handleIntent(parseIntent('ابزار rm-rf /etc'), noServer);
  assert.match(answer.reply, /Known tools/);
  assert.equal(answer.steps.length, 0);
});