// Two things a finished download manager must show and do:
//  1. the row shows when the file will finish ("ETA … · finishes HH:MM"),
//  2. a request that fails in the middle of the file is retried by itself and
//     the download still completes instead of turning into an error.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const TOTAL = 64 * 1024 * 1024;
const PIECE = 256 * 1024;
const FILE = 'https://cdn.example.test/flaky.bin';
const BODY = Buffer.alloc(PIECE, 5);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
let requests = 0;
let failures = 2;
let served = 0;
page.on('pageerror', (error) => errors.push(String(error)));
await page.addInitScript(() => {
  Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
});
await page.route(FILE, async (route) => {
  requests += 1;
  const range = route.request().headers()['range'] || 'bytes=0-';
  const match = /bytes=(\d+)-(\d*)/.exec(range) || [];
  const start = Number(match[1] || 0);
  const end = Math.min(start + PIECE - 1, TOTAL - 1);
  // The first request is the size check; the next two fail on purpose.
  if (requests > 1 && failures > 0) {
    failures -= 1;
    await route.fulfill({
      status: 500,
      headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range, content-length' },
      body: 'boom',
    });
    return;
  }
  served += 1;
  await new Promise((done) => setTimeout(done, 90));
  await route.fulfill({
    status: 206,
    headers: {
      'content-type': 'application/octet-stream',
      'content-range': 'bytes ' + start + '-' + end + '/' + TOTAL,
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range, content-length, content-disposition, accept-ranges',
    },
    body: BODY.subarray(0, end - start + 1),
  });
});

await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load', timeout: 45000 });
await page.waitForFunction(() => window.__appReady === true, null, { timeout: 30000 });
await page.fill('#url', FILE);
await page.click('#addBtn');

let etaText = '';
for (let i = 0; i < 30; i += 1) {
  await page.waitForTimeout(300);
  const text = await page.evaluate(() => {
    const row = document.querySelector('#activeRows .row-card');
    return row ? row.innerText.replace(/\n+/g, ' | ') : '';
  });
  if (/ETA|باقی‌مانده/.test(text)) etaText = text;
  if (etaText) break;
}
const etaOk = /ETA|باقی‌مانده/.test(etaText) && /(finishes|پایان)\s*\d{1,2}:\d{2}/.test(etaText);
console.log('eta row:', etaText.slice(0, 200));

await page
  .waitForFunction(() => document.querySelectorAll('#fileRows .row-card').length > 0, null, { timeout: 40000 })
  .catch(() => {});
const state = await page.evaluate(() => ({
  files: document.querySelectorAll('#fileRows .row-card').length,
  activeText: (document.querySelector('#activeRows') || {}).innerText || '',
}));
await browser.close();
console.log('requests:', requests, 'served:', served, 'failed on purpose:', 2 - failures, 'finished files:', state.files);
console.log('page errors:', errors.length, errors.join(' ; '));
const ok = etaOk && state.files === 1 && !/failed|خطا/i.test(state.activeText || '') && errors.length === 0;
console.log(ok ? 'eta is shown and a mid-file failure recovers by itself' : 'resume/eta check failed');
process.exit(ok ? 0 : 1);
