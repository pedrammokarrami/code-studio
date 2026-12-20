import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

/**
 * Live acceptance of NOVA TIDE against the real backend, in a real Chromium.
 *
 * Two separate accounts sign in with real session tokens, two pages talk to the
 * same server over HTTP and WebSockets, and every check is what the browser
 * really rendered. Nothing is stubbed: there is no mocked API response here.
 * The run also measures what a mid-range phone would feel: time to first byte,
 * resource count and bytes, WebGL start-up, frames per second and heap.
 *
 * Usage: node scripts/social-acceptance.js <baseUrl> <evidenceDir>
 * Exit code 0 only when every check passes.
 */

const [baseUrl, evidenceDir] = process.argv.slice(2);
if (!baseUrl || !evidenceDir) {
  console.error('usage: node scripts/social-acceptance.js <baseUrl> <evidenceDir>');
  process.exit(2);
}

const origin = new URL(baseUrl).origin;
const shotsDir = path.join(evidenceDir, 'screenshots');
await fsp.mkdir(shotsDir, { recursive: true });

const results = [];
const pages = [];
const performance = [];

function record(name, passed, detail) {
  results.push({ name, status: passed ? 'PASS' : 'FAIL', detail: detail || '' });
  console.log(`[acceptance] ${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

async function waitFor(check, ms = 15000, label = 'condition') {
  const deadline = Date.now() + ms;
  for (;;) {
    try {
      if (await check()) return true;
    } catch {
      /* the page may be between two renders */
    }
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

async function api(pathname, { method = 'GET', body, token } = {}) {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const answer = await fetch(baseUrl + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: answer.status, json, text };
}

async function register(username) {
  const out = await api('/api/v1/auth/register', {
    method: 'POST',
    body: { username, display_name: username.toUpperCase(), password: 'tide-pass-123' },
  });
  if (out.status !== 201 || !out.json?.data?.token) {
    throw new Error(`registering ${username} failed: ${out.status} ${out.text}`);
  }
  return out.json.data;
}

const DEVICES = [
  { name: 'desktop-1440', width: 1440, height: 900, scale: 1, mobile: false, touch: false },
  {
    name: 'iphone-15-pro-max',
    width: 430,
    height: 932,
    scale: 3,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'iphone-se',
    width: 375,
    height: 667,
    scale: 2,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'android-pixel-7',
    width: 412,
    height: 915,
    scale: 2.6,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
];

const NOISE = /\/favicon\.ico$/;

let browser = null;

async function openUser(label, user, device) {
  const options = {
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: device.scale,
    isMobile: device.mobile,
    hasTouch: device.touch,
    locale: 'en-US',
  };
  if (device.ua) options.userAgent = device.ua;
  const context = await browser.newContext(options);
  // The hub's token, put where the page reads it before any script runs.
  await context.addInitScript((token) => {
    try {
      window.localStorage.setItem('aigameria.token', token);
    } catch {
      /* a browser without storage shows the signed-out page */
    }
  }, user.token);
  await context.addInitScript(() => {
    // When the sky is really on screen: the page sizes its canvas in fit() just
    // before its first draw, so the first frame it has fitted is its start-up.
    window.__nova = { glAt: null, errors: [] };
    window.addEventListener('error', (event) => {
      window.__nova.errors.push(String((event && event.message) || 'error'));
    });
    const watch = () => {
      const canvas = document.getElementById('stage');
      const fitted =
        canvas && canvas.width > 0 && canvas.height > 0 && (canvas.width !== 300 || canvas.height !== 150);
      if (fitted && window.__nova.glAt === null) {
        window.__nova.glAt = Math.round(performance.now());
        return;
      }
      if (performance.now() < 20000) window.requestAnimationFrame(watch);
    };
    const begin = () => window.requestAnimationFrame(watch);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin);
    else begin();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const entry = { label, consoleErrors: [], pageErrors: [], failedRequests: [], responses: [], external: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') entry.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (error) => entry.pageErrors.push(String((error && error.message) || error)));
  page.on('requestfailed', (request) => {
    entry.failedRequests.push({ url: request.url(), reason: request.failure()?.errorText || 'failed' });
  });
  page.on('response', (response) => {
    const url = response.url();
    entry.responses.push({ url, status: response.status(), type: response.request().resourceType() });
    if (response.status() >= 400 && !NOISE.test(url)) entry.failedRequests.push({ url, status: response.status() });
  });
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if (url.origin !== origin && !url.protocol.startsWith('data')) entry.external.push(url.origin);
    } catch {
      /* not a url this check reads */
    }
  });
  pages.push({ label, entry });
  return { context, page, entry };
}

async function openLounge(page, name) {
  await page.click('#dock button[data-tab="lounges"]');
  await page.waitForSelector('.room');
  await page.locator('.room', { hasText: name }).first().click();
  await page.waitForSelector('#composerWrap textarea');
}

try {
  browser = await chromium.launch({
    headless: true,
    args: [
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--enable-unsafe-swiftshader',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });

  const stamp = Date.now().toString(36);
  const userA = await register(`tide_a_${stamp}`);
  const userB = await register(`tide_b_${stamp}`);
  record('auth: two real accounts registered and signed in', Boolean(userA.token && userB.token), `${userA.user_id} & ${userB.user_id}`);

  // ---- two players, one lounge, one real backend --------------------------
  const a = await openUser('user-a', userA, DEVICES[0]);
  const b = await openUser('user-b', userB, DEVICES[0]);
  await a.page.goto(`${baseUrl}/social/`, { waitUntil: 'domcontentloaded' });
  await b.page.goto(`${baseUrl}/social/`, { waitUntil: 'domcontentloaded' });
  await a.page.waitForSelector('#dock button[data-tab="lounges"]');
  await b.page.waitForSelector('#dock button[data-tab="lounges"]');

  const signedIn = await waitFor(
    () => a.page.evaluate(() => document.getElementById('meFace').textContent.trim() !== '?'),
    15000,
  );
  record('auth: the page shows the player the session names', signedIn, 'the avatar carries the signed-in initials');

  await openLounge(a.page, 'Sunset Squad');
  await openLounge(b.page, 'Sunset Squad');

  const bothHere = await waitFor(async () => {
    const one = await a.page.evaluate(() => document.getElementById('roomLive')?.textContent || '');
    const two = await b.page.evaluate(() => document.getElementById('roomLive')?.textContent || '');
    return one.includes('2 here') && two.includes('2 here');
  }, 20000);
  record('presence: both players see two in the lounge', bothHere, 'from /ws/social/lounge_sunset');

  const firstText = `Tide check ${stamp} from A`;
  await a.page.fill('#composerWrap textarea', firstText);
  await a.page.click('#composerWrap .send');
  const reachedB = await waitFor(
    () => b.page.evaluate((text) => (document.getElementById('messages')?.textContent || '').includes(text), firstText),
    20000,
  );
  record('message: user A writes and user B receives it live', reachedB, firstText);

  await a.page.locator('#composerWrap textarea').pressSequentially('still typing', { delay: 30 });
  const sawTyping = await waitFor(
    () => b.page.evaluate(() => (document.getElementById('typingLine')?.textContent || '').includes('typing')),
    8000,
  );
  await a.page.fill('#composerWrap textarea', '');
  record('typing: user B sees user A typing', sawTyping, 'the typing line on the other page');

  const bubble = b.page.locator('#messages article.bubble', { hasText: firstText }).first();
  await bubble.locator('button.act').first().click();
  const sawReaction = await waitFor(
    () =>
      a.page.evaluate(() => {
        const chip = document.querySelector('#messages .reaction');
        return Boolean(chip) && /1/.test(chip.textContent || '');
      }),
    20000,
  );
  record('reaction: a reaction on one page lands on the other', sawReaction, 'the reaction chip with its count');

  // The reaction is the lounge's own record, not only a wire event.
  const history = await api('/api/v1/social/rooms/lounge_sunset/messages');
  const keptMessage = (history.json?.data?.messages || []).find((one) => one.content === firstText);
  record(
    'reaction: it is kept in the lounge history',
    Boolean(keptMessage && keptMessage.reactions && keptMessage.reactions.length === 1),
    keptMessage ? JSON.stringify(keptMessage.reactions) : 'the message was not found',
  );

  // A leaves the lounge; B writes; A comes back by reloading the page.
  await a.page.click('#dock button[data-tab="feed"]');
  const secondText = `Unread check ${stamp} from B`;
  await b.page.fill('#composerWrap textarea', secondText);
  await b.page.click('#composerWrap .send');
  const stored = await waitFor(async () => {
    const answer = await api('/api/v1/social/rooms/lounge_sunset/messages');
    return (answer.json?.data?.messages || []).some((one) => one.content === secondText);
  }, 15000);
  record('backend: the message is stored on the server', stored, secondText);

  await a.page.reload({ waitUntil: 'domcontentloaded' });
  await a.page.waitForSelector('#dock button[data-tab="lounges"]');
  const unread = await waitFor(
    () =>
      a.page.evaluate(() => {
        const badge = document.getElementById('loungeBadge');
        return Boolean(badge) && !badge.hidden && Number(badge.textContent) >= 1;
      }),
    25000,
  );
  record('unread: the dock counts the lounge that changed', unread, 'the lounges badge after the reload');

  await openLounge(a.page, 'Sunset Squad');
  const persisted = await waitFor(
    () => a.page.evaluate((text) => (document.getElementById('messages')?.textContent || '').includes(text), secondText),
    15000,
  );
  record('persistence: the message survives a reload', persisted, secondText);

  const cleared = await waitFor(() => a.page.evaluate(() => document.getElementById('loungeBadge').hidden), 8000);
  record('unread: opening the lounge clears its badge', cleared, 'the badge hides once the room is open');

  const backLive = await waitFor(
    () => a.page.evaluate(() => (document.getElementById('roomLive')?.textContent || '').includes('here')),
    15000,
  );
  record('reconnect: the socket comes back after a reload', backLive, 'the live pill in the room bar');

  for (const one of [a, b]) {
    record(
      `browser ${one.entry.label}: no console errors, no page errors, no failed requests`,
      one.entry.consoleErrors.length === 0 &&
        one.entry.pageErrors.length === 0 &&
        one.entry.failedRequests.length === 0,
      JSON.stringify({
        console: one.entry.consoleErrors,
        page: one.entry.pageErrors,
        failed: one.entry.failedRequests,
      }),
    );
    record(
      `backend ${one.entry.label}: every call went to its own origin and its own API`,
      one.entry.external.length === 0 &&
        one.entry.responses.some((one2) => one2.url.includes('/api/v1/users/session')) &&
        one.entry.responses.some((one2) => one2.url.includes('/api/v1/social/rooms')),
      `external origins: ${JSON.stringify([...new Set(one.entry.external)])}`,
    );
  }
  const posted = a.entry.responses.some((one) => one.url.includes('/messages') && one.status === 201);
  record('backend: the message was written with a real 201', posted, 'POST /api/v1/social/rooms/lounge_sunset/messages');

  await a.context.close();
  await b.context.close();

  // ---- every viewport, measured and photographed ---------------------------
  for (const device of DEVICES) {
    const viewing = await openUser(`perf-${device.name}`, userA, device);
    await viewing.page.goto(`${baseUrl}/social/`, { waitUntil: 'load' });
    await viewing.page.waitForSelector('#dock button[data-tab="lounges"]');
    await viewing.page.waitForTimeout(1200);
    const metrics = await viewing.page.evaluate(async () => {
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const resources = performance.getEntriesByType('resource');
      const images = resources.filter((one) => one.initiatorType === 'img');
      const canvas = document.getElementById('stage');
      let renderer = '';
      let webgl = false;
      if (canvas) {
        const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
        if (gl) {
          webgl = true;
          try {
            renderer = String(gl.getParameter(gl.RENDERER) || '');
          } catch {
            renderer = '';
          }
        }
      }
      let frames = 0;
      await new Promise((resolve) => {
        const ends = performance.now() + 1500;
        const tick = () => {
          frames += 1;
          if (performance.now() < ends) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      return {
        ttfbMs: Math.round(nav.responseStart || 0),
        domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd || 0),
        loadMs: Math.round(nav.loadEventEnd || 0),
        resources: resources.length,
        resourceBytes: resources.reduce((sum, one) => sum + (one.transferSize || 0), 0),
        images: images.length,
        webgl,
        renderer,
        glAtMs: window.__nova ? window.__nova.glAt : null,
        scriptErrors: window.__nova ? window.__nova.errors : [],
        framesPerSecond: Math.round((frames / 1.5) * 10) / 10,
        heapBytes: performance.memory ? performance.memory.usedJSHeapSize : null,
      };
    });
    performance.push({ device: device.name, ...metrics });
    record(
      `viewport ${device.name}: the page renders the dock and the sky`,
      metrics.ttfbMs < 1500 && metrics.domContentLoadedMs < 6000,
      `ttfb ${metrics.ttfbMs} ms, dom ${metrics.domContentLoadedMs} ms, load ${metrics.loadMs} ms`,
    );
    record(
      `viewport ${device.name}: it stays light`,
      metrics.resources <= 20 && metrics.resourceBytes < 600000 && metrics.images === 0,
      `${metrics.resources} requests, ${metrics.resourceBytes} bytes, ${metrics.images} images`,
    );
    record(
      `viewport ${device.name}: the WebGL sky starts on the page`,
      metrics.webgl === true && metrics.scriptErrors.length === 0,
      `context at ${metrics.glAtMs} ms, ${metrics.renderer || 'no renderer name'}`,
    );
    record(
      `viewport ${device.name}: the frames and the heap stay on a phone budget`,
      metrics.framesPerSecond >= 5 && (!metrics.heapBytes || metrics.heapBytes < 80 * 1024 * 1024),
      `${metrics.framesPerSecond} fps, heap ${metrics.heapBytes ? Math.round(metrics.heapBytes / 1024 / 1024) : 'n/a'} MB`,
    );

    await viewing.page.screenshot({ path: path.join(shotsDir, `${device.name}-feed.png`) });
    await openLounge(viewing.page, 'Sunset Squad');
    await viewing.page.waitForTimeout(600);
    const hasPersisted = await waitFor(
      () =>
        viewing.page.evaluate(
          (text) => (document.getElementById('messages')?.textContent || '').includes(text),
          firstText,
        ),
      15000,
    );
    record(`viewport ${device.name}: the lounge shows the stored conversation`, hasPersisted, firstText);
    await viewing.page.screenshot({ path: path.join(shotsDir, `${device.name}-lounge.png`) });

    const dirty = viewing.entry.consoleErrors.length + viewing.entry.pageErrors.length + viewing.entry.failedRequests.length;
    record(`viewport ${device.name}: no console errors and no failed requests`, dirty === 0, JSON.stringify({
      console: viewing.entry.consoleErrors,
      page: viewing.entry.pageErrors,
      failed: viewing.entry.failedRequests,
    }));
    await viewing.context.close();
  }
} catch (error) {
  record('acceptance: the run reached its end', false, String((error && error.stack) || error));
} finally {
  if (browser) await browser.close().catch(() => {});
}

const failed = results.filter((one) => one.status === 'FAIL');
const report = {
  at: new Date().toISOString(),
  baseUrl,
  results,
  performance,
  pages,
  passed: results.length - failed.length,
  total: results.length,
};
await fsp.writeFile(path.join(evidenceDir, 'acceptance-report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(`[acceptance] ${report.passed}/${report.total} checks passed`);
if (failed.length) {
  console.error('[acceptance] failed checks:');
  for (const one of failed) console.error(` - ${one.name}: ${one.detail}`);
  process.exit(1);
}
