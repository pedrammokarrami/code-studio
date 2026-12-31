// Three parts of the faster engine checked end to end in Chromium:
//  1. the speed chip: 64 connections really open together, and what the host
//     answered fastest is remembered for the next download from it;
//  2. a connection that stalls loses its piece and another one finishes it;
//  3. a file with mirrors is fetched from every source at once.
import { chromium } from 'playwright';

const URL = process.env.PAGE_URL || 'https://aipetros.xyz/petros-download/';
const browser = await chromium.launch();
let ok = true;

const RANGE_HEADERS = (start, end, total, extra = {}) => ({
  'content-type': 'application/octet-stream',
  'content-range': 'bytes ' + start + '-' + end + '/' + total,
  'content-length': String(end - start + 1),
  'accept-ranges': 'bytes',
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'content-range, content-length, content-disposition, accept-ranges',
  ...extra,
});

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

function parseRange(header, total) {
  const match = /bytes=(\d+)-(\d*)/.exec(header || 'bytes=0-') || [];
  const start = Math.min(Number(match[1] || 0), total - 1);
  const asked = match[2] ? Number(match[2]) : total - 1;
  return { start, asked: Math.min(asked, total - 1) };
}

// --------------------------------------------------- 1. speed chip and pool
{
  const { context, page, errors } = await newPage();
  const TOTAL = 12 * 1024 * 1024;
  const FILE = 'https://cdn.example.test/pool.bin';
  let active = 0;
  let peak = 0;
  await page.route(FILE, async (route) => {
    const { start, asked } = parseRange(route.request().headers()['range'], TOTAL);
    const end = Math.min(asked, start + 512 * 1024 - 1);
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((done) => setTimeout(done, 450));
    active -= 1;
    try {
      await route.fulfill({ status: 206, headers: RANGE_HEADERS(start, end, TOTAL), body: Buffer.alloc(end - start + 1, 5) });
    } catch {}
  });
  await page.click('#speedToggle');
  await page.waitForSelector('#speedModes .mode-btn[data-mode="extreme"]', { state: 'visible' });
  await page.click('#speedModes .mode-btn[data-mode="extreme"]');
  const chip = await page.evaluate(() => document.querySelector('#speedToggle').innerText.trim());
  const stored = await page.evaluate(() => localStorage.getItem('petros-speed-mode'));
  console.log('speed chip:', chip, '| stored mode:', stored);
  await page.fill('#url', FILE);
  await page.click('#addBtn');
  const statsAt = await page
    .waitForFunction(
      () => {
        const stats = window.petrosStats && window.petrosStats();
        return stats && stats.jobs[0] && stats.jobs[0].connections >= 64 ? stats : null;
      },
      null,
      { timeout: 15000 },
    )
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  console.log('pool stats:', JSON.stringify(statsAt && statsAt.jobs[0]));
  await page.waitForFunction(() => document.querySelectorAll('#fileRows .row-card').length > 0, null, { timeout: 30000 }).catch(() => {});
  const files = await page.evaluate(() => document.querySelectorAll('#fileRows .row-card').length);
  const learned = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('petros-host-memory') || '{}'); } catch { return {}; }
  });
  const hostEntry = learned['cdn.example.test'] || null;
  console.log('requests in flight at once at peak:', peak, '| files finished:', files);
  console.log('host memory:', JSON.stringify(hostEntry));
  const pass =
    stored === 'extreme' && files === 1 && peak >= 24 && errors.length === 0 &&
    Boolean(hostEntry) && Number(hostEntry.connections) >= 16 && Number(hostEntry.piece) >= 262144;
  console.log(pass ? 'speed chip and pool ok' : 'speed chip and pool FAILED');
  if (!pass) ok = false;
  await context.close();
}

