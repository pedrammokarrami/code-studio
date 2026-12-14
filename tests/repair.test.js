import assert from 'node:assert/strict';
import test from 'node:test';
import { CHECKS, encode, validatePatch } from '../server/remote/repair.js';

test('a patch may only touch an existing file under an allowed root', () => {
  assert.equal(validatePatch({ file: 'css/hub.css', content: 'a' }).ok, false);
  assert.equal(validatePatch({ file: '/opt/aigameria/../../etc/passwd', content: 'a' }).ok, false);
  assert.equal(validatePatch({ file: '/etc/passwd', content: 'a' }).ok, false);
  assert.equal(validatePatch({ file: '/opt/aigameria/AIGAMERIA-Hub/css/hub.css', content: '' }).ok, false);
  assert.equal(
    validatePatch({ file: '/opt/aigameria/AIGAMERIA-Hub/css/hub.css', content: 'body{}', check: 'nope' }).ok,
    false,
  );

  const ok = validatePatch({ file: '/opt/aigameria/AIGAMERIA-Hub/css/hub.css', content: 'body{}', check: 'none' });
  assert.equal(ok.ok, true);
  assert.equal(validatePatch({ file: '/etc/nginx/sites-enabled/aigameria', content: 'x', check: 'nginx' }).ok, true);
});

test('the contents travel as base64 so a shell cannot corrupt them', () => {
  const content = 'body { color: #fff; }\n/* $HOME `id` "quoted" */\n';
  const decoded = Buffer.from(encode(content), 'base64').toString('utf8');
  assert.equal(decoded, content);
});

test('every check is a known verification command', () => {
  assert.deepEqual(Object.keys(CHECKS).sort(), ['html', 'nginx', 'node', 'none']);
  assert.equal(CHECKS.node, 'node --check');
  assert.equal(CHECKS.nginx, 'nginx -t');
});
