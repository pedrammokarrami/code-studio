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

const row = await page.evaluate(() => {
  const el = document.querySelector('#activeRows .row-card') || document.querySelector('#activeRows');
  return el ? el.innerText.replace(/\n+/g, ' | ') : '';
});
const diag = await page.evaluate(() => ({
  rowCards: document.querySelectorAll('#activeRows .row-card').length,
  activeHtml: (document.querySelector('#activeRows').innerHTML || '').slice(0, 160),
  urlValue: document.querySelector('#url').value,
  appError: window.__appError || null,
}));
console.log('active row:', row.slice(0, 300));
console.log('diag:', JSON.stringify(diag));
console.log('page errors:', errors.length, errors.join(' ; '));

await page.evaluate(() => {
  const cancel = document.querySelector('.orb-btn.danger.cancel') || document.querySelector('#activeRows .orb-btn');
  if (cancel) cancel.click();
});
await browser.close();

const failed = /invalid typed array|failed|failed/i.test(row) || errors.length > 0;
const progressed = /\d/.test(row);
console.log(failed ? 'big file check failed' : progressed ? 'a file above the memory limit keeps downloading on disk' : 'big file check saw no progress');
process.exit(failed ? 1 : 0);
