import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../server/util.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const room = path.join(root, 'public', 'room');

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
