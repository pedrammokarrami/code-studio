// A resolved link should come straight from the host when the page can read it
// cross-origin, leaving our server out of the path. The test answers the
// resolver with a proxied url plus the real one, counts the requests the page
// makes to each, and fails if the proxy was used or the file never landed.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const SHARE = 'https://files.example.test/share/abc';
const DIRECT = 'https://cdn.example.test/real.bin';
const BODY = Buffer.alloc(1024 * 1024, 9);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
let resolveHits = 0;
let directHits = 0;
let proxyHits = 0;
page.on('pageerror', (error) => errors.push(String(error)));
await page.addInitScript(() => {
  Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
});
await page.route('**/petros-download/api/resolve**', async (route) => {
  resolveHits += 1;
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({
      url: '/petros-download/api/media?url=' + encodeURIComponent(DIRECT),
      direct: DIRECT,
      filename: 'real.bin',
    }),
  });
});
await page.route('**/petros-download/api/media**', async (route) => {
  proxyHits += 1;
  await route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"proxy used"}' });
});
await page.route(DIRECT, async (route) => {
  directHits += 1;
  const range = route.request().headers()['range'] || 'bytes=0-';
  const match = /bytes=(\d+)-(\d*)/.exec(range) || [];
  const start = Number(match[1] || 0);
  const end = match[2] ? Math.min(Number(match[2]), BODY.length - 1) : BODY.length - 1;
  await route.fulfill({
    status: 206,
    headers: {
      'content-type': 'application/octet-stream',
      'content-range': 'bytes ' + start + '-' + end + '/' + BODY.length,
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range, content-length, content-disposition, accept-ranges',
    },
    body: BODY.subarray(start, end + 1),
  });
});

await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load', timeout: 45000 });
await page.waitForFunction(() => window.__appReady === true, null, { timeout: 30000 });
await page.fill('#url', SHARE);
await page.click('#addBtn');
await page
  .waitForFunction(() => document.querySelectorAll('#fileRows .row-card').length > 0, null, { timeout: 20000 })
  .catch(() => {});
const files = await page.evaluate(() => document.querySelectorAll('#fileRows .row-card').length);
await browser.close();
console.log('resolve hits:', resolveHits, 'direct hits:', directHits, 'proxy hits:', proxyHits, 'finished files:', files);
console.log('page errors:', errors.length, errors.join(' ; '));
const ok = resolveHits === 1 && directHits > 0 && proxyHits === 0 && files === 1 && errors.length === 0;
console.log(ok ? 'a resolved file downloads straight from the host' : 'direct download check failed');
process.exit(ok ? 0 : 1);
