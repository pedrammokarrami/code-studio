import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSocialBackend } from './backend.js';
import { createSocialSite } from './site.js';

/**
 * The social platform on its own: the page, the API, the sockets and the
 * database, with nothing else in the process. This is the controlled real
 * environment the acceptance run talks to, and the same modules the preview's
 * edge uses — so a check that passes here is a check of those modules.
 *
 * Usage: node server/social/server.js   (PORT or SOCIAL_PORT, DATA_DIR)
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const dataDir = process.env.DATA_DIR
  ? path.resolve(path.join(process.env.DATA_DIR, 'social'))
  : path.join(root, 'data', 'social');
const port = Number(process.env.SOCIAL_PORT || process.env.PORT || 8090);

const backend = createSocialBackend({ dataDir });
const site = createSocialSite({ siteDir: path.join(root, 'site', 'social') });

function json(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  let url = null;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    url = new URL('http://localhost/');
  }
  try {
    if (url.pathname === '/health') {
      json(res, 200, { ok: true, social: true });
      return;
    }
    if (url.pathname === '/') {
      res.writeHead(302, { location: '/social/' });
      res.end();
      return;
    }
    if (await site(req, res, url)) return;
    if (await backend.handle(req, res, url)) return;
    json(res, 404, { error: 'Not found' });
  } catch (error) {
    console.error('[social] the request failed:', error);
    if (!res.headersSent) json(res, 500, { error: 'The social service failed to answer' });
    else res.destroy();
  }
});

server.on('upgrade', (req, socket, head) => {
  if (!backend.upgrade(req, socket, head)) socket.destroy();
});

server.listen(port, '0.0.0.0', () => {
  console.log(`NOVA TIDE social server listening on http://0.0.0.0:${port} (data: ${dataDir})`);
});
