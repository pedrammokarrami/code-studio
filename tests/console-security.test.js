import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as api from '../site/console/archive-api.js';
import { esc, consoleMark, consoleBannerStyle, consoleWordmark } from '../site/console/console-logos.js';
import {
  checkLaunchUrl,
  clearLaunchCheckCache,
  frameBlocked,
  parseLaunchUrl,
} from '../server/console-launch-check.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const dir = path.join(root, 'site', 'console');

test('only clean http(s) launch URLs are accepted', () => {
  assert.equal(api.safeLaunchUrl('https://example.com/game'), 'https://example.com/game');
  assert.equal(api.safeLaunchUrl('http://example.com/game?x=1'), 'http://example.com/game?x=1');
  assert.equal(api.safeLaunchUrl('https://example.com'), 'https://example.com/');
  const bad = [
    '',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    'ftp://example.com/game',
    'blob:https://example.com/1',
    'https://user:pass@example.com/game',
    'https://example.com/\nnext',
    'https://example.com/\tnext',
    '/relative/game',
    '//example.com/game',
    `https://example.com/${'a'.repeat(2050)}`,
  ];
  for (const value of bad) assert.equal(api.safeLaunchUrl(value), '', value);
});

test('a game record cannot launch javascript, data or credential URLs', () => {
  const names = new Map([['browser-html5', 'Browser (HTML5) Native']]);
  const entry = {
    id: 'pcdesktop',
    name: 'PC Gaming Desktop',
    label: 'PC',
    wordmark: 'PC Gaming',
    badge: '',
    family: 'pc',
    maker: 'PC',
  };
  for (const launch of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'https://user:pass@example.com/game']) {
    const game = api.normalizeGame({
      id: 'bad-url',
      title: 'Bad URL',
      execution_status: 'PLAYABLE',
      platform_releases: [{ platform: 'browser-html5', release_year: 2020, is_original: true }],
      web_ports: [{ name: 'Port', verification_status: 'PLAYABLE', launch_url: launch }],
    }, entry, ['windows-classic', 'ms-dos', 'browser-html5'], names);
    assert.equal(game.canPlay, false, launch);
    assert.equal(game.playablePort, null, launch);
    assert.equal(game.statusKey, 'PLAYABLE', 'the archive record can still be named, but it has no safe launch');
  }
});

