/* Real check of the AAA character pack: load the Rocketbox Business people,
 * stream their PBR maps, play nine mocap clips, drive expressions, blinking,
 * gaze, lip sync and finger typing in Chromium on a desktop viewport, a Pixel 7
 * and an iPhone 13, and write the measured report and screenshots.
 *
 *   node tools/character-art/aaa/browser-check.mjs
 */

import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { ARKIT_CHANNELS, EXPRESSIONS, VISEME_CHANNELS, expressionNames } from '../../../public/room/characters/aaa/src/facial.js';
import { STREAM_BUDGET } from '../../../public/room/characters/aaa/src/textures.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const publicDir = path.join(root, 'public');
const docsDir = path.join(root, 'docs', 'character-art', 'aaa');
const imagesDir = path.join(docsDir, 'images');
const CLIPS = ['idle', 'idle_breathe', 'idle_look', 'talk', 'wave', 'sit', 'sit_chair', 'walk', 'run'];
const PEOPLE = ['founder', 'staff-male', 'staff-female'];
const TEXT = 'Hello team, welcome to Startup HQ.';

// The clips are mocap takes that start and end on the rest pose; a pose is
// only the clip's real motion at its middle, so every capture seeks there.
const manifest = JSON.parse(await fsp.readFile(path.join(publicDir, 'room', 'characters', 'aaa', 'assets', 'manifest.json'), 'utf8'));
const clipSeconds = (person, clip) => manifest.avatars[person]?.animations?.find((entry) => entry.name === clip)?.seconds || 1;
const middle = (person, clip) => Number((clipSeconds(person, clip) * 0.5).toFixed(2));

