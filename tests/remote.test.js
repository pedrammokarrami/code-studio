import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../server/config.js';
import { validateSource } from '../server/remote/repair.js';
import { sshArgs, validateServer } from '../server/remote/ssh.js';
import { remoteSession } from '../server/scheduler.js';
import { Store } from '../server/store.js';

test('the environment keeps the server session across a publish', () => {
  const config = loadConfig({
    REMOTE_HOST: '1.2.3.4',
    REMOTE_USER: 'root',
    REMOTE_PASSWORD: 'secret-value',
    REMOTE_PORT: '6579',
    TELEGRAM_BOT_TOKEN: 'token-value',
    TELEGRAM_CHAT_ID: '123',
  });
  assert.equal(config.remote.host, '1.2.3.4');
  assert.equal(config.remote.user, 'root');
  assert.equal(config.remote.password, 'secret-value');
  assert.equal(config.remote.port, 6579);
  assert.equal(config.telegram.token, 'token-value');
  assert.equal(config.telegram.chatId, '123');

  // A stored value wins field by field; the environment fills the rest.
  const live = remoteSession({ user: 'deploy' }, config.remote);
  assert.equal(live.user, 'deploy');
  assert.equal(live.host, '1.2.3.4');
  assert.equal(live.password, 'secret-value');
  assert.equal(live.port, 6579);
});

test('a server needs a host, a user, a valid port and a key', () => {
  const missing = validateServer({});
  assert.equal(missing.ok, false);
  assert.ok(missing.problems.some((problem) => /host/.test(problem)));
  assert.ok(missing.problems.some((problem) => /user/.test(problem)));
  assert.ok(missing.problems.some((problem) => /key/.test(problem)));

  assert.equal(validateServer({ host: '10.0.0.5', user: 'root', port: 99999, key: 'k' }).ok, false);
  assert.equal(validateServer({ host: '10.0.0.5', user: 'root', port: 22, key: 'k' }).ok, true);
  assert.equal(validateServer({ host: 'server.example.com', user: 'deploy', keyPath: '/home/me/.ssh/id_ed25519' }).ok, true);
});

test('the ssh client is used in batch mode and accepts a new host key', () => {
  const args = sshArgs({ host: 'h', user: 'u', port: 2222, keyPath: '/k' });
  assert.ok(args.includes('BatchMode=yes'));
  assert.ok(args.includes('StrictHostKeyChecking=accept-new'));
  assert.equal(args[args.indexOf('-p') + 1], '2222');
  assert.deepEqual(args.slice(-2), ['-i', '/k']);
});

test('a password is enough, and it is never passed on the command line', () => {
  const server = { host: '193.239.84.138', user: 'root', port: 6579, password: 'secret-value' };
  assert.equal(validateServer(server).ok, true);

  const args = sshArgs(server);
  assert.ok(args.includes('BatchMode=no'));
  assert.ok(args.includes('PubkeyAuthentication=no'));
  assert.ok(!args.includes('BatchMode=yes'));
  assert.equal(args[args.indexOf('-p') + 1], '6579');
  assert.equal(JSON.stringify(args).includes('secret-value'), false);

  const keyArgs = sshArgs({ host: 'h', user: 'u', port: 22, keyPath: '/k' });
  assert.ok(keyArgs.includes('BatchMode=yes'));
});

test('a deploy sends a file from this image, never from a CDN', () => {
  assert.equal(validateSource('site/account/account.js').ok, true);
  assert.equal(validateSource('public/app.js').ok, true);
  assert.equal(validateSource('/etc/passwd').ok, false);
  assert.equal(validateSource('site/../server/index.js').ok, false);
  assert.equal(validateSource('server/index.js').ok, false);
  assert.equal(validateSource('').ok, false);
});

test('the private key is write-only in the settings', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-remote-'));
  t.after(() => fsp.rm(dataDir, { recursive: true, force: true }));
  const store = new Store({ dataDir });
  await store.init();

  await store.saveSettings({ remote: { host: '10.0.0.5', user: 'root', port: 22, key: 'PRIVATE-KEY-VALUE' } });
  const settings = await store.getSettings();
  const publicView = store.publicSettings(settings);
  assert.equal(settings.remote.key, 'PRIVATE-KEY-VALUE');
  assert.equal(publicView.remote.hasKey, true);
  assert.equal(JSON.stringify(publicView).includes('PRIVATE-KEY-VALUE'), false);

  // An empty key on save keeps the stored key; an empty host clears the host.
  const kept = await store.saveSettings({ remote: { host: '10.0.0.6', user: 'root', port: 22, key: '' } });
  assert.equal(kept.remote.key, 'PRIVATE-KEY-VALUE');
  assert.equal(kept.remote.host, '10.0.0.6');
});
