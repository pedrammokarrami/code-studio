import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { capabilityFor, runBlueprintTask } from '../server/agents/builtin.js';
import { executeTask, runServerPatches, serverConfigured } from '../server/agents/index.js';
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

test('a server session needs a host, a user and one credential', () => {
  assert.equal(serverConfigured({}), false);
  assert.equal(serverConfigured({ host: 'example.test', user: 'root' }), false);
  assert.equal(serverConfigured({ host: 'example.test', user: 'root', password: 'secret' }), true);
  assert.equal(serverConfigured({ host: 'example.test', user: 'root', keyPath: '/root/.ssh/id_ed25519' }), true);
});

test('a site task fails loudly when its server session is missing', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-site-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ status: 200 });
  t.after(() => {
    globalThis.fetch = realFetch;
  });

  await assert.rejects(
    () =>
      executeTask({
        mission: { prompt: 'سایتم' },
        task: {
          id: 'T-site-routes',
          title: 'Read the live site from the server',
          objective: 'The home page answers 200.',
          generator: 'site',
          remoteSpec: {
            slug: 'aigameria',
            commands: [{ id: 'home', run: 'curl -s -o /dev/null -w %{http_code} https://example.test/', expect: '200' }],
            checks: [{ id: 'home', url: 'https://example.test/', expect: 200 }],
          },
        },
        settings: { remote: {} },
        provider: {},
        workspaceDir: dir,
      }),
    /no server session is stored/,
  );

  // The measurement is still written down, so the report says what was not done.
  const report = await fsp.readFile(path.join(dir, 'site-reports', 'T-site-routes.md'), 'utf8');
  assert.match(report, /Commands on the server/);
  assert.match(report, /Not run: no server host/);
  assert.match(report, /home` HTTP 200/);
});


test('a declared change is not applied without a server session', async () => {
  const result = await runServerPatches(
    {
      id: 'T-site-live',
      remoteSpec: { patches: [{ file: '/var/www/aigameria-hub/js/app.js', find: '/* marker */', append: '/* marker */' }] },
    },
    { remote: {} },
  );
  assert.equal(result.configured, false);
  assert.equal(result.patches.length, 1);
  assert.equal(result.patches[0].action, 'skipped');
  assert.match(result.patches[0].note, /Not applied: no server host/);
});
