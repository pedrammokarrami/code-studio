// A file larger than the in-memory buffer must stream to disk instead of
// failing with "Invalid typed array length" (a 209 GB download used to stop
// at 0% with that message). The test answers the file's ranged requests with a
// 300 MB total — above the 192 MB memory limit — and checks that the row keeps
// running without an error.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const TOTAL = 300000000;
const FILE = 'https://cdn.example.test/big.rar';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

await page.route(FILE, async (route) => {
  const range = route.request().headers()['range'] || 'bytes=0-';
  const start = Number((/bytes=(\d+)-/.exec(range) || [])[1] || 0);
  const body = Buffer.alloc(1024, 7);
  await new Promise((done) => setTimeout(done, 15));
  await route.fulfill({
    status: 206,
    headers: {
      'content-type': 'application/octet-stream',
      'content-range': 'bytes ' + start + '-' + (start + body.length - 1) + '/' + TOTAL,
      'content-length': String(body.length),
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range, content-length, content-disposition, accept-ranges',
    },
    body,
  });
});

await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load', timeout: 45000 });
await page.waitForFunction(() => window.__appReady === true, null, { timeout: 30000 });
await page.fill('#url', FILE);
await page.click('#addBtn');
try {
  await page.waitForSelector('#activeRows .row-card', { timeout: 8000 });
} catch {
  console.log('no row appeared within 8s');
}
await page.waitForTimeout(5000);

const state = await page.evaluate(() => {
  const rowEl = document.querySelector('#activeRows .row-card');
  return {
    rows: document.querySelectorAll('#activeRows .row-card').length,
    rowText: (rowEl || document.querySelector('#activeRows')).innerText.replace(/\n+/g, ' | '),
    finishedFiles: document.querySelectorAll('#fileRows .row-card').length,
    appError: window.__appError || null,
  };
});
console.log('active row:', state.rowText.slice(0, 240));
console.log('rows:', state.rows, 'finished files:', state.finishedFiles, 'app error:', state.appError);
console.log('page errors:', errors.length, errors.join(' ; '));

await page.evaluate(() => {
  const cancel = document.querySelector('.orb-btn.danger.cancel') || document.querySelector('#activeRows .orb-btn');
  if (cancel) cancel.click();
});
await browser.close();

const failed = /invalid typed array|failed/i.test(state.rowText) || errors.length > 0 || state.finishedFiles > 0;
const running = state.rows > 0 && /%/.test(state.rowText);
console.log(failed ? 'big file check failed' : running ? 'a file above the memory limit keeps downloading on disk' : 'big file check saw no running row');
process.exit(failed ? 1 : 0);
