import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { audit, report } from './audit.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function site(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-audit-'));
  for (const [name, lines] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, Array.isArray(lines) ? lines.join('\n') : lines);
  }
  return dir;
}

const CLEAN = {
  'index.html': [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <title>Aigameria coach</title>',
    '  <meta name="description" content="Every game&#39;s lessons and best settings, read by the coach for the game you play.">',
    '  <link rel="canonical" href="https://aigameria.com/">',
    '  <meta property="og:title" content="Aigameria">',
    '  <meta property="og:description" content="Every game&#39;s lessons and settings.">',
    '  <meta property="og:image" content="https://aigameria.com/cover.png">',
    '  <meta name="twitter:card" content="summary_large_image">',
    '  <script type="application/ld+json">{"@type":"WebSite"}</script>',
    '</head>',
    '<body>',
    '  <h1>Aigameria</h1>',
    '  <h2>Lessons and tips</h2>',
    '  <img src="cover.png" alt="The coach">',
    '  <button aria-label="Open the room">x</button>',
    '  <form><label for="search">Search</label><input id="search" type="search"><button>Search</button></form>',
    '  <a href="/hub/">Open the hub</a>',
    '</body>',
    '</html>',
  ],
  'style.css': [
    ':root {',
    '  --ink: #e8eef7;',
    '  --ground: #0b0f14;',
    '}',
    ':focus-visible {',
    '  outline: 2px solid #7ec2ff;',
    '}',
    'body {',
    '  color: var(--ink);',
    '  background-color: var(--ground);',
    '  font-size: 16px;',
    '}',
  ],
};

test('a page that says everything the same way has nothing to answer for', () => {
  const dir = site(CLEAN);
  const result = audit({ dir });
  assert.deepEqual(
    result.findings.map((one) => `${one.rule} at ${one.where}`),
    [],
    'the clean page is read without a finding'
  );
  assert.equal(result.summary.passed, true);
  assert.equal(result.summary.files, 2);
});

test('a Persian sentence in an English page is an error on its own line', () => {
  const lines = CLEAN['index.html'].slice(0, 15);
  lines.push('  <p>این یک جمله فارسی است که در صفحه انگلیسی نوشته شده است.</p>');
  lines.push('  <h1>Aigameria</h1>', '  <img src="a.png" alt="a">', '</body>', '</html>');
  const dir = site({ 'index.html': lines, 'style.css': CLEAN['style.css'] });
  const result = audit({ dir });
  const found = result.findings.find((one) => one.rule === 'language/persian-in-english');
  assert.ok(found, 'the Persian line is found');
  assert.equal(found.severity, 'error');
  assert.equal(found.where, 'index.html');
  assert.equal(found.line, 16, 'the line is the one the sentence stands on');
  assert.match(found.evidence, /این یک جمله فارسی/, 'the words are quoted as they are');
  assert.equal(result.summary.passed, false);
});

test('an English sentence in a Persian page, and a left-to-right Persian page', () => {
  const lines = [
    '<!doctype html>',
    '<html lang="fa" dir="ltr">',
    '<head>',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <title>مربی ایگامریا</title>',
    '  <meta name="description" content="درس‌ها و بهترین تنظیمات برای هر بازی، به زبان خودت.">',
    '  <link rel="canonical" href="https://aigameria.com/fa/">',
    '  <meta property="og:title" content="مربی">',
    '  <meta property="og:description" content="هر بازی، درس‌های خودش.">',
    '  <meta property="og:image" content="https://aigameria.com/cover.png">',
    '  <meta name="twitter:card" content="summary">',
    '  <script type="application/ld+json">{"@type":"WebSite"}</script>',
    '</head>',
    '<body>',
    '  <h1>مربی</h1>',
    '  <p>This line was written in English by mistake.</p>',
    '  <img src="a.png" alt="تصویر">',
    '</body>',
    '</html>',
  ];
  const dir = site({ 'index.html': lines, 'style.css': CLEAN['style.css'] });
  const result = audit({ dir });
  const english = result.findings.find((one) => one.rule === 'language/english-in-persian');
  assert.ok(english, 'the English sentence is found');
  assert.equal(english.line, 16);
  const direction = result.findings.find((one) => one.rule === 'language/dir');
  assert.ok(direction, 'the direction is found');
  assert.equal(direction.severity, 'warn');
  assert.equal(direction.line, 2, 'the html line is named');
});

