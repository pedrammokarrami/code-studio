import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'site', 'account', 'account.js');

test('the arcade sign in compiles as a browser script', async () => {
  const source = await fsp.readFile(file, 'utf8');
  // new Function compiles the script without running it: a syntax error here is
  // a blank page in the browser, where it is far more expensive to find.
  assert.doesNotThrow(() => new Function(source));
});

test('it keeps the users API, the token and the guest lock', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /code-studio: player authentication/);
  assert.match(source, /\/api\/v1\/users\//);
  assert.match(source, /register-or-session/);
  assert.match(source, /session\?token=/);
  assert.match(source, /aigameria\.token/);
  assert.match(source, /data-locked/);
});
