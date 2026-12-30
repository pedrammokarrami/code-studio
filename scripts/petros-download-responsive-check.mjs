// Responsive matrix for https://aipetros.xyz/petros-download/ — the page every
// app shell (Web, Windows, Linux, macOS, Android, Android TV, iOS) loads.
// Runs it at phone, tablet, laptop, desktop, TV and 4K sizes and fails on a
// horizontal overflow, a missing dock control, an off-screen dock, a non-round
// platform button, or a script error.
import { chromium } from 'playwright';
import { writeFileSync, appendFileSync } from 'node:fs';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const SIZES = [
  [320, 568], [360, 640], [390, 844], [430, 932],
  [768, 1024], [820, 1180], [1024, 768],
  [1280, 800], [1366, 768], [1600, 900],
  [1920, 1080], [2560, 1440], [3840, 2160],
  [844, 390], [667, 375],
];

const results = [];
let failed = 0;

const browser = await chromium.launch();
for (const [width, height] of SIZES) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const row = { width, height };
  try {
    await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load', timeout: 45000 });
    await page.waitForFunction(() => window.__appReady === true, null, { timeout: 30000 });
    const pageInfo = await page.evaluate(() => {
      const box = (element) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { w: Math.round(rect.width), h: Math.round(rect.height), x: Math.round(rect.left), y: Math.round(rect.top) };
      };
      const dock = box(document.querySelector('.dock'));
      const add = box(document.querySelector('#addBtn'));
      const brand = box(document.querySelector('.brand-name'));
      const dockButtons = [...document.querySelectorAll('.dock-btn')].map((button) => box(button));
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        dock,
        add,
        brand,
        dockButtons,
      };
    });
    await page.click('#appsBtn');
    await page.waitForTimeout(650);
    const sheetInfo = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.platform-card')].map((card) => {
        const rect = card.getBoundingClientRect();
        return {
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          radius: getComputedStyle(card).borderTopLeftRadius,
          inside: rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.width >= 44,
        };
      });
      return {
        count: cards.length,
        allRound: cards.every((card) => Math.abs(card.w - card.h) <= 1 && card.radius === '50%'),
        allInside: cards.every((card) => card.inside),
      };
    });
    const dockInside =
      pageInfo.dock &&
      pageInfo.dock.x >= -1 &&
      pageInfo.dock.x + pageInfo.dock.w <= pageInfo.innerWidth + 1 &&
      pageInfo.dockButtons.every((button) => button && button.w >= 28 && button.h >= 28);
    row.overflowX = pageInfo.overflowX;
    row.dockInside = Boolean(dockInside);
    row.dockSizes = pageInfo.dockButtons.map((button) => button.w + 'x' + button.h).join(' ');
    row.dock = pageInfo.dock;
    row.add = pageInfo.add;
    row.brand = pageInfo.brand;
    row.sheet = sheetInfo;
    row.errors = errors.length;
    row.ok =
      !pageInfo.overflowX &&
      Boolean(dockInside) &&
      pageInfo.dockButtons.length === 4 &&
      sheetInfo.count === 7 &&
      sheetInfo.allRound &&
      sheetInfo.allInside &&
      errors.length === 0;
  } catch (error) {
    row.ok = false;
    row.error = String(error && error.message ? error.message : error);
  }
  if (!row.ok) failed += 1;
  results.push(row);
  console.log(JSON.stringify(row));
  await context.close();
}
await browser.close();

const summary = { url: URL, sizes: SIZES.length, failed, passed: SIZES.length - failed, results };
writeFileSync('responsive-report.json', JSON.stringify(summary, null, 2));
try {
  const lines = ['| size | ok | overflow | dock | sheet |', '|---|---|---|---|---|'];
  for (const row of results) {
    lines.push(`| ${row.width}x${row.height} | ${row.ok ? 'yes' : 'NO'} | ${row.overflowX ? 'overflow' : 'none'} | ${row.dockSizes || '-'} | ${row.sheet ? row.sheet.count + ' cards' : '-'} |`);
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', lines.join('\n') + '\n');
} catch {}
console.log(`passed ${summary.passed}/${summary.sizes}, failed ${failed}`);
process.exit(failed ? 1 : 0);
