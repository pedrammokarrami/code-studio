#!/usr/bin/env node
/**
 * site-probe — a page as a real browser gives it, not as its files look.
 *
 * The static audit reads tags; this opens every address in Chromium and writes
 * what the browser itself did: the errors the console wrote, the scripts that
 * stopped, the requests that failed, the taps too small to hit, the page wider
 * than the screen, and the lines in the wrong language after the page was laid
 * out. `audit.js --probe` then reports them with the same rules and the same
 * evidence, so a page is audited once by its files and once as it is used.
 *
 * Usage: node probe.js <url> [<url> ...] [--out probe.json] [--width 390]
 * Needs its own browser: `npm install playwright && npx playwright install chromium`.
 */
import fs from 'node:fs';

/* What the page itself knows: every element's own words, its size on screen.
   This function is handed to the browser, so it closes over nothing here. */
function look() {
  const PERSIAN = /[\u0600-\u06FF]/;
  const visible = (node) => {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };

  const own = (node) => {
    let text = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) text += child.nodeValue;
    }
    return text.replace(/\s+/g, ' ').trim();
  };

  const name = (node) =>
    String(node.textContent || '').replace(/\s+/g, ' ').trim() ||
    node.getAttribute('aria-label') ||
    node.getAttribute('title') ||
    '';

  const language = String(document.documentElement.lang || '').toLowerCase();
  const persianPage = language.startsWith('fa');

  const mixed = [];
  for (const node of document.querySelectorAll('body *')) {
    if (!visible(node)) continue;
    const text = own(node);
    if (!text) continue;
    const words = text.split(' ');
    const persian = words.filter((one) => PERSIAN.test(one)).length;
    const latin = words.filter((one) => /^[A-Za-z][A-Za-z'’-]{1,}$/.test(one)).length;
    if (persianPage && latin >= 3 && !persian) {
      mixed.push({ kind: 'english-in-persian', text: text.slice(0, 120), tag: node.tagName.toLowerCase() });
    } else if (!persianPage && persian >= 2) {
      mixed.push({ kind: 'persian-in-english', text: text.slice(0, 120), tag: node.tagName.toLowerCase() });
    }
  }

  const small = [];
  for (const node of document.querySelectorAll('a, button, input, select, textarea, [role=button], [role=link]')) {
    if (node.disabled || !visible(node)) continue;
    const box = node.getBoundingClientRect();
    if (box.width < 44 || box.height < 44) {
      small.push({ tag: node.tagName.toLowerCase(), name: name(node).slice(0, 60), width: Math.round(box.width), height: Math.round(box.height) });
    }
  }

  const unnamed = [];
  for (const node of document.querySelectorAll('button, a')) {
    if (!visible(node) || name(node)) continue;
    unnamed.push({ tag: node.tagName.toLowerCase() });
  }

  const images = [];
  for (const image of document.querySelectorAll('img')) {
    if (!visible(image)) continue;
    if (!image.hasAttribute('alt')) images.push({ src: String(image.getAttribute('src') || '').slice(0, 80) });
  }

  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((one) => ({
    level: Number(one.tagName.slice(1)),
    text: own(one).slice(0, 80),
  }));

  return {
    url: location.href,
    language,
    mixed: mixed.slice(0, 20),
    tapTargets: small.slice(0, 20),
    unnamed: unnamed.slice(0, 20),
    images: images.slice(0, 20),
    headings,
    overflow:
      document.documentElement.scrollWidth - window.innerWidth > 1
        ? `${document.documentElement.scrollWidth}px wide on a ${window.innerWidth}px screen`
        : '',
    title: document.title,
    description: String((document.querySelector('meta[name=description]') || {}).content || ''),
  };
}

export async function probe({ urls, width = 390, height = 844, settle = 1500 }) {
  // Its own browser is asked for here, so a module without it says so plainly.
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const pages = [];
  try {
    for (const url of urls) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const record = { url, consoleErrors: [], pageErrors: [], failedRequests: [], tapTargets: [], unnamed: [], imagesWithoutAlt: [], mixed: [], headings: [], overflow: '', title: '', description: '', language: '' };
      page.on('console', (message) => {
        if (message.type() === 'error') record.consoleErrors.push(message.text().slice(0, 200));
      });
      page.on('pageerror', (error) => record.pageErrors.push(String(error.message || error).slice(0, 200)));
      page.on('requestfailed', (request) => {
        record.failedRequests.push({ url: request.url().slice(0, 160), reason: String(request.failure()?.errorText || 'failed') });
      });
      page.on('response', (response) => {
        if (response.status() >= 400) record.failedRequests.push({ url: response.url().slice(0, 160), status: response.status() });
      });
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
      } catch (error) {
        record.pageErrors.push(`the page did not finish loading: ${String(error.message || error).slice(0, 160)}`);
      }
      await page.waitForTimeout(settle);
      try {
        const seen = await page.evaluate(look);
        Object.assign(record, {
          url: seen.url,
          language: seen.language,
          title: seen.title,
          description: seen.description,
          mixed: seen.mixed,
          tapTargets: seen.tapTargets,
          unnamed: seen.unnamed,
          imagesWithoutAlt: seen.images,
          headings: seen.headings,
          overflow: seen.overflow,
        });
      } catch (error) {
        record.pageErrors.push(`the page could not be measured: ${String(error.message || error).slice(0, 160)}`);
      }
      pages.push(record);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return { at: new Date().toISOString(), width, height, pages };
}

function main(argv) {
  const args = argv.slice(2);
  const urls = [];
  let out = 'probe.json';
  let width = 390;
  let height = 844;
  for (let at = 0; at < args.length; at++) {
    const one = args[at];
    if (one === '--out') out = args[++at] || out;
    else if (one === '--width') width = Number(args[++at]) || width;
    else if (one === '--height') height = Number(args[++at]) || height;
    else urls.push(one);
  }
  if (!urls.length) {
    console.error('usage: node probe.js <url> [<url> ...] [--out probe.json] [--width 390] [--height 844]');
    return 2;
  }
  return probe({ urls, width, height })
    .then((result) => {
      fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
      const errors = result.pages.reduce(
        (total, page) => total + page.consoleErrors.length + page.pageErrors.length + page.failedRequests.length,
        0
      );
      console.log(`${result.pages.length} pages read, ${errors} errors in the console, written to ${out}`);
      return errors ? 1 : 0;
    })
    .catch((error) => {
      console.error(`the probe did not run: ${String(error.message || error)}`);
      if (/Cannot find (module|package) 'playwright'/.test(String(error.message || error))) {
        console.error('install it once: npm install playwright && npx playwright install chromium');
      }
      return 2;
    });
}

const invoked = process.argv[1] && process.argv[1].endsWith('probe.js');
if (invoked) main(process.argv).then((code) => process.exit(code));
