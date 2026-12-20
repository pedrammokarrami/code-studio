/* Playwright QA for ONE ROOM's Startup HQ — the r128 slice and the r160 prototype.
 *
 *   node scripts/hq-check.js http://127.0.0.1:8099/room/hq.html evidence/hq-slice
 *   node scripts/hq-check.js http://127.0.0.1:8099/room/next/hq-next.html evidence/hq-next
 *
 * The factory's own image carries no node_modules, so this cannot run inside the
 * preview container: it runs where Playwright is installed (a machine or the
 * "Startup HQ slice QA" workflow), with software WebGL.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium, devices } from 'playwright';

const url = process.argv[2] || 'http://127.0.0.1:8080/room/hq.html';
const outDir = process.argv[3] || 'evidence/hq';
const label = url.includes('/next/') ? 'r160-prototype' : 'r128-slice';

const results = [];

const STATS = () => {
  const hook = window.startupHq || window.hqNext;
  return hook ? hook.stats() : null;
};

async function waitForReady(page) {
  await page.waitForFunction(() => Boolean(window.startupHq || window.hqNext), null, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('loading').hidden === true, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
}

async function measureFps(page) {
  return page.evaluate(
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
}

async function run(name, contextOptions) {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error.message || error)));
  const record = { run: `${label}-${name}`, url, errors, checks: {} };
  try {
    await page.goto(url, { waitUntil: 'load' });
    await waitForReady(page);
    record.checks.before = await page.evaluate(STATS);
    await page.screenshot({ path: path.join(outDir, `${label}-${name}-before.png`) });

    // Walking, then running: the founder really moves in the room.
    await page.keyboard.down('w');
    await page.waitForTimeout(900);
    await page.keyboard.up('w');
    await page.keyboard.down('Shift');
    await page.keyboard.down('d');
    await page.waitForTimeout(700);
    await page.keyboard.up('d');
    await page.keyboard.up('Shift');
    record.checks.afterMove = await page.evaluate(STATS);

    // Looking around, and sitting where the slice supports it.
    await page.mouse.move(400, 320);
    await page.mouse.down();
    await page.mouse.move(560, 340, { steps: 10 });
    await page.mouse.up();
    record.checks.sitAvailable = await page.evaluate(() => Boolean(window.startupHq && window.startupHq.toggleSit));
    if (record.checks.sitAvailable) {
      await page.evaluate(() => window.startupHq.toggleSit());
      await page.waitForTimeout(900);
      record.checks.afterSit = await page.evaluate(STATS);
    }
    await page.screenshot({ path: path.join(outDir, `${label}-${name}-moved.png`) });

    // The low tier without the heavy post chain, measured for three seconds.
    await page.evaluate(() => {
      const hook = window.startupHq || window.hqNext;
      if (hook.setProfile) hook.setProfile('low');
      if (hook.setTier) hook.setTier('low');
    });
    await page.waitForTimeout(1500);
    record.checks.fpsLow = await measureFps(page);
    record.checks.low = await page.evaluate(STATS);

    // The top tier, measured the same way.
    await page.evaluate(() => {
      const hook = window.startupHq || window.hqNext;
      if (hook.setProfile) hook.setProfile('high');
      if (hook.setTier) hook.setTier('high');
    });
    await page.waitForTimeout(1500);
    record.checks.fpsHigh = await measureFps(page);
    record.checks.high = await page.evaluate(STATS);
    await page.screenshot({ path: path.join(outDir, `${label}-${name}-high.png`) });
  } catch (error) {
    record.failure = String(error.message || error);
  } finally {
    await browser.close();
  }
  results.push(record);
}

await fsp.mkdir(outDir, { recursive: true });
await run('desktop', { viewport: { width: 1280, height: 800 } });
await run('iphone', devices['iPhone 13']);
await run('android', devices['Pixel 7']);

await fsp.writeFile(path.join(outDir, 'report.json'), JSON.stringify(results, null, 2));
const failed = results.filter((entry) => entry.failure || entry.errors.length);
for (const entry of results) {
  const stats = entry.checks.high || entry.checks.low || entry.checks.before || {};
  console.log(
    `${entry.run}: fps(low) ${entry.checks.fpsLow ?? '—'} fps(high) ${entry.checks.fpsHigh ?? '—'} · calls ${stats.drawCalls ?? '—'} · tris ${stats.triangles ?? '—'} · textures ${stats.textures ?? '—'} · character ${stats.character || '—'} · gpu ${stats.gpu || '—'} · errors ${entry.errors.length}${entry.failure ? ` · FAILED ${entry.failure}` : ''}`,
  );
}
console.log(`runs: ${results.length} · failed: ${failed.length}`);
process.exit(failed.length ? 1 : 0);
