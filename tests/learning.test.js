import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createLearning } from '../server/learning.js';
import { buildSitePlan } from '../server/planner.js';

test('a completed mission teaches its task specs, once each', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'factory-learning-'));
  t.after(() => fsp.rm(dataDir, { recursive: true, force: true }));
  const learning = createLearning({ dataDir });
  const mission = {
    id: 'msn_learn',
    status: 'COMPLETED',
    blueprint: { id: 'aigameria-site' },
    tasks: {
      'T-site-live': {
        id: 'T-site-live',
        title: 'The hub shows the live arena feed',
        objective: 'The panel names the matches.',
        status: 'COMPLETED',
        evidence: { commit: 'abc1234567' },
        remoteSpec: {
          checks: [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
          commands: [{ id: 'script', run: "grep -c 'arena' /var/www/aigameria-hub/js/app.js", expect: '1' }],
          patches: [{ file: '/var/www/aigameria-hub/index.html', find: 'v=15' }],
        },
      },
    },
  };

  const lessons = await learning.learnFrom(mission);
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].title, 'The hub shows the live arena feed');
  assert.equal(lessons[0].commit, 'abc1234567');
  assert.equal(lessons[0].checks[0].id, 'hub');

  // The same mission again does not duplicate the lesson.
  assert.equal((await learning.learnFrom(mission)).length, 1);

  // A mission that did not complete teaches nothing, and the lesson stays stored.
  assert.deepEqual(await learning.learnFrom({ ...mission, status: 'FAILED' }), []);
  assert.equal((await learning.list('aigameria-site')).length, 1);
});

test('a learned task comes back as its own task in the next site plan', () => {
  const lessons = [
    {
      signature: 'hub|script',
      title: 'The hub shows the live arena feed',
      objective: 'The panel names the matches.',
      checks: [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
      commands: [{ id: 'script', run: 'grep -c arena /var/www/aigameria-hub/js/app.js', expect: '1' }],
      patches: [],
    },
  ];
  const plan = buildSitePlan({ prompt: 'سایتم', lessons });
  const learned = plan.tasks['T-learned-1'];
  assert.ok(learned);
  assert.equal(learned.title, 'The hub shows the live arena feed');
  assert.equal(learned.remoteSpec.checks[0].id, 'hub');
  assert.equal(learned.remoteSpec.commands[0].expect, '1');
});

test('every site plan publishes the site as its own last task', () => {
  const plan = buildSitePlan({ prompt: 'سایتم' });
  const deploy = plan.tasks['T-site-deploy'];
  assert.ok(deploy);
  assert.deepEqual(deploy.deps, ['T-site-routes', 'T-site-service', 'T-site-auth']);
  assert.ok(deploy.remoteSpec.commands.some((command) => command.expect === 'PUBLISHED'));
});

test('the plan puts the arcade sign in on the site, from this repository', () => {
  const plan = buildSitePlan({ prompt: 'سایتم' });
  const auth = plan.tasks['T-site-auth'];
  assert.ok(auth, 'the site plan has no authentication task');
  assert.deepEqual(auth.deps, ['T-site-accounts']);
  const install = auth.remoteSpec.commands.find((command) => command.id === 'install');
  assert.match(install.run, /raw\.githubusercontent\.com\/pedrammokarrami\/code-studio\/.+site\/account\/account\.js/);
  assert.equal(install.expect, '1');
  // The previous file is kept before it is replaced.
  assert.match(auth.remoteSpec.commands.find((command) => command.id === 'backup').run, /code-studio-backups/);
  // The hub loads the new file, not a cached copy of the old one: the version
  // in the page is the file's own hash, so it changes whenever the file does.
  const tag = auth.remoteSpec.commands.find((command) => command.id === 'tag').run;
  assert.match(tag, /md5sum .*account\.js/);
  assert.match(tag, /account\.js\?v=\$v/);
  // The served script carries the game the page plays behind the card.
  assert.match(auth.remoteSpec.commands.find((command) => command.id === 'served').run, /ag-game/);
});