// Real bone world positions (metres, in the holder's space): the pose the
// clip really puts the person in, not the channel count.
const POSE_BONES = ['Hips', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
async function readPose(page) {
  return page.evaluate((bones) => {
    const person = window.aaaStudio.state.people[0];
    if (!person) return {};
    person.root.updateMatrixWorld(true);
    const out = {};
    for (const name of bones) {
      const bone = person.bones[name];
      if (!bone) continue;
      const e = bone.matrixWorld.elements;
      out[name] = [Number(e[12].toFixed(3)), Number(e[13].toFixed(3)), Number(e[14].toFixed(3))];
    }
    return out;
  }, POSE_BONES);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const target = path.join(publicDir, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
        if (!target.startsWith(publicDir)) throw new Error('forbidden');
        const body = await fsp.readFile(target);
        res.writeHead(200, { 'content-type': MIME[path.extname(target)] || 'application/octet-stream', 'cache-control': 'no-cache' });
        res.end(body);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function settle(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function shot(page, name, caption) {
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
  generatedBy: 'tools/character-art/aaa/browser-check.mjs',
  at: new Date().toISOString(),
  node: process.version,
  chromium: browser.version(),
  clips: CLIPS,
  people: PEOPLE,
  expressions: expressionNames(),
  arkit: ARKIT_CHANNELS.length,
  visemes: VISEME_CHANNELS.length,
  streamBudget: STREAM_BUDGET,
  images: [],
  profiles: [],
  checks: {},
};

for (const profile of PROFILES) {
  const context = await browser.newContext(profile.options);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error.message || error)));
  const record = { name: profile.name, viewport: profile.options.viewport, pixelRatio: profile.options.deviceScaleFactor || 1, pageErrors };
  const started = Date.now();
  await page.goto(`${origin}/room/characters/aaa/studio.html`, { waitUntil: 'load' });
  try {
    await page.waitForFunction(() => window.aaaStudio && window.aaaStudio.state.ready === true, null, { timeout: 180000 });
    record.readyMs = Date.now() - started;
    record.boot = await page.evaluate(() => ({
      info: window.aaaStudio.renderInfo(),
      people: window.aaaStudio.people(),
      rig: window.aaaStudio.rig(),
      streaming: window.aaaStudio.streaming(),
      ready: window.aaaStudio.state.ready,
      peopleCount: window.aaaStudio.state.people.length,
    }));
    console.log(`${profile.name}: ready in ${record.readyMs} ms, ${record.boot.people.length} people, three r${record.boot.info.three}`);
    if (record.boot.info.errors.length) console.log(`${profile.name} boot errors: ${record.boot.info.errors.join(' | ')}`);

    if (profile.full) {
      // Looks: the three Business people in a row, at the middle of their idle.
      await page.evaluate((time) => window.aaaStudio.setMode('looks', { tier: 'ultra', time }), middle('founder', 'idle'));
      record.looks = await page.evaluate(() => ({ people: window.aaaStudio.people(), rig: window.aaaStudio.rig() }));
      report.images.push(await shot(page, 'looks-desktop', 'Founder and the two staff (Rocketbox Business, business formal), streamed PBR 2K'));

      // Nine mocap clips on the same three people (the GLB is parsed once).
      record.clipRuns = [];
      await page.evaluate((time) => window.aaaStudio.setMode('clips', { clip: 'idle', tier: 'ultra', time }), middle('founder', 'idle'));
      for (const clip of CLIPS) {
        await page.evaluate(({ name, time }) => window.aaaStudio.setClip(name, time), { name: clip, time: middle('founder', clip) });
        const stats = await page.evaluate(() => window.aaaStudio.people());
        const pose = await readPose(page);
        record.clipRuns.push({ clip, people: stats.length, triangles: stats.reduce((sum, entry) => sum + entry.triangles, 0), seconds: stats[0] ? stats[0].clipSeconds[clip] : 0, pose });
        report.images.push(await shot(page, `clip-${clip.replace('_', '-')}`, `The ${clip} mocap clip on the three people`));
        console.log(`${profile.name} clip ${clip}: ${stats[0]?.clipSeconds?.[clip] ?? '–'} s`);
      }

      // Wave: sample across the clip and keep the highest right hand it reaches.
      record.wavePoses = [];
      for (const fraction of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        const seconds = Number((clipSeconds('founder', 'wave') * fraction).toFixed(2));
        await page.evaluate(({ name, time }) => window.aaaStudio.setClip(name, time), { name: 'wave', time: seconds });
        record.wavePoses.push({ seconds, pose: await readPose(page) });
      }

      // Walk: the clip carries its travel on the armature node and the studio
      // holds it in place, so the person stays at the holder while the feet
      // really swing. Measure the foot travel between the two contact poses.
      record.walkSteps = [];
      for (const fraction of [0.25, 0.75]) {
        const seconds = Number((clipSeconds('founder', 'walk') * fraction).toFixed(2));
        await page.evaluate(({ name, time }) => window.aaaStudio.setClip(name, time), { name: 'walk', time: seconds });
        record.walkSteps.push({ seconds, pose: await readPose(page) });
      }
      console.log(`${profile.name} poses: ${JSON.stringify(record.clipRuns.map((run) => [run.clip, run.pose.Hips, run.pose.RightHand]))}`);

      // Expressions: measure every preset, photograph the four clearest.
      record.expressionRuns = [];
      await page.evaluate((time) => window.aaaStudio.setMode('expression', { expression: 'neutral', tier: 'high', time }), middle('founder', 'idle'));
      for (const name of expressionNames()) {
        const weights = await page.evaluate((expression) => {
          window.aaaStudio.setExpression(expression);
          return window.aaaStudio.facial()[0].weights;
        }, name);
        const active = Object.entries(weights).filter(([, value]) => value > 0.05).sort((a, b) => b[1] - a[1]);
        record.expressionRuns.push({ expression: name, active, max: active[0] ? active[0][1] : 0 });
        if (['smile', 'surprise', 'thinking', 'skeptical'].includes(name)) {
          report.images.push(await shot(page, `expression-${name}`, `The founder's face with the ${name} expression (ARKit blendshapes)`));
        }
      }

      // Blink: seek into the first real blink of the founder's schedule.
      const blinkAtTime = await page.evaluate(() => window.aaaStudio.blinkTimes(0, 1)[0]);
      record.blink = await page.evaluate((t) => {
        window.aaaStudio.setExpression('neutral');
        window.aaaStudio.setClip('idle', t + 0.08);
        return { time: Number((t + 0.08).toFixed(2)), weights: window.aaaStudio.facial()[0].weights };
      }, blinkAtTime);
      report.images.push(await shot(page, 'blink', `The founder mid-blink at ${record.blink.time} s (EyeBlink blendshapes)`));
      console.log(`${profile.name} blink: EyeBlinkLeft ${record.blink.weights.EyeBlinkLeft} at ${record.blink.time} s`);

      // Gaze: eyes turned to the founder's left and up.
      record.gaze = await page.evaluate(() => {
        window.aaaStudio.setGaze({ yaw: 0.36, pitch: 0.12 });
        return window.aaaStudio.facial()[0].weights;
      });
      report.images.push(await shot(page, 'gaze', 'The founder looking left and up (EyeLook blendshapes + head turn)'));
      console.log(`${profile.name} gaze: EyeLookOutLeft ${record.gaze.EyeLookOutLeft}, EyeLookUpLeft ${record.gaze.EyeLookUpLeft}`);

      // Lip sync: speak a sentence, seek to the strongest mouth shape.
      record.lipsync = await page.evaluate(async (text) => {
        window.aaaStudio.setGaze({ yaw: 0, pitch: 0 });
        const seconds = window.aaaStudio.say(text);
        const peak = window.aaaStudio.speakPeak(text);
        window.aaaStudio.seek(peak.t);
        const weights = window.aaaStudio.facial()[0].weights;
        const active = Object.entries(weights).filter(([, value]) => value > 0.02).sort((a, b) => b[1] - a[1]).slice(0, 6);
        return { text, seconds, peak, active };
      }, TEXT);
      report.images.push(await shot(page, 'lipsync', `The founder speaking "${TEXT}" at ${record.lipsync.peak.t} s (viseme blendshapes + jaw)`));
      console.log(`${profile.name} lipsync: ${record.lipsync.seconds} s, peak ${record.lipsync.peak.viseme} at ${record.lipsync.peak.t} s`);

      // Typing: seated at a desk with the finger layer (the typing scene frames
      // the seated person; the expression scene frames a standing face).
      record.typing = await page.evaluate(async (time) => {
        await window.aaaStudio.setMode('typing', { tier: 'high', time });
        window.aaaStudio.say('');
        window.aaaStudio.setGaze(null);
        window.aaaStudio.setClip('sit', time);
        window.aaaStudio.setFinger('typing');
        window.aaaStudio.setLookAt([0, 0.82, 0.55]);
        const motion = window.aaaStudio.fingerMotion();
        const weights = window.aaaStudio.facial()[0].weights;
        return { motion, jaw: weights.JawOpen, headPitch: weights.EyeLookDownLeft };
      }, middle('founder', 'sit'));
      report.images.push(await shot(page, 'typing', 'The founder seated and typing (mocap sit + finger taps)'));
      console.log(`${profile.name} typing: ${record.typing.motion.moved} finger joints moved, max ${record.typing.motion.maxDelta} rad`);

      // Texture streaming: 2 steps (512 albedo only) vs the completed set.
      record.streamPartial = await page.evaluate(async (time) => {
        await window.aaaStudio.setMode('stream', { tier: 'ultra', stopAfter: 2, time });
        return window.aaaStudio.streaming();
      }, middle('founder', 'idle'));
      report.images.push(await shot(page, 'stream-partial', 'Texture streaming stopped after 2 steps (512 albedo only)'));
      record.streamFull = await page.evaluate(async (time) => {
        await window.aaaStudio.setMode('stream', { tier: 'ultra', time });
        return window.aaaStudio.streaming();
      }, middle('founder', 'idle'));
      report.images.push(await shot(page, 'stream-full', 'Texture streaming complete (albedo + normal + roughness + hair cutout at 2K)'));
      console.log(`${profile.name} stream: partial ${record.streamPartial[0].steps}/${record.streamPartial[0].plan} steps, full ${record.streamFull[0].steps}/${record.streamFull[0].plan} steps, ${Math.round(record.streamFull[0].bytes / 1024)} KB`);

      // A close-up portrait for the after sheet.
      await page.evaluate((time) => window.aaaStudio.setMode('single', { tier: 'ultra', time }), middle('founder', 'idle'));
      await page.evaluate(() => window.aaaStudio.setExpression('friendly'));
      report.images.push(await shot(page, 'portrait-founder', 'The founder close up (Business_Male_01, streamed 2K PBR, friendly)'));

      // Frame rate and renderer cost per quality tier.
      record.tiers = [];
      for (const tier of ['ultra', 'high', 'low']) {
        await page.evaluate((name) => window.aaaStudio.setMode('clips', { tier: name, clip: 'idle', time: 0.2 }), tier);
        const fps = await page.evaluate(() => window.aaaStudio.measureFps(1500));
        const info = await page.evaluate(() => window.aaaStudio.renderInfo());
        record.tiers.push({ tier, fps, calls: info.calls, triangles: info.triangles, textures: info.textures, geometries: info.geometries, programs: info.programs, shadows: info.shadows, pixelRatio: info.pixelRatio });
        console.log(`${profile.name} ${tier}: ${fps} fps, ${info.calls} calls, ${info.triangles} tris, textures ${info.textures}`);
      }
    } else {
      await page.evaluate((time) => window.aaaStudio.setMode('looks', { tier: 'phone', time }), middle('founder', 'idle'));
      report.images.push(await shot(page, `looks-${profile.name}`, `The three people on the ${profile.name} viewport at the phone tier`));
      record.tiers = [];
      for (const tier of ['phone', 'high']) {
        await page.evaluate((name) => window.aaaStudio.setMode('clips', { tier: name, clip: 'idle', time: 0.2 }), tier);
        const fps = await page.evaluate(() => window.aaaStudio.measureFps(1200));
        const info = await page.evaluate(() => window.aaaStudio.renderInfo());
        record.tiers.push({ tier, fps, calls: info.calls, triangles: info.triangles, textures: info.textures, geometries: info.geometries, programs: info.programs, shadows: info.shadows, pixelRatio: info.pixelRatio });
        console.log(`${profile.name} ${tier}: ${fps} fps, ${info.calls} calls, ${info.triangles} tris`);
      }
      await page.evaluate((time) => window.aaaStudio.setMode('single', { tier: 'phone', time }), middle('founder', 'idle'));
      await page.evaluate((time) => window.aaaStudio.setClip('wave', time), middle('founder', 'wave'));
      report.images.push(await shot(page, `single-${profile.name}`, `The founder on the ${profile.name} viewport, waving`));
    }
    record.errors = await page.evaluate(() => window.aaaStudio.renderInfo().errors);
  } catch (error) {
    record.failure = String(error && error.message ? error.message : error);
    try {
      record.errorsOnFailure = await page.evaluate(() => (window.aaaStudio ? window.aaaStudio.renderInfo().errors : ['no studio object']));
      console.log(`${profile.name} errors on failure: ${record.errorsOnFailure.join(' | ')}`);
    } catch (inner) {
      record.errorsOnFailure = [String(inner)];
    }
    console.log(`${profile.name} FAILED: ${record.failure}`);
  }
  await context.close();
  report.profiles.push(record);
}

await browser.close();
await new Promise((resolve) => server.close(resolve));

const desktop = report.profiles.find((entry) => entry.name === 'desktop');
const found = (expression) => (desktop?.expressionRuns || []).find((entry) => entry.expression === expression)?.max || 0;
const streamFullOk = (desktop?.streamFull || []).every((entry) => entry.steps >= 8 && entry.plan >= 8 && entry.bytes > 1048576);

// Real poses, measured on the bones (metres): the rest pose is never shown
// as a clip, and the mocap's own root motion is respected or held.
const poseOf = (clip) => (desktop?.clipRuns || []).find((run) => run.clip === clip)?.pose || {};
const height = (point) => (Array.isArray(point) && Number.isFinite(point[1]) ? point[1] : null);
const distance = (a, b) => (Array.isArray(a) && Array.isArray(b) ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0);
const idlePose = poseOf('idle');
const sitPose = poseOf('sit');
const waveHigh = Math.max(0, ...(desktop?.wavePoses || []).map((sample) => height(sample.pose.RightHand) ?? -1));
const [walkA, walkB] = desktop?.walkSteps || [{ pose: {} }, { pose: {} }];
const walkSwing = Math.max(distance(walkA.pose.LeftFoot, walkB.pose.LeftFoot), distance(walkA.pose.RightFoot, walkB.pose.RightFoot));
report.poses = {
  idle: { hips: height(idlePose.Hips), rightHand: height(idlePose.RightHand), leftHand: height(idlePose.LeftHand), leftFoot: height(idlePose.LeftFoot) },
  wave: { rightHand: waveHigh, samples: (desktop?.wavePoses || []).map((sample) => [sample.seconds, height(sample.pose.RightHand)]) },
  sit: { hips: height(sitPose.Hips), knee: height(sitPose.LeftLeg), ankle: height(sitPose.LeftFoot) },
  walk: { footSwing: Number(walkSwing.toFixed(3)) },
};
report.checks = {
  noPageErrors: report.profiles.every((entry) => !entry.failure && entry.pageErrors.length === 0 && (entry.errors || []).length === 0),
  threeRevision: desktop?.boot?.info?.three || null,
  allPeopleLoaded: (desktop?.looks?.people || []).length === 3 && (desktop?.looks?.rig || []).every((rig) => rig.core === 22 && rig.fingers === 30),
  allClipsHaveRealMotion: (desktop?.clipRuns || []).every((run) => run.seconds > 0.5),
  idleArmsDown:
    height(idlePose.RightHand) !== null &&
    height(idlePose.LeftHand) !== null &&
    height(idlePose.Hips) !== null &&
    height(idlePose.RightShoulder) !== null &&
    height(idlePose.LeftShoulder) !== null &&
    height(idlePose.RightHand) < height(idlePose.RightShoulder) - 0.35 &&
    height(idlePose.LeftHand) < height(idlePose.LeftShoulder) - 0.35 &&
    height(idlePose.RightHand) < height(idlePose.Hips) + 0.12 &&
    height(idlePose.LeftHand) < height(idlePose.Hips) + 0.12 &&
    height(idlePose.LeftFoot) !== null &&
    height(idlePose.LeftFoot) < 0.2,
  waveRaisesHand: waveHigh > (height(idlePose.RightHand) ?? 9) + 0.25,
  sitIsSeated:
    height(sitPose.LeftLeg) !== null &&
    height(sitPose.Hips) !== null &&
    height(sitPose.LeftFoot) !== null &&
    height(sitPose.LeftLeg) > height(sitPose.Hips) - 0.2 &&
    height(sitPose.LeftFoot) < height(sitPose.LeftLeg) - 0.25 &&
    height(sitPose.LeftFoot) < 0.2,
  walkSwingsFeetInPlace: walkSwing > 0.08,
  expressionsDriveBlendshapes: found('smile') > 0.8 && found('surprise') > 0.8 && found('thinking') > 0.3,
  blinkClosesEyes: (desktop?.blink?.weights?.EyeBlinkLeft || 0) > 0.4 && (desktop?.blink?.weights?.EyeBlinkRight || 0) > 0.4,
  gazeMovesEyes: (desktop?.gaze?.EyeLookOutLeft || 0) > 0.3,
  lipsyncVisemes: (desktop?.lipsync?.active || []).some(([name, value]) => name.startsWith('viseme_') && value > 0.2),
  fingersMove: (desktop?.typing?.motion?.moved || 0) >= 4,
  textureStreamingStages: streamFullOk && (desktop?.streamPartial || []).every((entry) => entry.steps < entry.plan),
  everyProfileAtTier: report.profiles.every((entry) => (entry.tiers || []).length > 0 && entry.tiers.every((tier) => tier.fps > 0)),
};
report.checks.passed = Object.values(report.checks).every((value) => typeof value !== 'boolean' || value === true);

await fsp.writeFile(path.join(docsDir, 'report-data.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`checks: ${JSON.stringify(report.checks)}`);
process.exit(report.checks.passed ? 0 : 1);
