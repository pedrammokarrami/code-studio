// Two features of the download manager checked end to end in Chromium:
//  1. a download scheduled for a start time waits for it and then runs;
//  2. two downloads sharing the line by percentage (75% / 25%) really receive
//     that share of the line's bandwidth.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const browser = await chromium.launch();
let ok = true;

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => window.__appReady === true, null, { timeout: 30000 });
  return { context, page, errors };
}

// ---------------------------------------------------------------- schedule
{
  const { context, page, errors } = await newPage();
  const TOTAL = 512 * 1024;
  const FILE = 'https://cdn.example.test/scheduled.bin';
  let hits = 0;
  let firstHitAt = 0;
  await page.route(FILE, async (route) => {
    hits += 1;
    if (!firstHitAt) firstHitAt = Date.now();
    const range = route.request().headers()['range'] || 'bytes=0-';
    const match = /bytes=(\d+)-(\d*)/.exec(range) || [];
    const start = Number(match[1] || 0);
    const end = match[2] ? Math.min(Number(match[2]), TOTAL - 1) : TOTAL - 1;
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
      body: Buffer.alloc(end - start + 1, 3),
    });
  });
  const target = Date.now() + 6000;
  const at = new Date(target);
  const pad = (value) => String(value).padStart(2, '0');
  const local =
    at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate()) + 'T' +
    pad(at.getHours()) + ':' + pad(at.getMinutes()) + ':' + pad(at.getSeconds());
  await page.click('#schedToggle');
  await page.waitForSelector('#schedAt', { state: 'visible' });
  // set the field the way a person picking a time does: the value lands in the
  // input and the page hears about it with a change event
  const took = await page.evaluate((value) => {
    const input = document.querySelector('#schedAt');
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.value;
  }, local);
  console.log('schedule field took:', took, '(wanted', local + ')');
  await page.fill('#url', FILE);
  await page.click('#addBtn');
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => (document.querySelector('#activeRows .row-card') || {}).innerText || '');
  console.log('schedule input:', local, 'scheduled row:', before.replace(/\n+/g, ' | ').slice(0, 160));
  const waitedOut = hits === 0 && /Scheduled|Starts|زمان‌بندی|شروع/.test(before);
  console.log('requests before start:', hits);
  await page
    .waitForFunction(() => document.querySelectorAll('#fileRows .row-card').length > 0, null, { timeout: 20000 })
    .catch(() => {});
  const files = await page.evaluate(() => document.querySelectorAll('#fileRows .row-card').length);
  const startedOnTime = firstHitAt === 0 || firstHitAt >= target - 1200;
  console.log('requests:', hits, 'first after schedule:', firstHitAt ? new Date(firstHitAt).toISOString().slice(11, 19) : 'never', 'finished files:', files);
  const pass = waitedOut && hits > 0 && files === 1 && startedOnTime && errors.length === 0;
  console.log(pass ? 'schedule ok' : 'schedule FAILED');
  if (!pass) ok = false;
  await context.close();
}

// ------------------------------------------------------------- bandwidth share
{
  const { context, page, errors } = await newPage();
  const TOTAL = 96 * 1024 * 1024;
  const PIECE = 256 * 1024;
  const LINE_BPS = 8 * 1024 * 1024;
  const FILES = { A: 'https://cdn.example.test/share-a.bin', B: 'https://cdn.example.test/share-b.bin' };
  const served = { A: 0, B: 0 };
  let tokens = LINE_BPS * 0.25;
  let tokensAt = Date.now();
  async function takeLine(bytes) {
    for (;;) {
      const now = Date.now();
      tokens = Math.min(LINE_BPS * 0.25, tokens + ((now - tokensAt) / 1000) * LINE_BPS);
      tokensAt = now;
      if (tokens >= bytes) {
        tokens -= bytes;
        return;
      }
      await new Promise((done) => setTimeout(done, 15));
    }
  }
  for (const [key, url] of Object.entries(FILES)) {
    await page.route(url, async (route) => {
      const range = route.request().headers()['range'] || 'bytes=0-';
      const match = /bytes=(\d+)-(\d*)/.exec(range) || [];
      const start = Number(match[1] || 0);
      const end = Math.min(start + PIECE - 1, TOTAL - 1);
      const size = end - start + 1;
      if (start > 0) await takeLine(size);
      served[key] += size;
      await route.fulfill({
        status: 206,
        headers: {
          'content-type': 'application/octet-stream',
          'content-range': 'bytes ' + start + '-' + end + '/' + TOTAL,
          'content-length': String(size),
          'accept-ranges': 'bytes',
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range, content-length, content-disposition, accept-ranges',
        },
        body: Buffer.alloc(size, key === 'A' ? 1 : 2),
      });
    });
  }
  await page.fill('#url', FILES.A);
  await page.click('#addBtn');
  await page.fill('#url', FILES.B);
  await page.click('#addBtn');
  await page.waitForTimeout(1200);
  // set the shares on the two rows: A 75%, B 25%
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#activeRows .row-card')];
    const set = (row, value) => {
      const input = row.querySelector('.share-input');
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const a = rows.find((row) => /share-a/.test(row.innerText)) || rows[0];
    const b = rows.find((row) => /share-b/.test(row.innerText)) || rows[1];
    set(a, 75);
    set(b, 25);
  });
  await page.waitForTimeout(1500);
  const stats = await page.evaluate(() => (window.petrosStats ? window.petrosStats() : null));
  console.log('stats before measuring:', JSON.stringify(stats));
  const snapA = { ...served };
  await page.waitForTimeout(3000);
  const stats2 = await page.evaluate(() => (window.petrosStats ? window.petrosStats() : null));
  console.log('stats after measuring:', JSON.stringify(stats2));
  const deltaA = served.A - snapA.A;
  const deltaB = served.B - snapA.B;
  const ratio = deltaB > 0 ? deltaA / deltaB : 99;
  console.log('bytes in 3s: A=' + Math.round(deltaA / 1048576) + 'MB B=' + Math.round(deltaB / 1048576) + 'MB ratio=' + ratio.toFixed(2) + ' (target 3.00)');
  console.log('page errors:', errors.length, errors.join(' ; '));
  const pass = deltaA > 0 && deltaB > 0 && ratio > 1.8 && ratio < 4.6 && errors.length === 0;
  console.log(pass ? 'bandwidth share ok' : 'bandwidth share FAILED');
  if (!pass) ok = false;
  await context.close();
}

await browser.close();
process.exit(ok ? 0 : 1);
