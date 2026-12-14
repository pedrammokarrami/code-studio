import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { detectLicense, inspectProject, validateCandidate } from '../server/assembly/acquire.js';
import { installPlan } from '../server/assembly/install.js';
import { CANDIDATE } from '../server/assembly/index.js';

test('only pinned GitHub candidates are accepted', () => {
  assert.equal(validateCandidate(CANDIDATE).ok, true);
  assert.equal(validateCandidate({ url: CANDIDATE.url, commit: 'main' }).ok, false);
  assert.equal(validateCandidate({ url: 'file:///tmp/repo', commit: CANDIDATE.commit }).ok, false);
  assert.equal(validateCandidate({ url: 'https://example.com/a/b', commit: CANDIDATE.commit }).ok, false);
});

test('dependencies are installed only from a lockfile, with scripts skipped', () => {
  assert.equal(installPlan({ lockfile: null }).ok, false);
  assert.equal(installPlan({ lockfile: 'pnpm' }).ok, false);

  const npm = installPlan({ lockfile: 'npm' });
  assert.equal(npm.manager, 'npm');
  assert.deepEqual(npm.args.slice(0, 2), ['ci', '--ignore-scripts']);

  const yarn = installPlan({ lockfile: 'yarn' });
  assert.equal(yarn.manager, 'yarn');
  assert.ok(yarn.args.includes('--frozen-lockfile'));
  assert.ok(yarn.args.includes('--ignore-scripts'));
});

test('licences are recognised from the LICENSE text', () => {
  assert.equal(detectLicense('MIT License\n\nCopyright (c) 2024'), 'MIT');
  assert.equal(detectLicense('Apache License Version 2.0, January 2004'), 'Apache-2.0');
  assert.equal(detectLicense('All rights reserved.'), 'unknown');
});

test('a project is inspected without executing anything', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'assembly-inspect-'));
  try {
    await fsp.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'demo', scripts: { build: 'next build', start: 'next start' }, dependencies: { next: '15.0.0' } }),
    );
    await fsp.writeFile(path.join(dir, 'yarn.lock'), '# lock');
    await fsp.writeFile(path.join(dir, 'LICENSE'), 'MIT License');
    const profile = await inspectProject(dir);
    assert.equal(profile.lockfile, 'yarn');
    assert.equal(profile.scripts.build, 'next build');
    assert.deepEqual(profile.dependencies, ['next']);
    assert.equal(profile.license, 'MIT');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
