// The bubble search on the live page, end to end: the Search view is one
// floating silver pill over a physics field of glass bubbles (no panels, no
// bottom dock), bubble diameter follows the file size, tapping a bubble's
// download glyph starts a real download.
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
await page.waitForTimeout(500);
const layout = await page.evaluate(() => {
  const dock = document.querySelector('#dock');
  const dockStyle = dock ? getComputedStyle(dock) : null;
  const dockHidden = !dock || dockStyle.display === 'none' || dock.getBoundingClientRect().width === 0;
  const panels = [...document.querySelectorAll('[data-view="search"] .panel')].filter((el) => !el.hidden).length;
  const bar = document.querySelector('.bubble-search');
  const barBox = bar ? bar.getBoundingClientRect() : null;
  return {
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    pill: Boolean(bar),
    pillInside: Boolean(barBox && barBox.left >= -1 && barBox.right <= window.innerWidth + 1 && barBox.top >= 0),
    dockHidden,
    panels,
  };
});
console.log('search view:', JSON.stringify(layout));

// Deep -> Quick through the mode pill on the right of the bar
await page.click('#deepDepthBtn');
await page.waitForSelector('#deepModes .mode-option[data-depth="1"]', { state: 'visible', timeout: 5000 });
await page.click('#deepModes .mode-option[data-depth="1"]');
await page.fill('#deepInput', QUERY);
await page.click('#deepBtn');
const statusStart = await page.evaluate(() => (document.querySelector('#deepStatus') || {}).textContent || '');
console.log('status while researching:', statusStart.slice(0, 120));
await page
  .waitForFunction(() => document.querySelectorAll('#deepRows .bubble').length > 0, null, { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1200);

const bubbles = await page.evaluate(() => {
  const field = document.querySelector('#deepRows');
  const fieldBox = field ? field.getBoundingClientRect() : null;
  const nodes = [...document.querySelectorAll('#deepRows .bubble')].map((el) => {
    const box = el.getBoundingClientRect();
    return {
      name: (el.querySelector('.bubble-title') || {}).textContent || '',
      meta: (el.querySelector('.bubble-meta') || {}).textContent || '',
      size: Math.round(box.width),
      inside: Boolean(fieldBox && box.left >= -2 && box.right <= window.innerWidth + 2 && box.top >= 0 && box.bottom <= window.innerHeight + 2),
      round: Math.abs(box.width - box.height) <= 2,
    };
  });
  let overlaps = 0;
  const els = [...document.querySelectorAll('#deepRows .bubble')];
  for (let i = 0; i < els.length; i += 1) {
    for (let j = i + 1; j < els.length; j += 1) {
      const a = els[i].getBoundingClientRect();
      const b = els[j].getBoundingClientRect();
      const dx = a.left + a.width / 2 - (b.left + b.width / 2);
      const dy = a.top + a.height / 2 - (b.top + b.height / 2);
      const reach = (a.width + b.width) / 2;
      if (Math.hypot(dx, dy) < reach * 0.78) overlaps += 1;
    }
  }
  return {
    count: nodes.length,
    sizes: nodes.map((node) => node.size),
    allInside: nodes.every((node) => node.inside),
    allRound: nodes.every((node) => node.round),
    overlaps,
    top: nodes.slice(0, 5).map((node) => ({ name: node.name, meta: node.meta, size: node.size })),
  };
});
const statusEnd = await page.evaluate(() => (document.querySelector('#deepStatus') || {}).textContent || '');
console.log('status:', statusEnd.slice(0, 160));
for (const row of bubbles.top) console.log('  bubble:', row.size + 'px', '|', row.name.slice(0, 50), '|', row.meta);
const minSize = Math.min(...bubbles.sizes.filter(Boolean));
const maxSize = Math.max(...bubbles.sizes.filter(Boolean));
console.log('bubbles:', bubbles.count, '| sizes', minSize, '-', maxSize, '| inside', bubbles.allInside, '| round', bubbles.allRound, '| overlaps', bubbles.overlaps);

let started = false;
if (bubbles.count) {
  // A bubble is always drifting, so the glyph's click is dispatched straight
  // at the button (a finger stops the bubble on pointerdown; a scripted click
  // does not need to hit a moving target).
  await page.locator('#deepRows .bubble .bubble-dl').first().dispatchEvent('click');
  started = await page
    .waitForFunction(() => document.querySelectorAll('#activeRows .row-card').length > 0, null, { timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  const active = await page.evaluate(() => {
    const row = document.querySelector('#activeRows .row-card');
    return row ? row.innerText.replace(/\n+/g, ' | ').slice(0, 160) : '';
  });
  console.log('download from the bubble:', started ? active : 'did not start');
  if (started) {
    await page.click('#activeRows .row-card .cancel').catch(() => {});
    await page.waitForTimeout(600);
  }
}
console.log('page errors:', errors.length, errors.join(' ; '));
const pass =
  layout.pill && layout.pillInside && layout.dockHidden && layout.panels === 0 && !layout.overflow &&
  bubbles.count > 0 && bubbles.allInside && bubbles.allRound && bubbles.overlaps === 0 &&
  minSize > 0 && maxSize - minSize >= 10 && started && errors.length === 0;
console.log(pass ? 'deep search ok' : 'deep search FAILED');
await context.close();
await browser.close();
process.exit(pass ? 0 : 1);
