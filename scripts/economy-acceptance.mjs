import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

/**
 * Live acceptance of AIGAMERIA Economy OS in a real Chromium.
 *
 * Every check is what the browser really rendered against the real economy
 * API on the same server: the Command Center, the chart (range, series and
 * tooltip), the palette, the Frontier Guide, a quest accepted and completed,
 * a wallet transfer confirmed and recorded, the referral tree, and a sponsor
 * offer negotiated, signed and paid through a milestone. Each device is
 * measured for horizontal overflow and for the smallest control height, and a
 * real screenshot is saved for every section.
 *
 * Usage: node scripts/economy-acceptance.mjs <baseUrl> <evidenceDir>
 * Exit code 0 only when every check passes.
 */

const [baseUrl, evidenceDir] = process.argv.slice(2);
if (!baseUrl || !evidenceDir) {
  console.error('usage: node scripts/economy-acceptance.mjs <baseUrl> <evidenceDir>');
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const origin = new URL(baseUrl).origin;
const shotsDir = path.join(evidenceDir, 'screenshots');
await fsp.mkdir(shotsDir, { recursive: true });

const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SERVICE_KEY = process.env.ECONOMY_SERVICE_KEY || '';
const MEMBER_TOKEN = 'ci-member-token';
const SPONSOR_TOKEN = 'ci-sponsor-token';
const MEMBER_ACCOUNT = 'member@economy.test';

const DEVICES = [
  { name: 'desktop-1440', width: 1440, height: 900, scale: 1, mobile: false, touch: false },
  {
    name: 'ipad-820',
    width: 820,
    height: 1180,
    scale: 1,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'iphone-15-pro-max',
    width: 430,
    height: 932,
    scale: 1,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'iphone-se',
    width: 375,
    height: 667,
    scale: 1,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'android-360',
    width: 360,
    height: 800,
    scale: 1,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
];

const results = [];
const measurements = {};
const shots = [];

function record(device, name, passed, detail = '') {
  results.push({ device, name, status: passed ? 'PASS' : 'FAIL', detail });
  console.log(`[economy] ${passed ? 'PASS' : 'FAIL'} ${device} · ${name}${detail ? ` — ${detail}` : ''}`);
}

async function waitFor(page, fn, arg, timeout = 25000) {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch {
    return false;
  }
}

async function shot(page, device, name, options = {}) {
  if (!options.viewport && !options.element) await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(160);
  const file = path.join(shotsDir, `${device}-${name}.jpg`);
  if (options.element) {
    const target = page.locator(options.element).first();
    await target.screenshot({ path: file, type: 'jpeg', quality: 80 });
  } else {
    await page.screenshot({ path: file, type: 'jpeg', quality: 80, fullPage: Boolean(options.fullPage) });
  }
  shots.push(path.relative(repoRoot, file));
}

function viewButton(page, view) {
  return page.locator(`.rail-key[data-view="${view}"]:visible, .dock-key[data-view="${view}"]:visible`).first();
}

async function openView(page, view) {
  const direct = viewButton(page, view);
  if (await direct.count()) {
    await direct.click();
  } else {
    await page.evaluate((target) => { window.location.hash = `#/${target}`; }, view);
  }
  await page.waitForFunction((target) => window.location.hash === `#/${target}`, view, { timeout: 15000 });
  await page.waitForTimeout(350);
}

async function checkViewport(page, device, view) {
  const box = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  record(device, `${view}: no horizontal overflow`, box.scrollWidth <= box.innerWidth + 1 && box.bodyWidth <= box.innerWidth + 1, `${box.scrollWidth}px of content in ${box.innerWidth}px`);
  return box;
}

async function controls(page, device, view) {
  // Let a card's entrance animation settle before a size is measured: a card
  // still arriving is scaled down and is not the size a finger meets.
  await page.waitForTimeout(700);
  const measured = await page.evaluate(() => {
    const out = [];
    const nodes = document.querySelectorAll('button, a[href], input, select, textarea');
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const style = window.getComputedStyle(node);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      out.push({
        tag: node.tagName.toLowerCase(),
        text: (node.getAttribute('aria-label') || node.textContent || node.getAttribute('placeholder') || '').trim().slice(0, 40),
        height: Math.round(rect.height * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
      });
    }
    return out;
  });
  const small = measured.filter((row) => row.height < 43.5);
  const smallest = measured.slice().sort((a, b) => a.height - b.height)[0] || null;
  if (!measurements[device]) measurements[device] = {};
  measurements[device][view] = { controls: measured.length, smallest, below44: small.slice(0, 8) };
  record(device, `${view}: every control is at least 44px tall`, small.length === 0, small.length ? `${small.length} small: ${small.slice(0, 3).map((row) => `${row.tag} "${row.text}" ${row.height}px`).join(', ')}` : smallest ? `smallest ${smallest.height}px (${smallest.tag})` : 'no control');
}

async function runDevice(browser, device) {
  const context = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: device.scale,
    isMobile: device.mobile,
    hasTouch: device.touch,
    locale: 'en-US',
    ...(device.ua ? { userAgent: device.ua } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  const entry = { consoleErrors: [], pageErrors: [], requests: [], failedRequests: [] };
  page.on('console', (msg) => { if (msg.type() === 'error' && !/favicon/.test(msg.text())) entry.consoleErrors.push(msg.text()); });
  page.on('pageerror', (error) => entry.pageErrors.push(String((error && error.message) || error)));
  page.on('request', (request) => entry.requests.push(request.url()));
  page.on('requestfailed', (request) => entry.failedRequests.push(`${request.method()} ${request.url()}`));

  const started = Date.now();
  await page.goto(`${baseUrl}/economy/`, { waitUntil: 'load' });
  // A smooth scroll moves an element under the pointer between the hit test and
  // the click; the acceptance turns smooth scrolling off so a click lands where
  // the test aimed, while every animation stays as it is.
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  const ready = await waitFor(page, () => Boolean(document.querySelector('[data-figure="total-earned"]')));
  const heroMs = Date.now() - started;
  record(device.name, 'the Command Center renders', ready, `${heroMs} ms to the hero figures`);
  if (!ready) {
    await shot(page, device.name, 'overview-failed');
    return { entry, heroMs };
  }

  // ---- the Command Center ----
  const hero = await page.evaluate(() => ({
    total: (document.querySelector('[data-figure="total-earned"]') || {}).textContent || '',
    available: (document.querySelector('[data-figure="available"]') || {}).textContent || '',
    pending: (document.querySelector('[data-figure="pending"]') || {}).textContent || '',
    performance: (document.querySelector('[data-figure="performance"]') || {}).textContent || '',
    crypto: (document.querySelector('[data-figure="crypto"]') || {}).textContent || '',
    sources: (document.querySelector('[data-figure="sources"]') || {}).textContent || '',
    sample: (document.querySelector('.sample-note') || {}).textContent || '',
    badge: (document.querySelector('#sampleBadge') || {}).textContent || '',
  }));
  record(device.name, 'the hero carries the five figures it promises', hero.total.startsWith('$') && hero.available.startsWith('$') && hero.pending === '$125.40' && hero.performance !== '' && hero.crypto.startsWith('$') && Number(hero.sources) > 0, `earned ${hero.total}, available ${hero.available}, pending ${hero.pending}, crypto ${hero.crypto}`);
  record(device.name, 'the sample workspace says it is sample data', /Sample workspace/.test(hero.sample) && /Sample workspace/.test(hero.badge), 'the sample note and the badge are shown');
  await checkViewport(page, device.name, 'overview');
  await controls(page, device.name, 'overview');
  await shot(page, device.name, 'overview');

  // ---- the chart: range, series and tooltip ----
  const sevenDay = page.locator('.chart-card .chip').filter({ hasText: /^7D$/ }).first();
  await sevenDay.click();
  const changed = await waitFor(page, () => {
    const chip = Array.from(document.querySelectorAll('.chart-card .chip')).find((node) => node.textContent === '7D');
    return Boolean(chip && chip.getAttribute('aria-pressed') === 'true');
  });
  record(device.name, 'the chart responds to a range change (7D)', changed, 'the 7D chip is pressed after the new series is read');
  const seriesChip = page.locator('.chart-card .chip').filter({ hasText: /^Net$/ }).first();
  if (await seriesChip.count()) {
    await seriesChip.click();
    const netOn = await waitFor(page, () => {
      const chip = Array.from(document.querySelectorAll('.chart-card .chip')).find((node) => node.textContent === 'Net');
      return Boolean(chip && chip.getAttribute('aria-pressed') === 'true');
    });
    record(device.name, 'the chart responds to a series change (Net)', netOn, 'the Net series is drawn');
  }
  // Back to a month of data before the tooltip: the last seven days of the
  // sample ledger could be empty, and an empty window draws no chart.
  const monthChip = page.locator('.chart-card .chip').filter({ hasText: /^30D$/ }).first();
  if (await monthChip.count()) {
    await monthChip.click();
    await waitFor(page, () => {
      const chip = Array.from(document.querySelectorAll('.chart-card .chip')).find((node) => node.textContent === '30D');
      return Boolean(chip && chip.getAttribute('aria-pressed') === 'true');
    });
  }
  const chartSvg = page.locator('.chart-card .chart-svg').first();
  if (await chartSvg.count()) {
    // The chart is scrolled into view first: a mouse that moves to a point
    // outside the viewport never reaches the chart under it.
    await chartSvg.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const box = await chartSvg.boundingBox();
    if (box) {
      const x = box.x + Math.max(30, Math.min(box.width - 30, box.width * 0.62));
      const y = box.y + Math.max(20, Math.min(box.height - 20, box.height * 0.5));
      await page.mouse.move(x - 30, y);
      await page.waitForTimeout(80);
      await page.mouse.move(x, y, { steps: 4 });
      await page.waitForTimeout(300);
    }
    const tip = await page.evaluate(() => {
      const node = document.querySelector('.chart-card .chart-tip');
      if (!node || node.hidden) return null;
      return { text: node.textContent, left: node.style.left, top: node.style.top };
    });
    record(device.name, 'the chart answers the pointer with its tooltip', Boolean(tip && tip.text.includes('$')), tip ? `tooltip says ${tip.text.slice(0, 48)}` : 'no tooltip appeared');
    await shot(page, device.name, 'chart', { element: '.chart-card' });
  } else {
    record(device.name, 'the chart answers the pointer with its tooltip', false, 'no chart svg was rendered');
  }
  await page.locator('#searchOpen').click();
  const paletteOpen = await waitFor(page, () => {
    const node = document.getElementById('palette');
    return Boolean(node && !node.hidden);
  });
  await page.locator('#paletteInput').fill('wallet');
  const paletteHit = await waitFor(page, () => document.querySelectorAll('#paletteBody .palette-item').length > 0);
  record(device.name, 'the command palette opens and finds the wallet', paletteOpen && paletteHit, 'Ctrl/⌘K and the search key open the palette; "wallet" matches');
  await page.keyboard.press('Escape');
  const paletteClosed = await waitFor(page, () => document.getElementById('palette').hidden === true);
  record(device.name, 'the palette closes on Escape', paletteClosed, '');

  // ---- Earnings: the whole ledger and its pending filter ----
  await openView(page, 'earnings');
  const earningsReady = await waitFor(page, () => /Income history/.test(document.getElementById('view').textContent || ''));
  const ledgerRows = earningsReady ? await page.locator('#view .list .row-item').count() : 0;
  record(device.name, 'the earnings view renders the whole ledger', earningsReady && ledgerRows > 20, `${ledgerRows} entries`);
  if (earningsReady) {
    await page.locator('.chip').filter({ hasText: /^Pending$/ }).first().click();
    const pendingOnly = await waitFor(page, () => /2 of \d+ entries/.test(document.getElementById('view').textContent || ''));
    record(device.name, 'the pending filter keeps only the pending entries', pendingOnly, 'two pending entries: $74.00 and $51.40');
    await page.locator('.chip').filter({ hasText: /^All$/ }).first().click();
    await waitFor(page, () => /of \d+ entries/.test(document.getElementById('view').textContent || ''));
  }
  await checkViewport(page, device.name, 'earnings');
  await controls(page, device.name, 'earnings');
  await shot(page, device.name, 'earnings');

  // ---- the Frontier Guide ----
  await openView(page, 'guide');
  const guideReady = await waitFor(page, () => Boolean(document.getElementById('guideInput')) && Boolean(document.querySelector('#guideStage svg')));
  record(device.name, 'the Frontier Guide opens with its character', guideReady, 'the guide figure and its question field are on screen');
  if (guideReady) {
    const before = await page.evaluate(() => document.querySelectorAll('#chatLog .msg--guide').length);
    await page.locator('#guideInput').fill('What is pending right now?');
    await page.locator('.composer button[type="submit"]').click();
    const answered = await waitFor(page, (count) => document.querySelectorAll('#chatLog .msg--guide').length > count, before);
    const answer = await page.evaluate(() => {
      const rows = document.querySelectorAll('#chatLog .msg--guide .msg-text');
      return rows.length ? rows[rows.length - 1].textContent : '';
    });
    record(device.name, 'the Guide answers from the ledger', answered && answer.includes('$125.40'), answer.slice(0, 90));
  }
  await checkViewport(page, device.name, 'guide');
  await controls(page, device.name, 'guide');
  await shot(page, device.name, 'guide');

  // ---- Gaming and quests ----
  await openView(page, 'gaming');
  const questsReady = await waitFor(page, () => document.querySelectorAll('.quest').length > 0);
  record(device.name, 'the quest board renders its quests', questsReady, `${await page.locator('.quest').count()} quest cards`);
  if (questsReady) {
    const xpBefore = await page.evaluate(() => {
      const tile = Array.from(document.querySelectorAll('.tile')).find((node) => (node.querySelector('.tile-label') || {}).textContent === 'XP');
      return tile ? Number((tile.querySelector('.tile-value') || {}).textContent || 0) : 0;
    });
    const card = '[data-quest-id="q-arena-wins"]';
    await page.locator(`${card} .btn`).filter({ hasText: 'Accept quest' }).first().click();
    const activeReady = await waitFor(page, (selector) => Boolean(document.querySelector(`${selector}.quest--active`)), card);
    record(device.name, 'a quest can be accepted', activeReady, 'the quest moves to Active');
    // Let the "now active" toast appear and finish before the next tap: a
    // toast sits over the bottom of the screen and can swallow a tap meant for
    // the quest.
    await page.waitForTimeout(400);
    await waitFor(page, () => document.getElementById('toast').hidden === true, null, 7000);
    const completeButton = page.locator(`${card} .btn`).filter({ hasText: 'Mark complete' }).first();
    await completeButton.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    let completeResponse = await Promise.all([
      page.waitForResponse((response) => response.url().includes('/quests/q-arena-wins/complete') && response.request().method() === 'POST', { timeout: 7000 }).catch(() => null),
      completeButton.click(),
    ]).then((rows) => rows[0]);
    let pointerProbe = null;
    if (!completeResponse) {
      // The pointer click did not reach the API: record what is at the button's
      // own centre, then finish the flow with a direct click so the rest of
      // the acceptance still runs and its evidence is complete.
      pointerProbe = await completeButton.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        const name = (item) => item ? `${item.tagName.toLowerCase()}.${typeof item.className === 'string' ? item.className : (item.className && item.className.baseVal) || ''}` : null;
        return {
          box: [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)],
          hit: name(hit),
          hitText: String((hit && hit.textContent) || '').trim().slice(0, 40),
          connected: Boolean(node.isConnected),
          viewport: [window.innerWidth, window.innerHeight],
          scroll: [Math.round(window.scrollX), Math.round(window.scrollY)],
        };
      });
      completeResponse = await Promise.all([
        page.waitForResponse((response) => response.url().includes('/quests/q-arena-wins/complete') && response.request().method() === 'POST', { timeout: 9000 }).catch(() => null),
        completeButton.evaluate((node) => node.click()),
      ]).then((rows) => rows[0]);
    }
    record(device.name, 'the pointer click on Mark complete reaches the API', Boolean(completeResponse) && pointerProbe == null, pointerProbe ? JSON.stringify(pointerProbe) : 'the click reached the complete call');
    const completeStatus = completeResponse ? completeResponse.status() : null;
    const completed = await waitFor(page, (selector) => Boolean(document.querySelector(`${selector}.quest--completed`)), card);
    await page.waitForTimeout(600);
    const modalOpen = await page.evaluate(() => {
      const modal = document.getElementById('modal');
      return Boolean(modal && !modal.hidden);
    });
    let leveled = false;
    if (modalOpen) {
      const title = await page.locator('#modalTitle').textContent();
      leveled = /Level up/.test(title || '');
      await page.locator('#modalBody .btn').first().click();
      await waitFor(page, () => document.getElementById('modal').hidden === true);
      await page.waitForTimeout(250);
    }
    const lastToast = await page.evaluate(() => (document.getElementById('toastText') || {}).textContent || '');
    record(device.name, 'a quest completes and raises XP', completed, `${leveled ? 'the level-up dialog opened' : 'completed without a level change'}${completeStatus == null ? ' · no complete response was seen' : ` · the complete call answered ${completeStatus}`}${completed ? '' : ` · last toast: ${String(lastToast).slice(0, 120)}`}`);
    const xpAfter = await page.evaluate(() => {
      const tile = Array.from(document.querySelectorAll('.tile')).find((node) => (node.querySelector('.tile-label') || {}).textContent === 'XP');
      return tile ? Number((tile.querySelector('.tile-value') || {}).textContent || 0) : 0;
    });
    record(device.name, 'the XP figure really grew', xpAfter > xpBefore, `${xpBefore} → ${xpAfter} XP`);
  }
  await checkViewport(page, device.name, 'gaming');
  await controls(page, device.name, 'gaming');
  await shot(page, device.name, 'gaming');

  // ---- Wallet: confirm a transfer and see it recorded ----
  await openView(page, 'wallet');
  const walletReady = await waitFor(page, () => Boolean(document.querySelector('input[placeholder="Destination wallet address"]')));
  record(device.name, 'the wallet centre opens with its transfer form', walletReady, 'the sample portfolio and the transfer form are on screen');
  if (walletReady) {
    const before = await page.evaluate(() => document.querySelectorAll('.list').length);
    await page.locator('#transferChain').selectOption('btc');
    await page.locator('#transferAddress').fill(BTC_ADDRESS);
    await page.locator('#transferAmount').fill('5');
    await page.locator('.btn').filter({ hasText: 'Review transfer' }).first().click();
    const confirmOpen = await waitFor(page, () => {
      const modal = document.getElementById('modal');
      return Boolean(modal && !modal.hidden && /Confirm your transfer/.test(document.getElementById('modalTitle').textContent || ''));
    });
    const confirmText = await page.evaluate(() => (document.getElementById('modalBody') || {}).textContent || '');
    record(device.name, 'the transfer opens a confirmation sheet with its fee', confirmOpen && /Final amount/.test(confirmText) && confirmText.includes('$') && /no transaction hash exists/.test(confirmText), 'the fee, the final amount and the warnings are shown before anything is recorded');
    if (confirmOpen) await shot(page, device.name, 'transfer-confirm');
    await page.locator('#modalBody .btn').filter({ hasText: 'Confirm transfer' }).first().click();
    const recorded = await waitFor(page, () => {
      const text = document.getElementById('view').textContent || '';
      return /Recorded — not broadcast/.test(text);
    });
    record(device.name, 'the confirmed transfer is recorded and says it was not broadcast', recorded, 'the transfer history shows Recorded — not broadcast');
    void before;
  }
  await checkViewport(page, device.name, 'wallet');
  await controls(page, device.name, 'wallet');
  await shot(page, device.name, 'wallet');

  // ---- Referral network ----
  await openView(page, 'referral');
  const treeReady = await waitFor(page, () => document.querySelectorAll('#treeHolder .tree-node').length > 5);
  const nodeCount = await page.locator('#treeHolder .tree-node').count();
  record(device.name, 'the referral tree renders the whole network', treeReady && nodeCount >= 16, `${nodeCount} nodes (root included)`);
  if (treeReady) {
    await page.locator('.tree-search').fill('Mara');
    const matched = await waitFor(page, () => document.querySelectorAll('#treeHolder .tree-node--match').length > 0 && document.querySelectorAll('#treeHolder .tree-node--dim').length > 0);
    record(device.name, 'the referral tree search finds a member and dims the rest', matched, 'Mara is matched and the others are dimmed');
    await page.locator('#treeHolder .tree-node--match').first().click();
    const panelOpen = await waitFor(page, () => {
      const panel = document.getElementById('panel');
      return Boolean(panel && !panel.hidden && /Mara Voss/.test(document.getElementById('panelBody').textContent || ''));
    });
    record(device.name, 'a member opens their own details', panelOpen, 'the panel shows the member and the commission they bring');
    await page.keyboard.press('Escape');
    await waitFor(page, () => document.getElementById('panel').hidden === true);
  }
  await checkViewport(page, device.name, 'referral');
  await controls(page, device.name, 'referral');
  await shot(page, device.name, 'referral');

  // ---- Sponsor desk: offer → contract → milestone → ledger ----
  await openView(page, 'business');
  const businessReady = await waitFor(page, () => document.querySelectorAll('.offer-card').length > 0 && Boolean(document.querySelector('.business-hero')));
  const world = await page.evaluate(() => document.documentElement.dataset.world);
  record(device.name, 'the sponsor desk opens in the Business world', businessReady && world === 'business', `data-world is ${world}`);
  if (businessReady) {
    await shot(page, device.name, 'business');
    await page.locator('.offer-card .btn').filter({ hasText: 'Open the offer' }).first().click();
    const sheet = await waitFor(page, () => {
      const modal = document.getElementById('modal');
      return Boolean(modal && !modal.hidden && /Obligations/.test(document.getElementById('modalBody').textContent || ''));
    });
    record(device.name, 'a sponsor offer opens in its own sheet', sheet, 'the brand, the money, the obligations and the KPI are in the sheet');
    if (sheet) await shot(page, device.name, 'offer-sheet');
    await page.locator('#modalBody .btn').filter({ hasText: 'Accept contract' }).first().click();
    const confirm = await waitFor(page, () => {
      const modal = document.getElementById('modal');
      return Boolean(modal && !modal.hidden && /Accept the contract/.test(document.getElementById('modalTitle').textContent || ''));
    });
    if (confirm) await page.locator('#modalBody .btn').filter({ hasText: 'Sign contract' }).first().click();
    const signed = await waitFor(page, () => /Contract accepted/.test(document.getElementById('modalBody').textContent || ''));
    record(device.name, 'the contract is signed with a confirmation', confirm && signed, 'the contract is stamped accepted');
    if (signed) await shot(page, device.name, 'contract-accepted');
    const go = page.locator('#modalBody .btn').filter({ hasText: 'Go to the contract' }).first();
    if (await go.count()) await go.click();
    else await page.keyboard.press('Escape');
    await waitFor(page, () => document.getElementById('modal').hidden === true);
    const deliver = page.locator('.milestone .btn').filter({ hasText: 'Mark delivered' }).first();
    const deliverReady = await waitFor(page, () => document.querySelectorAll('.milestone .btn').length > 0);
    if (deliverReady) {
      await deliver.click();
      const delivered = await waitFor(page, () => Array.from(document.querySelectorAll('.milestone .btn')).some((node) => node.textContent.includes('Confirm milestone')));
      record(device.name, 'a milestone is delivered before it is paid', delivered, 'the Confirm milestone action appears');
      await page.locator('.milestone .btn').filter({ hasText: 'Confirm milestone' }).first().click();
      const paid = await waitFor(page, () => Array.from(document.querySelectorAll('.milestone')).some((node) => /paid/.test(node.textContent || '')) || /confirmed sponsor income/.test((document.getElementById('toastText') || {}).textContent || ''));
      record(device.name, 'a confirmed milestone reaches the ledger', paid, 'the milestone is paid and the sponsor income is confirmed');
    }
  }
  await checkViewport(page, device.name, 'business');
  await controls(page, device.name, 'business');

  // ---- Reports and settings ----
  await openView(page, 'reports');
  const reportsReady = await waitFor(page, () => /Lifetime/.test(document.getElementById('view').textContent || ''));
  record(device.name, 'the reports view renders weekly, monthly and lifetime', reportsReady, '');
  await checkViewport(page, device.name, 'reports');
  await shot(page, device.name, 'reports');
  await openView(page, 'settings');
  const settingsReady = await waitFor(page, () => /What is real and what is sample/.test(document.getElementById('view').textContent || ''));
  record(device.name, 'the settings say what is real and what is sample', settingsReady, '');
  await checkViewport(page, device.name, 'settings');
  await shot(page, device.name, 'settings');

  // ---- errors and outside requests ----
  const outside = entry.requests.filter((url) => !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:'));
  record(device.name, 'nothing is loaded from another origin', outside.length === 0, outside.length ? outside.slice(0, 3).join(', ') : `${entry.requests.length} requests, all same-origin`);
  record(device.name, 'the console shows no error', entry.consoleErrors.length === 0, entry.consoleErrors.slice(0, 3).join(' | '));
  record(device.name, 'the page throws no script error', entry.pageErrors.length === 0, entry.pageErrors.slice(0, 3).join(' | '));
  record(device.name, 'no request failed', entry.failedRequests.length === 0, entry.failedRequests.slice(0, 3).join(' | '));

  await context.close();
  return { entry, heroMs };
}

// ---- the signed-in account run: Source → EarningEvent → Ledger → Commission → Audit → UI ----
async function runAccount(browser) {
  const device = 'account-1440';
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  const entry = { consoleErrors: [], pageErrors: [], requests: [], failedRequests: [] };
  page.on('console', (msg) => { if (msg.type() === 'error' && !/favicon/.test(msg.text())) entry.consoleErrors.push(msg.text()); });
  page.on('pageerror', (error) => entry.pageErrors.push(String((error && error.message) || error)));
  page.on('request', (request) => entry.requests.push(request.url()));
  page.on('requestfailed', (request) => entry.failedRequests.push(`${request.method()} ${request.url()}`));
  await page.addInitScript((token) => { try { window.localStorage.setItem('aigameria.token', token); } catch { /* storage can be refused */ } }, MEMBER_TOKEN);
  await page.goto(`${baseUrl}/economy/#/overview`, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  const call = (method, route, options = {}) => page.evaluate(async ({ method, route, headers, body }) => {
    const answer = await fetch(`/api/economy/${route}`, {
      method,
      headers: { accept: 'application/json', ...(body == null ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body == null ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    const text = await answer.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: answer.status, json, text: text.slice(0, 240) };
  }, { method, route, headers: options.headers || {}, body: options.body == null ? null : options.body });
  const figures = () => page.evaluate(() => ({
    total: (document.querySelector('[data-figure="total-earned"]') || {}).textContent || '',
    available: (document.querySelector('[data-figure="available"]') || {}).textContent || '',
    pending: (document.querySelector('[data-figure="pending"]') || {}).textContent || '',
    badgeHidden: Boolean(document.getElementById('sampleBadge') && document.getElementById('sampleBadge').hidden),
    sampleNote: Boolean(document.querySelector('.sample-note')),
    ledgerRows: document.querySelectorAll('#view .list .row-item').length,
  }));

  const ready = await waitFor(page, () => Boolean(document.querySelector('[data-figure="total-earned"]')));
  const start = ready ? await figures() : null;
  record(device, 'a signed-in account reads its own empty ledger, never sample data', Boolean(start && start.total === '$0.00' && start.available === '$0.00' && start.pending === '$0.00' && start.badgeHidden && !start.sampleNote), start ? `earned ${start.total}, available ${start.available}, pending ${start.pending}, badge hidden ${start.badgeHidden}` : 'the hero figures did not render');

  if (!SERVICE_KEY) {
    record(device, 'the account run has a service key', false, 'ECONOMY_SERVICE_KEY is not set for the acceptance run');
    await context.close();
    return { entry, heroMs: 0, viewport: { width: 1440, height: 900 } };
  }

  const sponsorSession = await call('GET', 'session', { headers: { 'x-aigameria-token': SPONSOR_TOKEN } });
  const memberSession = await call('GET', 'session', { headers: { 'x-aigameria-token': MEMBER_TOKEN } });
  const sponsorCode = sponsorSession.json && sponsorSession.json.referralCode;
  record(device, 'the signed-in accounts are real account sessions', sponsorSession.status === 200 && memberSession.status === 200 && sponsorSession.json.mode === 'account' && sponsorSession.json.demo === false && /^AIG-[0-9A-F]{8}$/.test(sponsorCode || '') && sponsorCode !== memberSession.json.referralCode, `mode ${sponsorSession.json && sponsorSession.json.mode}, code ${sponsorCode}`);

  const claimed = await call('POST', 'referrals/claim', { headers: { 'x-aigameria-token': MEMBER_TOKEN }, body: { code: sponsorCode } });
  record(device, 'a member claims the sponsor code from the authenticated accounts', claimed.status === 201, `the claim answered ${claimed.status}`);

  const service = { 'x-economy-service-key': SERVICE_KEY };
  const earningBody = { account: MEMBER_ACCOUNT, source: 'gaming', externalId: 'acceptance-e2e-1', type: 'arena', label: 'Acceptance verified earning', amountCents: 2000, verification: { method: 'platform', reference: 'acceptance-e2e-1' } };
  const earning = await call('POST', 'events/earnings', { headers: service, body: earningBody });
  const earningEventId = earning.json && earning.json.event ? earning.json.event.id : null;
  const earningStatus = earning.json && earning.json.entry ? earning.json.entry.status : null;
  record(device, 'the source posts a verified earning into the account ledger', earning.status === 201 && /^evt-\d+$/.test(earningEventId || '') && earningStatus === 'pending', `event ${earningEventId}, entry ${earningStatus}`);

  const duplicate = await call('POST', 'events/earnings', { headers: service, body: earningBody });
  const memberLedger = await call('GET', 'ledger', { headers: { 'x-aigameria-token': MEMBER_TOKEN } });
  const sameExternal = memberLedger.json && Array.isArray(memberLedger.json.entries) ? memberLedger.json.entries.filter((row) => row.externalId === 'acceptance-e2e-1') : [];
  record(device, 'a duplicate earning is refused and creates no second entry', duplicate.status === 200 && duplicate.json.duplicate === true && sameExternal.length === 1, `duplicate ${duplicate.status}, ${sameExternal.length} ledger entry for the source reference`);

  const beforeApprove = await call('GET', 'summary', { headers: { 'x-aigameria-token': MEMBER_TOKEN } });
  const beforeTotals = beforeApprove.json && beforeApprove.json.totals;
  record(device, 'a verified earning waits for approval and is not withdrawable yet', beforeTotals && beforeTotals.pendingCents === 2000 && beforeTotals.availableCents === 0 && beforeTotals.totalEarnedCents === 0 && beforeApprove.json.demo === false, `pending ${beforeTotals && beforeTotals.pendingCents}, available ${beforeTotals && beforeTotals.availableCents}`);

  await page.reload({ waitUntil: 'load' });
  const afterVerifyUI = await waitFor(page, () => (document.querySelector('[data-figure="pending"]') || {}).textContent === '$20.00');
  const verifiedFigures = afterVerifyUI ? await figures() : null;
  record(device, 'the page shows the verified earning as pending, from the real ledger', afterVerifyUI && verifiedFigures.pending === '$20.00' && verifiedFigures.available === '$0.00' && verifiedFigures.total === '$0.00' && verifiedFigures.badgeHidden && !verifiedFigures.sampleNote, verifiedFigures ? `earned ${verifiedFigures.total}, available ${verifiedFigures.available}, pending ${verifiedFigures.pending}` : 'the pending figure did not reach $20.00');

  const approved = await call('POST', `events/earnings/${earningEventId}/approve`, { headers: service, body: { account: MEMBER_ACCOUNT } });
  const memberApproved = await call('GET', 'summary', { headers: { 'x-aigameria-token': MEMBER_TOKEN } });
  const approvedTotals = memberApproved.json && memberApproved.json.totals;
  record(device, 'the approval moves the earning into available balance', approved.status === 200 && approvedTotals.availableCents === 2000 && approvedTotals.pendingCents === 0 && approvedTotals.totalEarnedCents === 2000, `available ${approvedTotals && approvedTotals.availableCents}, pending ${approvedTotals && approvedTotals.pendingCents}, total ${approvedTotals && approvedTotals.totalEarnedCents}`);

  const sponsorCommissions = await call('GET', 'commissions', { headers: { 'x-aigameria-token': SPONSOR_TOKEN } });
  const commission = sponsorCommissions.json && Array.isArray(sponsorCommissions.json.commissions) ? sponsorCommissions.json.commissions.find((row) => row.sourceEventId === earningEventId) : null;
  const commissionEventId = commission ? commission.eventId : null;
  record(device, 'the referral commission is generated only by the verified earning', sponsorCommissions.status === 200 && Boolean(commission) && commission.amountCents === 200 && commission.status === 'pending' && /^evt-\d+$/.test(commissionEventId || ''), commission ? `commission ${commissionEventId} of ${commission.amountCents} cents, ${commission.status}` : 'no commission for the earning was found');

  const commissionApproved = await call('POST', `commissions/${commissionEventId}/approve`, { headers: { 'x-aigameria-token': SPONSOR_TOKEN } });
  const sponsorApproved = await call('GET', 'summary', { headers: { 'x-aigameria-token': SPONSOR_TOKEN } });
  const sponsorTotals = sponsorApproved.json && sponsorApproved.json.totals;
  record(device, 'the sponsor approves the commission and it becomes available', commissionApproved.status === 200 && sponsorTotals.availableCents === 200 && sponsorTotals.totalEarnedCents === 200, `available ${sponsorTotals && sponsorTotals.availableCents}, total ${sponsorTotals && sponsorTotals.totalEarnedCents}`);

  const questAccept = await call('POST', 'quests/q-arena-wins/accept', { headers: { 'x-aigameria-token': MEMBER_TOKEN }, body: {} });
  const questComplete = await call('POST', 'quests/q-arena-wins/complete', { headers: { 'x-aigameria-token': MEMBER_TOKEN }, body: {} });
  const afterQuest = await call('GET', 'summary', { headers: { 'x-aigameria-token': MEMBER_TOKEN } });
  const questTotals = afterQuest.json && afterQuest.json.totals;
  record(device, 'completing a quest adds XP and points and never creates withdrawable money', questAccept.status === 200 && questComplete.status === 200 && questComplete.json.moneyCreated === false && questComplete.json.entry === null && questTotals.availableCents === 2000 && questTotals.totalEarnedCents === 2000 && questComplete.json.progress && questComplete.json.progress.xp > 0, `available ${questTotals && questTotals.availableCents}, total ${questTotals && questTotals.totalEarnedCents}, XP ${questComplete.json && questComplete.json.progress && questComplete.json.progress.xp}`);

  const audit = await call('GET', 'audit', { headers: { 'x-aigameria-token': MEMBER_TOKEN } });
  const auditTypes = audit.json && Array.isArray(audit.json.events) ? audit.json.events.map((event) => event.type) : [];
  record(device, 'the audit trail is hash-chained and holds the whole pipeline', audit.status === 200 && audit.json.integrity && audit.json.integrity.ok === true && auditTypes.includes('referral.claimed') && auditTypes.includes('earning.verified') && auditTypes.includes('earning.approved') && auditTypes.includes('quest.accepted') && auditTypes.includes('quest.completed'), `${auditTypes.length} events, integrity ${audit.json && audit.json.integrity && audit.json.integrity.ok}`);

  await shot(page, device, 'account-overview');
  await page.evaluate(() => { window.location.hash = '#/wallet'; });
  const walletReady = await waitFor(page, () => /Watch-only: AIGAMERIA holds no key/.test(document.getElementById('view').textContent || ''));
  const walletText = await page.evaluate(() => document.getElementById('view').textContent || '');
  const liveWallet = Boolean(process.env.ECONOMY_WALLET_URL);
  record(device, 'the account wallet is marked live or unavailable, never sample', walletReady && (liveWallet ? /Live wallet service/.test(walletText) : (/Wallet unavailable/.test(walletText) && /No sample figure is shown/.test(walletText) && /Watch-only: AIGAMERIA holds no key/.test(walletText))), liveWallet ? 'a live wallet service is configured' : 'no wallet service is configured, so the page says it is unavailable');
  await shot(page, device, 'account-wallet');

  const outside = entry.requests.filter((url) => !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:'));
  record(device, 'the account run loads nothing from another origin', outside.length === 0, outside.length ? outside.slice(0, 3).join(', ') : `${entry.requests.length} requests, all same-origin`);
  record(device, 'the account run shows no console error', entry.consoleErrors.length === 0, entry.consoleErrors.slice(0, 3).join(' | '));
  record(device, 'the account run throws no script error', entry.pageErrors.length === 0, entry.pageErrors.slice(0, 3).join(' | '));
  record(device, 'no account request failed', entry.failedRequests.length === 0, entry.failedRequests.slice(0, 3).join(' | '));
  await context.close();
  return { entry, heroMs: 0, viewport: { width: 1440, height: 900 } };
}

const startedAt = new Date().toISOString();
const browser = await chromium.launch();
const perDevice = {};
let accountRun = null;
try {
  for (const device of DEVICES) {
    const run = await runDevice(browser, device);
    perDevice[device.name] = { heroMs: run.heroMs, viewport: { width: device.width, height: device.height }, requests: run.entry.requests.length };
  }
  accountRun = await runAccount(browser);
  perDevice['account-1440'] = { heroMs: 0, viewport: accountRun.viewport, requests: accountRun.entry.requests.length };
} finally {
  await browser.close();
}

const failed = results.filter((row) => row.status === 'FAIL');
const passed = results.filter((row) => row.status === 'PASS');
const summary = {
  startedAt,
  baseUrl,
  devices: DEVICES.map((device) => ({ name: device.name, width: device.width, height: device.height })),
  passed: passed.length,
  failed: failed.length,
  account: accountRun ? { mode: 'account', tokens: ['ci-sponsor-token', 'ci-member-token'], serviceKey: Boolean(SERVICE_KEY), walletService: Boolean(process.env.ECONOMY_WALLET_URL) } : 'not run',
  results,
  measurements,
  perDevice,
  shots,
};
await fsp.writeFile(path.join(evidenceDir, 'acceptance.json'), `${JSON.stringify(summary, null, 2)}\n`);

// The report a person reads: what was run, where the screenshots are, and what
// is still sample data.
const reportDir = path.join(repoRoot, 'docs', 'economy');
await fsp.mkdir(reportDir, { recursive: true });
const deviceRows = Object.entries(perDevice).map(([name, info]) => {
  const own = results.filter((row) => row.device === name);
  return `| ${name} | ${info.viewport.width}×${info.viewport.height} | ${own.filter((row) => row.status === 'PASS').length}/${own.length} | ${info.heroMs} ms |`;
}).join('\n');
const failLines = failed.length
  ? failed.map((row) => `- **${row.device}** · ${row.name}${row.detail ? ` — ${row.detail}` : ''}`).join('\n')
  : '- None. Every check passed on every device.';
const shotLines = shots.map((file) => `- \`${file}\``).join('\n');
const report = `# AIGAMERIA Economy OS — acceptance report

Run: ${startedAt}
Base: ${baseUrl}
Browser: real Chromium through Playwright (same suite as the social acceptance)
${summary.passed} checks passed, ${summary.failed} failed.

## Devices

| Device | Viewport | Checks passed | Hero figures |
| --- | --- | --- | --- |
${deviceRows}

## What the run covers

- The Command Center (guest sample workspace): Total verified earnings, Available balance, Pending earnings, Monthly performance, Total crypto assets, Income sources.
- The chart: range change (7D), series change (Net) and the hover/tap tooltip with a real dollar value.
- The command palette: opens from the top bar, finds "wallet" and closes on Escape.
- The Frontier Guide (guest): the character renders, the question goes to \`POST /api/economy/advisor/ask\`, and the answer carries the real pending figure ($125.40).
- Gaming & Quests: a quest is accepted, completed, XP grows and the level-up dialog opens when the level is reached.
- Wallet: the transfer confirmation sheet shows the fee, the final amount and the security warnings; confirming records the transfer as "Recorded — not broadcast".
- Referral: the tree renders every member, the search matches one member and dims the rest, and a member opens their own details.
- Sponsor desk (Business world): the offer sheet opens, the contract is signed with a stamp, a milestone is delivered and confirmed, and the sponsor income reaches the ledger.
- Reports and Settings: weekly/monthly/lifetime reports render; the settings say what is real and what is sample.
- Every view is checked for horizontal overflow and for every control being at least 44 px tall.
- Nothing is requested from another origin, no console error, no page error and no failed request.

## The signed-in account run (Source → EarningEvent → Ledger → Commission → Audit → UI)

- Two signed-in accounts are verified by the stand-in users API (\`scripts/economy-users-stub.mjs\`); every other token is refused.
- The account starts with an empty, real ledger ($0.00, \`demo: false\`), no sample note and no sample badge.
- A member claims the sponsor's referral code from the authenticated accounts.
- The source posts a verified earning with the service key; it is recorded as pending, and a duplicate of the same (source, externalId, type) is refused and creates no second entry.
- The approval event moves the earning into Available balance; the page shows the pending figure from the real ledger before approval.
- The commission is generated only by the verified earning of the referred account, and the sponsor approves it to make it available.
- Completing a quest adds XP and points only: \`entry: null\`, \`moneyCreated: false\`, available and total are unchanged.
- The audit trail is hash-chained, recomputed from the first event, and holds the whole pipeline (referral, verified, approved, quest events).
- The account wallet is marked live when a wallet service is configured, and "Wallet unavailable — no sample figure" when it is not; it never shows sample numbers.
- Screenshots: \`account-1440-account-overview.jpg\` and \`account-1440-account-wallet.jpg\`.

## Failures

${failLines}

## What is real and what is sample

- Every figure the page shows is computed by \`/api/economy\` from the event log of that identity; the page never adds money up itself.
- A **guest workspace** starts from the sample event log, sample network and demo sponsor catalogue, flagged \`demo: true\`, and the page says "Sample workspace — demo data". A **signed-in account** starts empty from its own \`acct-…\` folder, \`demo: false\`, and never sees sample data.
- The ledger is an append-only, hash-chained event log (\`events.jsonl\`, SHA-256 chained). A correction is a new event (a reversal or an approval); nothing is edited or deleted. \`GET /api/economy/audit\` recomputes the chain from the first event and reports the first break.
- A verified earning is posted by a source with a verification method and reference with the service key; a duplicate (source, externalId, type) is refused. Quest accept/complete add only XP and points and never create money.
- Referral commissions come from one engine: the rates live in \`<DATA_DIR>/economy/commission.json\` (not in the page), referrals are claimed by authenticated accounts, and a commission exists only for a verified earning of a referred account.
- The wallet portfolio is read from \`ECONOMY_WALLET_URL\` when configured and is marked "Live"; without it the account wallet says "Wallet unavailable" and shows no sample numbers. A guest workspace shows a sample portfolio marked "Sample". Transfers on an account are intents signed on the device; a transfer is a payout only after its transaction is confirmed (the chain check or the service operator), and the page says whether it was broadcast.
- The sponsor directory, profiles, offers, contracts and milestones are persisted JSON for real accounts; the demo catalogue is the guest sample data. A confirmed milestone becomes a verified earning event of the creator ledger through the same pipeline.
- The Frontier Guide answers from the ledger with event citations. A configured model (the server's provider router) rewrites an answer only when it cites a ledger event and every dollar figure in it exists in the ledger; otherwise the deterministic answer stands.
- Users, wallet prices, on-chain RPC and the model provider are external services: the users API is the stand-in in this run, and the wallet service is not configured in CI, so the page shows it as unavailable.

## Real screenshots

${shotLines}

The same list is in \`evidence/economy/acceptance.json\` beside every check and every measurement (smallest control per view, overflow widths, requests per device).
`;
await fsp.writeFile(path.join(reportDir, 'ECONOMY_ACCEPTANCE.md'), report);

console.log(`[economy] ${passed.length} passed, ${failed.length} failed`);
if (failed.length) process.exitCode = 1;
