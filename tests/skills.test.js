import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SKILL_PACKS, packById, packCatalogue, skillFilesOnDisk, validatePack } from '../server/skills.js';

test('every pack the factory carries is pinned, licensed and named once', () => {
  const ids = SKILL_PACKS.map((pack) => pack.id);
  assert.equal(new Set(ids).size, ids.length, 'pack ids are unique');
  for (const pack of SKILL_PACKS) {
    const valid = validatePack(pack);
    assert.equal(valid.ok, true, `${pack.id}: ${valid.reason}`);
    assert.match(pack.commit, /^[0-9a-f]{40}$/, `${pack.id} is not pinned to one commit`);
    assert.match(pack.url, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/, `${pack.id} is not a GitHub repository`);
    assert.ok(pack.what && pack.what.length > 10, `${pack.id} does not say what it is for`);
  }
});

test('a pack that is not pinned, or carries an unknown licence, is refused', () => {
  const base = { id: 'demo', url: 'https://github.com/owner/repo', branch: 'main', commit: SKILL_PACKS[0].commit };

  assert.equal(validatePack({ ...base, commit: 'main' }).ok, false, 'a branch is not a pin');
  assert.equal(validatePack({ ...base, url: 'https://gitlab.com/owner/repo' }).ok, false);
  assert.equal(validatePack({ ...base, url: 'file:///tmp/pack' }).ok, false);
  assert.equal(validatePack({ ...base, branch: '' }).ok, false, 'a pin names the branch it came from');
  assert.equal(validatePack({ ...base, license: 'GPL-3.0' }).ok, false, 'a copyleft pack is not carried');
  assert.equal(validatePack({ ...base, license: '' }).ok, false);
  assert.equal(validatePack({ ...base, id: 'Demo Pack' }).ok, false, 'a pack id is a slug');
  assert.equal(validatePack({ ...base, license: 'MIT' }).ok, true);
});

test('the catalogue shows the pin and the licence, and nothing secret', () => {
  const catalogue = packCatalogue();
  assert.equal(catalogue.length, SKILL_PACKS.length);
  for (const pack of catalogue) {
    assert.deepEqual(Object.keys(pack).sort(), ['branch', 'commit', 'id', 'license', 'url', 'what']);
  }
  // TokenEconomizer carries the word 'token' in its name and id; a secret is a key, not a name.
  const json = JSON.stringify(catalogue).replace(/tokeneconomizer/gi, '');
  assert.equal(/token|api[_-]?key|secret|password/i.test(json), false, 'the catalogue must not carry a secret');
  assert.equal(packById('superpowers').url, 'https://github.com/obra/superpowers');
  assert.equal(packById('impeccable').license, 'Apache-2.0');
  assert.equal(packById('tokeneconomizer').license, 'MIT');
  assert.equal(packById('nope'), null);
});

test('the skills of a checkout are read from its own SKILL.md files', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'skills-read-'));
  try {
    for (const [folder, name] of [
      ['ponytail', 'laziest-dev'],
      ['skills/design/review', 'review'],
    ]) {
      await fsp.mkdir(path.join(dir, folder), { recursive: true });
      await fsp.writeFile(path.join(dir, folder, 'SKILL.md'), `# ${name}\n`);
    }
    // Not a skill: another file, and a folder this scanner never enters.
    await fsp.writeFile(path.join(dir, 'README.md'), '# pack\n');
    await fsp.mkdir(path.join(dir, '.git', 'hooks'), { recursive: true });
    await fsp.writeFile(path.join(dir, '.git', 'hooks', 'SKILL.md'), '# not a skill\n');

    const skills = await skillFilesOnDisk(dir);
    // A skill is named by its own folder, which is how an agent addresses it.
    assert.deepEqual(
      skills.map((skill) => skill.name),
      ['ponytail', 'review'],
    );
    assert.deepEqual(
      skills.map((skill) => skill.file),
      ['ponytail/SKILL.md', path.join('skills', 'design', 'review', 'SKILL.md')],
    );
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
