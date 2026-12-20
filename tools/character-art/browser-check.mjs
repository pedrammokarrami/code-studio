/* The real check: the pack loaded, animated and photographed in Chromium on a
 * desktop viewport, a Pixel 7 and an iPhone 13 — the newest three.js (r187),
 * the pack's own studio page, the server serving public/.
 *
 *   node tools/character-art/browser-check.mjs
 *
 * Writes docs/character-art/images/*.png and docs/character-art/report-data.json.
 * Needs playwright and its chromium (installed in CI, see
 * .github/workflows/character-art.yml). It never opens the HQ page.
 */

import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { assetUrls } from '../../public/room/characters/src/assets.js';
import { CLIP_INFO, CLIP_ORDER } from '../../public/room/characters/src/clips.js';
import { lookNames, looksFor } from '../../public/room/characters/src/looks.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const publicDir = path.join(root, 'public');
const docsDir = path.join(root, 'docs', 'character-art');
const imagesDir = path.join(docsDir, 'images');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.hdr': 'application/octet-stream',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        const target = path.join(publicDir, relative);
        if (!target.startsWith(publicDir)) throw new Error('forbidden');
        const body = await fsp.readFile(target);
        res.writeHead(200, {
          'content-type': MIME[path.extname(target)] || 'application/octet-stream',
          'cache-control': 'no-cache',
        });
        res.end(body);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('not found');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
}

async function shoot(page, name, caption) {
  await settle(page);
  const file = path.join(imagesDir, `${name}.png`);
  await page.screenshot({ path: file });
  const stat = await fsp.stat(file);
  console.log(`shot ${name}.png (${stat.size} bytes) — ${caption}`);
  return { name: `${name}.png`, caption, bytes: stat.size };
}

const PROFILES = [
  { name: 'desktop', options: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, full: true },
  { name: 'pixel-7', options: { ...devices['Pixel 7'] }, full: false },
  { name: 'iphone-13', options: { ...devices['iPhone 13'] }, full: false },
];

await fsp.mkdir(imagesDir, { recursive: true });
const server = await startServer();
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});

const report = {
  generatedBy: 'tools/character-art/browser-check.mjs',
  at: new Date().toISOString(),
  node: process.version,
  chromium: browser.version(),
  origin,
  clips: CLIP_INFO,
  looks: { all: lookNames(), founder: looksFor('founder'), staff: looksFor('staff') },
  assets: assetUrls(),
  images: [],
  profiles: [],
  checks: {},
};

