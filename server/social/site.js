import fsp from 'node:fs/promises';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

/**
 * The social page is three files of its own, served from the folder they live
 * in. A name it does not have is answered with its page, as the site's own
 * server does, and a path that climbs out of the folder is refused.
 */
export function createSocialSite({ siteDir }) {
  const base = path.resolve(siteDir);
  return async function serve(req, res, url) {
    if (!(url.pathname === '/social' || url.pathname.startsWith('/social/'))) return false;
    if (url.pathname === '/social') {
      res.writeHead(301, { location: '/social/' });
      res.end();
      return true;
    }
    let relative = '';
    try {
      relative = decodeURIComponent(url.pathname.replace(/^\/+/, '').replace(/^social\/?/, ''));
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Bad path');
      return true;
    }
    if (relative.includes('\u0000')) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Bad path');
      return true;
    }
    const target = path.resolve(base, relative || 'index.html');
    if (target !== base && !target.startsWith(`${base}${path.sep}`)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return true;
    }
    try {
      const body = await fsp.readFile(target);
      res.writeHead(200, {
        'content-type': MIME[path.extname(target)] || 'application/octet-stream',
        'content-length': body.length,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      });
      res.end(body);
    } catch {
      const fallback = await fsp.readFile(path.join(base, 'index.html')).catch(() => null);
      if (!fallback) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return true;
      }
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
      res.end(fallback);
    }
    return true;
  };
}
