/* ONE ROOM — 10-minute sustained session in a real Chromium.
 *
 *   node scripts/room-aaa-sustained.mjs http://127.0.0.1:8099 evidence/room-aaa/phase3
 *
 * Creates a real mission through the factory API, finishes its work, then
 * opens the room on desktop 1280×800 in the fixed low-tier state and samples
 * its own render loop for 10 minutes: one 15 s measurement window every
 * 15 s (profileReset at the start of the window, profile at its end). Each
 * window is a real measurement of the page: frame median/P95/P99, heap, long
 * tasks, GPU timer samples when available, render scale, draw calls and
 * programs. The first/last third drift and the heap trend are computed by
 * public/room/performance.js. Writes sustained.json; nothing is invented.
 */
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { heapTrend, sustainedTrend } from '../public/room/performance.js';

const [baseArg, evidenceArg] = process.argv.slice(2);
const baseUrl = (baseArg || 'http://127.0.0.1:8099').replace(/\/+$/, '');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const evidenceDir = path.resolve(root, evidenceArg || 'evidence/room-aaa/phase3');
await fsp.mkdir(evidenceDir, { recursive: true });
// The commit whose code this session really ran on, so the report can say
// whether the sustained evidence belongs to the same build as the after run.
const commit = (() => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
})();
const branch = process.env.GITHUB_REF_NAME || null;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function request(pathname, options = {}) {
  const answer = await fetch(baseUrl + pathname, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let json = null;
  try {
    json = await answer.json();
  } catch {
    json = null;
  }
  return { ok: answer.ok, status: answer.status, json };
}

async function startMission() {
  const created = await request('/api/missions', {
    method: 'POST',
    body: {
      title: 'Workout',
      prompt:
        'Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Android.',
    },
  });
  const id = created.json?.mission?.id;
  if (!id) throw new Error(`mission was not created: HTTP ${created.status}`);
  const answered = new Set();
  const deadline = Date.now() + 240_000;
  for (let round = 0; round < 120 && Date.now() < deadline; round += 1) {
    const answer = await request(`/api/room/world?mission=${encodeURIComponent(id)}`);
    const world = answer.json?.world || null;
    if (!world) {
      await wait(1000);
      continue;
    }
    const current = world.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: 'Reps — an app for gym members and coaches' } });
      await wait(1500);
      continue;
    }
    const blocking = (world.approvals || []).find((approval) => approval.blocking && !answered.has(`a:${approval.id}`));
    if (blocking) {
      answered.add(`a:${blocking.id}`);
      const option = Array.isArray(blocking.options) && blocking.options.length ? blocking.options[0] : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: option } });
      await wait(1500);
      continue;
    }
    const status = world.mission?.status;
    if (['VERIFYING', 'COMPLETED'].includes(status) && (world.actors || []).length >= 2) return { id, status };
    if (['FAILED', 'BLOCKED'].includes(status)) throw new Error(`mission failed: ${status}`);
    await wait(1000);
  }
  throw new Error('the mission did not finish its work in time');
}

const mission = await startMission();
console.log(`[sustained] mission ${mission.id} (${mission.status})`);

