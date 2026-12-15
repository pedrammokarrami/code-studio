import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createSiteServer } from '../src/server.js';

async function fixture() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'site-'));
  await fsp.writeFile(path.join(dir, 'index.html'), '<!doctype html><html><body><h1>Fixture</h1></body></html>');
  await fsp.writeFile(path.join(dir, 'styles.css'), 'body { color: black; }');
  await fsp.writeFile(path.join(dir, 'app.js'), 'console.log("ok");');
  return dir;
}

async function start(root) {
  const server = createSiteServer({ root, name: 'Fixture' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/** Close the server and the keep-alive sockets fetch left open, so the test ends at once. */
function stop(server) {
  server.closeAllConnections?.();
  server.close();
}

test('the health route answers ok as JSON', async (t) => {
  const app = await start(await fixture());
  t.after(() => stop(app.server));
  const response = await fetch(`${app.base}/api/health`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.site, 'Fixture');
});

test('the page is served at / and a page path falls back to it', async (t) => {
  const app = await start(await fixture());
  t.after(() => stop(app.server));
  const home = await fetch(`${app.base}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') || '', /text\/html/);
  assert.match(await home.text(), /Fixture/);

  const deep = await fetch(`${app.base}/some/page`);
  assert.equal(deep.status, 200);
  assert.match(await deep.text(), /Fixture/);
});

test('the stylesheet and the bundle carry their own content types', async (t) => {
  const app = await start(await fixture());
  t.after(() => stop(app.server));
  const css = await fetch(`${app.base}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') || '', /text\/css/);
  const js = await fetch(`${app.base}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') || '', /javascript/);
});

test('a missing file answers 404 and a path outside the site is refused', async (t) => {
  const app = await start(await fixture());
  t.after(() => stop(app.server));
  const missing = await fetch(`${app.base}/missing.css`);
  assert.equal(missing.status, 404);
  const escape = await fetch(`${app.base}/..%2f..%2fpackage.json`);
  assert.ok([403, 404].includes(escape.status), `a path outside the site answered ${escape.status}`);
});
