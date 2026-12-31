// The deep search on the live page, end to end: the Search view asks the
// resolver's /research endpoint for the best files and lists them, and the
// download button on a result starts a real download.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const QUERY = process.env.DEEP_QUERY || 'big buck bunny';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
await page.addInitScript(() => {
  Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
});
await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load', timeout: 45000 });
await page.waitForFunction(() => window.__appReady === true, null, { timeout: 30000 });

await page.click('.dock-btn[data-nav="search"]');
await page.waitForSelector('#deepInput', { state: 'visible', timeout: 10000 });
const layout = await page.evaluate(() => ({
  overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  panel: Boolean(document.querySelector('#deepForm')),
}));
console.log('search view:', JSON.stringify(layout));

await page.selectOption('#deepDepth', '1');
await page.fill('#deepInput', QUERY);
await page.click('#deepBtn');
const statusStart = await page.evaluate(() => (document.querySelector('#deepStatus') || {}).textContent || '');
console.log('status while researching:', statusStart.slice(0, 120));
await page
  .waitForFunction(() => document.querySelectorAll('#deepRows .row-card').length > 0, null, { timeout: 120000 })
  .catch(() => {});
const results = await page.evaluate(() =>
  [...document.querySelectorAll('#deepRows .row-card')].slice(0, 5).map((row) => ({
    name: (row.querySelector('.row-name') || {}).textContent || '',
    sub: (row.querySelector('.sub-size') || {}).textContent || '',
    why: (row.querySelector('.sub-why') || {}).textContent || '',
  })),
);
const statusEnd = await page.evaluate(() => (document.querySelector('#deepStatus') || {}).textContent || '');
console.log('status:', statusEnd.slice(0, 160));
for (const row of results) console.log('  result:', row.name.slice(0, 60), '|', row.sub, '|', row.why.slice(0, 80));

let started = false;
if (results.length) {
  await page.click('#deepRows .row-card .action');
  started = await page
    .waitForFunction(() => document.querySelectorAll('#activeRows .row-card').length > 0, null, { timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  const active = await page.evaluate(() => {
    const row = document.querySelector('#activeRows .row-card');
    return row ? row.innerText.replace(/\n+/g, ' | ').slice(0, 160) : '';
  });
  console.log('download from the result:', started ? active : 'did not start');
  if (started) {
    await page.click('#activeRows .row-card .cancel').catch(() => {});
    await page.waitForTimeout(600);
  }
}
console.log('page errors:', errors.length, errors.join(' ; '));
const pass = layout.panel && !layout.overflow && results.length > 0 && started && errors.length === 0;
console.log(pass ? 'deep search ok' : 'deep search FAILED');
await context.close();
await browser.close();
process.exit(pass ? 0 : 1);