let browser = null;
let report = null;
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    locale: 'en-US',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => Boolean(window.oneRoom), null, { timeout: 120_000 });
  await page.evaluate(() => window.oneRoom.setQuality('low'));
  await page.waitForFunction(() => window.oneRoom.stats().world?.built === true, null, { timeout: 120_000 });
  await page.waitForFunction(
    () => {
      const s = window.oneRoom.stats();
      return !s.world || s.world.people.length >= 3;
    },
    null,
    { timeout: 120_000 },
  );
  await page.waitForFunction(() => window.oneRoom.stats().loadMs !== null, null, { timeout: 120_000 });
  await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
  await page.evaluate(() => window.oneRoom.setQuality('low'));
  await page.waitForTimeout(3000);
  const benchmark = await page.evaluate(() => window.oneRoom.benchmark());
  console.log(`[sustained] renderer ${benchmark?.renderer || 'unknown'} · software ${benchmark?.software} · tiers ${benchmark?.quality}`);

  const windows = 40;
  const windowMs = 15000;
  const samples = [];
  const started = Date.now();
  for (let index = 0; index < windows; index += 1) {
    const atSeconds = Math.round(((Date.now() - started) / 1000) * 10) / 10;
    await page.evaluate(() => window.oneRoom.profileReset());
    await page.waitForTimeout(windowMs);
    const profile = await page.evaluate(() => window.oneRoom.profile());
    const perf = await page.evaluate(() => window.oneRoom.perf());
    const sample = {
      atSeconds,
      frames: profile?.frames ?? 0,
      frameMedianMs: profile?.frameMedianMs ?? null,
      frameP95Ms: profile?.frameP95Ms ?? null,
      frameP99Ms: profile?.frameP99Ms ?? null,
      fpsMedian: profile?.fpsMedian ?? null,
      withinTargetPct: profile?.withinTargetPct ?? null,
      workMedianMs: profile?.workMedianMs ?? null,
      drawMedianMs: profile?.drawMedianMs ?? null,
      gpuSamples: profile?.gpuTimer?.samples ?? 0,
      gpuMedianMs: profile?.gpuMedianMs ?? null,
      gpuTimerSupported: Boolean(profile?.gpuTimer?.supported),
      gpuDropped: profile?.gpuTimer?.dropped ?? 0,
      longTasks: profile?.longTasks?.count ?? 0,
      longTaskMaxMs: profile?.longTasks?.maxMs ?? 0,
      renderScale: profile?.renderScale ?? null,
      pixelRatio: profile?.pixelRatio ?? null,
      calls: profile?.calls ?? null,
      triangles: profile?.triangles ?? null,
      programs: profile?.programs ?? null,
      textures: profile?.textures ?? null,
      geometries: profile?.geometries ?? null,
      heapMB: perf?.heapMB ?? profile?.heapMB ?? null,
    };
    samples.push(sample);
    console.log(
      `[sustained] ${String(index + 1).padStart(2)}/${windows} · ${atSeconds}s · ${sample.frames} frames · median ${sample.frameMedianMs} ms · P95 ${sample.frameP95Ms} ms · P99 ${sample.frameP99Ms} ms · heap ${sample.heapMB} MB · scale ${sample.renderScale} · GPU ${sample.gpuTimerSupported ? `${sample.gpuSamples} samples` : 'not offered'}`,
    );
  }
  const frameTrend = sustainedTrend(samples.map((one) => ({ interval: one.frameMedianMs, at: one.atSeconds })));
  const memoryTrend = heapTrend(samples.map((one) => ({ heapMB: one.heapMB })));
  const gpuSamples = samples.reduce((total, one) => total + (one.gpuSamples || 0), 0);
  const gpuDropped = samples.reduce((total, one) => total + (one.gpuDropped || 0), 0);
  const last = samples[samples.length - 1] || {};
  const clearedWindows = samples.filter((one) => one.frameMedianMs !== null).length;
  report = {
    at: new Date().toISOString(),
    baseUrl,
    branch,
    commit,
    mission,
    device: 'desktop-1280x800',
    renderer: benchmark?.renderer || null,
    benchmark,
    windowMs,
    windows,
    clearedWindows,
    elapsedMs: Date.now() - started,
    gpuTimer: {
      supported: Boolean(benchmark?.gpuTimer),
      samples: gpuSamples,
      dropped: gpuDropped,
      lastMedianMs: last.gpuMedianMs ?? null,
    },
    frameTrend,
    memoryTrend,
    samples,
    classification: 'PARTIAL',
    reason: 'software WebGL in Chromium on the CI runner; a physical device sustained session is still PENDING',
  };
  await context.close();
} catch (error) {
  report = {
    at: new Date().toISOString(),
    baseUrl,
    branch,
    commit,
    mission,
    device: 'desktop-1280x800',
    error: String(error?.stack || error),
    classification: 'PENDING',
  };
  console.error(`[sustained] failed: ${String(error?.message || error)}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
}

await fsp.writeFile(path.join(evidenceDir, 'sustained.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`[sustained] wrote ${path.relative(root, path.join(evidenceDir, 'sustained.json'))} · thermal suspect ${report?.frameTrend?.thermalSuspect ?? '—'} · heap stable ${report?.memoryTrend?.stable ?? '—'}`);
