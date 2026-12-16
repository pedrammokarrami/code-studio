import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlueprint, selectBlueprint } from '../server/blueprints/index.js';
import { buildBlueprintPlan, buildSitePlan, generateCapabilityFiles, isSiteMission, planMission } from '../server/planner.js';

const ACCEPTANCE = 'Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.';

test('the acceptance mission selects the task-management blueprint', () => {
  const selection = selectBlueprint(ACCEPTANCE);
  assert.equal(selection.blueprint?.id, 'taskflow');
  assert.ok(selection.score > 0);
});

test('unrelated missions match no blueprint', () => {
  assert.equal(selectBlueprint('Train a chess engine in Rust with a neural network').blueprint, null);
});

test('the plan is a real dependency graph over independent units', () => {
  const blueprint = getBlueprint('taskflow');
  const plan = buildBlueprintPlan({ prompt: ACCEPTANCE, blueprint });
  const tasks = Object.values(plan.tasks);

  assert.equal(tasks.length, blueprint.capabilities.length);
  assert.ok(plan.modules.length >= 5);

  const foundation = plan.tasks['T-foundation'];
  assert.deepEqual(foundation.deps, []);
  assert.ok(foundation.files.includes('src/app.js'));
  assert.ok(foundation.tests.includes('tests/app.test.js'));

  const interfaceTask = plan.tasks['T-interface'];
  assert.ok(interfaceTask.deps.includes('T-foundation'));
  assert.ok(interfaceTask.deps.includes('T-tasks'));

  // Accounts and projects can run at the same time once the foundation is in.
  assert.deepEqual(plan.tasks['T-accounts'].deps, ['T-foundation']);
  assert.deepEqual(plan.tasks['T-projects'].deps, ['T-foundation', 'T-accounts']);

  for (const task of tasks) {
    assert.ok(task.files.length > 0, `${task.id} declares no files`);
    for (const file of task.files) assert.ok(file in blueprint.files, `${task.id} declares unknown file ${file}`);
    assert.ok(task.acceptance.length > 0, `${task.id} has no acceptance criteria`);
    assert.ok(task.subtasks.length === task.acceptance.length);
  }
});

test('file ownership is disjoint so parallel tasks cannot collide', () => {
  const plan = buildBlueprintPlan({ prompt: ACCEPTANCE, blueprint: getBlueprint('taskflow') });
  const owners = new Map();
  for (const task of Object.values(plan.tasks)) {
    for (const file of task.files) {
      assert.equal(owners.has(file), false, `${file} is owned by both ${owners.get(file)} and ${task.id}`);
      owners.set(file, task.id);
    }
  }
});

test('blueprint files are rendered with the project variables', () => {
  const blueprint = getBlueprint('taskflow');
  const plan = buildBlueprintPlan({ prompt: ACCEPTANCE, blueprint });
  assert.equal(plan.variables.APP_NAME, 'TaskFlow');
  assert.ok(plan.tasks['T-foundation'].files.includes('package.json'));
  assert.equal(blueprint.files['package.json'].includes('{{APP_SLUG}}'), true);
});

test('a mission no blueprint covers is built as the general web application', async () => {
  const plan = await planMission({
    prompt: 'Train a chess engine in Rust',
    provider: { baseUrl: '', model: '', apiKey: '' },
  });
  assert.equal(plan.providerUsed, false);
  assert.equal(plan.general, true);
  assert.equal(plan.blueprint.id, 'general-app');

  const blueprint = getBlueprint('general-app');
  assert.ok(blueprint, 'the general blueprint is registered');
  const tasks = Object.values(plan.tasks);
  assert.equal(tasks.length, blueprint.capabilities.length);
  assert.ok(plan.tasks['T-foundation'], 'the plan needs a foundation task');
  for (const task of tasks) {
    assert.ok(task.tests.length > 0, `${task.id} declares no tests`);
    for (const file of task.files) assert.ok(file in blueprint.files, `${task.id} declares unknown file ${file}`);
  }
});

test('a workout request selects the training blueprint, in Persian or English', () => {
  for (const prompt of ['میخوام ورزش سه', 'یک اپ تمرین و باشگاه', 'a gym workout log', 'fitness and strength training']) {
    assert.equal(selectBlueprint(prompt).blueprint?.id, 'fitness', prompt);
  }
});

