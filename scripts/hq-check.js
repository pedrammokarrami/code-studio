/* Playwright QA for the Startup HQ slice: desktop and phone, movement, camera,
 * sitting, the employees and the renderer's own numbers.
 *
 *   node scripts/hq-check.js http://127.0.0.1:8080 evidence/hq
 *
 * It is NOT run inside the preview container: the factory's image carries no
 * node_modules (no Playwright), so the slice was checked in the app's browser
 * instead and this script is for a machine or a CI job that installs Playwright.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium, devices } from 'playwright';

const origin = (process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '');
const outDir = process.argv[3] || 'evidence/hq';
const url = `${origin}/room/hq.html`;

const results = [];

async function waitForReady(page) {
  await page.waitForFunction(() => window.startupHq && window.startupHq.stats().fps >= 0, null, { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById('loading').hidden === true, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
}

async function run(name, contextOptions) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-webgl'] });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error.message || error)));
  const record = { name, errors, checks: {} };
  try {
    await page.goto(url, { waitUntil: 'load' });
    await waitForReady(page);

    record.checks.before = await page.evaluate(() => window.startupHq.stats());
    await page.screenshot({ path: path.join(outDir, `${name}-before.png`) });

    // Moving: the founder walks, then runs.
    await page.keyboard.down('w');
    await page.waitForTimeout(900);
    await page.keyboard.up('w');
    await page.keyboard.down('Shift');
    await page.keyboard.down('d');
    await page.waitForTimeout(700);
    await page.keyboard.up('d');
    await page.keyboard.up('Shift');
    record.checks.afterMove = await page.evaluate(() => window.startupHq.stats());

    // Looking around, then sitting at a desk.
    await page.mouse.move(400, 300);
    await page.mouse.down();
    await page.mouse.move(540, 320, { steps: 12 });
    await page.mouse.up();
    await page.evaluate(() => window.startupHq.toggleSit());
    await page.waitForTimeout(900);
    record.checks.afterSit = await page.evaluate(() => window.startupHq.stats());
    await page.screenshot({ path: path.join(outDir, `${name}-sit.png`) });

    // The employees: their states over a few seconds of their own behaviour.
    const states = await page.evaluate(async () => {
      const seen = new Set();
      for (let tick = 0; tick < 12; tick += 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        window.startupHq.stats().people.forEach((line) => seen.add(line));
      }
      return [...seen];
    });
    record.checks.people = states;

    // A frame budget measured in the page itself.
    record.checks.fps = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 0;
          const start = performance.now();
          const step = () => {
            frames += 1;
            if (performance.now() - start < 3000) requestAnimationFrame(step);
            else resolve(Math.round(frames / ((performance.now() - start) / 1000)));
          };
          requestAnimationFrame(step);
        }),
    );
    record.checks.end = await page.evaluate(() => window.startupHq.stats());
  } catch (error) {
    record.failure = String(error.message || error);
  } finally {
    await browser.close();
  }
  results.push(record);
}

await fsp.mkdir(outDir, { recursive: true });
await run('desktop', { viewport: { width: 1280, height: 800 } });
await run('phone', devices['iPhone 13']);
await run('android', devices['Pixel 7']);

await fsp.writeFile(path.join(outDir, 'report.json'), JSON.stringify(results, null, 2));
const failed = results.filter((entry) => entry.failure || entry.errors.length);
console.log(`runs: ${results.length} · failed: ${failed.length}`);
for (const entry of results) {
  const stats = entry.checks.end || entry.checks.before || {};
  console.log(
    `${entry.name}: fps ${entry.checks.fps || '—'} · calls ${stats.drawCalls || '—'} · triangles ${stats.triangles || '—'} · character ${stats.character || '—'} · errors ${entry.errors.length}${entry.failure ? ` · FAILED ${entry.failure}` : ''}`,
  );
}
process.exit(failed.length ? 1 : 0);
