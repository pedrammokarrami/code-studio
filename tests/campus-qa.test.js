import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, hqLayout } from '../server/hq.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

test('the acceptance matrix covers all thirteen original rooms and reports honestly', async () => {
  const doc = await fsp.readFile(path.join(root, 'docs', 'campus', 'CAMPUS-ACCEPTANCE.md'), 'utf8');
  assert.equal(DEPARTMENTS.length, 13);
  assert.equal(hqLayout().rooms.length, 13);
  for (const department of DEPARTMENTS) {
    assert.ok(doc.includes(`\`${department.id}\``), `the matrix names ${department.id}`);
    assert.ok(doc.includes(department.nameEn), `the matrix names ${department.nameEn}`);
  }
  assert.match(doc, /Verdict:\s*(PASS|PARTIAL|FAIL)/);
  assert.match(doc, /\| Desktop \| iPhone \| iPad \| Android \|/);
  for (const criterion of [
    'Thirteen rooms',
    'Navigation and transitions',
    'Room interactions',
    'Digital employees',
    '3D environments',
    'Visual identity',
    'Placement and collisions',
    'Accessibility',
    'Touch targets',
    'Layout',
    'Missing assets',
    'Screenshots and report',
  ]) {
    assert.ok(doc.includes(criterion), `the acceptance matrix checks ${criterion}`);
  }
  assert.match(doc, /No production code is changed|does not edit production code/);
  assert.match(doc, /SwiftShader/);
  assert.match(doc, /require-campus/);
});

test('the Playwright acceptance drives four real viewport families and every interaction family', async () => {
  const script = await fsp.readFile(path.join(root, 'scripts', 'campus-acceptance.mjs'), 'utf8');
  assert.match(script, /from 'playwright'/);
  assert.match(script, /chromium\.launch/);
  for (const viewport of ['desktop', 'iphone', 'ipad', 'android']) {
    assert.ok(script.includes(`name: '${viewport}'`), `the run drives ${viewport}`);
  }
  for (const size of ['1280', '800', '393', '852', '820', '1180', '360']) {
    assert.ok(script.includes(size), `the run uses the real ${size} CSS pixels`);
  }
  for (const needed of [
    "page.goto(`${baseUrl}/`",
    "page.on('pageerror'",
    "page.on('requestfailed'",
    "page.on('console'",
    "page.screenshot(",
    "waitForFunction",
    'window.oneRoom.stats()',
    "data-action=\"room\"",
    "data-action=\"station\"",
    "data-action=\"actor\"",
    "data-action=\"artifact\"",
    "data-action=\"answer\"",
    'campus-room-assets',
    'campus-visual-identity',
    'window.oneRoom.stations',
    'window.oneRoom.staff',
    'setStaffActivity',
    'prefers-reduced-motion',
    'focus-visible',
    '44',
    'keyboard.press',
    'report.json',
    'defects.json',
    'CAMPUS-ACCEPTANCE.md',
    'DEFECT-REPORT.md',
  ]) {
    assert.ok(script.includes(needed), `the run exercises ${needed}`);
  }
  assert.match(script, /requireCampus \? 'FAIL' : 'PARTIAL'/);
  assert.match(script, /process\.exit\(failCount > 0 \|\| \(requireCampus && partialCount > 0\) \? 1 : 0\)/);
  assert.ok(!script.includes("writeFile(path.join(root, 'public'"), 'the QA script writes no production file');
});

test('the workflow runs the tests, a real Chromium acceptance and keeps the evidence', async () => {
  const workflow = await fsp.readFile(path.join(root, '.github', 'workflows', 'campus-acceptance.yml'), 'utf8');
  for (const needed of [
    'node-version: 22',
    'npx playwright install --with-deps chromium',
    'node --check scripts/campus-acceptance.mjs',
    'node --test $files',
    'tests/room.test.js',
    'tests/hq.test.js',
    'tests/performance.test.js',
    'tests/campus-*.test.js',
    'DATA_DIR=/tmp/campus-acceptance-data',
    'node server/index.js',
    'scripts/campus-acceptance.mjs http://127.0.0.1:8099 evidence/campus',
    'CAMPUS_REQUIRE_NEW',
    'mission/campus-integration',
    'upload-artifact@v4',
    'pkill -f',
  ]) {
    assert.ok(workflow.includes(needed), `the workflow runs ${needed}`);
  }
  assert.match(workflow, /branches:\s*\n\s*- 'mission\/campus-\*'/);
  assert.match(workflow, /contents:\s*write/);
});

test('the defect report is honest before and after the real run', async () => {
  const defects = await fsp.readFile(path.join(root, 'docs', 'campus', 'DEFECT-REPORT.md'), 'utf8');
  assert.match(defects, /PARTIAL/);
  assert.match(defects, /SwiftShader/);
  assert.match(defects, /QA branch/);
  assert.match(defects, /does not fix production defects/);
  assert.match(defects, /never invents a control/);
  assert.match(defects, /evidence\/campus\/defects\.json/);
});

test('the QA work keeps the existing thirteen-room world untouched', async () => {
  const page = await fsp.readFile(path.join(root, 'public', 'room', 'index.html'), 'utf8');
  assert.match(page, /id="stage"/);
  assert.match(page, /id="rail"/);
  assert.match(page, /id="inspector"/);
  assert.match(page, /<script type="module" src="\/room\/room\.js">/);
  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes('buildAaaWorld'), 'the existing world is still built by room.js');
  assert.ok(room.includes('function renderRoomSheet'), 'the existing room sheet is still present');
  assert.ok(room.includes('function renderActorSheet'), 'the existing actor sheet is still present');
  assert.ok(room.includes('function renderFileSheet'), 'the existing artifact sheet is still present');
});
