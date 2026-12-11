import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { rootDir } from '../src/app.js';

test('the delivery documents exist', async () => {
  const readme = await fsp.readFile(path.join(rootDir, 'README.md'), 'utf8');
  assert.match(readme, /Getting started/);
  assert.match(readme, /\/api\/health/);

  const dockerfile = await fsp.readFile(path.join(rootDir, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^FROM node:/);
  assert.match(dockerfile, /CMD \["node", "src\/server.js"\]/);

  const manifest = JSON.parse(await fsp.readFile(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(manifest.scripts.start, 'node src/server.js');
  assert.equal(manifest.dependencies ?? undefined, undefined);
});
