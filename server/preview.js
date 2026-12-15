import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { safeJoin, truncate } from './util.js';

/**
 * The built project, shown while it runs.
 *
 * A mission produces a project in its own workspace. The preview starts that
 * project exactly as it declares itself — its `package.json` start script, or
 * its server entry point, or the static page it wrote — and serves it through
 * `/preview/<mission>/`, so the user tries what was built inside the app the
 * moment the build is done. A site mission publishes to the live server and
 * builds nothing locally, so its preview is the published site itself, read
 * live through the same URL. Nothing is faked: a project that does not start
 * says so, with the output it really printed.
 */

const MIME = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.mp3', 'audio/mpeg'],
  ['.wav', 'audio/wav'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
]);

const SERVER_ENTRIES = ['src/server.js', 'server.js', 'server/index.js', 'src/index.js', 'index.js'];
const STATIC_ROOTS = ['.', 'public', 'site', 'dist', 'build', 'out'];

async function isFile(target) {
  try {
    return (await fsp.stat(target)).isFile();
  } catch {
    return false;
  }
}

/**
 * How a produced project is shown: a server runs its own entry point on a port
 * the preview picks, a static site is served from the folder its index.html is
 * in. Nothing is guessed: a project with neither says so, in its own words.
 */
export async function detectPreview(dir) {
  let pkg = null;
  try {
    pkg = JSON.parse(await fsp.readFile(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    pkg = null;
  }
  const start = typeof pkg?.scripts?.start === 'string' ? pkg.scripts.start.trim() : '';
  if (start) return { kind: 'server', command: 'npm', args: ['start'], note: `npm start (${start})` };

  for (const entry of SERVER_ENTRIES) {
    if (await isFile(path.join(dir, entry))) {
      return { kind: 'server', command: process.execPath, args: [entry], note: `node ${entry}` };
    }
  }

  for (const root of STATIC_ROOTS) {
    if (await isFile(path.join(dir, root, 'index.html'))) {
      return { kind: 'static', dir: path.join(dir, root), note: `static page ${path.join(root, 'index.html')}` };
    }
  }

  return {
    kind: 'none',
    reason: 'This project has no start script, no server entry point and no index.html, so there is nothing to show yet.',
  };
}

/**
 * A site mission builds nothing in the workspace: its tasks publish to the
 * live server and measure the public routes. So the site shown is the one the
 * mission names in its own checks — the live origin, never a guess.
 */
export function liveSiteOf(mission) {
  for (const task of Object.values(mission?.tasks || {})) {
    if (task?.generator !== 'site') continue;
    for (const check of task.remoteSpec?.checks || []) {
      try {
        const url = new URL(check.url);
        if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
      } catch {
        // Not a URL: the next check may be the one that names the site.
      }
    }
  }
  return null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** The preview is shown inside the app, so a page is never refused a frame. */
function withoutFrameGuards(headers) {
  const out = { ...headers };
  delete out['x-frame-options'];
  delete out['content-security-policy'];
  return out;
}

async function answers(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) });
    // Any answer proves the project is listening, even a 404 on its own routes.
    await response.arrayBuffer().catch(() => {});
    return { ok: true, status: response.status };
  } catch {
    return { ok: false };
  }
}

/** A published site is shown only once it really answers. */
async function reachable(origin) {
  try {
    const response = await fetch(`${origin}/`, { signal: AbortSignal.timeout(6000) });
    await response.arrayBuffer().catch(() => {});
    return { ok: true, status: response.status };
  } catch {
    return { ok: false };
  }
}

/**
 * The project is shown under /preview/<mission>/, so its own absolute links
 * are pointed at itself (never at this app), and a base URL resolves the rest.
 * A live site that names itself by its own origin is pointed at the preview
 * too, so its pages and calls are read through here and stay live.
 */