test('every blueprint plan owns each of its files exactly once', () => {
  for (const id of ['taskflow', 'fitness', 'website', 'general-app']) {
    const blueprint = getBlueprint(id);
    const plan = buildBlueprintPlan({ prompt: 'a mission of its own', blueprint });
    const owners = new Map();
    for (const task of Object.values(plan.tasks)) {
      for (const file of task.files) {
        assert.equal(owners.has(file), false, `${id}: ${file} is owned by both ${owners.get(file)} and ${task.id}`);
        owners.set(file, task.id);
      }
    }
    for (const file of Object.keys(blueprint.files)) assert.ok(owners.has(file), `${id}: ${file} belongs to no task`);
  }
});

test('a request for a site builds that site, in the language it was asked in', async () => {
  const blueprint = getBlueprint('website');
  for (const prompt of ['یک سایت فروشگاهی بساز', 'build a website for my cafe', 'make a landing page for a studio']) {
    assert.equal(selectBlueprint(prompt).blueprint?.id, 'website', prompt);
  }

  const persian = await planMission({ prompt: 'یک سایت فروشگاهی بساز', provider: { baseUrl: '', model: '', apiKey: '' } });
  assert.equal(persian.providerUsed, false);
  assert.equal(persian.blueprint.id, 'website');
  assert.equal(persian.tasks['T-page'].deps.includes('T-server'), true);
  assert.equal(persian.variables.SITE_LANG, 'fa');
  assert.equal(persian.variables.SITE_DIR, 'rtl');

  const page = generateCapabilityFiles(blueprint, blueprint.capabilities.find((item) => item.id === 'page'), persian.variables);
  const html = page['public/index.html'];
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.match(html, /فروشگاه من/);
  assert.match(html, /data-add="/);
  assert.ok(!/\{\{[A-Z_]+\}\}/.test(Object.values(page).join('\n')), 'a value of the page was left unfilled');

  const english = await planMission({ prompt: 'build a website for my cafe', provider: { baseUrl: '', model: '', apiKey: '' } });
  assert.equal(english.variables.SITE_LANG, 'en');
  assert.equal(english.variables.SITE_DIR, 'ltr');
  const cafe = generateCapabilityFiles(blueprint, blueprint.capabilities.find((item) => item.id === 'page'), english.variables);
  assert.match(cafe['public/index.html'], /<html lang="en" dir="ltr">/);
  assert.match(cafe['public/index.html'], /Little Cafe/);

  // A name the user gave when asked is the site's name.
  const named = blueprint.variables('یک سایت فروشگاهی بساز\n\nWhat the user asked for:\nنام: کافه رز');
  assert.equal(named.SITE_NAME, 'کافه رز');
  const picked = blueprint.variables('یک سایت فروشگاهی بساز\n\nWhat the user asked for:\n1. نام برند یا سایتت چیست؟ → بازار آفتاب');
  assert.equal(picked.SITE_NAME, 'بازار آفتاب');
  // The English interview phrasing carries the name too (regression: it was missed).
  const englishPick = blueprint.variables('build a website for my cafe\n\nWhat the user asked for:\n1. What should the site be called? → Rose Cafe');
  assert.equal(englishPick.SITE_NAME, 'Rose Cafe');
});

test('a real-estate agency site is a real-estate site, not a generic page (regression)', async () => {
  assert.equal(selectBlueprint('سایت مشاور املاک میخوام').blueprint?.id, 'website');
  const plan = await planMission({
    prompt: 'سایت مشاور املاک میخوام',
    provider: { baseUrl: '', model: '', apiKey: '' },
  });
  assert.equal(plan.blueprint.id, 'website');
  assert.equal(plan.variables.SITE_LANG, 'fa');
  assert.equal(plan.variables.SITE_NAME, 'مشاور املاک ما');
  assert.match(plan.variables.HERO_TITLE, /خانه/);

  const blueprint = getBlueprint('website');
  const page = generateCapabilityFiles(blueprint, blueprint.capabilities.find((item) => item.id === 'page'), plan.variables);
  assert.match(page['public/index.html'], /مشاور املاک ما/);
  assert.match(page['public/index.html'], /آپارتمان ۸۵ متری/);
  assert.ok(!/معرفی کار/.test(page['public/index.html']), 'the generic site was built for a real-estate request');

  // An English request is the English real-estate page.
  const english = await planMission({
    prompt: 'build a real estate agency website',
    provider: { baseUrl: '', model: '', apiKey: '' },
  });
  assert.equal(english.blueprint.id, 'website');
  assert.equal(english.variables.SITE_LANG, 'en');
  assert.equal(english.variables.SITE_NAME, 'Maple Realty');
});

test('a request for a sports site builds the site, not the workout log app', async () => {
  assert.equal(selectBlueprint('سایت ورزشی بساز').blueprint?.id, 'website');
  assert.equal(selectBlueprint('یک اپ تمرین و باشگاه').blueprint?.id, 'fitness');
  const plan = await planMission({ prompt: 'سایت ورزشی بساز', provider: { baseUrl: '', model: '', apiKey: '' } });
  assert.equal(plan.blueprint.id, 'website');
  assert.match(plan.variables.SITE_NAME, /ورزش/);
  const blueprint = getBlueprint('website');
  const page = generateCapabilityFiles(blueprint, blueprint.capabilities.find((item) => item.id === 'page'), plan.variables);
  assert.match(page['public/index.html'], /باشگاه ورزشی ما/);
});

test('a betting site builds the betting tips page, with no kind question and no money', async () => {
  const blueprint = getBlueprint('website');
  const plan = await planMission({
    prompt: 'برای شرط بندی سایت میخوام',
    provider: { baseUrl: '', model: '', apiKey: '' },
  });
  assert.equal(plan.blueprint.id, 'website');
  assert.equal(plan.variables.SITE_LANG, 'fa');
  assert.equal(plan.variables.SITE_NAME, 'شرط‌نامه');

  const page = generateCapabilityFiles(blueprint, blueprint.capabilities.find((item) => item.id === 'page'), plan.variables);
  assert.match(page['public/index.html'], /پیش.بینی/);
  assert.match(page['public/index.html'], /بالای ۱۸ سال/);
  // The page says what it is: a tips page with no money taken or moved.
  assert.match(page['public/index.html'], /پول نمی.گیرد/);
});

test('generated brief text never flips the blueprint the founder’s request chose (regression)', async () => {
  const request = 'یک برنامه برای پیگیری کارهای روزانهٔ تیم کوچک بساز';
  const planningPrompt = `${request}\n\nProduct specification:\nVision: یک صفحهٔ ساده\nPersona: کاربر بازدیدکنندهٔ سایت — goal`;
  const plan = await planMission({ prompt: planningPrompt, context: { request } });
  assert.notEqual(plan.blueprint.id, 'website');
  assert.equal(plan.blueprint.id, 'general-app');
});

test('an application carries the name the user picked for it', async () => {
  const plan = await planMission({
    prompt: 'Build a task tracker for a small studio\n\nWhat the user asked for:\n1. What should its name be? → Workboard',
    provider: { baseUrl: '', model: '', apiKey: '' },
  });
  assert.equal(plan.blueprint.id, 'taskflow');
  assert.equal(plan.variables.APP_NAME, 'Workboard');
  assert.match(plan.title, /^Workboard — /);
});

test('the ways a user asks for the site all start a site mission', () => {
  for (const prompt of ['سایت را منتشر کن', 'سایتم را کامل کن', 'سایتو درست کن', 'publish my site', 'aigameria']) {
    assert.equal(isSiteMission(prompt), true, prompt);
  }
  assert.equal(isSiteMission('Train a chess engine in Rust'), false);
});

test('a site mission needs no provider and plans the arcade sign in', async () => {
  const plan = await planMission({
    prompt: 'سایت را منتشر کن',
    provider: { baseUrl: '', model: '', apiKey: '' },
  });
  assert.equal(plan.providerUsed, false);
  assert.ok(plan.tasks['T-site-auth'], 'the plan does not publish the sign in');
  assert.ok(plan.tasks['T-site-deploy']);
});

test('a hub check greps the whole marker, so the tidy marker cannot count twice', () => {
  const plan = buildSitePlan({ prompt: 'سایت را منتشر کن' });
  const find = (taskId, checkId) =>
    plan.tasks[taskId].remoteSpec.commands.find((command) => command.id === checkId).run;
  assert.match(find('T-site-suggest', 'script'), /grep -cF '\/\* code-studio: search suggestions \*\/'/);
  assert.match(find('T-site-suggest-look', 'style'), /grep -cF '\/\* code-studio: search suggestions tidy \*\/'/);
});
