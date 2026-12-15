import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONFIGURATIONS,
  MODES,
  hereticConfig,
  refurbishCommand,
  refurbishStatus,
  validateConfiguration,
  validateModel,
  validatePath,
} from '../server/refurbish.js';

test('a model is the Hugging Face id Heretic is given', () => {
  assert.equal(validateModel('Qwen/Qwen3-4B-Instruct-2507').ok, true);
  assert.equal(validateModel('').ok, false);
  assert.equal(validateModel('Qwen3-4B').ok, false);
  assert.match(validateModel('../../etc/passwd').reason, /Hugging Face id/);
  assert.equal(validateModel(`owner/${'x'.repeat(200)}`).ok, false);
});

test('a configuration and a path stay inside the project', () => {
  assert.equal(validateConfiguration('config.noslop.toml').ok, true);
  assert.equal(validateConfiguration('').ok, true);
  assert.equal(validateConfiguration('/etc/passwd').ok, false);
  assert.equal(validateConfiguration('../secrets.toml').ok, false);
  assert.equal(validateConfiguration('config.json').ok, false);

  assert.equal(validatePath('reproduce/reproduce.json').ok, true);
  assert.equal(validatePath('/root/manifest.json').ok, false);
  assert.equal(validatePath('../manifest.json').ok, false);
  assert.equal(validatePath('').ok, false);
});

test('the command is exactly what the repository documents', () => {
  const modify = refurbishCommand({ model: 'Qwen/Qwen3-4B-Instruct-2507' });
  assert.equal(modify.ok, true);
  assert.equal(modify.command, 'heretic Qwen/Qwen3-4B-Instruct-2507');
  assert.deepEqual(modify.env, {});

  const configured = refurbishCommand({ model: 'Qwen/Qwen3-4B-Instruct-2507', config: 'config.noslop.toml' });
  assert.equal(configured.command, 'HERETIC_CONFIG_FILE=config.noslop.toml heretic Qwen/Qwen3-4B-Instruct-2507');
  assert.deepEqual(configured.env, { HERETIC_CONFIG_FILE: 'config.noslop.toml' });

  const reproduce = refurbishCommand({ mode: 'reproduce', manifest: 'reproduce/reproduce.json' });
  assert.equal(reproduce.command, 'heretic --reproduce reproduce/reproduce.json');

  const collect = refurbishCommand({ mode: 'collect', manifest: 'models/heretic' });
  assert.equal(collect.command, 'heretic --collect-reproducibles models/heretic');

  // A mode the repository does not document, and a job with no model at all.
  assert.equal(refurbishCommand({ mode: 'train' }).ok, false);
  assert.match(refurbishCommand({}).reason, /Hugging Face id/);
});

test('the status records the archived repository and never the password', () => {
  assert.equal(MODES.length, 3);
  assert.ok(CONFIGURATIONS.includes('config.default.toml'));
  assert.deepEqual(hereticConfig({}), { model: '', config: '' });

  const status = refurbishStatus(
    { host: 'gpu.example', user: 'builder', port: 22, password: 'secret' },
    { model: 'Qwen/Qwen3-4B-Instruct-2507', config: '' },
  );
  assert.equal(status.archived, true);
  assert.equal(status.license, 'AGPL-3.0');
  assert.equal(status.server.configured, true);
  assert.equal(JSON.stringify(status).includes('secret'), false);
  assert.ok(status.configurations.length >= 6);
});