export function pointAtPreview(html, missionId, origin = null) {
  const base = `/preview/${missionId}/`;
  let out = String(html).replace(/(\s(?:href|src|action|poster)=)(["'])\/(?!\/)/gi, `$1$2${base}`);
  if (origin) {
    const escaped = String(origin).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`${escaped}(?=[/"'?#\\s<)]|$)`, 'g'), `/preview/${missionId}`);
  }
  const inject = [];
  if (!/<base\s/i.test(out)) inject.push(`<base href="${base}">`);
  // A live site's own scripts ask for its root paths, and a path that starts
  // with / ignores the base URL, so the shim points those calls at the preview.
  if (origin) inject.push(liveShim(missionId));
  if (!inject.length) return out;
  const tag = inject.join('\n    ');
  if (/<head[^>]*>/i.test(out)) return out.replace(/<head[^>]*>/i, (head) => `${head}\n    ${tag}`);
  return `${tag}\n${out}`;
}

function liveShim(missionId) {
  const base = `/preview/${missionId}`;
  return [
    '<script>',
    '(function () {',
    `  var base = ${JSON.stringify(base)};`,
    '  function point(url) {',
    "    if (typeof url !== 'string' || !url || url.charAt(0) !== '/' || url.charAt(1) === '/' || url.indexOf(base + '/') === 0) return url;",
    '    return base + url;',
    '  }',
    '  var originalFetch = window.fetch;',
    '  if (originalFetch) {',
    '    window.fetch = function (input, init) {',
    "      if (typeof input === 'string') input = point(input);",
    "      else if (input && input.url && input.url.charAt(0) === '/') input = new Request(point(input.url), input);",
    '      return originalFetch.call(this, input, init);',
    '    };',
    '  }',
    '  var open = XMLHttpRequest.prototype.open;',
    '  XMLHttpRequest.prototype.open = function (method, url) {',
    '    arguments[1] = point(url);',
    '    return open.apply(this, arguments);',
    '  };',
    '  var Source = window.EventSource;',
    '  if (Source) {',
    '    window.EventSource = function (url, config) { return new Source(point(url), config); };',
    '    window.EventSource.prototype = Source.prototype;',
    '  }',
    '  var push = history.pushState;',
    '  history.pushState = function (state, title, url) { return push.call(history, state, title, point(url)); };',
    '  var replace = history.replaceState;',
    '  history.replaceState = function (state, title, url) { return replace.call(history, state, title, point(url)); };',
    "  document.addEventListener('click', function (event) {",
    "    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;",
    '    if (!link) return;',
    "    var href = link.getAttribute('href') || '';",
    "    if (href.charAt(0) === '/' && href.charAt(1) !== '/') link.setAttribute('href', point(href));",
    '  }, true);',
    '})();',
    '</script>',
  ].join('\n    ');
}

/** A live site's own redirect stays inside the preview as well. */
function pointLocation(location, session) {
  if (!session.target || !location) return location;
  const base = `/preview/${session.missionId}`;
  if (location === session.target) return `${base}/`;
  if (location.startsWith(`${session.target}/`)) return `${base}${location.slice(session.target.length)}`;
  return location;
}

export function createPreviewManager({ workspaces, emit = () => {}, log = () => {}, bootTimeoutMs = 20000 }) {
  const sessions = new Map();

  function view(session) {
    return {
      missionId: session.missionId,
      state: session.state,
      kind: session.kind,
      url: `/preview/${session.missionId}/`,
      port: session.port || null,
      origin: session.target || null,
      note: session.note || null,
      error: session.error || null,
      output: truncate(session.output || '', 1600),
      startedAt: session.startedAt,
    };
  }

  function announce(session) {
    try {
      emit(session.missionId, { type: 'preview', preview: view(session) });
    } catch {
      // The event stream is optional: the pane also asks for the state.
    }
  }

  function stopChild(session) {
    const child = session.child;
    session.child = null;
    if (!child) return;
    try {
      child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }

  function fail(session, error) {
    session.state = 'failed';
    session.error = String(error || 'The project did not start.');
    stopChild(session);
    log(`[preview] ${session.missionId}: ${session.error}`);
    announce(session);
  }

  async function boot(mission, session) {
    try {
      const { repo } = await workspaces.ensure(mission);
      session.dir = repo;
      const target = await detectPreview(repo);
      if (target.kind === 'none') {
        // A site mission publishes to the live server, not into the workspace,
        // so what it built is shown from where it now is.
        const live = liveSiteOf(mission);
        if (live) {
          session.kind = 'site';
          session.target = live;
          const answer = await reachable(live);
          if (!answer.ok) {
            fail(session, `The published site at ${live} did not answer.`);
            return;
          }
          session.state = 'live';
          session.note = `${live} · answered ${answer.status}`;
          announce(session);
          log(`[preview] ${mission.id} is live from ${live}`);
          return;
        }
      }
      session.note = target.note || target.reason || null;
      if (target.kind === 'none') {
        session.kind = 'none';
        fail(session, target.reason);
        return;
      }
      session.kind = target.kind;
      if (target.kind === 'static') {
        session.root = target.dir;
        session.state = 'live';
        announce(session);
        log(`[preview] ${mission.id} is live as a static page`);
        return;
      }

      const port = await freePort();
      session.port = port;
      // The project runs exactly as it declares itself; it only gets a port.
      const child = spawn(target.command, target.args, {
        cwd: repo,
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      session.child = child;
      const capture = (chunk) => {
        session.output += chunk.toString();
        if (session.output.length > 20000) session.output = session.output.slice(-20000);
      };
      child.stdout?.on('data', capture);
      child.stderr?.on('data', capture);
      child.on('error', (error) => {
        if (session.child === child) fail(session, `The project could not be started: ${error.message}`);
      });
      child.on('exit', (code, signal) => {
        if (session.child !== child) return;
        session.child = null;
        if (session.state === 'starting') {
          fail(session, `The project stopped while starting (exit ${code ?? signal}).`);
          return;
        }
        session.state = 'failed';
        session.error = `The project stopped (exit ${code ?? signal}). Open it again to restart it.`;
        announce(session);
      });

      const started = Date.now();
      while (Date.now() - started < bootTimeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (session.state !== 'starting') return;
        if (!session.child) return; // it exited; its own handler said why
        const answer = await answers(port);
        if (answer.ok) {
          session.state = 'live';
          session.error = null;
          session.note = `${session.note} · :${port} answered ${answer.status}`;
          announce(session);
          log(`[preview] ${mission.id} is live on :${port}`);
          return;
        }
      }
      fail(session, `The project did not answer on its own port within ${Math.round(bootTimeoutMs / 1000)} s.`);
    } catch (error) {
      fail(session, error.message || 'The project could not be started.');
    }
  }

  /** Open the preview of a mission; an existing live one is kept as it is. */
  async function open(mission) {
    const existing = sessions.get(mission.id);
    if (existing && existing.state !== 'failed') return view(existing);
    if (existing) {
      sessions.delete(mission.id);
      stopChild(existing);
    }
    const session = {
      missionId: mission.id,
      state: 'starting',
      kind: null,
      dir: null,
      root: null,
      port: null,
      target: null,
      child: null,
      output: '',
      note: null,
      error: null,
      startedAt: new Date().toISOString(),
    };
    sessions.set(mission.id, session);
    // Readiness is reported over the event stream, so this answers at once.
    session.ready = boot(mission, session);
    return view(session);
  }

  function status(mission) {
    const id = typeof mission === 'string' ? mission : mission?.id;
    const session = id ? sessions.get(id) : null;
    if (!session) return { missionId: id || null, state: 'closed' };
    return view(session);
  }

  function stop(missionId) {
    const session = sessions.get(missionId);
    if (!session) return;
    sessions.delete(missionId);
    stopChild(session);
    session.state = 'closed';
    announce(session);
  }

  function closeAll() {
    for (const id of [...sessions.keys()]) stop(id);
  }

  function list() {
    return [...sessions.values()].map(view);
  }

  async function serveStatic(session, res, rest) {
    const clean = String(rest || '/').split('?')[0].split('#')[0];
    let relative = '/';
    try {
      relative = decodeURIComponent(clean);
    } catch {
      relative = clean;
    }
    let target = safeJoin(session.root, relative.replace(/^\/+/, '') || 'index.html');
    let body = null;
    if (target) {
      try {
        body = await fsp.readFile(target);
      } catch {
        body = null;
      }
    }
    if (!body) {
      // A page the site routes itself is answered with its own index.html.
      try {
        target = path.join(session.root, 'index.html');
        body = await fsp.readFile(target);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
    }
    const type = MIME.get(path.extname(target).toLowerCase()) || 'application/octet-stream';
    const payload = /text\/html/.test(type)
      ? Buffer.from(pointAtPreview(body.toString('utf8'), session.missionId))
      : body;
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
    res.end(payload);
  }

  // Where a request of the preview is answered from: the project's own process
  // on a port this manager picked, or the live origin a site mission published to.
  function upstreamFor(session) {
    if (session.target) {
      const url = new URL(session.target);
      const secure = url.protocol === 'https:';
      return {
        client: secure ? https : http,
        hostname: url.hostname,
        port: url.port || (secure ? 443 : 80),
        host: url.host,
      };
    }
    return { client: http, hostname: '127.0.0.1', port: session.port, host: `127.0.0.1:${session.port}` };
  }

  function forward(session, req, res, rest) {
    return new Promise((resolve) => {
      const upstream = upstreamFor(session);
      // A page is read here to point its own links at the preview, so it is
      // asked for as it is written, not compressed.
      const headers = { ...req.headers, host: upstream.host, 'accept-encoding': 'identity' };
      if (session.target) {
        // The live site sees its own origin, not the preview's.
        if (headers.origin) headers.origin = session.target;
        if (headers.referer) headers.referer = `${session.target}/`;
      }
      const request = upstream.client.request(
        {
          hostname: upstream.hostname,
          port: upstream.port,
          method: req.method,
          path: rest || '/',
          headers,
        },
        (answer) => {
          const type = String(answer.headers['content-type'] || '');
          if (!/text\/html/i.test(type)) {
            const headers = withoutFrameGuards(answer.headers);
            if (headers.location) headers.location = pointLocation(headers.location, session);
            res.writeHead(answer.statusCode || 200, headers);
            answer.pipe(res);
            answer.on('end', resolve);
            answer.on('error', () => resolve());
            return;
          }
          // A page is answered with its own links pointed at the preview.
          const chunks = [];
          let size = 0;
          answer.on('data', (chunk) => {
            size += chunk.length;
            if (size <= 8_000_000) chunks.push(chunk);
          });
          answer.on('end', () => {
            if (size > 8_000_000) {
              if (!res.headersSent) {
                res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
                res.end('The project answered with a page larger than 8 MB, which the preview does not hold.\n');
              }
              resolve();
              return;
            }
            const headers = withoutFrameGuards(answer.headers);
            if (headers.location) headers.location = pointLocation(headers.location, session);
            delete headers['content-length'];
            delete headers['content-encoding'];
            headers['cache-control'] = 'no-cache';
            res.writeHead(answer.statusCode || 200, headers);
            res.end(pointAtPreview(Buffer.concat(chunks).toString('utf8'), session.missionId, session.target));
            resolve();
          });
          answer.on('error', () => resolve());
        },
      );
      request.setTimeout(20000, () => request.destroy(new Error('the project did not answer in time')));
      request.on('error', (error) => {
        if (!res.headersSent) {
          const subject = session.target ? 'The published site' : 'The built project';
          res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
          res.end(`${subject} did not answer: ${error.message}\n\n${truncate(session.output, 1200)}\n`);
        }
        resolve();
      });
      req.pipe(request);
    });
  }

  async function sessionFor(mission) {
    let session = sessions.get(mission.id);
    if (!session) {
      await open(mission);
      session = sessions.get(mission.id);
    }
    if (session?.ready) await session.ready;
    return session;
  }

  /** Answer one request of the built project, under /preview/<mission>/. */
  async function handle(mission, req, res, rest) {
    const session = await sessionFor(mission);
    if (!session || session.state !== 'live') {
      const reason = session?.error || session?.note || 'The preview is not running.';
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`The built project is not running.\n\n${reason}\n`);
      return;
    }
    if (session.kind === 'static') return serveStatic(session, res, rest);
    return forward(session, req, res, rest);
  }

  return { open, status, stop, closeAll, list, handle };
}