test('metadata and generated artwork escape HTML and attributes', () => {
  assert.equal(esc(`<img src=x onerror="alert(1)">&'`), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;');
  assert.equal(esc(null), '');
  const entry = {
    id: 'evil',
    name: '<img src=x onerror=alert(1)>',
    label: '"><script>alert(1)</script>',
    wordmark: '<svg onload=alert(1)>',
    accent: '"><script>alert(1)</script>',
    family: 'other',
  };
  const mark = consoleMark(entry);
  assert.doesNotMatch(mark, /<script/i);
  assert.doesNotMatch(mark, /<img/i);
  assert.match(mark, /aria-label="&lt;img src=x onerror=alert\(1\)&gt; mark"/);
  const banner = consoleBannerStyle(entry);
  assert.match(banner, /--accent:/);
  assert.doesNotMatch(banner, /<script/i);
  const word = consoleWordmark(entry);
  assert.doesNotMatch(word, /<script/i);
  assert.doesNotMatch(word, /<svg onload/i);
  assert.match(word, /&lt;svg onload=alert\(1\)&gt;/);
});

test('the launch allowlist and redirects stay on known external hosts', () => {
  const known = parseLaunchUrl('https://blockly.games/bird?lang=en');
  assert.equal(known.valid, true);
  assert.equal(known.allowed, true);
  const githubPages = parseLaunchUrl('https://team.github.io/game/');
  assert.equal(githubPages.allowed, true);
  const unknown = parseLaunchUrl('https://evil.example/game');
  assert.equal(unknown.valid, true);
  assert.equal(unknown.allowed, false);
  assert.equal(unknown.skipped, true);
  assert.equal(parseLaunchUrl('https://github.io.evil.example/game').allowed, false);
  assert.equal(parseLaunchUrl('https://evilgithub.io/game').allowed, false);
  assert.equal(parseLaunchUrl('https://user:pass@blockly.games/bird').valid, false);
  assert.equal(parseLaunchUrl('javascript:alert(1)').valid, false);
  assert.equal(parseLaunchUrl('https://example.com/game', { exactHosts: ['example.com'] }).allowed, true);
});

test('framing headers are checked against the parent origin', () => {
  const target = 'https://game.example';
  const parent = 'https://aigameria.com';
  assert.equal(frameBlocked(target, parent, 'DENY', ''), true);
  assert.equal(frameBlocked(target, parent, 'SAMEORIGIN', ''), true);
  assert.equal(frameBlocked(target, target, 'SAMEORIGIN', ''), false);
  assert.equal(frameBlocked(target, parent, '', "default-src 'self'; frame-ancestors 'none'"), true);
  assert.equal(frameBlocked(target, parent, '', "frame-ancestors *"), false);
  assert.equal(frameBlocked(target, parent, '', 'frame-ancestors https://aigameria.com'), false);
  assert.equal(frameBlocked(target, parent, '', 'frame-ancestors https://other.example'), true);
  assert.equal(frameBlocked(target, 'https://a.example.com', '', 'frame-ancestors https://*.example.com'), false);
  assert.equal(frameBlocked(target, 'https://a.example.com', '', 'frame-ancestors https://*.other.com'), true);
  assert.equal(frameBlocked(target, parent, '', "frame-ancestors 'self'"), true);
  assert.equal(frameBlocked(target, target, '', "frame-ancestors 'self'"), false);
});

test('the launch check reports HTTP, empty, redirect, framing and timeout results', async (t) => {
  clearLaunchCheckCache();
  const hits = { cache: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/ok' || url.pathname === '/cache-ok') {
      if (url.pathname === '/cache-ok') hits.cache += 1;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><canvas width="320" height="240"></canvas>');
      return;
    }
    if (url.pathname === '/empty') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('   \n');
      return;
    }
    if (url.pathname === '/404' || url.pathname === '/500') {
      res.writeHead(Number(url.pathname.slice(1)), { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1>not a game</h1>');
      return;
    }
    if (url.pathname === '/redirect') {
      res.writeHead(302, { location: '/ok' });
      res.end();
      return;
    }
    if (url.pathname === '/redirect-evil') {
      res.writeHead(302, { location: 'https://evil.example/game' });
      res.end();
      return;
    }
    if (url.pathname === '/redirect-loop') {
      res.writeHead(302, { location: '/redirect-loop' });
      res.end();
      return;
    }
    if (url.pathname === '/xfo-deny') {
      res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY' });
      res.end('<!doctype html><canvas></canvas>');
      return;
    }
    if (url.pathname === '/xfo-same') {
      res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'SAMEORIGIN' });
      res.end('<!doctype html><canvas></canvas>');
      return;
    }
    if (url.pathname === '/csp-none') {
      res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "frame-ancestors 'none'" });
      res.end('<!doctype html><canvas></canvas>');
      return;
    }
    if (url.pathname === '/csp-allow') {
      res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': 'frame-ancestors https://allowed.example' });
      res.end('<!doctype html><canvas></canvas>');
      return;
    }
    if (url.pathname === '/slow') {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('<!doctype html><canvas></canvas>');
      }, 300);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const opts = { exactHosts: ['127.0.0.1'], parent: 'http://parent.example' };

  let result = await checkLaunchUrl(`${base}/ok`, opts);
  assert.equal(result.ok, true);
  assert.equal(result.reason, 'ok');
  assert.equal(result.status, 200);
  assert.equal(result.redirects, 0);
  assert.equal(result.blocked, false);
  assert.equal(result.empty, false);

  result = await checkLaunchUrl(`${base}/empty`, opts);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'empty');
  assert.equal(result.empty, true);

  result = await checkLaunchUrl(`${base}/404`, opts);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'http');
  assert.equal(result.status, 404);

  result = await checkLaunchUrl(`${base}/500`, opts);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'http');
  assert.equal(result.status, 500);

  result = await checkLaunchUrl(`${base}/redirect`, opts);
  assert.equal(result.ok, true);
  assert.equal(result.redirects, 1);
  assert.equal(result.finalUrl, `${base}/ok`);

  result = await checkLaunchUrl(`${base}/redirect-evil`, opts);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'unsafe-redirect');
  assert.equal(result.finalUrl, 'https://evil.example/game');

  result = await checkLaunchUrl(`${base}/redirect-loop`, opts);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'redirect-loop');

  result = await checkLaunchUrl(`${base}/xfo-deny`, opts);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'blocked');
  assert.equal(result.blocked, true);

  result = await checkLaunchUrl(`${base}/xfo-same`, opts);
  assert.equal(result.reason, 'blocked');

  result = await checkLaunchUrl(`${base}/xfo-same`, { exactHosts: ['127.0.0.1'], parent: base });
  assert.equal(result.ok, true);
  assert.equal(result.blocked, false);

  result = await checkLaunchUrl(`${base}/csp-none`, opts);
  assert.equal(result.reason, 'blocked');

  result = await checkLaunchUrl(`${base}/csp-allow`, { exactHosts: ['127.0.0.1'], parent: 'https://allowed.example' });
  assert.equal(result.ok, true);
  assert.equal(result.blocked, false);

  result = await checkLaunchUrl(`${base}/csp-allow`, { exactHosts: ['127.0.0.1'], parent: 'https://other.example' });
  assert.equal(result.reason, 'blocked');

  result = await checkLaunchUrl(`${base}/slow`, { ...opts, timeoutMs: 60 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'timeout');

  result = await checkLaunchUrl(`${base}/ok`);
  assert.equal(result.skipped, true);
  assert.equal(result.allowed, false);

  clearLaunchCheckCache();
  const first = await checkLaunchUrl(`${base}/cache-ok`, opts);
  const second = await checkLaunchUrl(`${base}/cache-ok`, opts);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(hits.cache, 1, 'the same successful check is cached for two minutes');
  clearLaunchCheckCache();
});

