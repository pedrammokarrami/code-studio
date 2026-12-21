import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSocialBackend } from './backend.js';
import { createSocialSite } from './site.js';

/**
 * The preview's edge: one port in front of two servers.
 *
 * /social/, /api/v1/ and /ws/social/ are NOVA TIDE's own — the page, the real
 * API, the sockets and the database they write to. Everything else is the
 * factory's own server on the same origin, proxied chunk by chunk so its live
 * journal still streams. The factory's `node server/index.js` is not changed:
 * it is started as a child on its own port and keeps serving what it always did.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const dataDir = process.env.DATA_DIR
  ? path.resolve(path.join(process.env.DATA_DIR, 'social'))
  : path.join(root, 'data', 'social');
const port = Number(process.env.PORT || 8080);
const upstreamPort = Number(process.env.UPSTREAM_PORT || 8091);

const child = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
  env: { ...process.env, PORT: String(upstreamPort) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
// The factory server's own last words are kept, so a boot that fails in the
// published container can be read at /__edge/status on the same origin.
const childLog = [];
const childState = { exitCode: null, signal: null, at: null };
const remember = (chunk) => {
  for (const line of String(chunk).split('\n')) {
    if (line.trim()) childLog.push(line.slice(0, 500));
  }
  if (childLog.length > 80) childLog.splice(0, childLog.length - 80);
};
child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  remember(chunk);
});
child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk);
  remember(chunk);
});
child.on('exit', (code, signal) => {
  childState.exitCode = code;
  childState.signal = signal;
  childState.at = new Date().toISOString();
  console.error(`[edge] the factory server exited (${code === null ? signal : code})`);
});

const backend = createSocialBackend({
  dataDir,
  realBase: process.env.AIGAMERIA_BACKEND_URL || '',
});
const site = createSocialSite({ siteDir: path.join(root, 'site', 'social') });

let upstreamUp = false;
let booting = null;
/**
 * Wait for the factory server from inside a request.
 *
 * The published instance is given CPU while it answers a request, not between
 * requests: the edge listens at once and its child is only scheduled while a
 * request waits on it. Waiting on a timer of its own here let the child sit
 * unstarted, and every page answered "The factory server did not start".
 */
function waitForUpstream(timeoutMs = Number(process.env.FACTORY_BOOT_MS || 45000)) {
  if (upstreamUp) return Promise.resolve(true);
  if (!booting) {
    booting = new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs;
      const attempt = () => {
        if (upstreamUp) return resolve(true);
        const socket = net.connect(upstreamPort, '127.0.0.1');
        socket.once('connect', () => {
          socket.end();
          upstreamUp = true;
          resolve(true);
        });
        socket.once('error', () => {
          socket.destroy();
          if (Date.now() > deadline) resolve(false);
          else setTimeout(attempt, 200);
        });
      };
      attempt();
    }).then((up) => {
      if (!up) booting = null;
      return up;
    });
  }
  return booting;
}

/** Everything that is not the social page or its API, passed through as it is. */
function proxy(req, res) {
  const headers = { ...req.headers, host: `127.0.0.1:${upstreamPort}` };
  const out = http.request(
    { host: '127.0.0.1', port: upstreamPort, method: req.method, path: req.url, headers },
    (answer) => {
      if (!res.headersSent) res.writeHead(answer.statusCode || 502, answer.headers);
      answer.pipe(res);
      answer.on('error', () => res.destroy());
    },
  );
  out.on('error', () => {
    if (!res.headersSent) {
      const body = Buffer.from(JSON.stringify({ error: 'The factory server is still starting' }), 'utf8');
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length });
      res.end(body);
    } else {
      res.destroy();
    }
  });
  req.on('aborted', () => out.destroy());
  req.pipe(out);
}

const server = http.createServer(async (req, res) => {
  let url = null;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    url = new URL('http://localhost/');
  }
  try {
    if (req.method === 'GET' && url.pathname === '/__edge/status') {
      const body = Buffer.from(
        JSON.stringify({ upstreamUp, upstreamPort, child: childState, log: childLog }, null, 2),
        'utf8',
      );
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': body.length,
        'cache-control': 'no-store',
      });
      res.end(body);
      return;
    }
    if (await site(req, res, url)) return;
    if (await backend.handle(req, res, url)) return;
    if (!upstreamUp) await waitForUpstream();
    if (!upstreamUp) {
      const body = Buffer.from(JSON.stringify({ error: 'The factory server did not start' }), 'utf8');
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length });
      res.end(body);
      return;
    }
    proxy(req, res);
  } catch (error) {
    console.error('[edge] the request failed:', error);
    if (!res.headersSent) {
      const body = Buffer.from(JSON.stringify({ error: 'The edge failed to answer' }), 'utf8');
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length });
      res.end(body);
    } else {
      res.destroy();
    }
  }
});

// A live journal stays open for minutes: no request is cut for taking long.
server.requestTimeout = 0;
server.headersTimeout = 60000;

server.on('upgrade', (req, socket, head) => {
  const pathname = String(req.url || '').split('?')[0];
  if (pathname.startsWith('/ws/social/')) {
    if (!backend.upgrade(req, socket, head)) socket.destroy();
    return;
  }
  // Any other upgrade belongs to the factory server: the bytes are passed on
  // as they came, so its own socket is the one the browser talks to.
  const upward = net.connect(upstreamPort, '127.0.0.1', () => {
    const lines = [`${req.method || 'GET'} ${req.url || '/'} HTTP/1.1`];
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      lines.push(`${name}: ${Array.isArray(value) ? value.join(', ') : value}`);
    }
    upward.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head && head.length) upward.write(head);
    upward.pipe(socket);
    socket.pipe(upward);
  });
  upward.on('error', () => socket.destroy());
  socket.on('error', () => upward.destroy());
});

server.listen(port, '0.0.0.0', () => {
  console.log(`NOVA TIDE edge listening on http://0.0.0.0:${port} (factory on ${upstreamPort}, data: ${dataDir})`);
});
