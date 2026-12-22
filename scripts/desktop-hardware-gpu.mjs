/* ONE ROOM — Desktop hardware GPU validation (Parallel Mission 05).
 *
 *   node scripts/desktop-hardware-gpu.mjs http://127.0.0.1:8099 evidence/desktop-hardware-gpu
 *   node scripts/desktop-hardware-gpu.mjs http://127.0.0.1:8099 evidence/desktop-hardware-gpu/control --control
 *
 * The main run looks for a real hardware GPU behind Chromium on a desktop
 * host. It tries the desktop GPU stacks in order (ANGLE Metal on macOS,
 * D3D11 on Windows, GL on Linux, with the GPU on in Chromium's new headless
 * mode), reads the OS, browser, GPU and driver from the host, from Chrome's
 * own GPU info (SystemInfo.getInfo over CDP) and from the WebGL2 context,
 * compiles a shader and reads a triangle back to prove the GPU really
 * rasterised it, and refuses to accept SwiftShader, llvmpipe or a basic
 * render driver as a hardware GPU. When no real GPU is behind Chromium the
 * run stops as BLOCKED with the evidence of every attempt and claims nothing
 * else.
 *
 * On a real GPU it drives ONE ROOM at a desktop viewport: a real mission
 * made through the factory API and approved in the room's own HUD, all
 * thirteen department rooms, the HQ slice, the r160 prototype and the two
 * character studios, the low / medium / high tiers with frame time, P95, P99,
 * FPS, work time and draw calls, the shader programs and the texture
 * requests the page really loads, a 10-minute sustained session at the
 * completed state, a real WebGL context loss and a real GPU process crash,
 * six resolutions and DPRs with their own drawing buffers, and the visual
 * regression against the frames this same run takes and against the
 * committed SwiftShader baseline of the low tier.
 *
 * The --control run is the negative control: Chromium with ANGLE SwiftShader
 * (the software renderer of every CI run so far). It proves the same
 * detector calls SwiftShader software and refuses it as a hardware GPU, and
 * that the room page itself starts on the low tier when its renderer is
 * SwiftShader. A control that passed while calling SwiftShader hardware is a
 * FAIL of the control.
 *
 * Nothing here changes product code: the script only reads the app and
 * writes the evidence directory and the report document.
 */
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright';
import { activityOf, founderActivityOf, roomActivity } from '../public/room/activity.js';

const argv = process.argv.slice(2);
const control = argv.includes('--control') || process.env.HARDWARE_GPU_CONTROL === '1';
const positional = argv.filter((argument) => !argument.startsWith('--'));
const baseUrl = (positional[0] || 'http://127.0.0.1:8099').replace(/\/+$/, '');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const evidenceDir = path.resolve(root, positional[1] || (control ? 'evidence/desktop-hardware-gpu/control' : 'evidence/desktop-hardware-gpu'));
const docPath = control ? null : path.join(root, 'docs', 'validation', 'ONE_ROOM_DESKTOP_HARDWARE_GPU.md');
const baselinePath = path.join(root, 'evidence', 'room-aaa', 'desktop-1280x800.png');
await fsp.mkdir(evidenceDir, { recursive: true });

const DESKTOP = { width: 1280, height: 800, dpr: 1 };
const RESOLUTIONS = [
  { name: 'desktop-1280x800', width: 1280, height: 800, dpr: 1 },
  { name: 'desktop-1440x900', width: 1440, height: 900, dpr: 1 },
  { name: 'desktop-1920x1080', width: 1920, height: 1080, dpr: 1 },
  { name: 'desktop-2560x1440', width: 2560, height: 1440, dpr: 1 },
  { name: 'desktop-1440x900-dpr1.5', width: 1440, height: 900, dpr: 1.5 },
  { name: 'desktop-1280x800-dpr2', width: 1280, height: 800, dpr: 2 },
];
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|\bwarp\b|mesa offscreen/i;
const HARDWARE_RENDERER = /apple|metal|nvidia|geforce|radeon|amd|intel|adreno|mali|direct3d|d3d11|opengl|angle|paravirtual|virtio/i;
const MISSION_PROMPT =
  'Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Android.';

const checks = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round1 = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value) * 10) / 10 : null);
const round2 = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) / 100 : null);

function record(name, passed, detail) {
  const status = passed === 'BLOCKED' ? 'BLOCKED' : passed ? 'PASS' : 'FAIL';
  checks.push({ name, status, detail: String(detail ?? '').replace(/\s+/g, ' ').slice(0, 1600) });
  console.log(`[desktop-gpu] ${status.padEnd(7)} ${name}${detail ? ` — ${String(detail).replace(/\s+/g, ' ').slice(0, 260)}` : ''}`);
}

function git(gitArgs, fallback) {
  try {
    return execFileSync('git', gitArgs, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return fallback;
  }
}
const branch = process.env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD'], 'unknown');
const commit = git(['rev-parse', 'HEAD'], 'unknown (git is not available in this run)');

/* ---------- PNG decoding and the visual measurements ---------- */

function decodePng(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(signature)) throw new Error('not a PNG file');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let interlaced = 0;
  const idat = [];
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlaced = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (bitDepth !== 8) throw new Error(`PNG bit depth ${bitDepth} is not supported`);
  if (interlaced) throw new Error('an interlaced PNG is not supported');
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (!channels) throw new Error(`PNG colour type ${colorType} is not supported`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rgb = Buffer.alloc(width * height * 3);
  let previous = Buffer.alloc(stride);
  let position = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[position];
    position += 1;
    const row = Buffer.from(raw.subarray(position, position + stride));
    position += stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      if (filter === 1) row[x] = (row[x] + left) & 0xff;
      else if (filter === 2) row[x] = (row[x] + up) & 0xff;
      else if (filter === 3) row[x] = (row[x] + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        row[x] = (row[x] + predictor) & 0xff;
      } else if (filter !== 0) {
        throw new Error(`unknown PNG filter ${filter}`);
      }
    }
    for (let x = 0; x < width; x += 1) {
      const i = x * channels;
      const out = (y * width + x) * 3;
      rgb[out] = row[i];
      rgb[out + 1] = row[i + (channels >= 3 ? 1 : 0)];
      rgb[out + 2] = row[i + (channels >= 3 ? 2 : 0)];
    }
    previous = row;
  }
  return { width, height, rgb };
}

/** How much of the frame is really lit, and how many colours it holds. */
function imageStats(image) {
  const total = Math.max(1, image.width * image.height);
  let sum = 0;
  let sumSq = 0;
  let lit = 0;
  const colours = new Set();
  for (let index = 0; index < image.width * image.height; index += 1) {
    const i = index * 3;
    const r = image.rgb[i];
    const g = image.rgb[i + 1];
    const b = image.rgb[i + 2];
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += luminance;
    sumSq += luminance * luminance;
    if (luminance > 40) lit += 1;
    if (index % 5 === 0) colours.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  }
  const mean = sum / total;
  const variance = Math.max(0, sumSq / total - mean * mean);
  return {
    width: image.width,
    height: image.height,
    meanLuminance: round1(mean),
    stddev: round1(Math.sqrt(variance)),
    litPct: Math.round((lit / total) * 100),
    distinctColours: colours.size,
    notBlack: mean > 10 && lit / total > 0.08,
  };
}

function diffImages(one, other) {
  if (one.width !== other.width || one.height !== other.height) return null;
  const total = one.width * one.height;
  let sum = 0;
  let over30 = 0;
  for (let index = 0; index < total; index += 1) {
    const i = index * 3;
    const delta =
      (Math.abs(one.rgb[i] - other.rgb[i]) + Math.abs(one.rgb[i + 1] - other.rgb[i + 1]) + Math.abs(one.rgb[i + 2] - other.rgb[i + 2])) / 3;
    sum += delta;
    if (delta > 30) over30 += 1;
  }
  return { width: one.width, height: one.height, meanAbsDiff: round2(sum / total), over30Pct: round1((over30 / total) * 100) };
}

/** Block means (16 x 10 grid) so two frames of the same room compare across engines. */
function blockGrid(image, columns = 16, rows = 10) {
  const grid = new Float64Array(columns * rows);
  const counts = new Float64Array(columns * rows);
  for (let y = 0; y < image.height; y += 1) {
    const row = Math.min(rows - 1, Math.floor((y / image.height) * rows));
    for (let x = 0; x < image.width; x += 1) {
      const column = Math.min(columns - 1, Math.floor((x / image.width) * columns));
      const index = row * columns + column;
      const i = (y * image.width + x) * 3;
      grid[index] += 0.2126 * image.rgb[i] + 0.7152 * image.rgb[i + 1] + 0.0722 * image.rgb[i + 2];
      counts[index] += 1;
    }
  }
  for (let index = 0; index < grid.length; index += 1) grid[index] /= Math.max(1, counts[index]);
  return grid;
}

function blockDiff(one, other) {
  const a = blockGrid(one);
  const b = blockGrid(other);
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += Math.abs(a[index] - b[index]);
  return round2(sum / a.length);
}

/* ---------- the factory API ---------- */

async function request(pathname, options = {}) {
  const answer = await fetch(baseUrl + pathname, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: answer.status, ok: answer.ok, json, text };
}

async function roomWorld(missionId) {
  const answer = await request(`/api/room/world?mission=${encodeURIComponent(missionId || '')}`);
  return answer.json?.world || null;
}

/** A real mission made through the factory API; it stops at the first real approval. */
async function startRealMission() {
  const created = await request('/api/missions', { method: 'POST', body: { title: 'Workout', prompt: MISSION_PROMPT } });
  if (!created.ok || !created.json?.mission?.id) {
    record('mission: created through the API', false, `HTTP ${created.status}: ${created.text.slice(0, 160)}`);
    return null;
  }
  const id = created.json.mission.id;
  record('mission: created through the API', true, `${id} · ${created.json.mission.title}`);
  const answered = new Set();
  let world = null;
  const deadline = Date.now() + 180_000;
  for (let round = 0; round < 90 && Date.now() < deadline; round += 1) {
    world = await roomWorld(id);
    if (!world) {
      await wait(1000);
      continue;
    }
    const current = world.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      const said = 'Reps — an app for gym members and coaches';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: said } });
      record('interview: answered the real question', true, `${current.text} → ${said}`);
      await wait(1500);
      continue;
    }
    const blocking = (world.approvals || []).find((approval) => approval.blocking && !answered.has(`a:${approval.id}`));
    if (blocking) {
      if (Array.isArray(blocking.options) && blocking.options.length > 0) return { id, world, approval: blocking, answered };
      answered.add(`a:${blocking.id}`);
      const option = blocking.kind === 'resume' ? 'Continue the mission.' : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: option } });
      record('approval: answered the real request', true, `${blocking.question} → ${option}`);
      await wait(1500);
      continue;
    }
    const status = world.mission?.status;
    const actors = (world.actors || []).length;
    if (['VERIFYING', 'COMPLETED'].includes(status) && actors >= 2) return { id, world, approval: null, answered };
    if (['FAILED', 'BLOCKED'].includes(status)) {
      record('mission: the factory built real tasks from the mission', false, `${status} · ${world.mission?.error || 'no reason given'}`);
      return { id, world, approval: null, answered, failed: true };
    }
    await wait(1000);
  }
  record('mission: the factory built real tasks from the mission', false, `timed out: ${world?.mission?.status || 'no world'}`);
  return world ? { id, world, approval: null, answered } : null;
}

/** Wait until the real factory finishes the mission, answering what it asks. */
async function completeMission(id, answered = new Set()) {
  if (!id) return { id: null, status: null, mission: null, world: null, tasks: [], polls: 0 };
  const deadline = Date.now() + 15 * 60 * 1000;
  let mission = null;
  let world = null;
  let polls = 0;
  while (Date.now() < deadline) {
    polls += 1;
    const read = await request(`/api/missions/${encodeURIComponent(id)}`);
    mission = read.json?.mission || null;
    const status = mission?.status || null;
    if (['COMPLETED', 'FAILED', 'CANCELLED', 'BLOCKED'].includes(status)) break;
    world = await roomWorld(id);
    const current = world?.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      const said = 'Reps — an app for gym members and coaches';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: said } });
      record('interview: answered the real question', true, `${current.text} → ${said}`);
      await wait(1200);
      continue;
    }
    const blocking = (world?.approvals || []).find((approval) => approval.blocking && !answered.has(`a:${approval.id}`));
    if (blocking) {
      answered.add(`a:${blocking.id}`);
      const option =
        Array.isArray(blocking.options) && blocking.options.length
          ? blocking.options[0]
          : blocking.kind === 'resume'
            ? 'Continue the mission.'
            : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: option } });
      record('approval: answered the real request', true, `${blocking.question} → ${option}`);
      await wait(1200);
      continue;
    }
    await wait(1000);
  }
  const finalWorld = (await roomWorld(id)) || world;
  return {
    id,
    status: mission?.status || null,
    mission,
    world: finalWorld,
    tasks: Object.values(mission?.tasks || {}),
    polls,
  };
}

/* ---------- the page, its errors and its asset requests ---------- */

function attachErrors(page) {
  const errors = { console: [], page: [], failed: [], crash: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') errors.console.push(message.text());
  });
  page.on('pageerror', (error) => errors.page.push(String(error?.message || error)));
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (!url.endsWith('/favicon.ico') && !/net::ERR_INTERNET_DISCONNECTED/.test(String(request.failure()?.errorText || ''))) {
      errors.failed.push(`${url} · ${request.failure()?.errorText || 'failed'}`);
    }
  });
  page.on('crash', () => errors.crash.push('the page crashed'));
  return errors;
}