test('the page has a CSP, a tight iframe sandbox and no leaked secrets or external scripts', async () => {
  const names = ['index.html', 'archive-api.js', 'console-logos.js', 'runtime-player.js', 'console-store.js'];
  const sources = {};
  for (const name of names) sources[name] = await fsp.readFile(path.join(dir, name), 'utf8');
  assert.match(sources['index.html'], /http-equiv="Content-Security-Policy"/);
  assert.match(sources['index.html'], /default-src 'self'/);
  assert.doesNotMatch(sources['index.html'], /frame-ancestors/i, 'frame-ancestors is sent as an HTTP header, not a meta directive');
  assert.match(sources['index.html'], /object-src 'none'/);
  assert.match(sources['index.html'], /base-uri 'self'/);
  assert.match(sources['index.html'], /frame-src https: http:/);
  assert.match(sources['index.html'], /script-src 'self' 'unsafe-inline' https:\/\/raw\.githack\.com/);
  assert.doesNotMatch(sources['index.html'], /<script[^>]+src="https?:\/\//i, 'no third-party script tag in the page shell');
  assert.doesNotMatch(sources['console-store.js'], /import\s+[\s\S]*?from\s+['"]https?:/i, 'no remote module import');
  assert.match(sources['runtime-player.js'], /sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock"/);
  assert.match(sources['runtime-player.js'], /const FALLBACK_SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock'/);
  assert.doesNotMatch(sources['runtime-player.js'], /FALLBACK_SANDBOX = '[^']*allow-same-origin/, 'the srcdoc fallback runs in an opaque origin');
  assert.match(sources['runtime-player.js'], /event\.origin === 'null' && state\.fallbackUsed/);
  assert.doesNotMatch(sources['runtime-player.js'], /allow-top-navigation/i, 'the game frame cannot navigate the top window');
  assert.doesNotMatch(sources['runtime-player.js'], /allow-popups-to-escape-sandbox/i, 'game popups inherit the sandbox');
  assert.match(sources['runtime-player.js'], /window\.addEventListener\('message', onMessage\)/);
  assert.match(sources['runtime-player.js'], /event\.origin !== window\.location\.origin/, 'postMessage origin is checked');
  assert.match(sources['runtime-player.js'], /event\.source !== state\.el\.frame\.contentWindow/, 'postMessage source is checked');
  assert.match(sources['runtime-player.js'], /default-src 'self'|safeLaunchUrl\(/, 'the runtime validates the launch URL');
  const secretPattern = /(api[_-]?key|password|secret|bearer\s+[a-z0-9])/i;
  for (const [name, source] of Object.entries(sources)) {
    // `url.password` is the standard URL credential accessor, not a secret value.
    const checked = source.replace(/\.password\b/g, '.credential');
    assert.doesNotMatch(checked, secretPattern, `${name} exposes no credential-like value`);
  }
  const server = await fsp.readFile(path.join(root, 'server', 'index.js'), 'utf8');
  assert.match(server, /async function serveConsoleStore[\s\S]*'content-security-policy': "frame-ancestors 'self'"/, 'the console page sends frame-ancestors as an HTTP header');
  const deploy = await fsp.readFile(path.join(root, '.github', 'workflows', 'deploy-hub.yml'), 'utf8');
  assert.match(deploy, /node scripts\/console-deploy-preflight\.js --source/, 'the deploy checks the frame-ancestors source before publishing /console/');
  assert.match(deploy, /node scripts\/console-deploy-preflight\.js --live/, 'the deploy reads the live /console/ header back and fails without frame-ancestors');
});