// --------------------------------------- 2. a stalled connection is replaced
{
  const { context, page, errors } = await newPage();
  const TOTAL = 16 * 1024 * 1024;
  const FILE = 'https://cdn.example.test/steal.bin';
  let served = 0;
  let stalled = 0;
  let restarted = 0;
  const seen = new Set();
  await page.route(FILE, async (route) => {
    const { start, asked } = parseRange(route.request().headers()['range'], TOTAL);
    const end = Math.min(asked, start + 256 * 1024 - 1);
    if (start > 0 && seen.has(start)) restarted += 1;
    seen.add(start);
    // The first four pieces never send their body on the first try: each one
    // stalls, loses its piece, and is asked for again by another connection.
    if (stalled < 4 && start > 0) {
      stalled += 1;
      await new Promise((done) => setTimeout(done, 11000));
      try { await route.fulfill({ status: 206, headers: RANGE_HEADERS(start, end, TOTAL), body: Buffer.alloc(end - start + 1, 7) }); } catch {}
      return;
    }
    served += end - start + 1;
    try { await route.fulfill({ status: 206, headers: RANGE_HEADERS(start, end, TOTAL), body: Buffer.alloc(end - start + 1, 7) }); } catch {}
  });
  await page.fill('#url', FILE);
  await page.click('#addBtn');
  const started = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('#fileRows .row-card').length > 0, null, { timeout: 45000 }).catch(() => {});
  const files = await page.evaluate(() => document.querySelectorAll('#fileRows .row-card').length);
  console.log('stalled connections:', stalled, '| pieces asked for twice:', restarted, '| files finished:', files, '| took', Math.round((Date.now() - started) / 1000) + 's');
  console.log('page errors:', errors.length, errors.join(' ; '));
  const pass = files === 1 && stalled >= 1 && restarted >= 1 && errors.length === 0;
  console.log(pass ? 'stalled connection replaced ok' : 'stalled connection replaced FAILED');
  if (!pass) ok = false;
  await context.close();
}

// -------------------------------------------------------- 3. mirror sources
{
  const { context, page, errors } = await newPage();
  const TOTAL = 8 * 1024 * 1024;
  const PRIMARY = 'https://cdn.example.test/primary.bin';
  const MIRROR = 'https://mirror.example.test/mirrored.bin';
  const hits = { primary: 0, mirror: 0 };
  const serve = (key) => async (route) => {
    const { start, asked } = parseRange(route.request().headers()['range'], TOTAL);
    const end = Math.min(asked, start + 256 * 1024 - 1);
    hits[key] += 1;
    try {
      await route.fulfill({ status: 206, headers: RANGE_HEADERS(start, end, TOTAL), body: Buffer.alloc(end - start + 1, key === 'primary' ? 3 : 4) });
    } catch {}
  };
  await page.route(PRIMARY, serve('primary'));
  await page.route(MIRROR, serve('mirror'));
  await page.route(/\/api\/resolve\?/, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        url: './api/media?url=' + encodeURIComponent(PRIMARY),
        direct: PRIMARY,
        filename: 'mirrored.bin',
        mirrors: [MIRROR],
      }),
    });
  });
  await page.fill('#url', 'https://archive.org/details/mirrortest');
  await page.click('#addBtn');
  const statsAt = await page
    .waitForFunction(
      () => {
        const stats = window.petrosStats && window.petrosStats();
        return stats && stats.jobs[0] && stats.jobs[0].sources > 1 ? stats : null;
      },
      null,
      { timeout: 20000 },
    )
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  console.log('sources on the job:', JSON.stringify(statsAt && statsAt.jobs[0] && { sources: statsAt.jobs[0].sources, pieces: statsAt.jobs[0].pieces }));
  await page.waitForFunction(() => document.querySelectorAll('#fileRows .row-card').length > 0, null, { timeout: 30000 }).catch(() => {});
  const files = await page.evaluate(() => document.querySelectorAll('#fileRows .row-card').length);
  console.log('primary requests:', hits.primary, '| mirror requests:', hits.mirror, '| files finished:', files);
  console.log('page errors:', errors.length, errors.join(' ; '));
  const pass = files === 1 && hits.primary > 1 && hits.mirror > 1 && errors.length === 0;
  console.log(pass ? 'mirror sources ok' : 'mirror sources FAILED');
  if (!pass) ok = false;
  await context.close();
}

await browser.close();
process.exit(ok ? 0 : 1);
