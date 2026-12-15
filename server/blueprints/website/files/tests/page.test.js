import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createSiteServer, rootDir } from '../src/server.js';

const exec = promisify(execFile);
const publicDir = path.join(rootDir, 'public');

async function start() {
  const server = createSiteServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/** Close the server and the keep-alive sockets fetch left open, so the test ends at once. */
function stop(server) {
  server.closeAllConnections?.();
  server.close();
}

test('the page is served at / with the site it was asked for', async (t) => {
  const app = await start();
  t.after(() => stop(app.server));
  const response = await fetch(`${app.base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/html/);
  const html = await response.text();
  assert.match(html, /<html[^>]+lang="(fa|en)"/);
  assert.match(html, /<html[^>]+dir="(rtl|ltr)"/);
  assert.match(html, /id="items"/);
  assert.match(html, /id="cart"/);
  assert.match(html, /href="\/styles.css"/);
  assert.match(html, /src="\/app\.js"/);
  assert.ok(!/\{\{[A-Z_]+\}\}/.test(html), 'a sentence of the page was left unfilled');
});

test('the page carries what a finished site has: meta, icon, fonts, structured data and a skip link', async (t) => {
  const app = await start();
  t.after(() => stop(app.server));
  const html = await (await fetch(`${app.base}/`)).text();
  assert.match(html, /<meta name="description" content="[^"]+"/);
  assert.match(html, /<meta property="og:title" content="[^"]+"/);
  assert.match(html, /<link rel="icon" href="\/favicon\.svg"/);
  assert.match(html, /fonts\.googleapis\.com/);
  assert.match(html, /<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org"/);
  assert.match(html, /class="skip-link"/);
  assert.match(html, /id="theme"/);
  assert.match(html, /id="cart-panel"/);
  assert.match(html, /id="to-top"/);

  const icon = await fetch(`${app.base}/favicon.svg`);
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type') || '', /image\/svg\+xml/);
});

test('every item the site offers is on the page and can be added to the cart', async (t) => {
  const app = await start();
  t.after(() => stop(app.server));
  const html = await (await fetch(`${app.base}/`)).text();
  const items = html.match(/data-add="/g) || [];
  assert.ok(items.length >= 4, `the page offers ${items.length} item(s)`);
  assert.equal(html.match(/class="card"/g)?.length, items.length, 'a card carries no way to add it');
});

test('the stylesheet and the bundle are served and the bundle parses', async (t) => {
  const app = await start();
  t.after(() => stop(app.server));
  const css = await fetch(`${app.base}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') || '', /text\/css/);
  const sheet = await css.text();
  // One set of tokens for both themes, and motion that can be turned off.
  assert.match(sheet, /prefers-color-scheme: dark/);
  assert.match(sheet, /\[data-theme="dark"\]/);
  assert.match(sheet, /prefers-reduced-motion/);
  assert.match(sheet, /:focus-visible/);
  const js = await fetch(`${app.base}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') || '', /javascript/);
  assert.ok(!/\{\{[A-Z_]+\}\}/.test(await js.text()), 'a value of the bundle was left unfilled');
  await exec(process.execPath, ['--check', path.join(publicDir, 'app.js')]);
});

test('the page follows the language it was written in', async () => {
  const html = await fsp.readFile(path.join(publicDir, 'index.html'), 'utf8');
  const lang = html.match(/<html[^>]+lang="([a-z]+)"/)?.[1];
  const dir = html.match(/<html[^>]+dir="([a-z]+)"/)?.[1];
  assert.ok(lang === 'fa' || lang === 'en');
  assert.equal(dir, lang === 'fa' ? 'rtl' : 'ltr');
});
