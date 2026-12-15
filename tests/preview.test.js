import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createPreviewManager, detectPreview, liveSiteOf, pointAtPreview } from '../server/preview.js';

async function tempProject(files) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'preview-'));
  for (const [name, contents] of Object.entries(files)) {
    const target = path.join(dir, name);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, contents);
  }
  return dir;
}

test('a project shows itself as it declares: a start script, an entry point or a page', async () => {
  const withStart = await tempProject({ 'package.json': JSON.stringify({ scripts: { start: 'node src/server.js' } }) });
  const start = await detectPreview(withStart);
  assert.equal(start.kind, 'server');
  assert.equal(start.command, 'npm');
  assert.deepEqual(start.args, ['start']);

  const withEntry = await tempProject({ 'src/server.js': 'console.log("hi");' });
  const entry = await detectPreview(withEntry);
  assert.equal(entry.kind, 'server');
  assert.equal(entry.command, process.execPath);
  assert.deepEqual(entry.args, ['src/server.js']);

  const site = await tempProject({ 'index.html': '<!doctype html><h1>Site</h1>' });
  const page = await detectPreview(site);
  assert.equal(page.kind, 'static');
  assert.equal(page.dir, site);

  const nothing = await tempProject({ 'README.md': '# nothing to run' });
  const none = await detectPreview(nothing);
  assert.equal(none.kind, 'none');
  assert.match(none.reason, /nothing to show/);
});

test('a page shown in the preview points its own links at itself', () => {
  const html = '<html><head><title>x</title></head><body><script src="/app.js"></script><a href="next.html">next</a></body></html>';
  const pointed = pointAtPreview(html, 'mission_abc');
  assert.match(pointed, /<base href="\/preview\/mission_abc\/">/);
  assert.match(pointed, /src="\/preview\/mission_abc\/app\.js"/);
  // A relative link already resolves through the base URL, and an external one
  // is never rewritten.
  assert.match(pointed, /href="next.html"/);
  assert.equal(
    pointAtPreview('<img src="https://example.com/a.png">', 'm'),
    '<base href="/preview/m/">\n<img src="https://example.com/a.png">',
  );
});

async function waitFor(manager, mission, states = ['live', 'failed']) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = manager.status(mission);
    if (states.includes(status.state)) return status;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return manager.status(mission);
}

test('the preview serves the static page it built and stops when it is closed', async () => {
  const site = await tempProject({ 'index.html': '<!doctype html><title>Built</title><body>Hello</body>' });
  const manager = createPreviewManager({ workspaces: { ensure: async () => ({ repo: site }) } });
  const mission = { id: 'mission_one' };

  const opened = await manager.open(mission);
  assert.equal(opened.state, 'starting');
  assert.equal(opened.url, '/preview/mission_one/');

  // The boot reports over the event stream; the state is readable as well.
  const live = await waitFor(manager, mission, ['live']);
  assert.equal(live.state, 'live');
  assert.equal(live.kind, 'static');

  const answer = await new Promise((resolve) => {
    const res = {
      status: 0,
      body: '',
      writeHead(status) {
        this.status = status;
      },
      end(body) {
        this.body = String(body || '');
        resolve(this);
      },
    };
    manager.handle(mission, { method: 'GET', headers: {} }, res, '/');
  });
  assert.equal(answer.status, 200);
  assert.match(answer.body, /Hello/);
  assert.match(answer.body, /<base href="\/preview\/mission_one\/">/);

  manager.closeAll();
  assert.equal(manager.status(mission).state, 'closed');
});

test('a project with nothing to run says why instead of pretending to show it', async () => {
  const empty = await tempProject({ 'README.md': '# empty' });
  const manager = createPreviewManager({ workspaces: { ensure: async () => ({ repo: empty }) } });
  const mission = { id: 'mission_two' };
  await manager.open(mission);
  const status = await waitFor(manager, mission, ['failed']);
  assert.equal(status.state, 'failed');
  assert.match(status.error, /nothing to show/);
  manager.closeAll();
});

test('a site mission shows the published site itself, read live through the preview', async () => {
  const empty = await tempProject({ 'README.md': '# published to the server, not into the workspace' });
  let origin = '';
  const site = http.createServer((req, res) => {
    if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end('window.loaded = true;');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' });
    res.end(
      '<html><head><title>Hub</title></head><body>' +
        `<script src="/app.js"></script><a href="${origin}/menu">menu</a></body></html>`,
    );
  });
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${site.address().port}`;
  const mission = {
    id: 'mission_site',
    tasks: {
      'T-site-routes': {
        generator: 'site',
        remoteSpec: { checks: [{ id: 'home', url: `${origin}/`, expect: 200 }] },
      },
    },
  };
  assert.equal(liveSiteOf(mission), origin);
  assert.equal(liveSiteOf({ tasks: { t: { generator: 'builtin', remoteSpec: { checks: [] } } } }), null);

  const manager = createPreviewManager({ workspaces: { ensure: async () => ({ repo: empty }) } });
  await manager.open(mission);
  const live = await waitFor(manager, mission, ['live', 'failed']);
  assert.equal(live.state, 'live');
  assert.equal(live.kind, 'site');
  assert.equal(live.origin, origin);

  // The site's own links point at the preview, so its pages and calls are read
  // through here, and the guard that forbids framing is dropped.
  const portal = http.createServer((req, res) => manager.handle(mission, req, res, req.url));
  await new Promise((resolve) => portal.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${portal.address().port}`;
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-frame-options'), null);
  const html = await page.text();
  assert.match(html, /<base href="\/preview\/mission_site\/">/);
  assert.match(html, /src="\/preview\/mission_site\/app\.js"/);
  assert.match(html, /href="\/preview\/mission_site\/menu"/);
  // The site's own scripts call its root paths, so the page carries the shim
  // that keeps those calls inside the preview.
  assert.match(html, /window\.fetch = function/);
  assert.ok(!html.includes(origin), 'the page names only the preview, not the site origin');

  const script = await fetch(`${base}/app.js`);
  assert.equal(script.status, 200);
  assert.match(await script.text(), /window\.loaded = true/);

  manager.closeAll();
  await new Promise((resolve) => portal.close(resolve));
  await new Promise((resolve) => site.close(resolve));
});

test('a published site that does not answer is shown as not running, not as a blank pane', async () => {
  const empty = await tempProject({ 'README.md': '# no local files' });
  // A port that answered once and is closed now is a site that cannot be reached.
  const gone = http.createServer(() => {});
  await new Promise((resolve) => gone.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${gone.address().port}`;
  await new Promise((resolve) => gone.close(resolve));
  const mission = {
    id: 'mission_gone',
    tasks: { 'T-site-routes': { generator: 'site', remoteSpec: { checks: [{ url: `${origin}/`, expect: 200 }] } } },
  };
  const manager = createPreviewManager({ workspaces: { ensure: async () => ({ repo: empty }) } });
  await manager.open(mission);
  const status = await waitFor(manager, mission, ['failed']);
  assert.equal(status.state, 'failed');
  assert.match(status.error, /did not answer/);
  manager.closeAll();
});