test('every part a search asks for first is named when it is missing', () => {
  const dir = site({
    'index.html': [
      '<!doctype html>',
      '<html>',
      '<head>',
      '<title>Hi</title>',
      '</head>',
      '<body>',
      '<h2>Aigameria</h2><h2>More</h2><h4>Off</h4>',
      '<img src="a.png">',
      '<button></button>',
      '<input type="text" placeholder="Name">',
      '<div id="same"></div><div id="same"></div>',
      '<a href="/x/">click here</a>',
      '</body>',
      '</html>',
    ],
  });
  const result = audit({ dir });
  const rules = new Set(result.findings.map((one) => one.rule));
  for (const rule of [
    'language/no-lang',
    'ui/no-viewport',
    'seo/short-title',
    'seo/no-description',
    'seo/no-h1',
    'seo/no-canonical',
    'seo/og',
    'seo/twitter-card',
    'seo/no-structured-data',
    'ui/image-alt',
    'ui/control-name',
    'ui/field-placeholder',
    'ui/duplicate-id',
    'seo/generic-link',
    'ui/heading-step',
  ]) {
    assert.ok(rules.has(rule), `${rule} is reported`);
  }
  const duplicate = result.findings.find((one) => one.rule === 'ui/duplicate-id');
  assert.equal(duplicate.line, 11, 'the second id is the one named');
  assert.equal(result.summary.passed, false);
  assert.match(report(result), /duplicate-id/, 'the report names the rule');
});

test('a colour too faint to read, a taille too small and a page that forgets motion', () => {
  const styles = [
    'body {',
    '  color: #999999;',
    '  background-color: #ffffff;',
    '  font-size: 10px;',
    '  transition: color .2s;',
    '}',
    '.bar {',
    '  outline: none;',
    '}',
  ];
  const dir = site({ 'index.html': CLEAN['index.html'], 'site.css': styles });
  const result = audit({ dir });
  const rules = new Set(result.findings.map((one) => one.rule));
  const contrast = result.findings.find((one) => one.rule === 'ui/contrast');
  assert.ok(contrast, 'the contrast is measured');
  assert.equal(contrast.severity, 'error', '#999999 on white is under 3:1');
  assert.match(contrast.evidence, /2\.5[0-9]:1/, 'the ratio is named');
  assert.equal(contrast.line, 1, 'the rule is named by its line');
  assert.ok(rules.has('ui/small-text'), 'the small text is found');
  assert.ok(rules.has('ui/reduced-motion'), 'the missing still page is found');
  assert.ok(rules.has('ui/focus-visible'), 'the missing focus ring is found');
});

test('what a real browser wrote is reported with the page it was written on', () => {
  const dir = site({ 'index.html': CLEAN['index.html'], 'style.css': CLEAN['style.css'] });
  const result = audit({
    dir,
    probe: {
      pages: [
        {
          url: 'https://aigameria.com/hub/',
          consoleErrors: ['TypeError: room is undefined'],
          pageErrors: [],
          failedRequests: [{ url: 'https://aigameria.com/js/room.js', status: 404 }],
          tapTargets: [{ tag: 'button', name: 'Room', width: 20, height: 20 }],
          overflow: '420px wide on a 390px screen',
        },
      ],
    },
  });
  const rules = new Set(result.findings.map((one) => one.rule));
  for (const rule of ['console/error', 'console/failed-request', 'ui/tap-target', 'ui/overflow']) {
    assert.ok(rules.has(rule), `${rule} is reported`);
  }
  const error = result.findings.find((one) => one.rule === 'console/error');
  assert.equal(error.where, 'https://aigameria.com/hub/', 'the page is where the browser was');
  assert.match(error.evidence, /room is undefined/);
  assert.equal(result.summary.error >= 4, true);
});

test('the command answers with its own exit code, and never with a guess', () => {
  const clean = site(CLEAN);
  const broken = site({ 'index.html': '<html><body><p>بدون زبان نوشته شده است.</p></body></html>' });
  const run = (dir, args = []) => spawnSync(process.execPath, [path.join(here, 'audit.js'), dir, ...args], { encoding: 'utf8' });

  const ok = run(clean, ['--json']);
  assert.equal(ok.status, 0, 'the clean folder passes');
  const passed = JSON.parse(ok.stdout);
  assert.equal(passed.summary.passed, true);

  const failed = run(broken, ['--json']);
  assert.equal(failed.status, 1, 'the broken folder fails');
  const body = JSON.parse(failed.stdout);
  assert.ok(body.summary.error > 0);
  assert.ok(body.findings.some((one) => one.rule === 'language/no-lang'));

  const missing = run(path.join(clean, 'nowhere'));
  assert.equal(missing.status, 2, 'a folder that is not there is said, not passed');
  assert.match(missing.stderr, /no folder/);
});
