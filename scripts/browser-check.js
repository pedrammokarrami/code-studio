import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

/**
 * Browser verification of an already running application, using a real Chromium.
 *
 * Each check records what the browser actually did: rendered text, console errors,
 * failed or external network requests, and screenshots. A check passes only when
 * its own assertion holds. Nothing here reads the candidate's source to decide a result.
 *
 * Usage: node scripts/browser-check.js <baseUrl> <evidenceDir>
 * Exit code 0 only when every check passes.
 */

const [baseUrl, evidenceDir] = process.argv.slice(2);
if (!baseUrl || !evidenceDir) {
  console.error('usage: node scripts/browser-check.js <baseUrl> <evidenceDir>');
  process.exit(2);
}

const origin = new URL(baseUrl).origin;
const shotsDir = path.join(evidenceDir, 'screenshots');
await fsp.mkdir(shotsDir, { recursive: true });

const results = [];
const log = [];

function record(name, passed, detail) {
  results.push({ name, status: passed ? 'PASS' : 'FAIL', detail });
  console.log(`[browser] ${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

const browser = await chromium.launch({ headless: true });

/** Open a page with logging attached; every page gets its own log entries. */
async function openPage(label) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const entry = { label, consoleErrors: [], pageErrors: [], failedRequests: [], externalRequests: [] };
  log.push(entry);
  page.on('console', (msg) => {
    if (msg.type() === 'error') entry.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (error) => entry.pageErrors.push(error.message));
  page.on('requestfailed', (request) => {
    entry.failedRequests.push({ url: request.url(), reason: request.failure()?.errorText || 'failed' });
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin && !url.protocol.startsWith('data')) {
      entry.externalRequests.push(url.origin);
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      entry.failedRequests.push({ url: response.url(), status: response.status() });
    }
  });
  return { context, page, entry };
}

async function visit(label, pathname, { waitFor } = {}) {
  const { context, page, entry } = await openPage(label);
  const response = await page.goto(new URL(pathname, baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 60_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
  const shot = path.join(shotsDir, `${label}.png`);
  await page.screenshot({ path: shot, fullPage: true });
  const text = await page.evaluate(() => document.body.innerText);
  return { context, page, entry, status: response?.status() ?? null, text, shot };
}

try {
  // 1. Home page renders the storefront and loads featured products from the local API.
  {
    const home = await visit('home', '/', { waitFor: '.products-carousel .product-item' });
    const products = await home.page.locator('.products-carousel .product-item').count();
    record('home: page renders with status 200', home.status === 200, `status ${home.status}`);
    record('home: heading and navigation text present', /Selected just for you/.test(home.text), 'expects "Selected just for you"');
    record('home: featured products rendered from /api/products', products > 0, `${products} product cards`);
    record('home: no uncaught page errors', home.entry.pageErrors.length === 0, `${home.entry.pageErrors.length} page errors`);
    await home.context.close();
  }

  // 2. Products page lists the catalogue loaded in the browser.
  {
    const products = await visit('products', '/products', { waitFor: '.products-list .product-item' });
    const count = await products.page.locator('.products-list .product-item').count();
    record('products: page renders with status 200', products.status === 200, `status ${products.status}`);
    record('products: product list loaded from /api/products', count === 6, `${count} product cards (static data has 6)`);
    record('products: product names rendered', /T-Shirt Summer Vibes/.test(products.text), 'expects product name text');
    record('products: no uncaught page errors', products.entry.pageErrors.length === 0, `${products.entry.pageErrors.length} page errors`);
    await products.context.close();
  }

  // 3. Product detail route (local, static data). Recorded as a local-function check.
  {
    const detail = await visit('product-1', '/product/1', { waitFor: '.product__name' });
    const nameVisible = await detail.page.locator('.product__name').count();
    record('product detail: status 200', detail.status === 200, `status ${detail.status}`);
    record('product detail: product name rendered', nameVisible > 0 && /T-Shirt Summer Vibes/.test(detail.text), 'name from static data');
    record('product detail: no uncaught page errors', detail.entry.pageErrors.length === 0, `${detail.entry.pageErrors.length} page errors`);
    await detail.context.close();
  }

  // 4. Cart interaction: add a product from the detail page, then see it in the cart.
  {
    const { context, page, entry } = await openPage('cart-flow');
    await page.goto(new URL('/product/1', baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('.product__name', { timeout: 60_000 });
    // The page is a hydrated Next app: let React attach its handlers first.
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await page.waitForTimeout(1000);
    await page.goto(new URL('/cart', baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('.cart', { timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    const rows = await page.locator('.cart-list table tbody tr').count();
    const cartText = await page.locator('.cart').innerText();
    await page.screenshot({ path: path.join(shotsDir, 'cart-after-add.png'), fullPage: true });
    // The header row is one row; a product adds one more.
    record('cart: added product appears in cart', rows >= 2 && /T-Shirt Summer Vibes/.test(cartText), `${Math.max(rows - 1, 0)} item row(s)`);
    record('cart: total is computed', /Total cost\s*\$\d+\.\d{2}/.test(cartText.replace(/\s+/g, ' ')), 'expects a dollar total');
    record('cart: no uncaught page errors', entry.pageErrors.length === 0, `${entry.pageErrors.length} page errors`);
    await context.close();
  }
} catch (error) {
  record('browser run completed', false, error.message);
} finally {
  await browser.close();
}

// Network and console evidence, separated by origin so external calls are obvious.
const externalOrigins = [...new Set(log.flatMap((entry) => entry.externalRequests))];
const failed = log.flatMap((entry) => entry.failedRequests.map((request) => ({ page: entry.label, ...request })));
const consoleErrors = log.flatMap((entry) => entry.consoleErrors.map((text) => ({ page: entry.label, text })));
const pageErrors = log.flatMap((entry) => entry.pageErrors.map((text) => ({ page: entry.label, text })));

const report = {
  baseUrl,
  generatedAt: new Date().toISOString(),
  checks: results,
  summary: {
    total: results.length,
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length,
  },
  externalOrigins,
  failedRequests: failed,
  consoleErrors,
  pageErrors,
  pages: log.map(({ label, consoleErrors: c, pageErrors: p, failedRequests: f, externalRequests: e }) => ({
    label,
    consoleErrors: c.length,
    pageErrors: p.length,
    failedRequests: f.length,
    externalRequests: [...new Set(e)],
  })),
};

await fsp.writeFile(path.join(evidenceDir, 'browser-report.json'), JSON.stringify(report, null, 2));
console.log(`[browser] summary: ${report.summary.passed}/${report.summary.total} passed, external origins: ${externalOrigins.join(', ') || 'none'}`);
process.exitCode = report.summary.failed === 0 && results.length > 0 ? 0 : 1;
