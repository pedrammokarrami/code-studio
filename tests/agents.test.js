import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { capabilityFor, runBlueprintTask } from '../server/agents/builtin.js';
import { parseTestCounts } from '../server/util.js';

test('a blueprint agent materialises exactly its own files', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-agent-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));

  const mission = { blueprint: { id: 'taskflow' } };
  const found = capabilityFor(mission, 'T-foundation');
  assert.ok(found);
  assert.equal(found.capability.id, 'foundation');

  const result = await runBlueprintTask({
    mission,
    task: { id: 'T-foundation', title: 'Foundation' },
    workspaceDir: dir,
  });

  assert.equal(result.agent, 'blueprint');
  assert.equal(result.files.length, found.capability.files.length);

  const manifest = JSON.parse(await fsp.readFile(path.join(dir, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'taskflow');
  assert.equal(manifest.scripts.test, 'node --test tests/');

  const app = await fsp.readFile(path.join(dir, 'src', 'app.js'), 'utf8');
  assert.match(app, /createServer/);
  assert.equal(app.includes('{{APP_NAME}}'), false);
});

test('an unknown task is refused rather than silently skipped', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-agent-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  await assert.rejects(
    () => runBlueprintTask({ mission: { blueprint: { id: 'taskflow' } }, task: { id: 'T-unknown' }, workspaceDir: dir }),
    /No blueprint capability/,
  );
});

test('test output is parsed into counts', () => {
  const counts = parseTestCounts(['# tests 4', '# pass 4', '# fail 0'].join('\n'));
  assert.deepEqual(counts, { tests: 4, passed: 4, failed: 0 });
});
