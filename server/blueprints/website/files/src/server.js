import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(here, '..');
const defaultRoot = path.join(rootDir, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * The site's own server: it hands out the files in public/ with their content
 * type, answers a page path the site routes itself with index.html, and answers
 * /api/health. Zero dependencies — Node's own http and fs.
 */
export function createSiteServer({ root = defaultRoot, name = '{{SITE_NAME}}' } = {}) {
  const base = path.resolve(root);
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok', site: name }));
      return;
    }
    let relative = '/';
    try {
      relative = decodeURIComponent(url.pathname);
    } catch {
      relative = url.pathname;
    }
    const target = path.resolve(base, `.${relative}`);
    if (target !== base && !target.startsWith(`${base}${path.sep}`)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    try {
      const file = await fsp.readFile(target);
      const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
      res.end(file);
      return;
    } catch {
      // A page path the site routes itself is the site's own page; a missing
      // file with an extension is a missing file.
      if (path.extname(relative)) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
    }
    try {
      const page = await fsp.readFile(path.join(base, 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(page);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('The site has no index.html yet.');
    }
  });
}

export function startSiteServer({ port = process.env.PORT || 8080, host = '0.0.0.0', ...rest } = {}) {
  const server = createSiteServer(rest);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(port), host, () => resolve(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startSiteServer();
  const address = server.address();
  console.log(`{{SITE_NAME}} is live on http://0.0.0.0:${address.port}`);
}
