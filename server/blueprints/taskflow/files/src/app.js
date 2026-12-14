import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDb } from './db.js';
import { HttpError, createAuth } from './auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(here, '..');
const publicDir = path.join(rootDir, 'public');
const routesDir = path.join(here, 'routes');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

async function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Body must be valid JSON');
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload ?? {});
  res.writeHead(status, { 'content-type': MIME['.json'], 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

async function serveStatic(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const target = path.join(publicDir, relative);
  const base = path.join(publicDir, path.sep);
  const resolved = target.startsWith(base) || target === publicDir ? target : null;
  let file = resolved;
  if (!file) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  try {
    const stat = await fsp.stat(file);
    if (stat.isDirectory()) file = path.join(file, 'index.html');
    const body = await fsp.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': body.length });
    res.end(body);
  } catch {
    // Single-page app: unknown paths render the shell.
    try {
      const body = await fsp.readFile(path.join(publicDir, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html'], 'content-length': body.length });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  }
}

export async function createApp(options = {}) {
  const dataFile = options.dataFile || path.join(rootDir, 'data', 'app.json');
  const db = createDb(dataFile);
  const auth = createAuth(db);
  const routes = [];

  let files = [];
  try {
    files = fs.readdirSync(routesDir).filter((name) => name.endsWith('.js')).sort();
  } catch {
    files = [];
  }
  for (const file of files) {
    const module = await import(pathToFileURL(path.join(routesDir, file)).href);
    const register = module.default || module.register;
    if (typeof register === 'function') register({ routes, db, auth });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        const body = await readBody(req);
        const match = routes.find((route) => route.method === req.method && route.pattern.test(url.pathname));
        if (!match) {
          sendJson(res, 404, { error: `No route for ${req.method} ${url.pathname}` });
          return;
        }
        const params = url.pathname.match(match.pattern).slice(1);
        const result = await match.handler({ req, res, url, body, params, db, auth, user: auth.sessionUser(req) });
        if (!result) return;
        if (result.token) res.setHeader('Set-Cookie', auth.cookieHeader(result.token));
        if (result.clearCookie) res.setHeader('Set-Cookie', auth.clearCookieHeader());
        sendJson(res, result.status || 200, result.body ?? {});
        return;
      }
      await serveStatic(res, url.pathname);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status >= 500) console.error(error);
      if (!res.headersSent) sendJson(res, status, { error: error.message || 'Server error' });
      else res.end();
    }
  });

  return { server, db, auth, routes };
}
