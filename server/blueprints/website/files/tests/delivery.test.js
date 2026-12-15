import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the README names the site and how to run it', async () => {
  const readme = await fsp.readFile(path.join(rootDir, 'README.md'), 'utf8');
  assert.match(readme, /^# \S/m);
  assert.match(readme, /npm start/);
  assert.match(readme, /\/api\/health/);
  assert.ok(!/\{\{[A-Z_]+\}\}/.test(readme), 'a value of the README was left unfilled');
});

test('the Dockerfile pins Node 22 and starts the site server', async () => {
  const dockerfile = await fsp.readFile(path.join(rootDir, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^FROM node:22-alpine/m);
  assert.match(dockerfile, /src\/server\.js/);
});

test('the package declares no dependencies and starts the server', async () => {
  const pkg = JSON.parse(await fsp.readFile(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies, undefined);
  assert.match(pkg.scripts?.start || '', /node src\/server\.js/);
  assert.ok(!JSON.stringify(pkg).includes('{{'), 'a value of package.json was left unfilled');
});
