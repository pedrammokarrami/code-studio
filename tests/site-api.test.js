import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { HELP, handleIntent, parseIntent } from '../server/chat/router.js';
import { generateClient, learnSiteApi, validateSite } from '../server/chat/site-api.js';

const SITE_HTML = [
  '<!doctype html>',
  '<html>',
  '  <head>',
  '    <title>Example Shop</title>',
  '    <link rel="alternate" type="application/json" href="/api/meta">',
  '    <script id="__NEXT_DATA__" type="application/json">{"buildId":"dev","page":"/","props":{"title":"Home"}}</script>',
  '    <script>',
  "      fetch('/api/items?limit=5').then((r) => r.json());",
  '      fetch("/api/chat", { method: "POST", body: JSON.stringify({ message: "hi", stream: false }) });',
  '    </script>',
  '    <script src="/static/app.js"></script>',
  '  </head>',
  '  <body><h1>Example Shop</h1></body>',
  '</html>',
].join('\n');

const APP_JS = [
  'export function load() {',
  '  fetch("/api/health.json");',
  '  fetch(`/api/products/1`);',
  '}',
].join('\n');

const noServer = { remote: {}, getSettings: async () => ({ remote: {} }) };

async function startSite({ html = SITE_HTML, routes = {} } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const entry = { method: req.method, url: req.url, pathname: url.pathname };
    requests.push(entry);
    const custom = routes[`${req.method} ${url.pathname}`] || routes[url.pathname];
    if (custom) {
      const result = custom(req, url);
      res.writeHead(result.status || 200, result.headers || { 'content-type': 'application/json' });
      res.end(result.body);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/static/app.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end(APP_JS);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/items') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ items: [{ id: 1, title: 'A', price: 9.5, tags: ['x'] }] }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/meta') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ name: 'Example' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/health.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/products/1') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ product: { id: 1, name: 'Widget' } }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/_next/data/dev/index.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ pageProps: { title: 'Home' } }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        let parsed = {};
        try {
          parsed = JSON.parse(body || '{}');
        } catch {
          parsed = {};
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ reply: `hello ${String(parsed.message || '')}` }));
      });
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('site API commands in plain language map to the router', () => {
  const learn = parseIntent('ریورس https://example.com/');
  assert.equal(learn.kind, 'site-api-learn');
  assert.equal(learn.url, 'https://example.com/');

  const from = parseIntent('api از https://example.com/ بگیر');
  assert.equal(from.kind, 'site-api-learn');

  const call = parseIntent('api https://example.com/ get_items page=2 q=hello');
  assert.equal(call.kind, 'site-api-call');
  assert.equal(call.endpoint, 'get_items');
  assert.deepEqual(call.params, { page: '2', q: 'hello' });

  assert.equal(parseIntent('سایت‌های api').kind, 'site-api-sites');
  assert.equal(parseIntent('https://aigameria.com/api/v1/menu رو چک کن').kind, 'check');
  assert.match(HELP, /ریورس/);
});

test('only an http(s) site without credentials is read', () => {
  assert.equal(validateSite('').ok, false);
  assert.equal(validateSite('file:///etc/passwd').ok, false);
  assert.equal(validateSite('https://user:secret@example.com/').ok, false);
  assert.equal(validateSite('https://example.com/').ok, true);
});

test('the router learns a site without an API and returns its endpoints', async () => {
  const site = await startSite();
  try {
    const answer = await handleIntent(parseIntent(`ریورس ${site.base}/`), noServer);
    assert.equal(answer.steps.length, 1);
    assert.equal(answer.steps[0].ok, true);
    assert.match(answer.reply, /API سایت/);
    assert.match(answer.reply, /get_api_items/);

    const spec = answer.result;
    assert.equal(spec.ok, true);
    assert.equal(spec.title, 'Example Shop');
    const paths = new Map(spec.endpoints.map((endpoint) => [endpoint.path, endpoint]));
    assert.ok(paths.has('/api/items'));
    assert.ok(paths.has('/api/meta'));
    assert.ok(paths.has('/api/health.json'));
    assert.ok(paths.has('/_next/data/dev/index.json'));
    assert.equal(paths.get('/api/items').verified, true);

    const schema = paths.get('/api/items').schema;
    assert.equal(schema.type, 'object');
    assert.equal(schema.fields.items.type, 'array');
    assert.equal(schema.fields.items.items.fields.id.type, 'integer');
    assert.equal(schema.fields.items.items.fields.price.type, 'number');

    assert.equal(spec.chat.path, '/api/chat');
    assert.equal(spec.chat.method, 'POST');
    assert.equal(spec.chat.promptKey, 'message');
    const chatEndpoint = paths.get('/api/chat');
    assert.equal(chatEndpoint.verified, false);
    assert.ok(chatEndpoint.bodyKeys.includes('message'));

    const python = generateClient(spec, 'python');
    assert.match(python, /def call\(/);
    assert.match(python, /def get_api_items\(/);
    assert.match(python, /TypedDict/);
    const typescript = generateClient(spec, 'typescript');
    assert.match(typescript, /export async function getApiItems/);
    assert.match(typescript, /export interface/);
  } finally {
    await site.close();
  }
});

test('the router calls an endpoint the site never documented', async () => {
  const site = await startSite();
  try {
    const learned = await handleIntent(parseIntent(`ریورس ${site.base}/`), noServer);
    const itemsId = learned.result.endpoints.find((endpoint) => endpoint.path === '/api/items').id;
    const answer = await handleIntent(parseIntent(`api ${site.base}/ ${itemsId} page=2`), noServer);
    assert.equal(answer.steps.length, 1);
    assert.equal(answer.steps[0].ok, true);
    assert.equal(answer.result.status, 200);
    assert.equal(answer.result.data.items[0].title, 'A');
    assert.ok(
      site.requests.some((request) => request.pathname === '/api/items' && request.url.includes('page=2')),
    );
  } finally {
    await site.close();
  }
});

test('a learned site is cached until refreshed', async () => {
  const site = await startSite();
  try {
    await learnSiteApi(`${site.base}/`);
    const first = site.requests.filter((request) => request.pathname === '/').length;
    await learnSiteApi(`${site.base}/`);
    assert.equal(site.requests.filter((request) => request.pathname === '/').length, first);
    await learnSiteApi(`${site.base}/`, { refresh: true });
    assert.equal(site.requests.filter((request) => request.pathname === '/').length, first + 1);
  } finally {
    await site.close();
  }
});

test('a site with no API is answered honestly', async () => {
  const site = await startSite({
    html: '<html><head><title>Static</title></head><body>Hello</body></html>',
    routes: {},
  });
  try {
    const answer = await handleIntent(parseIntent(`ریورس ${site.base}/`), noServer);
    assert.equal(answer.steps[0].ok, false);
    assert.match(answer.reply, /پیدا نشد/);
  } finally {
    await site.close();
  }
});
