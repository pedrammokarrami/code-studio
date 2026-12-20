import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../server/util.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const room = path.join(root, 'public', 'room');

test('the r160 prototype loads only local modules, and every one of them is there', async () => {
  const page = await fsp.readFile(path.join(room, 'next', 'hq-next.html'), 'utf8');
  assert.match(page, /"three":\s*"\/room\/next\/three\.module\.js"/, 'the import map points at the vendored engine');
  assert.ok(!/https?:\/\//.test(page), 'nothing is fetched from another origin');
  const script = await fsp.readFile(path.join(room, 'next', 'hq-next.js'), 'utf8');
  // Every relative import of the prototype, and of the vendored modules it
  // imports, must resolve inside public/room/next: a missing file is a blank page.
  const files = [path.join(room, 'next', 'hq-next.js')];
  const jsm = path.join(room, 'next', 'jsm');
  const walk = async (dir) => {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.name.endsWith('.js')) files.push(target);
    }
  };
  await walk(jsm);
  assert.ok(files.length >= 18, `the vendored tree is complete (${files.length} modules)`);
  for (const file of files) {
    const source = await fsp.readFile(file, 'utf8');
    for (const match of source.matchAll(/from '(\.[^']+)'/g)) {
      const target = path.resolve(path.dirname(file), match[1]);
      const stat = await fsp.stat(target);
      assert.ok(stat.size > 0, `${path.basename(file)} imports ${match[1]}, and it is there`);
    }
  }
  const checked = await runCommand(process.execPath, ['--check', path.join(room, 'next', 'hq-next.js')], { cwd: root, timeoutMs: 30000 });
  assert.equal(checked.exitCode, 0, checked.output);
});

test('the slice page loads only files this repository serves', async () => {
  const page = await fsp.readFile(path.join(room, 'hq.html'), 'utf8');
  const scripts = [...page.matchAll(/src="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(scripts.length >= 10, 'the loaders, the passes and the slice itself are loaded');
  for (const src of scripts) {
    const target = path.join(root, 'public', src.replace(/^\//, ''));
    const stat = await fsp.stat(target);
    assert.ok(stat.size > 0, `${src} exists`);
  }
  const styles = [...page.matchAll(/href="([^"]+\.css)"/g)].map((match) => match[1]);
  assert.deepEqual(styles, ['/room/hq.css']);
  assert.ok(!/https?:\/\//.test(page), 'nothing is fetched from another origin');
});

test('every asset the slice names is in the repository, with its licence', async () => {
  const source = await fsp.readFile(path.join(room, 'hq.js'), 'utf8');
  const assets = [...source.matchAll(/'(\/room\/assets\/[^']+)'/g)].map((match) => match[1]);
  assert.ok(assets.length >= 16, `the slice names its assets (${assets.length})`);
  const licences = await fsp.readFile(path.join(room, 'assets', 'LICENSES.md'), 'utf8');
  for (const asset of new Set(assets)) {
    const relative = asset.replace(/^\/room\/assets\//, '');
    const stat = await fsp.stat(path.join(room, 'assets', relative));
    assert.ok(stat.size > 0, `${relative} exists`);
    const name = path.basename(relative);
    assert.ok(licences.includes(name), `${name} has its licence recorded`);
  }
});

test('the people are a humanoid with real clips, never only the armoured fallback', async () => {
  const source = await fsp.readFile(path.join(room, 'hq.js'), 'utf8');
  // The model that has Idle / Walk / Run in r128 is preferred to the rest.
  assert.match(source, /const chosen = humanoid \|\| person \|\| soldier/);
  assert.match(source, /characterName = humanoid \? 'Xbot'/);
  assert.match(source, /'\/room\/assets\/models\/Xbot\.glb'/);
});

test('three quality tiers: the low one draws without the post chain or shadows', async () => {
  const source = await fsp.readFile(path.join(room, 'hq.js'), 'utf8');
  assert.match(source, /label: 'Ultra'/);
  assert.match(source, /label: 'High'/);
  assert.match(source, /label: 'Low'/);
  const low = source.slice(source.indexOf("label: 'Low'"), source.indexOf('};', source.indexOf("label: 'Low'")));
  assert.match(low, /shadows: false/);
  assert.match(low, /composer: false/);
  assert.match(low, /bloom: false/);
  assert.match(low, /floor2k: false/);
  assert.match(source, /if \(view\.composer && PROFILES\[state\.profile\]\.composer\) view\.composer\.render\(\)/);
});

test('the slice script parses', async () => {
  const checked = await runCommand(process.execPath, ['--check', path.join(room, 'hq.js')], { cwd: root, timeoutMs: 30000 });
  assert.equal(checked.exitCode, 0, checked.output);
});

test('the thirteen-room world still serves the slice from its own bar', async () => {
  const page = await fsp.readFile(path.join(room, 'index.html'), 'utf8');
  assert.match(page, /href="\/room\/hq\.html"/);
  assert.match(page, /id="stage"/, 'the thirteen-room world is still the same page');
});