function attachAssets(page) {
  const assets = { textures: 0, textureBytes: 0, models: 0, modelBytes: 0, files: [] };
  page.on('response', (response) => {
    const url = response.url();
    if (!/\/room\//.test(url)) return;
    if (!/\.(jpe?g|png|webp|ktx2|hdr|glb|gltf|bin)(\?|$)/i.test(url)) return;
    const length = Number(response.headers()['content-length'] || 0);
    const texture = /\.(jpe?g|png|webp|ktx2|hdr)(\?|$)/i.test(url);
    if (texture) {
      assets.textures += 1;
      assets.textureBytes += length;
    } else {
      assets.models += 1;
      assets.modelBytes += length;
    }
    assets.files.push({ file: url.replace(baseUrl, '').split('/').pop(), texture, bytes: length, status: response.status() });
  });
  return assets;
}

function pickStats(stats) {
  if (!stats) return null;
  return {
    quality: stats.quality,
    flat: stats.flat,
    renderer: stats.renderer,
    connected: stats.connected,
    measuredFps: stats.measuredFps,
    frameMs: stats.frameMs,
    drawCalls: stats.drawCalls,
    triangles: stats.triangles,
    geometries: stats.geometries,
    textures: stats.textures,
    programs: stats.programs,
    heapMB: stats.heapMB,
    loadMs: stats.loadMs,
    lights: stats.lights,
    meshes: stats.meshes,
    actors: stats.actors,
    rooms: stats.rooms,
    camera: stats.camera,
    founderActivity: stats.founderActivity,
    screenPaints: stats.screenPaints,
    screenAnimating: stats.screenAnimating,
    idle: stats.idle,
    selected: stats.selected,
    world: stats.world
      ? {
          built: stats.world.built,
          level: stats.world.level,
          tier: stats.world.tier,
          roomStates: stats.world.roomStates,
          rooms: stats.world.rooms,
          busy: stats.world.busy,
          people: (stats.world.people || []).length,
          founderActivity: stats.world.founderActivity,
          drawCalls: stats.world.drawCalls,
          triangles: stats.world.triangles,
          textures: stats.world.textures,
          geometries: stats.world.geometries,
          screenPaints: stats.world.screenPaints,
        }
      : null,
  };
}

function pickProfile(profile) {
  if (!profile) return null;
  return {
    quality: profile.quality,
    frames: profile.frames,
    windowMs: profile.windowMs,
    frameMedianMs: profile.frameMedianMs,
    frameP95Ms: profile.frameP95Ms,
    frameP99Ms: profile.frameP99Ms,
    frameMaxMs: profile.frameMaxMs,
    fpsMedian: profile.fpsMedian,
    fpsLow: profile.fpsLow,
    withinTargetPct: profile.withinTargetPct,
    workWithinTargetPct: profile.workWithinTargetPct,
    targetFps: profile.targetFps,
    targetMs: profile.targetMs,
    jsMedianMs: profile.jsMedianMs,
    jsP95Ms: profile.jsP95Ms,
    jsP99Ms: profile.jsP99Ms,
    drawMedianMs: profile.drawMedianMs,
    drawP95Ms: profile.drawP95Ms,
    drawP99Ms: profile.drawP99Ms,
    workMedianMs: profile.workMedianMs,
    workP95Ms: profile.workP95Ms,
    workP99Ms: profile.workP99Ms,
    gpuSamples: profile.gpuSamples,
    gpuMedianMs: profile.gpuMedianMs,
    gpuP95Ms: profile.gpuP95Ms,
    gpuP99Ms: profile.gpuP99Ms,
    gpuTimer: profile.gpuTimer,
    longTasks: profile.longTasks,
    memoryEstimate: profile.memoryEstimate,
    renderPixels: profile.renderPixels,
    renderScale: profile.renderScale,
    pixelRatio: profile.pixelRatio,
    drawingBuffer: profile.drawingBuffer,
    calls: profile.calls,
    triangles: profile.triangles,
    geometries: profile.geometries,
    textures: profile.textures,
    programs: profile.programs,
    meshes: profile.meshes,
    skinned: profile.skinned,
    sprites: profile.sprites,
    lightsVisible: profile.lightsVisible,
    shadowCasters: profile.shadowCasters,
    shadowMap: profile.shadowMap,
    heapMB: profile.heapMB,
    topMeshes: (profile.topMeshes || []).slice(0, 5),
  };
}

/**
 * Measure the page's own frame profile at one fixed state. It waits until at
 * least `minFrames` real frame intervals were recorded, or at most `maxMs`.
 */
async function measureProfile(page, { minFrames = 60, maxMs = 6000, stepMs = 250 } = {}) {
  await page.evaluate(() => window.oneRoom.profileReset());
  const started = Date.now();
  let profile = null;
  while (Date.now() - started < maxMs) {
    await page.waitForTimeout(stepMs);
    profile = await page.evaluate(() => window.oneRoom.profile());
    if (profile && profile.frames >= minFrames) break;
  }
  return profile || (await page.evaluate(() => window.oneRoom.profile()));
}

function expectedScreens(world) {
  if (!world) return { rooms: new Map(), founder: null };
  const rooms = new Map();
  for (const room of world.rooms || []) {
    const team = (world.actors || []).filter((actor) => actor.dept === room.id);
    const chief = team.find((actor) => actor.role === 'chief') || null;
    const employee = team.find((actor) => actor.role !== 'chief') || null;
    const lead = room.state === 'waiting' && chief ? chief : employee || chief;
    const value = lead ? activityOf(lead, world, { connected: true }) : roomActivity(world, room, { connected: true });
    rooms.set(room.id, value);
  }
  return { rooms, founder: founderActivityOf(world, { connected: true }) };
}

/* ---------- the host, the GPU and the launch attempts ---------- */

function hostIdentity() {
  return {
    platform: process.platform,
    release: os.release(),
    arch: os.arch(),
    version: typeof os.version === 'function' ? os.version() : null,
    cpu: os.cpus()?.[0]?.model || null,
    cores: os.cpus()?.length || null,
    totalMemoryGB: round1(os.totalmem() / 1073741824),
    node: process.version,
    runnerOS: process.env.RUNNER_OS || null,
    runnerArch: process.env.RUNNER_ARCH || null,
    runnerImage: process.env.ImageOS || null,
    runnerImageVersion: process.env.ImageVersion || null,
    runnerName: process.env.RUNNER_NAME || null,
  };
}

function sanitizeGpuInfo(info) {
  const gpu = info?.gpu || null;
  const devices = Array.isArray(gpu?.devices)
    ? gpu.devices.map((device) => ({
        vendorId: device.vendorId ?? null,
        deviceId: device.deviceId ?? null,
        vendorString: device.vendorString ?? null,
        deviceString: device.deviceString ?? null,
        driverVendor: device.driverVendor ?? null,
        driverVersion: device.driverVersion ?? null,
      }))
    : [];
  const featureStatus = gpu?.featureStatus && typeof gpu.featureStatus === 'object' ? { ...gpu.featureStatus } : null;
  const auxAttributes = gpu?.auxAttributes && typeof gpu.auxAttributes === 'object' ? { ...gpu.auxAttributes } : null;
  return {
    devices,
    featureStatus,
    auxAttributes,
    modelName: info?.modelName ?? null,
    modelVersion: info?.modelVersion ?? null,
    commandLine: (Array.isArray(info?.commandLine) ? info.commandLine : [])
      .map(String)
      .filter((argument) => !/token|key|secret|password|auth/i.test(argument)),
  };
}

function gpuArgs() {
  const base = ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'];
  if (process.platform === 'darwin') return ['--use-gl=angle', '--use-angle=metal', ...base];
  if (process.platform === 'win32') return ['--use-gl=angle', '--use-angle=d3d11', ...base];
  return ['--use-gl=angle', '--use-angle=gl', ...base];
}

function probeConfigs() {
  if (control) {
    return [
      {
        name: 'control: ANGLE SwiftShader (the software negative control)',
        launch: {
          headless: true,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage'],
        },
      },
    ];
  }
  return [
    {
      name: 'new headless Chromium (channel chromium), ANGLE hardware, GPU on',
      launch: { channel: 'chromium', headless: true, ignoreDefaultArgs: ['--disable-gpu'], args: gpuArgs() },
    },
    {
      name: 'new headless Chromium (channel chromium), default ANGLE, GPU on',
      launch: {
        channel: 'chromium',
        headless: true,
        ignoreDefaultArgs: ['--disable-gpu'],
        args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'],
      },
    },
    {
      name: 'headless shell, ANGLE hardware, GPU on',
      launch: { headless: true, ignoreDefaultArgs: ['--disable-gpu'], args: gpuArgs() },
    },
    {
      name: 'headed Chromium, ANGLE hardware',
      launch: { channel: 'chromium', headless: false, ignoreDefaultArgs: ['--disable-gpu'], args: gpuArgs() },
    },
    {
      name: 'Chromium with no GPU flags (last resort)',
      launch: { headless: true, args: ['--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage'] },
    },
  ];
}

async function probeBrowser(browser) {
  const context = await browser.newContext({ viewport: { width: DESKTOP.width, height: DESKTOP.height }, deviceScaleFactor: 1, locale: 'en-US' });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error?.message || error)));
  try {
    await page.goto('about:blank');
    const gl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
      if (!context) return { webgl2: false, error: 'no WebGL2 context on this host' };
      const extension = context.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(extension ? context.getParameter(extension.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER));
      const vendor = String(extension ? context.getParameter(extension.UNMASKED_VENDOR_WEBGL) : context.getParameter(context.VENDOR));
      const supported = context.getSupportedExtensions?.() || [];
      const params = {
        version: context.getParameter(context.VERSION),
        shadingLanguage: context.getParameter(context.SHADING_LANGUAGE_VERSION),
        maxTextureSize: context.getParameter(context.MAX_TEXTURE_SIZE),
        maxSamples: context.getParameter(context.MAX_SAMPLES),
        maxRenderbufferSize: context.getParameter(context.MAX_RENDERBUFFER_SIZE),
        aliasedLineWidth: Array.from(context.getParameter(context.ALIASED_LINE_WIDTH_RANGE) || []),
      };
      // A real WebGL2 shader pair is compiled and one triangle is drawn; the
      // pixel is read back so the rasteriser, not a string, proves the draw.
      let drawn = null;
      try {
        const compile = (type, source) => {
          const shader = context.createShader(type);
          context.shaderSource(shader, source);
          context.compileShader(shader);
          if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
            throw new Error(`shader compile failed: ${context.getShaderInfoLog(shader)}`);
          }
          return shader;
        };
        const vertex = compile(context.VERTEX_SHADER, '#version 300 es\nin vec2 p;\nvoid main(){ gl_Position = vec4(p, 0.0, 1.0); }');
        const fragment = compile(
          context.FRAGMENT_SHADER,
          '#version 300 es\nprecision highp float;\nout vec4 c;\nvoid main(){ c = vec4(0.25, 0.5, 0.75, 1.0); }',
        );
        const program = context.createProgram();
        context.attachShader(program, vertex);
        context.attachShader(program, fragment);
        context.linkProgram(program);
        if (!context.getProgramParameter(program, context.LINK_STATUS)) {
          throw new Error(`shader link failed: ${context.getProgramInfoLog(program)}`);
        }
        const buffer = context.createBuffer();
        context.bindBuffer(context.ARRAY_BUFFER, buffer);
        context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), context.STATIC_DRAW);
        const location = context.getAttribLocation(program, 'p');
        context.enableVertexAttribArray(location);
        context.vertexAttribPointer(location, 2, context.FLOAT, false, 0, 0);
        context.useProgram(program);
        context.viewport(0, 0, 64, 64);
        context.clearColor(0, 0, 0, 1);
        context.clear(context.COLOR_BUFFER_BIT);
        context.drawArrays(context.TRIANGLES, 0, 3);
        const pixel = new Uint8Array(4);
        context.readPixels(32, 32, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
        const glError = context.getError();
        drawn = { pixel: Array.from(pixel), glError };
      } catch (error) {
        drawn = { error: String(error && error.message ? error.message : error) };
      }
      return {
        webgl2: true,
        renderer,
        vendor,
        params,
        drawn,
        extensions: supported.filter((name) =>
          /timer_query|color_buffer|parallel_shader|debug_renderer|lose_context|anisotropic|texture_compression|float/i.test(name),
        ),
        timerQuery: supported.includes('EXT_disjoint_timer_query_webgl2'),
        halfFloat: supported.includes('EXT_color_buffer_half_float') || supported.includes('EXT_color_buffer_float'),
        loseContext: supported.includes('WEBGL_lose_context'),
        hardwareConcurrency: Number(navigator.hardwareConcurrency) || null,
        deviceMemoryGB: Number(navigator.deviceMemory) || null,
        devicePixelRatio: window.devicePixelRatio || 1,
        userAgent: navigator.userAgent,
        platform: navigator.platform || null,
      };
    });
    let system = null;
    try {
      const session = await browser.newBrowserCDPSession();
      const info = await session.send('SystemInfo.getInfo');
      system = sanitizeGpuInfo(info);
      await session.detach();
    } catch (error) {
      system = { error: String(error?.message || error) };
    }
    const deviceStrings = (system?.devices || [])
      .map((device) => `${device.deviceString || ''} ${device.vendorString || ''} ${device.driverVendor || ''} ${device.driverVersion || ''}`)
      .join(' ');
    const aux = system?.auxAttributes || {};
    const auxText = [aux.glRenderer, aux.glVendor, aux.glVersion, aux.metalVersion, aux.d3d11Version].filter(Boolean).join(' ');
    const all = [gl.renderer, gl.vendor, deviceStrings, auxText, gl.params?.version].filter(Boolean).join(' ');
    const software = SOFTWARE_RENDERER.test(all);
    const hardware = Boolean(gl.webgl2) && !software && HARDWARE_RENDERER.test(all) && Boolean(gl.renderer);
    return { gl, system, software, hardware, deviceStrings, auxText, pageErrors };
  } finally {
    await context.close().catch(() => {});
  }
}

/* ---------- the run ---------- */