for (const profile of PROFILES) {
  const context = await browser.newContext(profile.options);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error.message || error)));
  const record = { name: profile.name, viewport: profile.options.viewport, pixelRatio: profile.options.deviceScaleFactor || 1, pageErrors, errors: [] };
  const started = Date.now();
  await page.goto(`${origin}/room/characters/preview.html`, { waitUntil: 'load' });
  try {
    await page.waitForFunction(() => window.characterStudio && window.characterStudio.state.ready === true, null, { timeout: 240000 });
    record.readyMs = Date.now() - started;
    record.boot = await page.evaluate(() => ({
      three: window.characterStudio.three,
      info: window.characterStudio.renderInfo(),
      people: window.characterStudio.people(),
    }));
    console.log(`${profile.name}: ready in ${record.readyMs} ms on three r${record.boot.three}`);

    // Real load times of each file over this connection, cache off.
    record.loads = await page.evaluate(async (urls) => {
      const out = {};
      for (const url of urls) {
        const t0 = performance.now();
        try {
          const response = await fetch(url, { cache: 'no-store' });
          const buffer = await response.arrayBuffer();
          out[url] = { ok: response.ok, status: response.status, ms: Math.round((performance.now() - t0) * 10) / 10, bytes: buffer.byteLength };
        } catch (error) {
          out[url] = { ok: false, error: String(error) };
        }
      }
      return out;
    }, report.assets);

    // Every clip: does it really move a joint, with finite numbers.
    record.clips = [];
    for (const clip of CLIP_ORDER) {
      await page.evaluate((name) => window.characterStudio.setMode('clips', { clip: name, fraction: 0.35 }), clip);
      const measured = await page.evaluate((name) => window.characterStudio.measureClip(name), clip);
      const people = await page.evaluate(() => window.characterStudio.people());
      record.clips.push({ ...measured, people: people.length });
      if (profile.full) {
        await page.evaluate((name) => window.characterStudio.setClip(name, 0.3), clip);
        report.images.push(await shoot(page, `clip-${clip}`, `The ${CLIP_INFO[clip].label} clip on three people`));
      }
    }

    // Where the limbs really point: a pose is only right if the arm rests down.
    record.poses = [];
    for (const scene of [
      { clip: 'idle', fraction: 0.2 },
      { clip: 'sit', fraction: 0.2 },
    ]) {
      await page.evaluate((opts) => window.characterStudio.setMode('clips', opts), { clip: scene.clip, fraction: scene.fraction });
      const directions = await page.evaluate(() => window.characterStudio.directions());
      const rig = await page.evaluate(() => window.characterStudio.rigInfo());
      record.poses.push({ clip: scene.clip, directions, rig });
      console.log(
        `${profile.name} ${scene.clip}: ` +
          directions.map((entry) => `${entry.base} arm ${JSON.stringify(entry.leftArm)} leg ${JSON.stringify(entry.leftLeg)}`).join(' · '),
      );
    }

    // Looks: the whole set on desktop, a narrow set on a phone.
    if (profile.full) {
      await page.evaluate(() => window.characterStudio.setMode('looks', { tier: 'ultra' }));
      await page.evaluate(() => window.characterStudio.setClip('idle', 0.2));
      record.looksPeople = await page.evaluate(() => window.characterStudio.people());
      report.images.push(await shoot(page, 'looks-desktop', 'Every appearance of the pack, founder and staff, in the studio'));
      await page.evaluate((looks) => window.characterStudio.setMode('looks', { looks, tier: 'ultra' }), looksFor('founder'));
      await page.evaluate(() => window.characterStudio.setClip('idle', 0.2));
      report.images.push(await shoot(page, 'founder-looks', 'The three founder appearances, business casual'));
      await page.evaluate((looks) => window.characterStudio.setMode('looks', { looks, tier: 'ultra' }), [
        'staff-olive',
        'staff-sand',
        'staff-rust',
        'staff-michelle',
        'staff-fallback',
      ]);
      await page.evaluate(() => window.characterStudio.setClip('idle', 0.2));
      report.images.push(await shoot(page, 'staff-looks', 'The staff appearances, including the fallback mannequin'));

      // LOD levels side by side at identical framing.
      await page.evaluate(() => window.characterStudio.setMode('lod', { look: 'founder-navy', tier: 'ultra' }));
      await page.evaluate(() => window.characterStudio.setClip('idle', 0.2));
      record.lodPeople = await page.evaluate(() => window.characterStudio.people());
      report.images.push(await shoot(page, 'lod-levels', 'The same person at LOD0, LOD1 and LOD2 side by side'));

      // A close portrait for a face / clothing judgement.
      await page.evaluate(() => window.characterStudio.setMode('single', { look: 'founder-navy', tier: 'ultra' }));
      await page.evaluate(() => window.characterStudio.setClip('talk', 0.3));
      report.images.push(await shoot(page, 'portrait-founder', 'The founder close up, talking'));
    } else {
      await page.evaluate(() => window.characterStudio.setMode('looks', { tier: 'phone' }));
      await page.evaluate(() => window.characterStudio.setClip('walk', 0.25));
      record.looksPeople = await page.evaluate(() => window.characterStudio.people());
      report.images.push(await shoot(page, `looks-${profile.name}`, `The pack on the ${profile.name} viewport at the phone tier`));
      await page.evaluate(() => window.characterStudio.setMode('single', { look: 'founder-navy', tier: 'phone' }));
      await page.evaluate(() => window.characterStudio.setClip('idle', 0.25));
      report.images.push(await shoot(page, `single-${profile.name}`, `The founder on the ${profile.name} viewport at the phone tier`));
    }

    // Frame rate and renderer cost per quality tier on this device.
    record.tiers = [];
    const tiers = profile.full ? ['ultra', 'high', 'low', 'phone'] : ['phone', 'high'];
    for (const tier of tiers) {
      await page.evaluate((name) => window.characterStudio.setMode('clips', { tier: name, clip: 'idle', fraction: 0.3 }), tier);
      await page.evaluate((name) => window.characterStudio.setTier(name), tier);
      const fps = await page.evaluate(() => window.characterStudio.measureFps(1500));
      const info = await page.evaluate(() => window.characterStudio.renderInfo());
      record.tiers.push({ tier, fps, calls: info.calls, triangles: info.triangles, textures: info.textures, geometries: info.geometries, programs: info.programs, shadows: info.shadows, pixelRatio: info.pixelRatio });
      await page.evaluate(() => {
        window.characterStudio.state.loop = false;
      });
      console.log(`${profile.name} ${tier}: ${fps} fps · calls ${info.calls} · triangles ${info.triangles}`);
    }
    record.errors = await page.evaluate(() => window.characterStudio.renderInfo().errors);
  } catch (error) {
    record.failure = String(error && error.message ? error.message : error);
    console.log(`${profile.name} FAILED: ${record.failure}`);
  }
  await context.close();
  report.profiles.push(record);
}

await browser.close();
await new Promise((resolve) => server.close(resolve));

// Pass/fail, computed from the numbers above, never assumed.
const desktop = report.profiles.find((entry) => entry.name === 'desktop');
report.checks = {
  noPageErrors: report.profiles.every((entry) => entry.pageErrors.length === 0 && (entry.errors || []).length === 0 && !entry.failure),
  everyClipMoves: (desktop?.clips || []).length === CLIP_ORDER.length && (desktop?.clips || []).every((clip) => clip.finite && clip.movedBones > 0 && clip.maxDelta > 0.005),
  everyProfileReady: report.profiles.every((entry) => typeof entry.readyMs === 'number'),
  everyProfileAtTier: report.profiles.every((entry) => (entry.tiers || []).every((tier) => tier.fps > 0)),
  everyGlbServed: report.profiles.every((entry) => Object.values(entry.loads || {}).some((load) => load.ok)),
  threeRevision: desktop?.boot?.three || null,
  gpu: desktop?.boot?.info?.gpu || null,
};
report.checks.passed = Object.values(report.checks).every((value) => typeof value !== 'boolean' || value === true);

await fsp.writeFile(path.join(docsDir, 'report-data.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`checks: ${JSON.stringify(report.checks)}`);
process.exit(report.checks.passed ? 0 : 1);
