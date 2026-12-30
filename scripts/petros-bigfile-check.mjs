// A file larger than the in-memory buffer must stream to disk instead of
// failing with "Invalid typed array length" (a 209 GB download used to stop at
// 0%), and must not hit the storage-quota error a sparse write caused (writing
// the last segment first made the browser count the whole file as used).
// Two runs: one saving into a picked file (desktop) and one into the page's own
// storage (phones and Safari), both with a 300 MB total.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const TOTAL = 300000000;
const FILE = 'https://cdn.example.test/big.rar';
const PIECE = 64 * 1024;

async function runCase(browser, picked) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript((usePicker) => {
    if (!usePicker) {
      Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
      return;
    }
    navigator.storage.getDirectory().then((root) => {
      window.showSaveFilePicker = async () => root.getFileHandle('picked-big.rar', { create: true });
    });
  }, picked);
  await page.route(FILE, async (route) => {
    const range = route.request().headers()['range'] || 'bytes=0-';
    const match = /bytes=(\d+)-(\d*)/.exec(range) || [];
    const start = Number(match[1] || 0);
    const asked = match[2] ? Number(match[2]) : start + PIECE - 1;
    const end = Math.min(asked, start + PIECE - 1, TOTAL - 1);
    const body = Buffer.alloc(end - start + 1, 7);
    await new Promise((done) => setTimeout(done, 25));
    await route.fulfill({
      status: 206,
      headers: {
        'content-type': 'application/octet-stream',
        'content-range': 'bytes ' + start + '-' + end + '/' + TOTAL,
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
  await page.evaluate(() => {
    const cancel = document.querySelector('.orb-btn.danger.cancel') || document.querySelector('#activeRows .orb-btn');
    if (cancel) cancel.click();
  });
  await context.close();
  const bad = /invalid typed array|quota|failed/i.test(state.rowText) || errors.length > 0 || state.appError;
  const running = state.rows > 0 && /%/.test(state.rowText);
  console.log((picked ? 'picked file' : 'page storage') + ': ' + state.rowText.slice(0, 200));
  console.log('  rows=' + state.rows + ' finished=' + state.finishedFiles + ' errors=' + errors.length + (state.appError ? ' appError=' + state.appError : ''));
  return !bad && running;
}

const browser = await chromium.launch();
const pickedOk = await runCase(browser, true);
const storageOk = await runCase(browser, false);
await browser.close();
console.log(pickedOk ? 'picked file ok' : 'picked file FAILED');
console.log(storageOk ? 'page storage ok' : 'page storage FAILED');
process.exit(pickedOk && storageOk ? 0 : 1);