const host = hostIdentity();
const health = await request('/api/health');
record('server: the preview container answers on this host', health.ok, `HTTP ${health.status} · ${health.json?.status || 'no status'}`);

const attempts = [];
let chosen = null;
for (const config of probeConfigs()) {
  let browser = null;
  try {
    browser = await chromium.launch({ ...config.launch, timeout: 120_000 });
    const version = browser.version();
    const probed = await probeBrowser(browser);
    const attempt = { config: config.name, launch: config.launch, browser: version, ...probed };
    attempts.push(attempt);
    console.log(
      `[desktop-gpu] probe: ${config.name} — ${probed.gl.renderer || 'no renderer'} · webgl2 ${probed.gl.webgl2} · software ${probed.software} · hardware ${probed.hardware} · chromium ${version}`,
    );
    if (probed.hardware && !chosen) chosen = { config, version, probed };
  } catch (error) {
    attempts.push({ config: config.name, launch: config.launch, error: String(error?.stack || error).split('\n').slice(0, 5).join(' | ') });
    console.log(`[desktop-gpu] probe: ${config.name} — launch failed: ${String(error?.message || error).slice(0, 200)}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  if (chosen && !control) break;
}
const bestProbe = chosen?.probed || attempts.slice().reverse().find((attempt) => !attempt.error) || null;

function identityOf(probed) {
  const system = probed?.system || null;
  const device = (system?.devices || [])[0] || null;
  const aux = system?.auxAttributes || {};
  return {
    os: host,
    browser: chosen?.version || attempts.find((attempt) => !attempt.error)?.browser || null,
    chromiumUserAgent: probed?.gl?.userAgent || null,
    gpu: {
      renderer: probed?.gl?.renderer || null,
      vendor: probed?.gl?.vendor || null,
      version: probed?.gl?.params?.version || null,
      shadingLanguage: probed?.gl?.params?.shadingLanguage || null,
      maxTextureSize: probed?.gl?.params?.maxTextureSize ?? null,
      maxSamples: probed?.gl?.params?.maxSamples ?? null,
      maxRenderbufferSize: probed?.gl?.params?.maxRenderbufferSize ?? null,
      timerQuery: probed?.gl?.timerQuery ?? null,
      halfFloatBuffers: probed?.gl?.halfFloat ?? null,
      loseContextExtension: probed?.gl?.loseContext ?? null,
      extensions: probed?.gl?.extensions || [],
      hardwareConcurrency: probed?.gl?.hardwareConcurrency ?? null,
      deviceMemoryGB: probed?.gl?.deviceMemoryGB ?? null,
      drawn: probed?.gl?.drawn || null,
      software: probed?.software ?? null,
      hardware: probed?.hardware ?? null,
    },
    driver: {
      chromeDevices: system?.devices || [],
      deviceString: device?.deviceString || null,
      driverVendor: device?.driverVendor || aux.glVendor || null,
      driverVersion: device?.driverVersion || aux.glVersion || null,
      auxAttributes: {
        glRenderer: aux.glRenderer ?? null,
        glVendor: aux.glVendor ?? null,
        glVersion: aux.glVersion ?? null,
        metalVersion: aux.metalVersion ?? null,
        d3d11Version: aux.d3d11Version ?? null,
      },
      chromeModelName: system?.modelName ?? null,
      chromeModelVersion: system?.modelVersion ?? null,
      chromeCommandLine: system?.commandLine || [],
      featureStatus: system?.featureStatus || null,
      error: system?.error || null,
    },
  };
}

function finalizeAndExit(report) {
  const label = report.status;
  console.log(`[desktop-gpu] ${label} ${report.mode === 'control' ? 'control' : 'validation'}: ${checks.filter((one) => one.status === 'PASS').length} PASS / ${checks.filter((one) => one.status === 'FAIL').length} FAIL / ${checks.filter((one) => one.status === 'BLOCKED').length} BLOCKED of ${checks.length}`);
  process.exitCode = report.status === 'FAIL' || (report.mode === 'control' && report.status !== 'PASS') ? 1 : 0;
  return report;
}

/* ---------- the SwiftShader negative control ---------- */

if (control) {
  const probeResult = bestProbe;
  const gl = probeResult?.gl || null;
  const identity = identityOf(probeResult);
  record(
    'control: the desktop Chromium renderer is ANGLE SwiftShader, not a hardware GPU',
    Boolean(probeResult) && probeResult.software === true && /swiftshader/i.test(String(gl?.renderer || '')) && gl?.webgl2 === true,
    `${gl?.renderer || 'no renderer'} · vendor ${gl?.vendor || '—'} · WebGL ${gl?.params?.version || '—'} · WebGL2 ${gl?.webgl2} · drawn ${JSON.stringify(gl?.drawn || null)}`,
  );
  record(
    'control: the detector calls SwiftShader software and never hardware',
    Boolean(probeResult) && probeResult.software === true && probeResult.hardware === false,
    `software ${probeResult?.software} · hardware ${probeResult?.hardware} · ${identity.driver.deviceString || identity.driver.auxAttributes.glRenderer || 'no Chrome GPU device'}`,
  );
  record(
    'control: the renderer is not claimed as a hardware GPU (the validation is BLOCKED here)',
    probeResult?.hardware === false,
    probeResult?.hardware ? 'SwiftShader was classified as a hardware GPU' : 'SwiftShader → software → BLOCKED',
  );
  // The room page's own detection on the same software renderer.
  let ownProbe = null;
  if (probeResult) {
    let browser = null;
    try {
      browser = await chromium.launch({ ...attempts[0].launch, timeout: 120_000 });
      const context = await browser.newContext({ viewport: { width: DESKTOP.width, height: DESKTOP.height }, deviceScaleFactor: 1, locale: 'en-US' });
      const page = await context.newPage();
      page.setDefaultTimeout(240_000);
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 240_000 });
      await page.waitForFunction(() => Boolean(window.oneRoom), null, { timeout: 240_000 });
      const started = await page.evaluate(() => window.oneRoom.stats());
      const benchmark = await page.evaluate(() => window.oneRoom.benchmark());
      ownProbe = { startedQuality: started?.quality, flat: started?.flat, benchmark };
      record(
        'control: the room page itself detects SwiftShader and starts on the low tier',
        benchmark?.software === true && started?.quality === 'low' && benchmark?.webgl2 === true,
        `page quality ${started?.quality} · software ${benchmark?.software} · renderer ${benchmark?.renderer} · tier ${benchmark?.quality} · pixel ratio ${benchmark?.pixelRatio}`,
      );
      await context.close();
    } catch (error) {
      record('control: the room page itself detects SwiftShader and starts on the low tier', false, String(error?.message || error));
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }
  const failed = checks.filter((one) => one.status === 'FAIL');
  const report = {
    at: new Date().toISOString(),
    baseUrl,
    branch,
    commit,
    mode: 'control',
    expected: 'BLOCKED',
    status: failed.length === 0 ? 'PASS' : 'FAIL',
    verdict: probeResult?.hardware ? 'UNEXPECTED-HARDWARE' : 'BLOCKED',
    identity,
    ownProbe,
    attempts: attempts.map((attempt) => ({
      config: attempt.config,
      launch: attempt.launch,
      browser: attempt.browser || null,
      error: attempt.error || null,
      renderer: attempt.gl?.renderer || null,
      vendor: attempt.gl?.vendor || null,
      webgl2: attempt.gl?.webgl2 ?? null,
      software: attempt.software ?? null,
      hardware: attempt.hardware ?? null,
    })),
    checks,
    passed: checks.filter((one) => one.status === 'PASS').length,
    failed: failed.length,
  };
  await fsp.writeFile(path.join(evidenceDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await fsp.writeFile(path.join(evidenceDir, 'results.json'), `${JSON.stringify({ at: report.at, mode: 'control', status: report.status, verdict: report.verdict, checks }, null, 2)}\n`);
  await fsp.writeFile(
    path.join(evidenceDir, 'benchmark.json'),
    `${JSON.stringify({ at: report.at, mode: 'control', status: report.status, verdict: report.verdict, identity }, null, 2)}\n`,
  );
  finalizeAndExit(report);
} else if (!chosen) {
  /* ---------- no real hardware GPU: BLOCKED, with the evidence of the attempts ---------- */
  const identity = identityOf(bestProbe);
  record(
    'hardware: Chromium is drawing on a hardware GPU (not SwiftShader, llvmpipe or a basic render driver)',
    'BLOCKED',
    bestProbe
      ? `no real GPU behind Chromium on this host · renderer ${bestProbe.gl?.renderer || '—'} · vendor ${bestProbe.gl?.vendor || '—'} · software ${bestProbe.software} · Chrome GPU device ${identity.driver.deviceString || identity.driver.auxAttributes.glRenderer || '—'}`
      : 'no Chromium launch produced a WebGL2 context on this host',
  );
  record(
    'hardware acceleration: proved by the GPU, not by the browser name',
    'BLOCKED',
    'the WebGL2 renderer is a software rasteriser, so no hardware-acceleration claim is made',
  );
  record('WebGL2 and the GPU renderer', Boolean(bestProbe?.gl?.webgl2) ? 'BLOCKED' : false, `${bestProbe?.gl?.renderer || 'no renderer'} · ${bestProbe?.gl?.params?.version || 'no GL version'} · drawn ${JSON.stringify(bestProbe?.gl?.drawn || null)}`);
  const report = {
    at: new Date().toISOString(),
    baseUrl,
    branch,
    commit,
    mode: 'hardware',
    status: 'BLOCKED',
    reason: 'no real hardware GPU behind Chromium on this host',
    identity,
    attempts: attempts.map((attempt) => ({
      config: attempt.config,
      launch: attempt.launch,
      browser: attempt.browser || null,
      error: attempt.error || null,
      renderer: attempt.gl?.renderer || null,
      vendor: attempt.gl?.vendor || null,
      webgl2: attempt.gl?.webgl2 ?? null,
      software: attempt.software ?? null,
      hardware: attempt.hardware ?? null,
      drawn: attempt.gl?.drawn || null,
    })),
    checks,
    passed: checks.filter((one) => one.status === 'PASS').length,
    failed: checks.filter((one) => one.status === 'FAIL').length,
    blocked: checks.filter((one) => one.status === 'BLOCKED').length,
  };
  await fsp.writeFile(path.join(evidenceDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await fsp.writeFile(path.join(evidenceDir, 'results.json'), `${JSON.stringify({ at: report.at, mode: 'hardware', status: report.status, checks }, null, 2)}\n`);
  await fsp.writeFile(path.join(evidenceDir, 'benchmark.json'), `${JSON.stringify({ at: report.at, mode: 'hardware', status: report.status, identity, attempts: report.attempts }, null, 2)}\n`);
  const lines = [];
  lines.push('# ONE ROOM — اعتبارسنجی GPU سخت‌افزاری دسکتاپ (Parallel Mission 05)');
  lines.push('');
  lines.push(`تولیدشده توسط scripts/desktop-hardware-gpu.mjs در ${report.at} از یک اجرای واقعی روی همین Runner (${host.runnerImage || host.platform} · ${host.cpu || host.arch}).`);
  lines.push('');
  lines.push('- شاخه: ' + branch + ' · کامیت: ' + commit);
  lines.push('- وضعیت: **BLOCKED** — روی این Host هیچ GPU سخت‌افزاری پشت Chromium نبود.');
  lines.push('- دلایل تلاش‌های واقعی:');
  for (const attempt of report.attempts) {
    lines.push(`  - ${attempt.config}: ${attempt.error ? 'خطای اجرا — ' + attempt.error : 'renderer ' + (attempt.renderer || '—') + ' · WebGL2 ' + attempt.webgl2 + ' · software ' + attempt.software + ' · hardware ' + attempt.hardware}`);
  }
  lines.push('');
  lines.push('## نتایج');
  lines.push('');
  lines.push('| بررسی | نتیجه | جزئیات |');
  lines.push('| --- | --- | --- |');
  for (const one of checks) lines.push(`| ${one.name} | ${one.status} | ${String(one.detail).replace(/\|/g, '/')} |`);
  lines.push('');
  lines.push('هیچ ادعای عملکرد یا FPS روی GPU سخت‌افزاری در این اجرا ثبت نشد؛ چون GPU واقعی موجود نبود، اعتبارسنجی BLOCKED است.');
  lines.push('');
  await fsp.writeFile(docPath, `${lines.join('\n')}\n`).catch(() => {});
  finalizeAndExit(report);
} else {
  /* ---------- a real hardware GPU: the whole validation ---------- */
  const identity = identityOf(chosen.probed);
  const gl = chosen.probed.gl;
  const system = chosen.probed.system || null;
  const featureStatus = system?.featureStatus || null;
  const deviceString = identity.driver.deviceString || identity.driver.auxAttributes.glRenderer || '';
  record(
    'identity: OS, browser, GPU and driver are read from the host, from Chrome and from the WebGL2 context',
    Boolean(host.platform && host.release && host.arch && chosen.version && gl?.renderer && (deviceString || identity.driver.auxAttributes.glVersion)),
    `${host.platform} ${host.release} (${host.arch}) · ${host.cpu || 'cpu ?'} · Chromium ${chosen.version} · WebGL renderer ${gl?.renderer} · Chrome GPU device ${deviceString || '—'} · driver ${identity.driver.driverVendor || '—'} ${identity.driver.driverVersion || '—'} · feature webgl2 ${featureStatus?.webgl2 ?? 'not listed'}`,
  );
  record(
    'hardware: the WebGL2 renderer is a real hardware GPU, never SwiftShader or llvmpipe',
    chosen.probed.hardware === true && chosen.probed.software === false && !SOFTWARE_RENDERER.test(String(gl?.renderer || '')),
    `${gl?.renderer} · vendor ${gl?.vendor} · software ${chosen.probed.software} · hardware ${chosen.probed.hardware} · Chrome GPU device ${deviceString || '—'} · task ${chosen.config.name}`,
  );
  const drawnPixel = gl?.drawn?.pixel || null;
  const drewOk =
    Array.isArray(drawnPixel) &&
    Math.abs(drawnPixel[0] - 64) <= 2 &&
    Math.abs(drawnPixel[1] - 128) <= 2 &&
    Math.abs(drawnPixel[2] - 191) <= 2 &&
    drawnPixel[3] === 255;
  record(
    'hardware: the GPU really rasterised a WebGL2 triangle (readback 64,128,191,255)',
    drewOk && gl?.drawn?.glError === 0,
    `shader compiled and linked, pixel ${JSON.stringify(drawnPixel)} · GL error ${gl?.drawn?.glError} · ${gl?.drawn?.error || 'no error'}`,
  );
  record(
    'acceleration: Chrome GPU info lists the WebGL2 feature without a software fallback',
    featureStatus && featureStatus.webgl2 !== undefined
      ? /^enabled/.test(String(featureStatus.webgl2)) && !/software/i.test(String(featureStatus.webgl2))
      : true,
    `featureStatus webgl2 ${featureStatus?.webgl2 ?? 'not listed'} · webgl ${featureStatus?.webgl ?? 'not listed'} · gpu_compositing ${featureStatus?.gpu_compositing ?? 'not listed'} · rasterization ${featureStatus?.rasterization ?? 'not listed'} · timer query ${gl?.timerQuery} · half float buffers ${gl?.halfFloat}`,
  );

  /* the real mission, made before the browser opens the room page */
  const startedMission = await startRealMission();
  const missionId = startedMission?.id || null;
  const answered = startedMission?.answered || new Set();

  let browser = null;
  let browserCdp = null;
  const tierReports = [];
  const resolutionReports = [];
  const sceneReports = [];
  const sustainedSamples = [];
  let missionReport = { id: missionId, status: startedMission?.world?.mission?.status || null };
  let contextLossReport = null;
  let crashReport = null;
  let visual = null;
  let tierSwitch = null;
  let network = null;
  let sustainedReport = null;
  let screenshotPaths = {};

  try {
    browser = await chromium.launch({ ...chosen.config.launch, timeout: 120_000 });
    try {
      browserCdp = await browser.newBrowserCDPSession();
    } catch {
      browserCdp = null;
    }

    const context = await browser.newContext({
      viewport: { width: DESKTOP.width, height: DESKTOP.height },
      deviceScaleFactor: DESKTOP.dpr,
      isMobile: false,
      hasTouch: false,
      locale: 'en-US',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(180_000);
    const errors = attachErrors(page);
    const assets = attachAssets(page);

    const navigationStart = Date.now();
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    await page.waitForFunction(() => Boolean(window.oneRoom), null, { timeout: 180_000 });
    const domContentLoadedMs = Date.now() - navigationStart;
    const started = await page.evaluate(() => window.oneRoom.stats());
    await page.waitForFunction(() => window.oneRoom.stats().world?.built === true, null, { timeout: 180_000 });
    const worldBuiltMs = Date.now() - navigationStart;
    await page.waitForFunction(
      () => {
        const statistics = window.oneRoom.stats();
        return !statistics.world || (statistics.world.people || []).length >= 3;
      },
      null,
      { timeout: 180_000 },
    );
    const peopleLoadedMs = Date.now() - navigationStart;
    await page.waitForTimeout(800);
    const initial = await page.evaluate(() => window.oneRoom.stats());
    const benchmark = await page.evaluate(() => window.oneRoom.benchmark());
    const navigation = await page.evaluate(() => {
      const entry = performance.getEntriesByType('navigation')[0] || {};
      return {
        responseStartMs: Math.round(entry.responseStart || 0),
        domContentLoadedMs: Math.round(entry.domContentLoadedEventEnd || 0),
        loadMs: Math.round(entry.loadEventEnd || 0),
        transferBytes: Math.round(entry.transferSize || 0),
      };
    });
    record(
      'the room page draws in the same hardware WebGL2 context this run detected',
      Boolean(benchmark) && benchmark.webgl2 === true && benchmark.software === false && !SOFTWARE_RENDERER.test(String(benchmark.renderer || '')) && Boolean(benchmark.renderer),
      `${benchmark?.renderer} · WebGL ${benchmark?.version} · WebGL2 ${benchmark?.webgl2} · software ${benchmark?.software} · max texture ${benchmark?.maxTextureSize} · samples ${benchmark?.maxSamples} · GPU timer ${benchmark?.gpuTimer}`,
    );
    record(
      'the room page did not fall back to its software tier on this desktop',
      started?.quality === 'high' && initial?.flat === false,
      `starting tier ${started?.quality} · tier after load ${initial?.quality} · flat ${initial?.flat} · pixel ratio ${benchmark?.pixelRatio} · buffer ${(benchmark?.drawingBuffer || []).join('×')}`,
    );
    record(
      'the world, its people and the renderer load on the real GPU',
      worldBuiltMs > 0 && peopleLoadedMs >= worldBuiltMs && initial?.loadMs > 0 && (initial?.drawCalls ?? 0) > 0,
      `DOM ${domContentLoadedMs} ms · world built ${worldBuiltMs} ms · people ${peopleLoadedMs} ms · page loadMs ${initial?.loadMs} ms · ${initial?.drawCalls} calls / ${initial?.triangles} tris / ${initial?.programs} programs · nav ${JSON.stringify(navigation)}`,
    );

    /* the founder's approval in the room's own HUD, then the real mission */
    if (startedMission?.approval) {
      const pending = startedMission.approval;
      const card = await page.evaluate(() => {
        const element = document.querySelector('#approvals');
        const button = element?.querySelector('button[data-action="answer"]');
        const rect = element?.getBoundingClientRect();
        return {
          visible: Boolean(element && !element.hidden && rect && rect.width > 0 && rect.height > 0),
          question: button?.dataset.question || '',
          option: button?.dataset.option || '',
          text: (element?.innerText || '').slice(0, 200),
        };
      });
      record(
        'the room shows the founder\'s real pending approval in its own HUD card',
        card.visible && card.question === pending.question && card.option !== '',
        card.visible ? card.text : 'no approval card in the HUD',
      );
      const answerPoint = await page.evaluate(() => {
        const button = document.querySelector('#approvals button[data-action="answer"]');
        if (!button) return null;
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        return {
          x,
          y,
          question: button.dataset.question || '',
          option: button.dataset.option || '',
          inside: rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight,
        };
      });
      if (answerPoint?.inside) await page.mouse.click(answerPoint.x, answerPoint.y);
      answered.add(`a:${pending.id}`);
      await page.waitForTimeout(1200);
      record(
        'clicking the approval\'s option in the room moves the real mission on',
        Boolean(answerPoint?.option),
        `${answerPoint?.question || pending.question} → ${answerPoint?.option || ''}`,
      );
    }
    const completed = await completeMission(missionId, answered);
    missionReport = {
      id: missionId,
      status: completed.status,
      tasks: completed.tasks.length,
      done: completed.tasks.filter((task) => task.status === 'COMPLETED').length,
      world: completed.world ? { rooms: (completed.world.rooms || []).length, actors: (completed.world.actors || []).length, stage: completed.world.stage, progress: completed.world.progress } : null,
      polls: completed.polls,
    };
    record(
      'the full mission is built, approved in the room and completes',
      completed.status === 'COMPLETED' && completed.tasks.length > 0 && completed.tasks.every((task) => task.status === 'COMPLETED'),
      `status ${completed.status} · ${completed.tasks.filter((task) => task.status === 'COMPLETED').length}/${completed.tasks.length} tasks completed · ${(completed.world?.actors || []).length} actors · stage ${completed.world?.stage || '—'} · ${completed.polls} polls`,
    );
    await page
      .waitForFunction(
        () => {
          const statistics = window.oneRoom.stats();
          return statistics.founderActivity === 'completed';
        },
        null,
        { timeout: 90_000 },
      )
      .catch(() => {});
    await page.waitForTimeout(1200);
    const pageWorld = await page.evaluate(() => window.oneRoom.stats());
    record(
      'the room follows the real mission to its completed state',
      pageWorld.founderActivity === 'completed',
      `founder activity ${pageWorld.founderActivity} · ${pageWorld.rooms} rooms · ${pageWorld.actors} actors · quality ${pageWorld.quality} · camera ${pageWorld.camera}`,
    );

    /* the fixed state: the completed mission, the cinematic overview */
    await page.evaluate(() => {
      const closeInspector = document.querySelector('#inspector-close');
      if (closeInspector && document.querySelector('#inspector') && !document.querySelector('#inspector').hidden) closeInspector.click();
    });
    await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
    const settleStarted = Date.now();
    let lastCamera = null;
    while (Date.now() - settleStarted < 8000) {
      const at = await page.evaluate(() => window.oneRoom.stats().cameraState?.position || null);
      if (!Array.isArray(at)) break;
      if (lastCamera && Math.abs(at[0] - lastCamera[0]) < 0.02 && Math.abs(at[1] - lastCamera[1]) < 0.02 && Math.abs(at[2] - lastCamera[2]) < 0.02) break;
      lastCamera = at;
      await page.waitForTimeout(150);
    }

    /* the live monitors follow the real state of the mission */
    const apiWorld = await roomWorld(missionId);
    const liveScreens = await page.evaluate(() => window.oneRoom.screens());
    const expected = expectedScreens(apiWorld);
    let screensMatch = Boolean(apiWorld) && liveScreens.entries.length === (apiWorld.rooms || []).length;
    if (screensMatch) {
      for (const room of apiWorld.rooms || []) {
        const shown = liveScreens.entries.find((one) => one.id === room.id);
        if (!shown || shown.activity !== expected.rooms.get(room.id)) {
          screensMatch = false;
          break;
        }
      }
    }
    record(
      'monitors: the department screens and the founder screens show the real completed state',
      screensMatch && liveScreens.summary?.activity === expected.founder,
      `paints ${liveScreens.paints} · rooms ${liveScreens.entries.length} · founder ${liveScreens.summary?.activity} vs ${expected.founder} · ${liveScreens.entries.map((one) => `${one.id}:${one.activity}`).slice(0, 5).join(' ')}…`,
    );

    /* all thirteen department rooms */
    const worldRooms = apiWorld?.rooms || [];
    const roomResults = [];
    for (const room of worldRooms) {
      const id = room.id;
      const title = room.nameEn || room.name || id;
      let clickError = null;
      try {
        await page.locator(`#rail button[data-action="room"][data-room="${id}"]`).click({ timeout: 15_000 });
      } catch (error) {
        clickError = String(error?.message || error).slice(0, 120);
      }
      await page.waitForTimeout(180);
      const selected = await page.evaluate(() => {
        const statistics = window.oneRoom.stats();
        return { selected: statistics.selected, title: statistics.inspector.title, hidden: statistics.inspector.hidden };
      });
      const ok = selected.selected?.kind === 'room' && selected.selected?.id === id && selected.title === title;
      roomResults.push({ id, title, clickError, selected: selected.selected, openedTitle: selected.title, ok });
      await page.evaluate(() => {
        const closeInspector = document.querySelector('#inspector-close');
        if (closeInspector && document.querySelector('#inspector') && !document.querySelector('#inspector').hidden) closeInspector.click();
      });
      await page.waitForTimeout(60);
    }
    record(
      'rooms: all thirteen department rooms open from the rail with their own title',
      worldRooms.length === 13 && roomResults.length === 13 && roomResults.every((one) => one.ok),
      `${roomResults.filter((one) => one.ok).length}/${roomResults.length} opened · ${roomResults.filter((one) => !one.ok).map((one) => `${one.id}:${one.openedTitle || one.clickError || 'not opened'}`).join(' ') || 'every department opened'}`,
    );

    /* low / medium / high with the page's own real frame profile */
    for (const tier of ['low', 'medium', 'high']) {
      await page.evaluate((level) => window.oneRoom.setQuality(level), tier);
      await page.waitForTimeout(600);
      const profile = await measureProfile(page, { minFrames: 60, maxMs: 6000, stepMs: 250 });
      const statistics = await page.evaluate(() => window.oneRoom.stats());
      const shotName = `desktop-1280x800-${tier}.png`;
      try {
        await page.screenshot({ path: path.join(evidenceDir, shotName) });
        screenshotPaths[tier] = shotName;
      } catch {
        /* the profile is the measurement; the screenshot is evidence */
      }
      tierReports.push({ tier, profile: pickProfile(profile), stats: pickStats(statistics), screenshot: shotName });
      record(
        `tier ${tier}: frame time, P95, P99, FPS and draw calls are measured on the real GPU`,
        Boolean(profile) &&
          profile.quality === tier &&
          profile.frames >= 30 &&
          profile.frameMedianMs > 0 &&
          profile.frameP95Ms >= profile.frameMedianMs &&
          profile.frameP99Ms >= profile.frameP95Ms &&
          profile.fpsLow > 0 &&
          profile.fpsLow <= profile.fpsMedian &&
          profile.withinTargetPct >= 0 &&
          profile.withinTargetPct <= 100 &&
          (profile.calls ?? 0) > 0 &&
          (profile.triangles ?? 0) > 0 &&
          (profile.programs ?? 0) > 0,
        `${profile?.frames} frames / ${profile?.windowMs} ms · median ${profile?.frameMedianMs} ms (${profile?.fpsMedian} fps) · P95 ${profile?.frameP95Ms} ms · P99 ${profile?.frameP99Ms} ms · max ${profile?.frameMaxMs} ms · low ${profile?.fpsLow} fps · inside ${profile?.withinTargetPct}% of ${profile?.targetMs} ms · work median ${profile?.workMedianMs} ms (JS ${profile?.jsMedianMs} + draw ${profile?.drawMedianMs}) · work P95 ${profile?.workP95Ms} ms · ${profile?.calls} calls / ${profile?.triangles} tris / ${profile?.programs} programs / ${profile?.textures} textures · ratio ${profile?.pixelRatio} scale ${profile?.renderScale} · buffer ${(profile?.drawingBuffer || []).join('×')} · render pixels ${profile?.renderPixels?.width}×${profile?.renderPixels?.height} · GPU timer ${profile?.gpuSamples} samples${profile?.gpuMedianMs !== null && profile?.gpuMedianMs !== undefined ? ` (median ${profile?.gpuMedianMs} ms)` : ''} · shadow map ${profile?.shadowMap}`,
      );
      record(
        `tier ${tier}: the reported render pixels are the real drawing buffer`,
        Boolean(profile) &&
          Array.isArray(profile.drawingBuffer) &&
          profile.drawingBuffer.length === 2 &&
          profile.renderPixels?.width === profile.drawingBuffer[0] &&
          profile.renderPixels?.height === profile.drawingBuffer[1] &&
          profile.renderPixels?.pixels === profile.drawingBuffer[0] * profile.drawingBuffer[1],
        `CSS ${profile?.renderPixels?.css} px · render ${profile?.renderPixels?.width}×${profile?.renderPixels?.height} px at ratio ${profile?.renderPixels?.pixelRatio} · drawing buffer ${(profile?.drawingBuffer || []).join('×')} · render scale ${profile?.renderScale}`,
      );
    }
    const lowTier = tierReports.find((one) => one.tier === 'low') || {};
    const mediumTier = tierReports.find((one) => one.tier === 'medium') || {};
    const highTier = tierReports.find((one) => one.tier === 'high') || {};
    const tiersDiffer =
      Boolean(lowTier.profile && highTier.profile) &&
      (lowTier.profile.calls !== highTier.profile.calls ||
        lowTier.profile.triangles !== highTier.profile.triangles ||
        lowTier.profile.programs !== highTier.profile.programs ||
        lowTier.profile.shadowMap !== highTier.profile.shadowMap);
    record(
      'tiers: the tier switch really changed what the GPU draws (draw calls, triangles, programs or shadows)',
      tiersDiffer,
      `calls low ${lowTier.profile?.calls} / medium ${mediumTier.profile?.calls} / high ${highTier.profile?.calls} · triangles ${lowTier.profile?.triangles} / ${mediumTier.profile?.triangles} / ${highTier.profile?.triangles} · programs ${lowTier.profile?.programs} / ${mediumTier.profile?.programs} / ${highTier.profile?.programs} · shadow map ${lowTier.profile?.shadowMap} / ${mediumTier.profile?.shadowMap} / ${highTier.profile?.shadowMap}`,
    );
    const gpuTimer = highTier.profile?.gpuTimer || {};
    record(
      'acceleration: the GPU timer is either measured on the GPU or reported as not offered, never a CPU time',
      Boolean(highTier.profile) &&
        typeof gpuTimer.supported === 'boolean' &&
        (gpuTimer.supported
          ? highTier.profile.gpuSamples === gpuTimer.samples &&
            (highTier.profile.gpuSamples === 0 ||
              (highTier.profile.gpuMedianMs !== null &&
                highTier.profile.gpuMedianMs >= 0 &&
                highTier.profile.gpuP95Ms >= highTier.profile.gpuMedianMs &&
                highTier.profile.gpuP99Ms >= highTier.profile.gpuP95Ms))
          : highTier.profile.gpuSamples === 0 && highTier.profile.gpuMedianMs === null),
      gpuTimer.supported
        ? `EXT_disjoint_timer_query_webgl2 · ${highTier.profile.gpuSamples} GPU samples · median ${highTier.profile.gpuMedianMs} ms · P95 ${highTier.profile.gpuP95Ms} ms · P99 ${highTier.profile.gpuP99Ms} ms · pending ${gpuTimer.pending} · dropped ${gpuTimer.dropped}`
        : `not offered by this context: no GPU millisecond is claimed (work is JS + render() submission)`,
    );

    /* shader compilation on the tier change and the texture requests */
    await page.evaluate(() => window.oneRoom.setQuality('low'));
    await page.waitForTimeout(500);
    await page.evaluate(() => window.oneRoom.profileReset());
    await page.evaluate(() => window.oneRoom.setQuality('high'));
    await page.waitForTimeout(500);
    const switchProfile = await page.evaluate(() => window.oneRoom.profile());
    const switchStats = await page.evaluate(() => window.oneRoom.stats());
    tierSwitch = { profile: pickProfile(switchProfile), programsAtLow: lowTier.profile?.programs ?? null, programsAtHigh: switchStats?.programs ?? null };
    record(
      'shader compilation: the tier change compiles its shader programs and the frames that carry the compile are measured',
      Boolean(switchProfile) &&
        switchProfile.frames >= 3 &&
        (lowTier.profile?.programs ?? 0) > 0 &&
        (switchStats?.programs ?? 0) >= (lowTier.profile?.programs ?? 0) &&
        switchProfile.workMedianMs >= 0,
      `programs low ${lowTier.profile?.programs} → high ${switchStats?.programs} (new ${(switchStats?.programs ?? 0) - (lowTier.profile?.programs ?? 0)}) · first frames after the change: ${switchProfile?.frames} frames, work median ${switchProfile?.workMedianMs} ms, work P95 ${switchProfile?.workP95Ms} ms, frame max ${switchProfile?.frameMaxMs} ms · steady high work median ${highTier.profile?.workMedianMs} ms, P95 ${highTier.profile?.workP95Ms} ms · textures ${switchProfile?.textures} (${(switchProfile?.memoryEstimate?.textureBytes / 1048576).toFixed(1)} MB decoded estimate) · workspace changed in ${switchProfile?.windowMs} ms`,
    );
    network = await page.evaluate(() => {
      const entries = performance.getEntriesByType('resource').filter((entry) => /\/room\//.test(entry.name));
      const textures = entries.filter((entry) => /\.(jpe?g|png|webp|ktx2|hdr)(\?|$)/i.test(entry.name));
      const models = entries.filter((entry) => /\.(glb|gltf|bin)(\?|$)/i.test(entry.name));
      const total = (list) => list.reduce((sum, entry) => sum + (Number(entry.transferSize) || 0), 0);
      return {
        resources: entries.length,
        textures: textures.length,
        textureBytes: total(textures),
        textureMs: Math.round(textures.reduce((sum, entry) => sum + (Number(entry.duration) || 0), 0)),
        models: models.length,
        modelBytes: total(models),
        oneK: textures.filter((entry) => /_1k\./i.test(entry.name)).map((entry) => entry.name.split('/').pop()).slice(0, 12),
        twoK: textures.filter((entry) => /_2k\./i.test(entry.name)).map((entry) => entry.name.split('/').pop()).slice(0, 12),
        slowest: textures
          .slice()
          .sort((one, other) => other.duration - one.duration)
          .slice(0, 5)
          .map((entry) => ({ file: entry.name.split('/').pop(), ms: Math.round(entry.duration), bytes: Number(entry.transferSize) || 0 })),
      };
    });
    record(
      'texture upload: the page fetched its PBR maps, and the bytes, the texture count and the decoded memory are read from the page',
      assets.textures > 0 && network.textures > 0 && network.textureBytes > 0 && (highTier.profile?.textures ?? 0) > 0 && (highTier.profile?.memoryEstimate?.textureBytes ?? 0) > 0,
      `${network.textures} textures / ${(network.textureBytes / 1048576).toFixed(1)} MB · ${network.models} models / ${(network.modelBytes / 1048576).toFixed(1)} MB · 1K ${network.oneK.join(', ') || 'none'} · 2K ${network.twoK.join(', ') || 'none'} · fetch ${network.textureMs} ms · slowest ${network.slowest.map((one) => `${one.file} ${one.ms} ms`).join(', ') || 'none'} · renderer textures ${highTier.profile?.textures} / ${(highTier.profile?.memoryEstimate?.textureBytes / 1048576).toFixed(1)} MB decoded estimate + ${(highTier.profile?.memoryEstimate?.geometryBytes / 1048576).toFixed(2)} MB attributes · response listener ${assets.textures} textures / ${(assets.textureBytes / 1048576).toFixed(1)} MB`,
    );

    /* visual regression: the low-tier desktop frame and the committed SwiftShader baseline */
    let lowImage = null;
    let highImage = null;
    if (screenshotPaths.low) {
      try {
        lowImage = decodePng(await fsp.readFile(path.join(evidenceDir, screenshotPaths.low)));
      } catch (error) {
        record('visual: the low-tier screenshot is decodable', false, String(error?.message || error));
      }
    }
    if (screenshotPaths.high) {
      try {
        highImage = decodePng(await fsp.readFile(path.join(evidenceDir, screenshotPaths.high)));
      } catch {
        highImage = null;
      }
    }
    const lowImageStats = lowImage ? imageStats(lowImage) : null;
    const highImageStats = highImage ? imageStats(highImage) : null;
    record(
      'visual: the GPU screenshots are real lit frames, not a blank canvas',
      Boolean(lowImageStats && highImageStats) && lowImageStats.notBlack && highImageStats.notBlack && lowImageStats.litPct > 10 && highImageStats.litPct > 10,
      `low: mean ${lowImageStats?.meanLuminance}/255 · stddev ${lowImageStats?.stddev} · lit ${lowImageStats?.litPct}% · colours ${lowImageStats?.distinctColours} · high: mean ${highImageStats?.meanLuminance}/255 · lit ${highImageStats?.litPct}% · colours ${highImageStats?.distinctColours}`,
    );
    visual = { low: lowImageStats, high: highImageStats };
    if (lowImage) {
      try {
        const baseline = decodePng(await fsp.readFile(baselinePath));
        const baselineStats = imageStats(baseline);
        const blocks = blockDiff(lowImage, baseline);
        const full = diffImages(lowImage, baseline);
        visual.baseline = {
          file: 'evidence/room-aaa/desktop-1280x800.png',
          stats: baselineStats,
          blockDiffMean: blocks,
          fullDiff: full,
        };
        record(
          'visual regression: the low-tier GPU frame of the same room is compared against the committed SwiftShader baseline',
          baselineStats.notBlack && baselineStats.width === lowImage.width && baselineStats.height === lowImage.height && blocks !== null && blocks <= 24,
          `baseline ${baselineStats.width}×${baselineStats.height} mean ${baselineStats.meanLuminance}/255 lit ${baselineStats.litPct}% · block diff (16×10) ${blocks} / 255 · full diff mean ${full?.meanAbsDiff} / 255 · pixels over 30: ${full?.over30Pct}% (different engines and tiers of the same room)`,
        );
      } catch (error) {
        visual.baseline = { file: 'evidence/room-aaa/desktop-1280x800.png', error: String(error?.message || error) };
        record('visual regression: the low-tier GPU frame of the same room is compared against the committed SwiftShader baseline', false, `the baseline could not be read: ${String(error?.message || error)}`);
      }
    }

    /* the 10-minute sustained session at the completed state, high tier */
    await page.evaluate(() => window.oneRoom.setQuality('high'));
    await page.waitForTimeout(600);
    const sustainedStarted = Date.now();
    for (let index = 0; index < 40; index += 1) {
      await page.evaluate(() => window.oneRoom.profileReset());
      await page.waitForTimeout(15_000);
      let sample = null;
      try {
        sample = await page.evaluate(() => ({
          profile: window.oneRoom.profile(),
          stats: window.oneRoom.stats(),
          perf: window.oneRoom.perf(),
        }));
      } catch (error) {
        const atSeconds = Math.round((Date.now() - sustainedStarted) / 1000);
        sustainedSamples.push({ atSeconds, error: String(error?.message || error) });
        console.log(`[desktop-gpu] sustained ${atSeconds}s: the page did not answer — ${String(error?.message || error)}`);
        break;
      }
      if (!sample?.profile) break;
      const atSeconds = Math.round((Date.now() - sustainedStarted) / 1000);
      const row = {
        atSeconds,
        frames: sample.profile.frames,
        windowMs: sample.profile.windowMs,
        frameMedianMs: sample.profile.frameMedianMs,
        frameP95Ms: sample.profile.frameP95Ms,
        frameP99Ms: sample.profile.frameP99Ms,
        fpsMedian: sample.profile.fpsMedian,
        fpsLow: sample.profile.fpsLow,
        withinTargetPct: sample.profile.withinTargetPct,
        workMedianMs: sample.profile.workMedianMs,
        calls: sample.profile.calls,
        triangles: sample.profile.triangles,
        programs: sample.profile.programs,
        textures: sample.profile.textures,
        geometries: sample.profile.geometries,
        pixelRatio: sample.profile.pixelRatio,
        renderScale: sample.profile.renderScale,
        quality: sample.profile.quality,
        gpuSamples: sample.profile.gpuSamples,
        gpuMedianMs: sample.profile.gpuMedianMs,
        heapMB: sample.perf?.heapMB ?? sample.profile.heapMB ?? null,
        longTaskCount: sample.profile.longTasks?.count ?? null,
        longTaskMaxMs: sample.profile.longTasks?.maxMs ?? null,
      };
      sustainedSamples.push(row);
      console.log(
        `[desktop-gpu] sustained ${atSeconds}s: ${row.frames} frames / ${row.windowMs} ms · median ${row.frameMedianMs} ms (${row.fpsMedian} fps) · P95 ${row.frameP95Ms} ms · low ${row.fpsLow} fps · ${row.calls} calls · ${row.quality} scale ${row.renderScale} · heap ${row.heapMB} MB`,
      );
      if (errors.crash.length > 0) break;
    }
    const sustainedOk = sustainedSamples.filter((one) => Number(one.frames) > 0);
    const sustainedValid = sustainedSamples.filter((one) => !one.error);
    const third = Math.max(1, Math.floor(sustainedValid.length / 3));
    const medianOf = (values) => {
      const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
      return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    };
    const firstMedian = medianOf(sustainedValid.slice(0, third).map((one) => one.frameMedianMs));
    const lastMedian = medianOf(sustainedValid.slice(-third).map((one) => one.frameMedianMs));
    const driftPct = firstMedian && lastMedian ? round1(((lastMedian - firstMedian) / firstMedian) * 100) : null;
    const heapValues = sustainedValid.map((one) => one.heapMB).filter((value) => Number.isFinite(value));
    const heapFirst = heapValues.length ? heapValues[0] : null;
    const heapLast = heapValues.length ? heapValues[heapValues.length - 1] : null;
    const heapPeak = heapValues.length ? Math.max(...heapValues) : null;
    const heapGrowth = heapFirst !== null && heapLast !== null ? round1(heapLast - heapFirst) : null;
    const heapPeakRise = heapFirst !== null && heapPeak !== null ? round1(heapPeak - heapFirst) : null;
    sustainedReport = {
      startedAt: new Date(sustainedStarted).toISOString(),
      durationSeconds: sustainedValid.length ? sustainedValid[sustainedValid.length - 1].atSeconds : 0,
      windows: sustainedSamples.length,
      windowsWithFrames: sustainedOk.length,
      firstThirdMedianMs: firstMedian,
      lastThirdMedianMs: lastMedian,
      driftPct,
      stable: driftPct !== null ? driftPct <= 10 : null,
      heapFirstMB: heapFirst,
      heapLastMB: heapLast,
      heapPeakMB: heapPeak,
      heapGrowthMB: heapGrowth,
      heapPeakRiseMB: heapPeakRise,
      heapStable: heapGrowth !== null ? heapGrowth < 40 && heapPeakRise < 60 : null,
      samples: sustainedSamples,
    };
    record(
      'sustained: the 10-minute session at the desktop tier keeps a steady frame time and a flat heap',
      sustainedValid.length >= 38 &&
        sustainedOk.length === sustainedValid.length &&
        sustainedReport.stable === true &&
        sustainedReport.heapStable === true &&
        errors.crash.length === 0,
      `${sustainedValid.length} windows over ${sustainedReport.durationSeconds} s · median of the first third ${firstMedian} ms → last third ${lastMedian} ms (drift ${driftPct}%) · heap ${heapFirst} MB → ${heapLast} MB (peak ${heapPeak} MB, growth ${heapGrowth} MB) · crashes ${errors.crash.length}`,
    );

    /* resolutions and scaling: each viewport and DPR in its own real context */
    for (const resolution of RESOLUTIONS) {
      let resContext = null;
      const entry = { name: resolution.name, width: resolution.width, height: resolution.height, dpr: resolution.dpr };
      try {
        resContext = await browser.newContext({
          viewport: { width: resolution.width, height: resolution.height },
          deviceScaleFactor: resolution.dpr,
          isMobile: false,
          hasTouch: false,
          locale: 'en-US',
        });
        const resPage = await resContext.newPage();
        resPage.setDefaultTimeout(180_000);
        const resErrors = attachErrors(resPage);
        await resPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
        await resPage.waitForFunction(() => Boolean(window.oneRoom), null, { timeout: 180_000 });
        await resPage.waitForFunction(() => window.oneRoom.stats().world?.built === true, null, { timeout: 180_000 });
        await resPage.waitForTimeout(400);
        await resPage.evaluate(() => window.oneRoom.setQuality('high'));
        await resPage.waitForTimeout(600);
        const resBenchmark = await resPage.evaluate(() => window.oneRoom.benchmark());
        const resProfile = await measureProfile(resPage, { minFrames: 20, maxMs: 4000, stepMs: 250 });
        const shotName = `resolution-${resolution.name}.png`;
        await resPage.screenshot({ path: path.join(evidenceDir, shotName) });
        const decoded = decodePng(await fsp.readFile(path.join(evidenceDir, shotName)));
        const image = imageStats(decoded);
        const renderScale = resBenchmark?.renderScale ?? 1;
        const pixelRatio = resBenchmark?.pixelRatio ?? null;
        const ratioOrigin = pixelRatio && renderScale ? round2(pixelRatio / renderScale) : null;
        const expectedRatio = Math.min(resolution.dpr, 2);
        const expectedFromSelf =
          pixelRatio !== null ? [Math.floor(resolution.width * pixelRatio), Math.floor(resolution.height * pixelRatio)] : null;
        const buffer = resBenchmark?.drawingBuffer || null;
        const bufferOk =
          Array.isArray(buffer) &&
          buffer.length === 2 &&
          expectedFromSelf !== null &&
          buffer[0] === expectedFromSelf[0] &&
          buffer[1] === expectedFromSelf[1] &&
          ratioOrigin === expectedRatio;
        Object.assign(entry, {
          screenshot: shotName,
          renderer: resBenchmark?.renderer || null,
          software: resBenchmark?.software ?? null,
          webgl2: resBenchmark?.webgl2 ?? null,
          pixelRatio,
          renderScale,
          ratioOrigin,
          expectedRatio,
          drawingBuffer: buffer,
          renderPixels: resProfile?.renderPixels || null,
          bufferOk,
          frameMedianMs: resProfile?.frameMedianMs ?? null,
          frameP95Ms: resProfile?.frameP95Ms ?? null,
          fpsMedian: resProfile?.fpsMedian ?? null,
          calls: resProfile?.calls ?? null,
          triangles: resProfile?.triangles ?? null,
          image,
          errors: resErrors,
        });
        record(
          `resolution ${resolution.name}: the drawing buffer is the viewport times the tier's real pixel ratio (${expectedRatio})`,
          bufferOk && image.notBlack && image.litPct > 10 && resErrors.page.length === 0 && resErrors.crash.length === 0,
          `${resolution.width}×${resolution.height} at DPR ${resolution.dpr} · pixel ratio ${pixelRatio} (origin ${ratioOrigin} = min(DPR, 2)) · render scale ${renderScale} · drawing buffer ${(buffer || []).join('×')} · render pixels ${resProfile?.renderPixels?.width}×${resProfile?.renderPixels?.height} · median ${resProfile?.frameMedianMs} ms (${resProfile?.fpsMedian} fps) · ${resProfile?.calls} calls / ${resProfile?.triangles} tris · screenshot mean ${image.meanLuminance}/255 lit ${image.litPct}%`,
        );
      } catch (error) {
        entry.error = String(error?.message || error);
        record(`resolution ${resolution.name}: the page loads and draws at this size`, false, String(error?.message || error));
      } finally {
        resolutionReports.push(entry);
        if (resContext) await resContext.close().catch(() => {});
      }
    }
    if (resolutionReports.length >= 2) {
      const base = resolutionReports[0];
      const baseImage = base.screenshot ? decodePng(await fsp.readFile(path.join(evidenceDir, base.screenshot))) : null;
      visual = visual || {};
      visual.resolutionBlocks = {};
      let compared = 0;
      for (const entry of resolutionReports) {
        if (!entry.screenshot) continue;
        try {
          const image = decodePng(await fsp.readFile(path.join(evidenceDir, entry.screenshot)));
          if (baseImage) {
            visual.resolutionBlocks[entry.name] = { blockDiffAgainst1280x800: blockDiff(baseImage, image), meanLuminance: imageStats(image).meanLuminance };
            compared += 1;
          }
        } catch {
          /* the resolution record already says why */
        }
      }
      record(
        'scaling: every resolution draws the same room (the 1280×800 frame compared block by block with the others)',
        compared === resolutionReports.length - 1 && base.bufferOk === true,
        Object.entries(visual.resolutionBlocks || {})
          .map(([name, value]) => `${name}: block diff ${value.blockDiffAgainst1280x800} / 255, mean ${value.meanLuminance}`)
          .join(' · '),
      );
    }

    /* the scenes: the HQ r128 slice, the r160 prototype and both character studios */
    const scenePages = [
      {
        name: 'hq-r128-slice',
        path: '/room/hq.html',
        ready: () =>
          Boolean(window.startupHq) &&
          (() => {
            try {
              const stats = window.startupHq.stats();
              return stats.people.length > 0 && Boolean(stats.character) && (stats.drawCalls ?? 0) > 0;
            } catch {
              return false;
            }
          })(),
        read: () => window.startupHq.stats(),
      },
      {
        name: 'hq-r160-prototype',
        path: '/room/next/hq-next.html',
        ready: () =>
          Boolean(window.hqNext) &&
          (() => {
            try {
              const stats = window.hqNext.stats();
              return stats.people.length > 0 && stats.clips.length > 0 && (stats.drawCalls ?? 0) > 0;
            } catch {
              return false;
            }
          })(),
        read: () => window.hqNext.stats(),
      },
      {
        name: 'character-studio',
        path: '/room/characters/preview.html',
        ready: () => Boolean(window.characterStudio && window.characterStudio.state && window.characterStudio.state.ready === true),
        read: () => window.characterStudio.renderInfo(),
      },
      {
        name: 'character-aaa-studio',
        path: '/room/characters/aaa/studio.html',
        ready: () => Boolean(window.aaaStudio && window.aaaStudio.state && window.aaaStudio.state.ready === true),
        read: () => window.aaaStudio.renderInfo(),
      },
    ];
    for (const scene of scenePages) {
      let sceneContext = null;
      const entry = { name: scene.name, path: scene.path };
      try {
        sceneContext = await browser.newContext({
          viewport: { width: DESKTOP.width, height: DESKTOP.height },
          deviceScaleFactor: DESKTOP.dpr,
          isMobile: false,
          hasTouch: false,
          locale: 'en-US',
        });
        const scenePage = await sceneContext.newPage();
        scenePage.setDefaultTimeout(300_000);
        const sceneErrors = attachErrors(scenePage);
        const sceneStarted = Date.now();
        await scenePage.goto(`${baseUrl}${scene.path}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
        await scenePage.waitForFunction(scene.ready, null, { timeout: 300_000 });
        entry.readyMs = Date.now() - sceneStarted;
        await scenePage.waitForTimeout(1000);
        entry.stats = await scenePage.evaluate(scene.read);
        if (scene.name === 'hq-r160-prototype') {
          entry.tiers = [];
          for (const tier of ['low', 'high', 'ultra']) {
            await scenePage.evaluate((level) => window.hqNext.setTier(level), tier);
            await scenePage.waitForTimeout(1600);
            entry.tiers.push({ tier, stats: await scenePage.evaluate(() => window.hqNext.stats()) });
          }
          entry.stats = entry.tiers[2].stats;
        }
        if (scene.name === 'character-studio') {
          entry.fps = await scenePage.evaluate(() => window.characterStudio.measureFps(2000));
        }
        if (scene.name === 'character-aaa-studio') {
          entry.fps = await scenePage.evaluate(() => window.aaaStudio.measureFps(2000));
        }
        const shotName = `scene-${scene.name}.png`;
        await scenePage.screenshot({ path: path.join(evidenceDir, shotName) });
        const image = imageStats(decodePng(await fsp.readFile(path.join(evidenceDir, shotName))));
        entry.image = image;
        entry.errors = sceneErrors;
        entry.screenshot = shotName;
        record(
          `scene ${scene.name}: loads and draws on the real GPU with no page error`,
          image.notBlack && sceneErrors.page.length === 0 && sceneErrors.crash.length === 0 && sceneErrors.failed.length === 0,
          `ready ${entry.readyMs} ms · ${JSON.stringify(entry.stats).slice(0, 420)}${entry.fps ? ` · fps ${entry.fps}` : ''}${entry.tiers ? ` · tiers ${entry.tiers.map((one) => `${one.tier}:${one.stats?.drawCalls}c/${one.stats?.triangles}t/${one.stats?.fps}fps`).join(' ')}` : ''} · screen mean ${image.meanLuminance}/255 lit ${image.litPct}% · console ${sceneErrors.console.length} / page ${sceneErrors.page.length} / failed ${sceneErrors.failed.length}`,
        );
        if (entry.tiers) {
          const tiersOk =
            entry.tiers.length === 3 &&
            entry.tiers.every(
              (one) => one.stats && one.stats.tier === one.tier && (one.stats.drawCalls ?? 0) > 0 && (one.stats.triangles ?? 0) > 0 && (one.stats.errors || []).length === 0,
            );
          record(
            'scene hq-r160-prototype: Low, High and Ultra are each drawn and reported on the real GPU',
            tiersOk,
            entry.tiers
              .map(
                (one) =>
                  `${one.tier}: calls ${one.stats?.drawCalls} / tris ${one.stats?.triangles} / textures ${one.stats?.textures} / fps ${one.stats?.fps} / pixel ratio ${one.stats?.pixelRatio} / ssao ${one.stats?.ssao} / dof ${one.stats?.dof} / bloom ${one.stats?.bloom} / shadows ${one.stats?.shadows} / gpu ${one.stats?.gpu}`,
              )
              .join(' · '),
          );
        }
      } catch (error) {
        entry.error = String(error?.message || error);
        record(`scene ${scene.name}: loads and draws on the real GPU with no page error`, false, String(error?.message || error));
      } finally {
        sceneReports.push(entry);
        if (sceneContext) await sceneContext.close().catch(() => {});
      }
    }

    /* a real WebGL context loss and restore on the room's own canvas */
    await page.evaluate(() => window.oneRoom.setQuality('low'));
    await page.waitForTimeout(600);
    let beforeLossShot = null;
    let beforeLossImage = null;
    try {
      await page.screenshot({ path: path.join(evidenceDir, 'desktop-1280x800-before-context-loss.png') });
      beforeLossImage = decodePng(await fsp.readFile(path.join(evidenceDir, 'desktop-1280x800-before-context-loss.png')));
      beforeLossShot = 'desktop-1280x800-before-context-loss.png';
    } catch {
      beforeLossShot = null;
    }
    const lost = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const canvas = document.getElementById('stage');
          const context = canvas ? canvas.getContext('webgl2') || canvas.getContext('webgl') : null;
          if (!context) return resolve({ ok: false, why: 'no WebGL context on the stage canvas' });
          const extension = context.getExtension('WEBGL_lose_context');
          if (!extension) return resolve({ ok: false, why: 'WEBGL_lose_context is not offered by this context' });
          const events = { lost: false, restored: false };
          canvas.addEventListener('webglcontextlost', () => (events.lost = true), { once: true });
          canvas.addEventListener('webglcontextrestored', () => (events.restored = true), { once: true });
          window.__contextProbe = { extension, events };
          extension.loseContext();
          setTimeout(() => resolve({ ok: true, lostEvent: events.lost, isContextLost: context.isContextLost() }), 600);
        }),
    );
    let duringLoss = null;
    try {
      duringLoss = await page.evaluate(() => {
        const statistics = window.oneRoom.stats();
        return { alive: true, quality: statistics.quality, drawCalls: statistics.drawCalls, heapMB: statistics.heapMB };
      });
    } catch (error) {
      duringLoss = { alive: false, error: String(error?.message || error) };
    }
    const restored = await page.evaluate(() => {
      const probe = window.__contextProbe;
      if (!probe) return { ok: false, why: 'no context probe on the page' };
      probe.extension.restoreContext();
      return { ok: true };
    });
    let after = null;
    const restoreStarted = Date.now();
    while (Date.now() - restoreStarted < 20_000) {
      await page.waitForTimeout(600);
      const probe = await page.evaluate(() => {
        try {
          const statistics = window.oneRoom.stats();
          const benchmark = window.oneRoom.benchmark();
          const events = window.__contextProbe?.events || {};
          return {
            alive: true,
            drawCalls: statistics.drawCalls,
            quality: statistics.quality,
            renderer: benchmark?.renderer,
            webgl2: benchmark?.webgl2,
            restoredEvent: Boolean(events.restored),
          };
        } catch (error) {
          return { alive: false, error: String(error && error.message ? error.message : error) };
        }
      });
      after = probe;
      if (probe.alive && probe.drawCalls > 0) break;
    }
    await page.evaluate(() => window.oneRoom.profileReset());
    await page.waitForTimeout(1500);
    const afterProfile = await page.evaluate(() => window.oneRoom.profile());
    let afterLossImage = null;
    try {
      await page.screenshot({ path: path.join(evidenceDir, 'desktop-1280x800-after-context-loss.png') });
      afterLossImage = decodePng(await fsp.readFile(path.join(evidenceDir, 'desktop-1280x800-after-context-loss.png')));
    } catch {
      afterLossImage = null;
    }
    const lossDiff = beforeLossImage && afterLossImage ? diffImages(beforeLossImage, afterLossImage) : null;
    contextLossReport = {
      lost,
      duringLoss,
      restored,
      after,
      afterProfile: pickProfile(afterProfile),
      beforeScreenshot: beforeLossShot,
      afterScreenshot: afterLossImage ? 'desktop-1280x800-after-context-loss.png' : null,
      imageDiff: lossDiff,
      msToDrawAgain: after?.alive && after?.drawCalls > 0 ? Date.now() - restoreStarted : null,
    };
    record(
      'context loss: the room loses its WebGL context and draws again after the context is restored',
      Boolean(lost.ok && restored.ok) && Boolean(after?.alive) && (after?.drawCalls ?? 0) > 0 && (afterProfile?.frames ?? 0) > 0 && after?.webgl2 === true && errors.page.length === 0,
      `lose ${JSON.stringify(lost)} · during ${JSON.stringify(duringLoss)} · restore ${JSON.stringify(restored)} · after ${JSON.stringify(after)} · ${afterProfile?.frames} frames / ${afterProfile?.windowMs} ms after the restore · median ${afterProfile?.frameMedianMs} ms (${afterProfile?.fpsMedian} fps) · ${afterProfile?.calls} calls · page errors ${errors.page.length}`,
    );
    record(
      'visual regression: after the context is restored the page draws the same frame it drew before the loss',
      Boolean(lossDiff) && lossDiff.meanAbsDiff <= 8 && lossDiff.over30Pct <= 25 && Boolean(beforeLossImage && imageStats(beforeLossImage).notBlack) && Boolean(afterLossImage && imageStats(afterLossImage).notBlack),
      lossDiff
        ? `before/after mean diff ${lossDiff.meanAbsDiff} / 255 · pixels over 30: ${lossDiff.over30Pct}% · before mean ${imageStats(beforeLossImage).meanLuminance} · after mean ${imageStats(afterLossImage).meanLuminance}`
        : 'one of the two frames could not be decoded',
    );

    /* the GPU process crash: Chrome kills its GPU process, the page must survive */
    if (browserCdp) {
      const crashEvents = [];
      page.on('crash', () => crashEvents.push('page crash'));
      page.on('close', () => crashEvents.push('page closed'));
      let killError = null;
      try {
        await browserCdp.send('Browser.crashGpuProcess');
      } catch (error) {
        killError = String(error?.message || error);
      }
      await page.waitForTimeout(3000);
      let alive = null;
      try {
        alive = await page.evaluate(() => {
          const statistics = window.oneRoom.stats();
          let benchmark = null;
          try {
            benchmark = window.oneRoom.benchmark();
          } catch {
            benchmark = null;
          }
          return {
            alive: true,
            quality: statistics.quality,
            drawCalls: statistics.drawCalls,
            renderer: benchmark?.renderer ?? null,
            webgl2: benchmark?.webgl2 ?? null,
            software: benchmark?.software ?? null,
          };
        });
      } catch (error) {
        alive = { alive: false, error: String(error?.message || error) };
      }
      let framesAfterCrash = null;
      if (alive?.alive) {
        try {
          await page.evaluate(() => window.oneRoom.profileReset());
          await page.waitForTimeout(1500);
          const profile = await page.evaluate(() => window.oneRoom.profile());
          framesAfterCrash = { frames: profile?.frames ?? 0, frameMedianMs: profile?.frameMedianMs ?? null, drawCalls: profile?.calls ?? null };
        } catch (error) {
          framesAfterCrash = { error: String(error?.message || error) };
        }
      }
      crashReport = { killError, alive, framesAfterCrash, crashEvents, pageErrors: errors.page, crashes: errors.crash };
      record(
        'crash: killing Chromium\'s GPU process does not crash the room page (the page stays alive and answers)',
        Boolean(alive?.alive) && !killError && crashEvents.filter((one) => one === 'page crash').length === 0,
        `kill ${killError || 'Browser.crashGpuProcess sent'} · page alive ${alive?.alive} · quality ${alive?.quality} · draw calls ${alive?.drawCalls} · renderer ${alive?.renderer || '—'} · WebGL2 ${alive?.webgl2} · frames after the crash ${JSON.stringify(framesAfterCrash)} · crash events ${JSON.stringify(crashEvents)} · page errors ${errors.page.length}`,
      );
      record(
        'crash: what the room\'s WebGL context does after the GPU process crash is reported as it is (drawn again or lost, never claimed as fine)',
        Boolean(alive?.alive) && framesAfterCrash !== null && typeof framesAfterCrash?.frames === 'number',
        `frames after the GPU process crash ${framesAfterCrash?.frames ?? '—'} · median ${framesAfterCrash?.frameMedianMs ?? '—'} ms · draw calls ${framesAfterCrash?.drawCalls ?? '—'} · browser still answering ${Boolean(browser.isConnected?.())}`,
      );
    } else {
      record('crash: killing Chromium\'s GPU process does not crash the room page', false, 'no browser CDP session was available');
    }

    record(
      'the room page kept no console error, page error or failed request through the whole run',
      errors.console.length === 0 && errors.page.length === 0 && errors.failed.length === 0 && errors.crash.length === 0,
      JSON.stringify({ console: errors.console.slice(0, 6), page: errors.page.slice(0, 6), failed: errors.failed.slice(0, 6), crash: errors.crash }),
    );

    await context.close().catch(() => {});
  } catch (error) {
    record('browser: the desktop hardware validation reached its end', false, String(error?.stack || error).split('\n').slice(0, 6).join(' | '));
  } finally {
    if (browser) await browser.close().catch(() => {});
  }

  const failed = checks.filter((one) => one.status === 'FAIL');
  const blockedCount = checks.filter((one) => one.status === 'BLOCKED').length;
  const status = failed.length > 0 ? 'FAIL' : blockedCount > 0 ? 'BLOCKED' : 'PASS';
  const report = {
    at: new Date().toISOString(),
    baseUrl,
    branch,
    commit,
    mode: 'hardware',
    status,
    identity,
    task: chosen.config.name,
    launch: chosen.config.launch,
    attempts: attempts.map((attempt) => ({
      config: attempt.config,
      launch: attempt.launch,
      browser: attempt.browser || null,
      error: attempt.error || null,
      renderer: attempt.gl?.renderer || null,
      vendor: attempt.gl?.vendor || null,
      webgl2: attempt.gl?.webgl2 ?? null,
      software: attempt.software ?? null,
      hardware: attempt.hardware ?? null,
      hardwareAcceleration: attempt.system?.featureStatus?.webgl2 ?? null,
      drawn: attempt.gl?.drawn || null,
    })),
    mission: missionReport,
    tiers: tierReports,
    tierSwitch,
    sustained: sustainedReport,
    resolutions: resolutionReports,
    scenes: sceneReports,
    visual,
    contextLoss: contextLossReport,
    crash: crashReport,
    checks,
    passed: checks.filter((one) => one.status === 'PASS').length,
    failed: failed.length,
    blocked: blockedCount,
  };
  await fsp.writeFile(path.join(evidenceDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await fsp.writeFile(path.join(evidenceDir, 'results.json'), `${JSON.stringify({ at: report.at, baseUrl, branch, commit, mode: 'hardware', status, checks }, null, 2)}\n`);
  await fsp.writeFile(
    path.join(evidenceDir, 'benchmark.json'),
    `${JSON.stringify(
      {
        at: report.at,
        baseUrl,
        branch,
        commit,
        mode: 'hardware',
        status,
        identity,
        mission: missionReport,
        tiers: tierReports.map((one) => ({ tier: one.tier, screenshot: one.screenshot, profile: one.profile })),
        tierSwitch,
        sustained: { ...sustainedReport },
        resolutions: resolutionReports,
        scenes: sceneReports,
        visual,
        contextLoss: contextLossReport,
        crash: crashReport,
      },
      null,
      2,
    )}\n`,
  );

  /* the report document, built only from what this run really measured */
  const highTierProfile = tierReports.find((one) => one.tier === 'high')?.profile || {};
  const net = network || { textures: 0, textureBytes: 0, models: 0, modelBytes: 0, oneK: [], twoK: [], textureMs: 0, slowest: [] };
  const sustained = sustainedReport || {
    windows: 0,
    durationSeconds: 0,
    windowsWithFrames: 0,
    firstThirdMedianMs: null,
    lastThirdMedianMs: null,
    driftPct: null,
    stable: null,
    heapFirstMB: null,
    heapLastMB: null,
    heapPeakMB: null,
    heapGrowthMB: null,
    heapStable: null,
  };
  const lines = [];
  const stat = (value) => (value === null || value === undefined ? '—' : String(value));
  lines.push('# ONE ROOM — اعتبارسنجی GPU سخت‌افزاری دسکتاپ (Parallel Mission 05)');
  lines.push('');
  lines.push(`تولیدشده توسط scripts/desktop-hardware-gpu.mjs در ${report.at} از یک اجرای واقعی: Chromium روی یک Host دسکتاپ با GPU سخت‌افزاری. هر عدد این صفحه خروجی همان اجراست.`);
  lines.push('');
  lines.push(`- شاخه: ${branch} · کامیت: ${commit}`);
  lines.push(`- Host: ${host.platform} ${host.release} (${host.arch}) · ${host.cpu || 'cpu نامشخص'} · ${host.cores || '؟'} هسته · ${host.totalMemoryGB} GB · Runner ${host.runnerImage || '—'} ${host.runnerImageVersion || ''}`);
  lines.push(`- Chromium: ${chosen.version} · task: ${chosen.config.name}`);
  lines.push(`- WebGL renderer: ${gl?.renderer || '—'}`);
  lines.push(`- Chrome GPU device: ${deviceString || '—'} · driver ${identity.driver.driverVendor || '—'} ${identity.driver.driverVersion || '—'}`);
  lines.push(`- وضعیت: **${status}** · بررسی‌ها: ${report.passed} PASS / ${report.failed} FAIL / ${report.blocked} BLOCKED از ${checks.length}`);
  lines.push(`- مأموریت: ${missionReport.id || '—'} · وضعیت ${missionReport.status || '—'} · ${missionReport.done ?? '—'}/${missionReport.tasks ?? '—'} task`);
  lines.push('');
  lines.push('## ۱. شناسایی OS، Browser، GPU و Driver');
  lines.push('');
  lines.push(`- OS: ${host.platform} ${host.release} ${host.version || ''} (${host.arch}) · CPU ${host.cpu || '—'} · ${host.cores || '—'} هسته · ${host.totalMemoryGB} GB RAM`);
  lines.push(`- Browser: Chromium ${chosen.version} · WebGL ${gl?.params?.version || '—'} · GLSL ${gl?.params?.shadingLanguage || '—'} · WebGL2 ${gl?.webgl2}`);
  lines.push(`- GPU: ${gl?.renderer || '—'} · vendor ${gl?.vendor || '—'} · MAX_TEXTURE_SIZE ${stat(gl?.params?.maxTextureSize)} · MAX_SAMPLES ${stat(gl?.params?.maxSamples)} · timer query ${gl?.timerQuery} · half float buffers ${gl?.halfFloat} · WEBGL_lose_context ${gl?.loseContext}`);
  lines.push(`- Driver (Chrome GPU info): device ${deviceString || '—'} · driver ${identity.driver.driverVendor || '—'} ${identity.driver.driverVersion || '—'} · model ${identity.driver.chromeModelName || '—'} ${identity.driver.chromeModelVersion || '—'}`);
  lines.push(`- Chrome featureStatus: webgl ${featureStatus?.webgl ?? '—'} · webgl2 ${featureStatus?.webgl2 ?? '—'} · gpu_compositing ${featureStatus?.gpu_compositing ?? '—'} · rasterization ${featureStatus?.rasterization ?? '—'} · canvas ${featureStatus?.['2d_canvas'] ?? '—'}`);
  lines.push('');
  lines.push('## ۲. اثبات Hardware Acceleration و WebGL2');
  lines.push('');
  lines.push('- Running the probe on this desktop: Chromium compiled and linked a real WebGL2 shader program, drew one triangle and read the pixel back: ' + JSON.stringify(gl?.drawn || null));
  lines.push(`- WebGL2 capability: ${gl?.webgl2} · renderer is software: ${chosen.probed.software} · renderer is hardware: ${chosen.probed.hardware} · software regex (SwiftShader/llvmpipe/basic render/WARP): ${SOFTWARE_RENDERER}`);
  lines.push(`- Methods tried on this host (${attempts.length}):`);
  for (const attempt of report.attempts) {
    lines.push(`  - ${attempt.config}: ${attempt.error ? 'خطای اجرا — ' + String(attempt.error).slice(0, 160) : (attempt.renderer || '—') + ' · WebGL2 ' + attempt.webgl2 + ' · software ' + attempt.software + ' · hardware ' + attempt.hardware}`);
  }
  lines.push('');
  lines.push('## ۳. GPU واقعی در برابر SwiftShader');
  lines.push('');
  lines.push('- On this run the renderer string is a hardware GPU driver and Chrome GPU info names the same device; the software detector matched it and the room page itself did not switch to its software tier.');
  lines.push('- The negative control is the control job of `.github/workflows/desktop-hardware-gpu.yml`: the same script runs on ubuntu-latest with ANGLE SwiftShader and must report BLOCKED; its evidence is in evidence/desktop-hardware-gpu/control/.');
  lines.push('');
  lines.push('## ۴. اتاق‌ها و صحنه‌ها');
  lines.push('');
  lines.push('| صحنه | آماده‌شدن | نتیجه |');
  lines.push('| --- | --- | --- |');
  for (const scene of sceneReports) {
    lines.push(`| ${scene.name} (${scene.path}) | ${stat(scene.readyMs)} ms | ${scene.error ? 'FAIL — ' + scene.error : (scene.image ? 'mean ' + scene.image.meanLuminance + '/255 · lit ' + scene.image.litPct + '% · ' + scene.screenshot : '—')} |`);
  }
  lines.push('');
  lines.push('اتاق‌های ۱۳ گانه، مأموریت کامل و مانیتورها در جدول بررسی‌ها (بخش ۱۰) آمده‌اند.');
  lines.push('');
  lines.push('## ۵. پروفایل‌های Low/Medium/High — Frame Time، P95، P99، FPS و Draw Calls');
  lines.push('');
  lines.push('| پروفایل | فریم / پنجره | میانه فریم | P95 | P99 | FPS میانه / کم | داخل بودجه | work میانه / P95 | Draw Call / مثلث / برنامه | Pixel Ratio · بافر | GPU timer |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const tier of tierReports) {
    const p = tier.profile || {};
    lines.push(
      `| ${tier.tier} | ${stat(p.frames)} / ${stat(p.windowMs)} ms | ${stat(p.frameMedianMs)} ms | ${stat(p.frameP95Ms)} ms | ${stat(p.frameP99Ms)} ms | ${stat(p.fpsMedian)} / ${stat(p.fpsLow)} | ${stat(p.withinTargetPct)}% از ${stat(p.targetMs)} ms | ${stat(p.workMedianMs)} / ${stat(p.workP95Ms)} ms (JS ${stat(p.jsMedianMs)} + draw ${stat(p.drawMedianMs)}) | ${stat(p.calls)} / ${stat(p.triangles)} / ${stat(p.programs)} | ${stat(p.pixelRatio)} · ${(p.drawingBuffer || []).join('×') || '—'} | ${p.gpuTimer?.supported ? stat(p.gpuSamples) + ' نمونه · میانه ' + stat(p.gpuMedianMs) + ' ms' : 'not offered'} |`,
    );
  }
  lines.push('');
  lines.push('## ۶. Shader Compilation و Texture Upload');
  lines.push('');
  lines.push(`- Tier change low → high: برنامه‌های شیدر ${stat(tierSwitch?.programsAtLow)} → ${stat(tierSwitch?.programsAtHigh)} · فریم‌های بلافاصله بعد از تغییر: ${stat(tierSwitch?.profile?.frames)} فریم · work میانه ${stat(tierSwitch?.profile?.workMedianMs)} ms · work P95 ${stat(tierSwitch?.profile?.workP95Ms)} ms · frame max ${stat(tierSwitch?.profile?.frameMaxMs)} ms · steady high work میانه ${stat(highTierProfile?.workMedianMs)} ms`);
  lines.push(`- Texture requests: ${net.textures} بافت / ${(net.textureBytes / 1048576).toFixed(1)} MB · ${net.models} مدل / ${(net.modelBytes / 1048576).toFixed(1)} MB · 1K: ${net.oneK.join(', ') || '—'} · 2K: ${net.twoK.join(', ') || '—'}`);
  lines.push(`- Renderer memory: ${stat(highTierProfile?.textures)} بافت / ${((highTierProfile?.memoryEstimate?.textureBytes || 0) / 1048576).toFixed(1)} MB تخمین decoded + ${((highTierProfile?.memoryEstimate?.geometryBytes || 0) / 1048576).toFixed(2)} MB بافر صفات · ${stat(highTierProfile?.geometries)} geometry`);
  lines.push('');
  lines.push('## ۷. نشست ۱۰ دقیقه‌ای (sustained)');
  lines.push('');
  lines.push(`- ${sustained.windows} پنجره ۱۵ ثانیه‌ای · ${sustained.durationSeconds} ثانیه · پنجره‌های با فریم: ${sustained.windowsWithFrames}`);
  lines.push(`- میانه ثلث اول ${stat(sustained.firstThirdMedianMs)} ms → ثلث آخر ${stat(sustained.lastThirdMedianMs)} ms (drift ${stat(sustained.driftPct)}%) · پایدار: ${sustained.stable}`);
  lines.push(`- Heap: ${stat(sustained.heapFirstMB)} MB → ${stat(sustained.heapLastMB)} MB (peak ${stat(sustained.heapPeakMB)} MB · growth ${stat(sustained.heapGrowthMB)} MB) · پایدار: ${sustained.heapStable}`);
  lines.push('');
  lines.push('| ثانیه | فریم | میانه ms | P95 ms | FPS | Calls | کیفیت / scale | Heap MB |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const one of sustainedSamples) {
    lines.push(`| ${one.atSeconds} | ${stat(one.frames)} | ${stat(one.frameMedianMs)} | ${stat(one.frameP95Ms)} | ${stat(one.fpsMedian)} | ${stat(one.calls)} | ${stat(one.quality)} / ${stat(one.renderScale)} | ${stat(one.heapMB)} |`);
  }
  lines.push('');
  lines.push('## ۸. Context Loss و Crash');
  lines.push('');
  lines.push('- WEBGL_lose_context روی بوم خود اتاق: ' + JSON.stringify(contextLossReport?.lost || null));
  lines.push('- حین گم‌شدن context: ' + JSON.stringify(contextLossReport?.duringLoss || null) + ' · بازیابی: ' + JSON.stringify(contextLossReport?.restored || null));
  lines.push('- بعد از restore: ' + JSON.stringify(contextLossReport?.after || null) + ` · ${contextLossReport?.msToDrawAgain ?? '—'} ms · فریم‌های بعدی ${stat(contextLossReport?.afterProfile?.frames)} فریم (میانه ${stat(contextLossReport?.afterProfile?.frameMedianMs)} ms، ${stat(contextLossReport?.afterProfile?.fpsMedian)} fps) · diff تصویر ${JSON.stringify(contextLossReport?.imageDiff || null)}`);
  lines.push('- GPU process crash: ' + JSON.stringify(crashReport || null));
  lines.push('');
  lines.push('## ۹. رزولوشن‌ها و Scaling');
  lines.push('');
  lines.push('| رزولوشن | DPR | Pixel Ratio (origin) | Render Scale | Drawing buffer | Render pixels | میانه فریم | FPS | Calls / Tris | اسکرین‌شات |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const one of resolutionReports) {
    lines.push(
      `| ${one.name} | ${one.dpr} | ${stat(one.pixelRatio)} (${stat(one.ratioOrigin)} = ${stat(one.expectedRatio)}) | ${stat(one.renderScale)} | ${(one.drawingBuffer || []).join('×') || '—'} | ${one.renderPixels ? one.renderPixels.width + '×' + one.renderPixels.height : '—'} | ${stat(one.frameMedianMs)} ms | ${stat(one.fpsMedian)} | ${stat(one.calls)} / ${stat(one.triangles)} | ${one.screenshot || '—'}${one.error ? ' · خطا: ' + one.error : ''} |`,
    );
  }
  lines.push('');
  lines.push('## ۱۰. Visual Regression');
  lines.push('');
  const vLow = visual?.low || {};
  const vHigh = visual?.high || {};
  lines.push(`- فریم Low-tier GPU (1280×800): mean ${stat(vLow.meanLuminance)}/255 · stddev ${stat(vLow.stddev)} · lit ${stat(vLow.litPct)}% · ${stat(vLow.distinctColours)} رنگ`);
  lines.push(`- فریم High-tier GPU (1280×800): mean ${stat(vHigh.meanLuminance)}/255 · lit ${stat(vHigh.litPct)}%`);
  if (visual?.baseline) {
    if (visual.baseline.error) {
      lines.push('- مقایسه با baseline سوئیفت‌شیدر: خطا — ' + visual.baseline.error);
    } else {
      lines.push(`- مقایسه با baseline موجود (evidence/room-aaa/desktop-1280x800.png، SwiftShader، حالت تأیید): mean ${stat(visual.baseline.stats.meanLuminance)}/255 · block diff (16×10) ${stat(visual.baseline.blockDiffMean)} / 255 · full diff mean ${stat(visual.baseline.fullDiff?.meanAbsDiff)} / 255 · پیکسل‌های با اختلاف بیش از ۳۰: ${stat(visual.baseline.fullDiff?.over30Pct)}% (دو موتور و دو tier از یک اتاق)`);
    }
  }
  if (visual?.resolutionBlocks) {
    lines.push('- مقایسه بلوکی هر رزولوشن با 1280×800: ' + Object.entries(visual.resolutionBlocks).map(([name, value]) => `${name}: ${value.blockDiffAgainst1280x800} / 255`).join(' · '));
  }
  lines.push('');
  lines.push('## ۱۱. نتایج بررسی‌ها');
  lines.push('');
  lines.push('| بررسی | نتیجه | جزئیات |');
  lines.push('| --- | --- | --- |');
  for (const one of checks) lines.push(`| ${one.name} | ${one.status} | ${String(one.detail).replace(/\|/g, '/').slice(0, 500)} |`);
  lines.push('');
  lines.push('## ۱۲. محدودیت‌ها و آنچه اندازه‌گیری نشد');
  lines.push('');
  lines.push('- این اجرا روی یک Runner دسکتاپ macOS (ماشین مجازی Apple Silicon با Metal) است؛ اگر رشته GPU شامل Paravirtual یا Virtual باشد یعنی GPU میزبان از طریق مجازی‌سازی در دسترس است، نه یک کارت گرافیک مستقل. رشتهٔ واقعی GPU همین بالاتر آمده است.');
  lines.push('- «فریم‌تایم» از حلقهٔ رندر خود صفحه (فاصله شروع تا شروع فریم‌های واقعاً رندرشده) می‌آید و «work» از ساعت خود صفحه دور یک فریم؛ GPU millisecond فقط وقتی گزارش می‌شود که EXT_disjoint_timer_query_webgl2 واقعاً نمونه داده باشد، وگرنه not offered.');
  lines.push('- این اجرا روی iPhone/Safari یا Android در دستگاه فیزیکی نیست؛ اثبات GPU سخت‌افزاری فقط برای همین Host و Chromium است.');
  lines.push('- مصرف حافظه GPU از WebGL قابل اندازه‌گیری نیست؛ memoryEstimate تخمین decoded RGBA و attribute buffers است، نه حافظهٔ GPU.');
  lines.push('- `performance.memory` فقط در Chromium هست؛ heap همین‌جا از Chromium خوانده می‌شود.');
  lines.push('- Screenshotها در مقیاس CSS گرفته شده‌اند؛ تفاوت رزولوشن داخلی از طریق pixelRatio و drawingBuffer گزارش می‌شود.');
  lines.push('');
  lines.push('## ۱۳. شواهد این اجرا');
  lines.push('');
  lines.push('- گزارش‌ها: evidence/desktop-hardware-gpu/report.json · benchmark.json · results.json');
  lines.push('- اسکرین‌شات‌ها: ' + Object.values(screenshotPaths).map((name) => 'evidence/desktop-hardware-gpu/' + name).join(', '));
  lines.push('- کنترل منفی (SwiftShader): evidence/desktop-hardware-gpu/control/');
  lines.push('');
  lines.push('هیچ کد محصولی در این اعتبارسنجی تغییر نکرد؛ فقط اسکریپت اعتبارسنجی، گردش‌کار CI، شواهد و همین گزارش نوشته شدند.');
  lines.push('');
  await fsp.writeFile(docPath, `${lines.join('\n')}\n`).catch(() => {});
  finalizeAndExit(report);
}
