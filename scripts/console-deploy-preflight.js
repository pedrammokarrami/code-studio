// The console deployment gate: /console/ must send
// Content-Security-Policy: frame-ancestors 'self'.
//
// `node scripts/console-deploy-preflight.js` (or --source) checks the source
// that will be published. `--live` reads the public /console/ response and fails
// when the HTTP header is absent or does not allow only the same origin.
//
// The production nginx configuration must send this header too. The app server
// does, but the deploy workflow reads the live response and fails before the
// deployment is called complete when the production host omits it.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const live = process.argv.includes('--live');
const URL = process.env.CONSOLE_LIVE_URL || 'https://aigameria.com/console/';

function fail(message) {
  console.error(`[console-deploy] FAIL ${message}`);
  process.exit(1);
}

function frameAncestorsSelf(header) {
  const directives = String(header || '')
    .split(';')
    .map((directive) => directive.trim())
    .filter(Boolean);
  const directive = directives.find((item) => /^frame-ancestors(?:\s|$)/i.test(item));
  if (!directive) return false;
  const values = directive.split(/\s+/).slice(1).map((value) => value.toLowerCase());
  return values.length === 1 && values[0] === "'self'";
}

async function sourceCheck() {
  const server = await fsp.readFile(path.join(root, 'server', 'index.js'), 'utf8');
  const page = await fsp.readFile(path.join(root, 'site', 'console', 'index.html'), 'utf8');
  const headers = server.match(/'content-security-policy':\s*"frame-ancestors 'self'"/g) || [];
  if (headers.length < 2) {
    fail('server/index.js must send frame-ancestors \'self\' for both a console file and the HTML fallback');
  }
  if (/frame-ancestors/i.test(page)) {
    fail('site/console/index.html must not carry frame-ancestors in a meta tag; it is an HTTP header');
  }
  console.log('[console-deploy] PASS source sends Content-Security-Policy: frame-ancestors \'self\' for /console/');
}

async function liveCheck() {
  const address = `${URL}${URL.includes('?') ? '&' : '?'}deploy=${Date.now()}`;
  let response;
  try {
    response = await fetch(address, {
      cache: 'no-store',
      headers: { Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    fail(`could not read ${address}: ${String((error && error.message) || error)}`);
  }
  const header = response.headers.get('content-security-policy') || '';
  if (!response.ok) fail(`${address} answered HTTP ${response.status}`);
  if (!frameAncestorsSelf(header)) {
    fail(`${address} must send Content-Security-Policy: frame-ancestors 'self'; it sent "${header || '(no header)'}"`);
  }
  console.log(`[console-deploy] PASS ${address} sends Content-Security-Policy: ${header}`);
}

if (live) await liveCheck();
else await sourceCheck();
