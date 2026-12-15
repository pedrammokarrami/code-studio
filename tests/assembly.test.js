import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { detectLicense, inspectProject, validateCandidate } from '../server/assembly/acquire.js';
import { installPlan, scriptCommand } from '../server/assembly/install.js';
import { CANDIDATE, CANDIDATES } from '../server/assembly/index.js';

test('only pinned GitHub candidates are accepted', () => {
  assert.equal(validateCandidate(CANDIDATE).ok, true);
  assert.equal(validateCandidate({ url: CANDIDATE.url, commit: 'main' }).ok, false);
  assert.equal(validateCandidate({ url: 'file:///tmp/repo', commit: CANDIDATE.commit }).ok, false);
  assert.equal(validateCandidate({ url: 'https://example.com/a/b', commit: CANDIDATE.commit }).ok, false);
});

test('every candidate the engine carries is pinned and verifiable', () => {
  const ids = CANDIDATES.map((candidate) => candidate.id);
  assert.equal(new Set(ids).size, ids.length, 'candidate ids are unique');
  for (const candidate of CANDIDATES) {
    assert.equal(validateCandidate(candidate).ok, true, `${candidate.id} is not a pinned GitHub candidate`);
    assert.ok(['web-app', 'suite'].includes(candidate.kind), `${candidate.id} has unknown kind ${candidate.kind}`);
  }
  const archify = CANDIDATES.find((candidate) => candidate.id === 'archify');
  assert.equal(archify.url, 'https://github.com/tt-a1i/archify');
  assert.equal(archify.kind, 'suite', 'a project that is not a server is verified by its own suite');
  assert.equal(CANDIDATE.id, 'next-ecommerce', 'the demo still assembles the web application');
});

test('dependencies are installed only from a lockfile, with scripts skipped', () => {
  assert.equal(installPlan({ lockfile: null }).ok, false);

  const npm = installPlan({ lockfile: 'npm' });
  assert.equal(npm.manager, 'npm');
  assert.deepEqual(npm.args.slice(0, 2), ['ci', '--ignore-scripts']);

  const yarn = installPlan({ lockfile: 'yarn' });
  assert.equal(yarn.manager, 'yarn');
  assert.ok(yarn.args.includes('--frozen-lockfile'));
  assert.ok(yarn.args.includes('--ignore-scripts'));
});

test('a pnpm project is installed only at the pnpm version it pins', () => {
  assert.equal(installPlan({ lockfile: 'pnpm' }).ok, false);
  assert.equal(installPlan({ lockfile: 'pnpm', packageManager: 'pnpm@latest' }).ok, false);

  const pnpm = installPlan({ lockfile: 'pnpm', packageManager: 'pnpm@12.21.0' });
  assert.equal(pnpm.ok, true);
  assert.equal(pnpm.manager, 'npx');
  assert.deepEqual(pnpm.managerArgs, ['-y', 'pnpm@12.21.0']);
  assert.ok(pnpm.args.includes('--frozen-lockfile'));
  assert.ok(pnpm.args.includes('--ignore-scripts'));
});

test("a candidate's own script runs through its own manager", () => {
  assert.deepEqual(scriptCommand(installPlan({ lockfile: 'npm' }), 'build'), {
    manager: 'npm',
    args: ['run', 'build'],
  });
  assert.deepEqual(scriptCommand(installPlan({ lockfile: 'yarn' }), 'build'), { manager: 'yarn', args: ['build'] });
  assert.deepEqual(scriptCommand(installPlan({ lockfile: 'pnpm', packageManager: 'pnpm@12.21.0' }), 'test'), {
    manager: 'npx',
    args: ['-y', 'pnpm@12.21.0', 'run', 'test'],
  });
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

test('a pnpm project is inspected with the version it pins', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'assembly-pnpm-'));
  try {
    await fsp.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'skill', scripts: { test: 'pnpm run test:core' }, packageManager: 'pnpm@12.21.0' }),
    );
    await fsp.writeFile(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
    const profile = await inspectProject(dir);
    assert.equal(profile.lockfile, 'pnpm');
    assert.equal(profile.packageManager, 'pnpm@12.21.0');
    assert.equal(profile.scripts.build, undefined);
    assert.equal(installPlan(profile).ok, true);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
