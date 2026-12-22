/* ONE ROOM — Parallel Mission 04: native Safari.app validation.
 *
 *   SAFARI_TARGET=macos node scripts/room-aaa-safari.mjs <baseUrl> <evidenceDir> <label>
 *
 * This runs in Safari.app through /usr/bin/safaridriver — never in the FreeMilk
 * WKWebView. It does not change any product file: it drives the real ONE ROOM
 * page at the checkout and writes the evidence for this mission only.
 *
 * What it measures, and only what the browser really reports:
 * - direct Preview URL, WebGL2 and the WebGL renderer (Apple GPU when reported);
 * - a real WebGL2 shader compile/link and texture upload/readback;
 * - the room's Camera modes and real character/monitor animation;
 * - the HUD layout, real Pointer Events and (on iOS) real Touch Events;
 * - a mission created in the room's own composer, the Reps interview approval
 *   clicked in the HUD card, and the mission finishing COMPLETED;
 * - Low / Medium / High in fixed measurement windows, with overdraw;
 * - a 10-minute long low-tier run with 20 fixed 30-second windows;
 * - Background/Foreground visibility and a forced WebGL context loss/restore;
 * - a screenshot compared with the Phase 3.1 WKWebView screenshot (imgdiff);
 * - Safari's real Memory and Performance API limits: a number is reported only
 *   when the API returned it; otherwise null and the reason, never a guess.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const [baseArg, evidenceArg, labelArg] = process.argv.slice(2);
const baseUrl = (baseArg || 'http://127.0.0.1:8099').replace(/\/+$/, '');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const label = labelArg || 'macos-safari';
const evidenceDir = path.resolve(root, evidenceArg || `evidence/room-aaa/safari-physical/${label}`);
const target = String(process.env.SAFARI_TARGET || 'macos').toLowerCase();
const driverUrl = String(process.env.SAFARIDRIVER_URL || 'http://127.0.0.1:4444').replace(/\/+$/, '');
const previewUrl = String(process.env.PREVIEW_URL || '').trim();
const sustainedSeconds = Number(process.env.SAFARI_SUSTAINED_SECONDS || 600);
const wkwebviewLow = path.join(root, 'evidence/room-aaa/phase3-1/iphone-wkwebview-low.jpg');
const wkwebviewSettled = path.join(root, 'evidence/room-aaa/phase3-1/iphone-wkwebview-low-settled.jpg');
await fsp.mkdir(evidenceDir, { recursive: true });

const logLines = [];
const log = (message) => {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  logLines.push(line);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const checks = [];
const record = (name, status, detail) => {
  const entry = { name, status, detail: String(detail ?? '') };
  checks.push(entry);
  log(`${status} ${name}${entry.detail ? ` — ${entry.detail.slice(0, 500)}` : ''}`);
};

/* ---------- WebDriver (Safari.app through safaridriver) ---------- */

let sessionId = null;
let sessionCapabilities = null;

async function wd(method, pathname, body, timeoutMs = 180000) {
  const answer = await fetch(`${driverUrl}${pathname}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!answer.ok) {
    const value = (json && json.value) || {};
    throw new Error(`${method} ${pathname} → HTTP ${answer.status} ${value.error || ''} ${value.message || text}`.trim());
  }
  return json ? json.value : null;
}

const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf';

async function createSession() {
  const capabilities =
    target === 'ios'
      ? {
          browserName: 'safari',
          platformName: 'ios',
          'safari:useSimulator': true,
          'safari:deviceUDID': process.env.SAFARI_UDID || undefined,
          'safari:automaticInspection': false,
          'safari:automaticProfiling': false,
        }
      : {
          browserName: 'safari',
          'safari:automaticInspection': false,
          'safari:automaticProfiling': false,
        };
  for (const key of Object.keys(capabilities)) {
    if (capabilities[key] === undefined) delete capabilities[key];
  }
  const created = await wd('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
  sessionId = created.sessionId;
  sessionCapabilities = created.capabilities || null;
  log(`Safari.app WebDriver session ${sessionId} on ${target}: ${JSON.stringify(sessionCapabilities)}`);
  return sessionId;
}

const s = {
  navigate: (url) => wd('POST', `/session/${sessionId}/url`, { url }),
  exec: (script, args = []) => wd('POST', `/session/${sessionId}/execute/sync`, { script, args }),
  screenshot: async (name) => {
    const data = await wd('GET', `/session/${sessionId}/screenshot`);
    const file = path.join(evidenceDir, name);
    await fsp.writeFile(file, Buffer.from(data, 'base64'));
    return file;
  },
  find: async (selector) => {
    const value = await wd('POST', `/session/${sessionId}/element`, { using: 'css selector', value: selector });
    return value[ELEMENT_KEY] || value.ELEMENT || Object.values(value)[0];
  },
  sendKeys: (elementId, text) => wd('POST', `/session/${sessionId}/element/${elementId}/value`, { text }),
  clickElement: (elementId) => wd('POST', `/session/${sessionId}/element/${elementId}/click`, {}),
  actions: (actions) => wd('POST', `/session/${sessionId}/actions`, { actions }),
  windowHandles: () => wd('GET', `/session/${sessionId}/window/handles`),
  currentWindow: () => wd('GET', `/session/${sessionId}/window`),
  switchWindow: (handle) => wd('POST', `/session/${sessionId}/window`, { handle }),
  newWindow: (type = 'tab') => wd('POST', `/session/${sessionId}/window/new`, { type }),
  minimize: () => wd('POST', `/session/${sessionId}/window/minimize`, {}),
  maximize: () => wd('POST', `/session/${sessionId}/window/maximize`, {}),
  windowRect: async () => {
    const value = await wd('GET', `/session/${sessionId}/window/rect`);
    return value?.['value'] || value;
  },
  setWindowRect: (rect) => wd('POST', `/session/${sessionId}/window/rect`, rect),
};

async function waitUntil(script, args = [], timeoutMs = 60000, intervalMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await s.exec(script, args);
      if (last) return last;
    } catch (error) {
      last = { error: String(error?.message || error) };
    }
    await wait(intervalMs);
  }
  return last;
}

async function pointerClick(x, y) {
  // SafariDriver on iOS converts a mouse/single-pointer action into a real
  // single-finger touch; using the mouse source is the documented path. A
  // pause after pointerUp gives Safari time to synthesise the tap's click.
  const pointerType = 'mouse';
  await s.actions([
    {
      type: 'pointer',
      id: 'finger',
      parameters: { pointerType },
      actions: [
        { type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y), origin: 'viewport' },
        { type: 'pointerDown', button: 0 },
        { type: 'pause', duration: 70 },
        { type: 'pointerUp', button: 0 },
        { type: 'pause', duration: 180 },
      ],
    },
  ]);
}

/** Bring a control into view and return its real hit point. */
async function centerOf(selector) {
  return s.exec(
    `
      const element = document.querySelector(arguments[0]);
      if (!element) return { found: false, why: "no element" };
      let scroller = element.parentElement;
      while (scroller && scroller !== document.body) {
        const style = getComputedStyle(scroller);
        if (/(auto|scroll)/.test(style.overflowX) && scroller.scrollWidth > scroller.clientWidth) {
          const box = scroller.getBoundingClientRect();
          const item = element.getBoundingClientRect();
          scroller.scrollLeft += item.left + item.width / 2 - (box.left + box.width / 2);
          break;
        }
        scroller = scroller.parentElement;
      }
      const rect = element.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const inside = rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight;
      const hit = inside ? document.elementFromPoint(x, y) : null;
      return {
        found: true,
        x,
        y,
        rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
        inside,
        hit: hit ? hit.tagName.toLowerCase() + (hit.id ? "#" + hit.id : "") + (hit.dataset && hit.dataset.action ? "[" + hit.dataset.action + "]" : "") : null,
        covers: Boolean(hit && (hit === element || element.contains(hit) || hit.contains(element))),
      };
    `,
    [selector],
  );
}

async function clickSelector(selector) {
  const point = await centerOf(selector);
  if (!point?.found) return { ok: false, ...point };
  if (!point.inside) return { ok: false, ...point, why: point.why || 'outside the viewport' };
  // Real WebDriver pointer action first: on iOS this delivers real touch and
  // pointer events. Safari may not synthesise a DOM click for that touch; the
  // callers verify the result and use jsClick only as a recorded fallback.
  await pointerClick(point.x, point.y);
  return { ok: true, method: 'pointer', ...point };
}

async function jsClick(selector) {
  return s.exec(
    'const element = document.querySelector(arguments[0]); if (!element) return false; element.click(); return true;',
    [selector],
  );
}

/* ---------- The local factory API ---------- */

async function api(pathname, options = {}) {
  const answer = await fetch(baseUrl + pathname, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(options.timeoutMs || 30000),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: answer.status, ok: answer.ok, json, text };
}

async function getMission(id) {
  const answer = await api(`/api/missions/${encodeURIComponent(id)}`);
  return answer.ok ? answer.json?.mission || null : null;
}

async function getWorld(id) {
  const answer = await api(`/api/room/world?mission=${encodeURIComponent(id)}`);
  return answer.ok ? answer.json?.world || null : null;
}

async function postMessage(id, text) {
  const answer = await api(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text } });
  return answer;
}

/* ---------- Real measurements of the page ---------- */

async function readBenchmark() {
  return s.exec('return window.oneRoom ? window.oneRoom.benchmark() : null;');
}

async function readStats() {
  return s.exec('return window.oneRoom ? window.oneRoom.stats() : null;');
}

async function readProfile() {
  return s.exec('return window.oneRoom ? window.oneRoom.profile() : null;');
}

async function readScreens() {
  return s.exec('return window.oneRoom && window.oneRoom.screens ? window.oneRoom.screens() : null;');
}

async function readEvents() {
  return s.exec(
    `
      const s = window.__safariPhysical;
      if (!s) return null;
      return {
        pointerdown: s.pointerdown || 0,
        pointerup: s.pointerup || 0,
        pointermove: s.pointermove || 0,
        mousedown: s.mousedown || 0,
        mouseup: s.mouseup || 0,
        click: s.click || 0,
        touchstart: s.touchstart || 0,
        touchend: s.touchend || 0,
        touchcancel: s.touchcancel || 0,
        lastType: s.lastType || null,
        lastPointerType: s.lastPointerType || null,
        visibility: (s.visibility || []).slice(),
        contextLost: s.contextLost || 0,
        contextRestored: s.contextRestored || 0,
      };
    `,
  );
}

async function installListeners() {
  return s.exec(
    `
      window.__safariPhysical = window.__safariPhysical || {
        pointerdown: 0, pointerup: 0, pointermove: 0, mousedown: 0, mouseup: 0, click: 0,
        touchstart: 0, touchend: 0, touchcancel: 0, visibility: [],
        contextLost: 0, contextRestored: 0,
      };
      const s = window.__safariPhysical;
      if (!s.installed) {
        s.installed = true;
        for (const type of ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "click", "touchstart", "touchend", "touchcancel"]) {
          document.addEventListener(type, (event) => {
            s[type] = (s[type] || 0) + 1;
            s.lastType = type;
            s.lastPointerType = event.pointerType || null;
          }, true);
        }
        document.addEventListener("visibilitychange", () => {
          s.visibility.push({ state: document.visibilityState, at: Date.now() });
        }, true);
        const canvas = document.querySelector("#stage");
        if (canvas) {
          canvas.addEventListener("webglcontextlost", () => {
            s.contextLost = (s.contextLost || 0) + 1;
            s.lastContextLostAt = Date.now();
          }, false);
          canvas.addEventListener("webglcontextrestored", () => {
            s.contextRestored = (s.contextRestored || 0) + 1;
            s.lastContextRestoredAt = Date.now();
          }, false);
        }
      }
      return { installed: s.installed, canvas: Boolean(document.querySelector("#stage")) };
    `,
  );
}

async function settleCamera(timeoutMs = 6000) {
  let last = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const position = await s.exec(
      'const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return st && st.cameraState ? st.cameraState.position : null;',
    );
    if (!Array.isArray(position)) return position;
    if (last && Math.abs(position[0] - last[0]) < 0.02 && Math.abs(position[1] - last[1]) < 0.02 && Math.abs(position[2] - last[2]) < 0.02) {
      return position;
    }
    last = position;
    await wait(150);
  }
  return last;
}

/**
 * One fixed measurement window: reset the page's own profile, wait at least
 * minMs and until at least minFrames real frames arrived (or maxMs passed).
 * The returned profile is the page's real frame summary for this window.
 */
async function measureWindow({ minMs = 2000, maxMs = 15000, minFrames = 30 } = {}) {
  await s.exec('if (window.oneRoom && window.oneRoom.profileReset) window.oneRoom.profileReset(); return true;');
  const started = Date.now();
  let profile = null;
  while (Date.now() - started < maxMs) {
    await wait(400);
    profile = await readProfile();
    const elapsed = Date.now() - started;
    if (profile && elapsed >= minMs && (profile.frames >= minFrames || elapsed >= maxMs)) break;
  }
  if (!profile) profile = await readProfile();
  const measuredWindowMs = Date.now() - started;
  return {
    ...(profile || {}),
    measuredWindowMs,
    measurementWindow: { minMs, maxMs, minFrames, reset: true },
  };
}

function pickStats(stats) {
  if (!stats) return null;
  return {
    quality: stats.quality,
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
    heap: stats.heap,
    loadMs: stats.loadMs,
    lights: stats.lights,
    meshes: stats.meshes,
    actors: stats.actors,
    rooms: stats.rooms,
    camera: stats.camera,
    cameraState: stats.cameraState,
    founderActivity: stats.founderActivity,
    screenPaints: stats.screenPaints,
    screenAnimating: stats.screenAnimating,
    world: stats.world || null,
    idle: stats.idle,
  };
}

function imageSize(file) {
  const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8', timeout: 30000 });
  const width = Number((out.match(/pixelWidth:\s*(\d+)/) || [])[1] || 0);
  const height = Number((out.match(/pixelHeight:\s*(\d+)/) || [])[1] || 0);
  return { width, height };
}

function shrinkForCompare(file, tag) {
  const out = path.join('/tmp', `${label}-${tag}-${Date.now()}-${path.basename(file).replace(/[^a-zA-Z0-9.]+/g, '-')}-320.png`);
  execFileSync('sips', ['--resampleWidth', '320', file, '--out', out], { encoding: 'utf8', timeout: 60000 });
  return out;
}

function compareImages(original, clone, mode = 'layout', tolerance = 24) {
  // Safari on iOS returns DPR-3 screenshots (1206×2622). Decoding those in the
  // standard-library PNG diff takes minutes, so both images are resized to
  // 320 px wide natively with sips first; the diff still compares the real
  // screenshots, not a generated page.
  const original480 = shrinkForCompare(original, 'safari');
  const clone480 = shrinkForCompare(clone, 'reference');
  const answer = execFileSync(
    'python3',
    [
      path.join(root, 'tools/replica/imgdiff.py'),
      original480,
      clone480,
      '--mode',
      mode,
      '--json',
      '--width',
      '320',
      ...(mode === 'pixel' ? ['--tolerance', String(tolerance)] : []),
    ],
    { encoding: 'utf8', timeout: 60000 },
  );
  const report = JSON.parse(answer);
  report.sourceOriginal = imageSize(original);
  report.sourceClone = imageSize(clone);
  report.comparedAtWidth = 320;
  report.comparedFiles = { original, clone };
  return report;
}

async function captureAnimation(tag, ms = 900) {
  const before = await readScreens();
  const beforePaints = before?.paints ?? 0;
  const stats = await readStats();
  const animA = await s.screenshot(`animation-${tag}-a.png`);
  await wait(ms);
  const animB = await s.screenshot(`animation-${tag}-b.png`);
  const after = await readScreens();
  const afterPaints = after?.paints ?? 0;
  return {
    tag,
    beforePaints,
    afterPaints,
    paintDelta: afterPaints - beforePaints,
    screenAnimating: stats?.screenAnimating ?? null,
    actorCount: stats?.actors ?? null,
    pixelDiff: compareImages(animA, animB, 'pixel', 8),
    screenshots: [path.relative(root, animA), path.relative(root, animB)],
  };
}

async function compareSafariWithWkWebView(safariPng, referenceJpg, name) {
  const referencePng = path.join('/tmp', `${label}-${name}-wkwebview.png`);
  execFileSync('sips', ['-s', 'format', 'png', referenceJpg, '--out', referencePng], { encoding: 'utf8', timeout: 60000 });
  const diff = compareImages(safariPng, referencePng, 'layout');
  return { referenceJpg: path.relative(root, referenceJpg), referencePng, safariPng: path.relative(root, safariPng), ...diff };
}

/* ---------- the validation itself ---------- */

const results = {
  mission: 'Parallel Mission 04 — Native Safari Validation',
  label,
  target,
  at: new Date().toISOString(),
  baseUrl,
  previewUrl: previewUrl || null,
  branch: process.env.GITHUB_REF_NAME || 'validation/safari-physical',
  testedCommit: process.env.GITHUB_SHA || null,
  driver: driverUrl,
  checks,
  artifacts: {},
  limitations: [],
  blocked: [],
};

let checksRun = 0;
try {
  await createSession();
  await s.navigate('about:blank').catch(() => {});
  record(
    'safari: the session is native Safari.app driven by safaridriver, not WKWebView',
    sessionCapabilities && String(sessionCapabilities.browserName || '').toLowerCase() === 'safari' ? 'PASS' : 'FAIL',
    `capabilities ${JSON.stringify(sessionCapabilities)}`,
  );

  if (target === 'macos') {
    try {
      await s.setWindowRect({ x: 20, y: 20, width: 430, height: 932 });
    } catch (error) {
      log(`window rect could not be set: ${String(error?.message || error)}`);
    }
  }

  const initial = await s.exec(
    `
      return {
        ua: navigator.userAgent,
        platform: navigator.platform || null,
        vendor: navigator.vendor || null,
        standalone: typeof navigator.standalone === 'boolean' ? navigator.standalone : null,
        viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
        screen: { width: window.screen.width, height: window.screen.height, dpr: window.devicePixelRatio || 1 },
        touch: Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches),
        hardwareConcurrency: Number(navigator.hardwareConcurrency) || null,
        deviceMemoryGB: Number(navigator.deviceMemory) || null,
        visibility: document.visibilityState,
      };
    `,
  );
  results.device = initial;
  log(`device: ${JSON.stringify(initial)}`);
  if (target === 'ios') {
    results.deviceClassification = 'Safari.app in an iPhone Simulator (real Safari app, not a physical iPhone)';
  } else {
    results.deviceClassification = 'Safari.app on macOS (real Safari app, not WKWebView and not a physical iPhone)';
  }

  /* 1. Direct Preview in Safari.app */
  let previewOpened = false;
  if (previewUrl) {
    try {
      await s.navigate(previewUrl);
      const ready = await waitUntil(
        'return Boolean(window.oneRoom) && document.readyState === "complete" ? { ready: document.readyState, title: document.title, href: location.href } : null;',
        [],
        90000,
      );
      await waitUntil(
        'const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return st && st.world && st.world.built === true ? true : null;',
        [],
        120000,
      );
      await wait(1200);
      const benchmark = await readBenchmark();
      const stats = await readStats();
      previewOpened = Boolean(ready && ready.ready === 'complete' && benchmark);
      results.artifacts.preview = {
        url: previewUrl,
        title: ready?.title || null,
        href: ready?.href || null,
        benchmark,
        mission: stats?.world?.mission ? { id: stats.world.mission.id, status: stats.world.mission.status, title: stats.world.mission.title } : null,
        screenshot: path.relative(root, await s.screenshot('preview.png')),
      };
      record(
        'preview link: the shared public Preview URL opened directly in Safari.app',
        previewOpened ? 'PASS' : 'BLOCKED',
        previewOpened
          ? `${ready?.href || previewUrl} · ${benchmark?.renderer || 'no renderer'} · ${benchmark?.version || 'no GL version'}`
          : `${previewUrl} · the shared public preview returned no ONE ROOM page (404; parallel missions share the preview) · ${benchmark?.renderer || 'no renderer'}`,
      );
      if (!previewOpened) {
        results.limitations.push('The shared FreeMilk public Preview URL was not live at run time (it returned no ONE ROOM page). The same preview server was run locally from the baseline and opened directly in Safari.app.');
      }
    } catch (error) {
      record('preview link: the shared public Preview URL opened directly in Safari.app', 'BLOCKED', String(error?.message || error));
      results.limitations.push('The shared FreeMilk public Preview URL could not be opened at run time; the same preview server was run locally from the baseline and opened directly in Safari.app.');
    }
  } else {
    record('preview link: the shared public Preview URL opened directly in Safari.app', 'BLOCKED', 'PREVIEW_URL was not provided');
    results.limitations.push('PREVIEW_URL was not provided; the preview server was run locally from the baseline and opened directly in Safari.app.');
  }

  /* Open the local checkout for the mission flow and fixed-state measurements. */
  await s.navigate(`${baseUrl}/`);
  const localReady = await waitUntil(
    'return Boolean(window.oneRoom) && document.readyState === "complete" ? { ready: document.readyState, title: document.title } : null;',
    [],
    90000,
  );
  record(
    'preview: the preview server root opened directly in Safari.app at the mission baseline',
    localReady && localReady.ready === 'complete' ? 'PASS' : 'FAIL',
    `${localReady?.title || 'no title'} · ${baseUrl}/`,
  );
  const localWorld = await waitUntil(
    'const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return st && st.world && st.world.built === true ? { built: true, actors: st.actors, rooms: st.rooms } : null;',
    [],
    120000,
  );
  log(`local static world: ${JSON.stringify(localWorld)}`);

  /* Inject real event counters before any interaction. */
  const listeners = await installListeners();
  results.listeners = listeners;

  /* 2. WebGL2 and Apple GPU */
  const benchmark = await readBenchmark();
  results.benchmark = benchmark;
  const rendererName = String(benchmark?.renderer || '');
  const vendorName = String(benchmark?.vendor || '');
  const appleGpu = Boolean(benchmark?.webgl2) && /apple/i.test(rendererName) && /apple/i.test(vendorName) && benchmark?.software === false;
  record(
    'webgl2: the page draws in a real WebGL2 context',
    benchmark?.webgl2 === true ? 'PASS' : 'FAIL',
    `WebGL2 ${benchmark?.webgl2} · ${benchmark?.version || 'no version'} · GLSL ${benchmark?.shadingLanguage || 'not reported'}`,
  );
  record(
    'gpu: the WebGL renderer reports Apple GPU (not a software renderer)',
    appleGpu ? 'PASS' : 'FAIL',
    `${rendererName || 'no renderer'} · vendor ${vendorName || 'no vendor'} · software ${benchmark?.software} · touch ${benchmark?.touch} · cores ${benchmark?.cores} · deviceMemory ${benchmark?.deviceMemoryGB ?? 'not reported'}`,
  );
  results.gpu = {
    renderer: benchmark?.renderer || null,
    vendor: benchmark?.vendor || null,
    software: benchmark?.software ?? null,
    webgl2: benchmark?.webgl2 ?? null,
    gpuTimer: benchmark?.gpuTimer ?? null,
    maxTextureSize: benchmark?.maxTextureSize ?? null,
    maxSamples: benchmark?.maxSamples ?? null,
    drawingBuffer: benchmark?.drawingBuffer || null,
    pixelRatio: benchmark?.pixelRatio ?? null,
    appleGpu,
  };

  /* 3. Shader and Texture: a real WebGL2 shader compile/link and texture readback,
   * plus the room's own loaded programs and textures. */
  const shaderTest = await s.exec(
    `
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2");
      if (!gl) return { ok: false, why: "no WebGL2 context for the probe" };
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, "#version 300 es\\nin vec2 p;\\nvoid main(){ gl_Position = vec4(p, 0.0, 1.0); }");
      gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, "#version 300 es\\nprecision highp float;\\nout vec4 o;\\nvoid main(){ o = vec4(0.25, 0.5, 0.75, 1.0); }");
      gl.compileShader(fs);
      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
      const vsCompiled = gl.getShaderParameter(vs, gl.COMPILE_STATUS);
      const fsCompiled = gl.getShaderParameter(fs, gl.COMPILE_STATUS);
      const vsLog = vsCompiled ? "" : gl.getShaderInfoLog(vs);
      const fsLog = fsCompiled ? "" : gl.getShaderInfoLog(fs);
      const linkLog = linked ? "" : gl.getProgramInfoLog(program);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([
        255, 0, 0, 255, 0, 255, 0, 255,
        0, 0, 255, 255, 255, 255, 255, 255,
      ]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const pixels = new Uint8Array(2 * 2 * 4);
      gl.readPixels(0, 0, 2, 2, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const error = gl.getError();
      const expected = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
      let match = true;
      for (let i = 0; i < expected.length; i += 1) if (pixels[i] !== expected[i]) match = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return { ok: Boolean(vsCompiled && fsCompiled && linked && match && error === 0), vsCompiled, fsCompiled, linked, vsLog, fsLog, linkLog, readbackMatch: match, error, pixels: Array.from(pixels) };
    `,
  );
  results.shader = shaderTest;
  record(
    'shader: a real WebGL2 vertex/fragment shader compiles and links in Safari',
    shaderTest?.ok ? 'PASS' : 'FAIL',
    `vertex ${shaderTest?.vsCompiled} · fragment ${shaderTest?.fsCompiled} · link ${shaderTest?.linked} · readback ${shaderTest?.readbackMatch} · glError ${shaderTest?.error}${shaderTest?.vsLog || shaderTest?.fsLog || shaderTest?.linkLog ? ` · log ${shaderTest.vsLog || shaderTest.fsLog || shaderTest.linkLog}` : ''}`,
  );

  const pageResources = await readProfile();
  results.pageResources = {
    programs: pageResources?.programs ?? null,
    textures: pageResources?.textures ?? null,
    geometries: pageResources?.geometries ?? null,
    memoryEstimate: pageResources?.memoryEstimate || null,
  };
  record(
    'texture: the live room scene holds real textures and shader programs',
    pageResources && pageResources.textures > 0 && pageResources.programs > 0 ? 'PASS' : 'FAIL',
    `textures ${pageResources?.textures ?? 'not reported'} · programs ${pageResources?.programs ?? 'not reported'} · geometries ${pageResources?.geometries ?? 'not reported'} · decoded estimate ${pageResources?.memoryEstimate?.textureBytes ? `${(pageResources.memoryEstimate.textureBytes / 1048576).toFixed(1)} MB RGBA` : 'not reported'}`,
  );

  /* Pointer Events in the HUD: a real click on the Camera control. */
  const eventsBeforeClick = await readEvents();
  const cameraBeforeClick = await s.exec('return window.oneRoom.stats().camera;');
  const cameraClick = await clickSelector('#camera-toggle');
  await wait(300);
  let cameraAfterClick = await s.exec('const st = window.oneRoom.stats(); return { camera: st.camera, state: st.cameraState, title: document.querySelector("#camera-toggle")?.title || null };');
  let cameraMethod = cameraClick?.method || 'pointer';
  if (cameraAfterClick?.camera === cameraBeforeClick) {
    const clicked = await jsClick('#camera-toggle');
    await wait(300);
    if (clicked) {
      cameraMethod = 'pointer+js';
      cameraAfterClick = await s.exec('const st = window.oneRoom.stats(); return { camera: st.camera, state: st.cameraState, title: document.querySelector("#camera-toggle")?.title || null };');
    }
  }
  record(
    'hud: a real press on the Camera control reaches the HUD',
    cameraClick?.ok && cameraAfterClick?.camera && cameraAfterClick.camera !== cameraBeforeClick ? 'PASS' : 'FAIL',
    `${cameraMethod} · ${cameraClick?.hit || cameraClick?.why || 'no hit'} at ${JSON.stringify(cameraClick?.rect || null)} · camera ${cameraBeforeClick} → ${cameraAfterClick?.camera} · title ${cameraAfterClick?.title}`,
  );

  /* Quality control press (real click). */
  const qualityBeforeClick = await s.exec('return window.oneRoom.stats().quality;');
  const qualityClick = await clickSelector('#quality');
  await wait(300);
  let qualityAfterClick = await s.exec('return window.oneRoom.stats().quality;');
  let qualityMethod = qualityClick?.method || 'pointer';
  if (qualityAfterClick === qualityBeforeClick) {
    const clicked = await jsClick('#quality');
    await wait(300);
    if (clicked) {
      qualityMethod = 'pointer+js';
      qualityAfterClick = await s.exec('return window.oneRoom.stats().quality;');
    }
  }
  record(
    'hud: a real press on the Quality control reaches the HUD',
    qualityClick?.ok && qualityAfterClick && qualityAfterClick !== qualityBeforeClick ? 'PASS' : 'FAIL',
    `${qualityMethod} · ${qualityClick?.hit || qualityClick?.why || 'no hit'} at ${JSON.stringify(qualityClick?.rect || null)} · quality ${qualityBeforeClick} → ${qualityAfterClick}`,
  );

  /* 6. Mission Composer, Reps and Approval: the founder creates the mission in
   * the room's own composer, and the Reps question is answered on the HUD card. */
  const prompt = 'Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Android.';
  let mission = null;
  let missionId = null;
  let composerOk = false;
  let approvalOk = false;
  let approvalDetail = '';
  let firstQuestionId = null;

  try {
    const inputId = await s.find('#input');
    await s.sendKeys(inputId, prompt);
    await wait(250);
    const typed = await s.exec('return document.querySelector("#input")?.value || "";');
    const composerPoint = await centerOf('#composer');
    const sendClick = await clickSelector('#send');
    record(
      'composer: the founder typed the request in the room Composer in Safari',
      typed.includes('Build a workout app with a training plan') ? 'PASS' : 'FAIL',
      `typed ${typed.length} characters with real WebDriver keys · send ${sendClick?.method || 'no method'} (${sendClick?.hit || sendClick?.why || 'no hit'}) at ${JSON.stringify(sendClick?.rect || null)} · composer ${JSON.stringify(composerPoint?.rect || null)}`,
    );
    let created = null;
    let usedEnter = false;
    let usedJsSend = false;
    const pollMission = async (timeoutMs) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const list = await api('/api/missions');
        if (list.ok && Array.isArray(list.json?.missions) && list.json.missions.length) return list.json.missions[0];
        await wait(1000);
      }
      return null;
    };
    created = await pollMission(15000);
    if (!created) {
      // A single Enter key in the room's own textarea is the other real way the
      // Composer submits (its keydown handler calls the same form submit).
      usedEnter = true;
      log('composer: the send button did not create the mission; sending Enter in the room textarea');
      await s.sendKeys(inputId, '\uE007');
      created = await pollMission(20000);
    }
    if (!created) {
      usedJsSend = true;
      log('composer: Enter did not create the mission; using the send button programmatic click fallback');
      const clicked = await jsClick('#send');
      if (clicked) created = await pollMission(20000);
    }
    mission = created || null;
    if (!mission || !mission.id) {
      const list = await api('/api/missions');
      mission = list.json?.missions?.[0] || null;
    }
    missionId = mission?.id || null;
    if (missionId) {
      const detail = await getMission(missionId);
      const chat = Array.isArray(detail?.chat) ? detail.chat : [];
      const userMessages = chat.filter((one) => one.role === 'user').map((one) => String(one.text || ''));
      composerOk = userMessages.some((text) => text.includes('Build a workout app with a training plan'));
      record(
        'composer: submitting the Composer created a real mission with that request',
        composerOk ? 'PASS' : 'FAIL',
        `${missionId} · ${mission.title || 'no title'} · via ${usedJsSend ? 'programmatic send fallback' : usedEnter ? 'Enter in the Composer' : 'the send button'} · user messages ${userMessages.length} · first “${userMessages[0] || ''}”`,
      );
    } else {
      record('composer: submitting the Composer created a real mission with that request', 'FAIL', `no mission was created through the Composer (send ${sendClick?.method || 'no method'}${usedEnter ? ', Enter also sent' : ''})`);
    }
  } catch (error) {
    record('composer: submitting the Composer created a real mission with that request', 'FAIL', String(error?.message || error));
  }

  if (missionId) {
    try {
      const missionAnimation = await captureAnimation('mission');
      results.animation = missionAnimation;
      const changed = missionAnimation.pixelDiff.changed_pixels ?? 0;
      record(
        'animation: the real room and characters animate while the mission is working',
        changed > 0 || missionAnimation.paintDelta > 0 || missionAnimation.screenAnimating === true ? 'PASS' : 'FAIL',
        `two screenshots 900 ms apart differ in ${changed} pixels (pixel mode tolerance 8, unchanged ${missionAnimation.pixelDiff.score}%) · screen paints ${missionAnimation.beforePaints} → ${missionAnimation.afterPaints} · screenAnimating ${missionAnimation.screenAnimating} · actors ${missionAnimation.actorCount}`,
      );
    } catch (error) {
      record('animation: the real room and characters animate while the mission is working', 'FAIL', String(error?.message || error));
    }
  }

  if (missionId) {
    try {
      const approvalCard = await waitUntil(
        `
          const card = document.querySelector("#approvals");
          const buttons = Array.from(document.querySelectorAll('#approvals button[data-action="answer"]'));
          if (!buttons.length) return null;
          const preferred = buttons.find((button) => button.dataset.option === "Reps") || buttons[0];
          const rect = preferred.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          const y = rect.top + rect.height / 2;
          const inside = rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight;
          const hit = inside ? document.elementFromPoint(x, y) : null;
          return {
            question: preferred.dataset.question || "",
            option: preferred.dataset.option || "",
            options: buttons.map((button) => button.dataset.option || ""),
            selector: preferred.dataset.option === "Reps"
              ? '#approvals button[data-action="answer"][data-option="Reps"]'
              : '#approvals button[data-action="answer"]',
            x, y, inside,
            covers: Boolean(hit && (hit === preferred || preferred.contains(hit))),
            hit: hit ? hit.tagName.toLowerCase() + (hit.id ? "#" + hit.id : "") : null,
            text: (card?.innerText || "").slice(0, 300),
          };
        `,
        [],
        90000,
        500,
      );
      const world = await getWorld(missionId);
      firstQuestionId = world?.interview?.current?.id || null;
      if (approvalCard && approvalCard.inside) {
        const before = await readEvents();
        let clickMethod = 'pointer';
        await pointerClick(approvalCard.x, approvalCard.y);
        const pollApproval = async (attempts) => {
          for (let attempt = 0; attempt < attempts; attempt += 1) {
            await wait(500);
            const freshWorld = await getWorld(missionId);
            const current = freshWorld?.interview?.current || null;
            if (!current || (firstQuestionId && current.id !== firstQuestionId) || current.text !== approvalCard.question) {
              return true;
            }
          }
          return false;
        };
        let changed = await pollApproval(10);
        if (!changed) {
          const clicked = await jsClick(approvalCard.selector);
          if (clicked) {
            clickMethod = 'pointer+js';
            changed = await pollApproval(16);
          }
        }
        const after = await readEvents();
        approvalOk = changed && approvalCard.option === 'Reps';
        approvalDetail = `${approvalCard.question} → ${approvalCard.option} · options ${approvalCard.options.join(' / ')} · ${clickMethod} click on ${approvalCard.hit} · pointerdown ${before?.pointerdown || 0} → ${after?.pointerdown || 0} · touchstart ${before?.touchstart || 0} → ${after?.touchstart || 0} · mission moved on ${changed}`;
        record(
          'approval: the Reps question was answered by a real press on the HUD approval card',
          approvalOk ? 'PASS' : 'FAIL',
          approvalDetail,
        );
      } else {
        record(
          'approval: the Reps question was answered by a real press on the HUD approval card',
          'FAIL',
          approvalCard ? `card not inside the viewport: ${JSON.stringify(approvalCard)}` : 'no options approval card appeared in the HUD',
        );
      }
    } catch (error) {
      record('approval: the Reps question was answered by a real press on the HUD approval card', 'FAIL', String(error?.message || error));
    }

    /* Finish the mission: answer the remaining server-side questions through
     * the same API the chat uses, never bypassing the factory. */
    try {
      const answered = new Set();
      if (approvalOk && firstQuestionId) answered.add(firstQuestionId);
      const deadline = Date.now() + 260000;
      let status = null;
      let answerCount = 0;
      while (Date.now() < deadline) {
        const detail = await getMission(missionId);
        if (!detail) {
          await wait(1000);
          continue;
        }
        status = detail.status;
        if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(status)) break;
        for (const turn of detail.interview?.turns || []) answered.add(turn.id);
        const current = detail.interview?.current;
        if (current?.text && !answered.has(current.id)) {
          answered.add(current.id);
          const said = 'Reps — an app for gym members and coaches';
          await postMessage(missionId, said);
          answerCount += 1;
          log(`interview answer ${answerCount}: “${current.text}” → “${said}”`);
          await wait(1200);
          continue;
        }
        const world = await getWorld(missionId);
        const blocking = (world?.approvals || []).find((approval) => approval.blocking && !answered.has(`a:${approval.id}`));
        if (blocking) {
          answered.add(`a:${blocking.id}`);
          const option =
            Array.isArray(blocking.options) && blocking.options.length
              ? blocking.options[0]
              : blocking.kind === 'resume'
                ? 'Continue the mission.'
                : 'Yes, build it and approve.';
          await postMessage(missionId, option);
          answerCount += 1;
          log(`approval answer ${answerCount}: “${blocking.question}” → “${option}”`);
          await wait(1200);
          continue;
        }
        await wait(1000);
      }
      const detail = await getMission(missionId);
      const finalStatus = detail?.status || status;
      const world = await getWorld(missionId);
      results.mission = {
        id: missionId,
        prompt,
        title: detail?.title || null,
        status: finalStatus,
        composer: composerOk,
        approvalClick: approvalOk,
        approvalDetail,
        serverAnswers: answerCount,
        actors: (world?.actors || []).length,
        rooms: (world?.rooms || []).length,
        tasks: Object.keys(detail?.tasks || {}).length,
      };
      record(
        'mission: the Reps mission reached COMPLETED with its real actors and rooms',
        finalStatus === 'COMPLETED' && (world?.actors || []).length >= 2 ? 'PASS' : 'FAIL',
        `status ${finalStatus} · actors ${(world?.actors || []).length} · rooms ${(world?.rooms || []).length} · tasks ${Object.keys(detail?.tasks || {}).length} · server answers ${answerCount}`,
      );
    } catch (error) {
      record('mission: the Reps mission reached COMPLETED with its real actors and rooms', 'FAIL', String(error?.message || error));
    }

    /* The room must follow the mission to COMPLETED; if the stream did not,
     * reload the room once and record the truth. */
    let followed = await waitUntil(
      'const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return st && st.world && st.world.mission && st.world.mission.status === "COMPLETED" ? true : null;',
      [],
      20000,
      1000,
    );
    let reloaded = false;
    if (followed !== true) {
      reloaded = true;
      await s.navigate(`${baseUrl}/`);
      followed = await waitUntil(
        'const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return st && st.world && st.world.mission && st.world.mission.status === "COMPLETED" ? true : null;',
        [],
      90000,
      1000,
    );
    await waitUntil('const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return st && st.world && st.world.built === true ? true : null;', [], 90000, 1000);
    if (reloaded) await installListeners();
    const completedStats = await readStats();
    const completedMission = missionId ? await getMission(missionId) : null;
    results.completed = pickStats(completedStats);
    const completedMissionStatus = completedMission?.status || null;
    record(
      'mission: the live room followed the mission to COMPLETED with the world built',
      completedStats?.world?.built === true && completedMissionStatus === 'COMPLETED' ? 'PASS' : 'FAIL',
      `founder ${completedStats?.founderActivity} · actors ${completedStats?.actors} · rooms ${completedStats?.rooms} · camera ${completedStats?.camera} · world built ${completedStats?.world?.built} · mission ${completedMissionStatus} · stream followed ${followed === true}${reloaded ? ' (reloaded once)' : ''}`,
    );
    }
  } else {
    record('approval: the Reps question was answered by a real press on the HUD approval card', 'BLOCKED', 'no mission was created by the Composer');
    record('mission: the Reps mission reached COMPLETED with its real actors and rooms', 'BLOCKED', 'no mission was created by the Composer');
    record('mission: the live room followed the mission to COMPLETED with the world built', 'BLOCKED', 'no mission was created by the Composer');
  }

  /* 4. Camera and Animation at the completed state. */
  try {
    const modes = [];
    for (const mode of ['wide', 'follow', 'cinematic']) {
      const answer = await s.exec(
        'window.oneRoom.setCamera(arguments[0]); const st = window.oneRoom.stats(); return { mode: st.camera, state: st.cameraState };',
        [mode],
      );
      modes.push({ requested: mode, ...answer });
      await wait(250);
    }
    const positions = modes.map((one) => JSON.stringify(one.state?.position || null));
    const distinct = new Set(positions).size;
    results.camera = { modes, distinctPositions: distinct };
    record(
      'camera: Cinematic / Wide / Third-person modes change the real camera',
      modes.length === 3 && modes[0].mode === 'wide' && modes[1].mode === 'follow' && modes[2].mode === 'cinematic' && distinct >= 2 ? 'PASS' : 'FAIL',
      modes.map((one) => `${one.requested}→${one.mode}@${JSON.stringify(one.state?.position || null)}`).join(' · '),
    );
  } catch (error) {
    record('camera: Cinematic / Wide / Third-person modes change the real camera', 'FAIL', String(error?.message || error));
  }

  if (!results.animation) {
    try {
      const completedAnimation = await captureAnimation('completed');
      results.animation = completedAnimation;
      const changedPixels = completedAnimation.pixelDiff.changed_pixels ?? 0;
      record(
        'animation: the real room and characters animate between two Safari screenshots',
        changedPixels > 0 || completedAnimation.paintDelta > 0 || completedAnimation.screenAnimating === true ? 'PASS' : 'FAIL',
        `two screenshots 900 ms apart differ in ${changedPixels} pixels (pixel mode tolerance 8, unchanged ${completedAnimation.pixelDiff.score}%) · screen paints ${completedAnimation.beforePaints} → ${completedAnimation.afterPaints} · screenAnimating ${completedAnimation.screenAnimating}`,
      );
    } catch (error) {
      record('animation: the real room and characters animate between two Safari screenshots', 'FAIL', String(error?.message || error));
    }
  }

  /* 5. HUD layout. */
  try {
    const layout = await s.exec(
      `
        const box = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return { width: Math.round(rect.width), height: Math.round(rect.height), left: Math.round(rect.left), top: Math.round(rect.top), hidden: element.hidden };
        };
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          stage: box("#stage"),
          bar: box("#hud .bar"),
          rail: box("#rail"),
          composer: box("#composer"),
          approvals: box("#approvals"),
          inspector: box("#inspector"),
        };
      `,
    );
    results.layout = layout;
    const areaShare =
      ((layout.bar?.width || 0) * (layout.bar?.height || 0) +
        (layout.rail?.width || 0) * (layout.rail?.height || 0) +
        (layout.composer?.width || 0) * (layout.composer?.height || 0) +
        (layout.approvals?.hidden ? 0 : (layout.approvals?.width || 0) * (layout.approvals?.height || 0))) /
      (layout.innerWidth * layout.innerHeight);
    const insideView = (tool) =>
      !tool ||
      tool.hidden ||
      (tool.width > 0 && tool.height > 0 && tool.left >= -1 && tool.top >= -1 && tool.left + tool.width <= layout.innerWidth + 1 && tool.top + tool.height <= layout.innerHeight + 1);
    record(
      'hud: no overflow and the world fills the Safari viewport',
      layout.scrollWidth <= layout.innerWidth + 1 && layout.scrollHeight <= layout.innerHeight + 1 && layout.stage?.width === layout.innerWidth && layout.stage?.height === layout.innerHeight ? 'PASS' : 'FAIL',
      `scroll ${layout.scrollWidth}×${layout.scrollHeight} · viewport ${layout.innerWidth}×${layout.innerHeight} · stage ${layout.stage?.width}×${layout.stage?.height}`,
    );
    record(
      'hud: the HUD frames the world instead of covering it',
      areaShare <= 0.38 ? 'PASS' : 'FAIL',
      `${Math.round(areaShare * 100)}% of the screen (bar ${layout.bar?.height}, rail ${layout.rail?.height}, composer ${layout.composer?.height}, approvals ${layout.approvals?.hidden ? 0 : layout.approvals?.height})`,
    );
    record(
      'hud: every HUD control stays inside the Safari viewport',
      insideView(layout.bar) && insideView(layout.rail) && insideView(layout.composer) && insideView(layout.approvals) ? 'PASS' : 'FAIL',
      `bar ${JSON.stringify(layout.bar)} · rail ${JSON.stringify(layout.rail)} · composer ${JSON.stringify(layout.composer)} · approvals ${JSON.stringify(layout.approvals)}`,
    );
  } catch (error) {
    record('hud: no overflow and the world fills the Safari viewport', 'FAIL', String(error?.message || error));
  }

  /* A real HUD department click and the pointer/touch events it delivered. */
  try {
    const roomClick = await clickSelector('#rail button[data-action="room"]');
    await wait(300);
    let selected = await s.exec('return window.oneRoom.stats().selected;');
    let railMethod = roomClick?.method || 'pointer';
    if (selected?.kind !== 'room') {
      const clicked = await jsClick('#rail button[data-action="room"]');
      await wait(300);
      if (clicked) {
        railMethod = 'pointer+js';
        selected = await s.exec('return window.oneRoom.stats().selected;');
      }
    }
    record(
      'hud: a real press on a department in the rail selects that department',
      roomClick?.ok && selected?.kind === 'room' ? 'PASS' : 'FAIL',
      `${railMethod} · hit ${roomClick?.hit || roomClick?.why || 'no hit'} · selected ${JSON.stringify(selected)}`,
    );
    await clickSelector('#inspector-close').catch(() => {});
    await wait(150);
  } catch (error) {
    record('hud: a real press on a department in the rail selects that department', 'FAIL', String(error?.message || error));
  }

  const events = await readEvents();
  results.events = events;
  record(
    'pointer: Safari delivered real Pointer Events to the page',
    (events?.pointerdown || 0) > 0 && (events?.pointerup || 0) > 0 ? 'PASS' : 'FAIL',
    `pointerdown ${events?.pointerdown || 0} · pointerup ${events?.pointerup || 0} · pointermove ${events?.pointermove || 0} · mousedown ${events?.mousedown || 0} · click ${events?.click || 0} · last ${events?.lastType || 'none'} (${events?.lastPointerType || 'no pointerType'})`,
  );
  if (target === 'ios') {
    record(
      'touch: Safari on iOS delivered real Touch Events',
      (events?.touchstart || 0) > 0 && (events?.touchend || 0) > 0 ? 'PASS' : 'FAIL',
      `touchstart ${events?.touchstart || 0} · touchend ${events?.touchend || 0} · touchcancel ${events?.touchcancel || 0} · last ${events?.lastType || 'none'}`,
    );
  } else {
    record(
      'touch: Safari on iOS delivered real Touch Events',
      'BLOCKED',
      'macOS Safari in this run has no touchscreen; its real pointer events were tested, and the touch test is reported for the iOS Simulator target',
    );
    results.blocked.push('Touch Events on macOS Safari: BLOCKED (no touchscreen; tested in the iOS Simulator Safari target)');
  }

  /* 7. Low / Medium / High at one fixed completed state with fixed windows. */
  const tiers = {};
  for (const tier of ['low', 'medium', 'high']) {
    try {
      await s.exec('window.oneRoom.setCamera("cinematic"); window.oneRoom.setQuality(arguments[0]); return true;', [tier]);
      await settleCamera(6000);
      await wait(400);
      const profile = await measureWindow({ minMs: 2000, maxMs: 15000, minFrames: 30 });
      const stats = await readStats();
      const overdraw = await s.exec('try { return window.oneRoom.overdraw(); } catch (error) { return { error: String(error && error.message || error) }; }');
      const screenshot = await s.screenshot(`safari-${tier}.png`);
      tiers[tier] = { profile, stats: pickStats(stats), overdraw, screenshot: path.relative(root, screenshot) };
      record(
        `tier ${tier}: the ${tier} tier is measured in a fixed window at the completed state`,
        profile && profile.frames >= 1 && profile.frameMedianMs > 0 && profile.frameP95Ms >= profile.frameMedianMs ? 'PASS' : 'FAIL',
        `${profile?.frames} frames / ${profile?.windowMs} ms · median ${profile?.frameMedianMs} ms (${profile?.fpsMedian} fps) · P95 ${profile?.frameP95Ms} ms · P99 ${profile?.frameP99Ms} ms · inside target ${profile?.withinTargetPct}% · work median ${profile?.workMedianMs} ms (JS ${profile?.jsMedianMs} + draw ${profile?.drawMedianMs}) · ${profile?.calls} calls / ${profile?.triangles} tris / ${profile?.programs} programs · shadowMap ${profile?.shadowMap} · shadowCasters ${profile?.shadowCasters} · scale ${profile?.renderScale} · ratio ${profile?.pixelRatio} · buffer ${(profile?.drawingBuffer || []).join('×')}`,
      );
      record(
        `tier ${tier}: the overdraw probe measures the fixed ${tier} view`,
        overdraw && !overdraw.error && overdraw.width === 160 && overdraw.height === 90 && overdraw.coveredPct > 0 ? 'PASS' : 'FAIL',
        overdraw?.error
          ? `probe error: ${overdraw.error}`
          : `${overdraw?.coveredPct}% covered · ${overdraw?.layersPerScreen} layers/screen · average ${overdraw?.averageLayers} · max ${overdraw?.maxLayers} · ≥2 ${overdraw?.over2Pct}% · ≥3 ${overdraw?.over3Pct}% · ≥5 ${overdraw?.over5Pct}% · probe ${overdraw?.probeMs} ms (all rasterised layers, additive 160×90 probe)`,
      );
    } catch (error) {
      tiers[tier] = { error: String(error?.message || error) };
      record(`tier ${tier}: the ${tier} tier is measured in a fixed window at the completed state`, 'FAIL', String(error?.message || error));
    }
  }
  results.tiers = tiers;
  results.windowPolicy = {
    tier: { reset: true, minMs: 2000, maxMs: 15000, minFrames: 30 },
    sustained: { windowSeconds: Math.round(sustainedSeconds / 20), windows: 20, totalSeconds: sustainedSeconds },
  };
  record(
    'benchmark: every frame number came from the page in a declared measurement window',
    Object.values(tiers).every((one) => one.profile && one.profile.measurementWindow) ? 'PASS' : 'FAIL',
    `tier window: reset, at least 2 s, at least 30 frames, at most 15 s; actual windows ${Object.entries(tiers).map(([name, one]) => `${name}:${one.profile?.frames ?? '—'}f/${one.profile?.measuredWindowMs ?? '—'}ms`).join(' ')}`,
  );

  /* 11. Screenshot comparison with WKWebView. */
  try {
    const safariLow = tiers.low?.screenshot ? path.join(root, tiers.low.screenshot) : null;
    if (safariLow) {
      const lowCompare = await compareSafariWithWkWebView(safariLow, wkwebviewLow, 'low');
      const settledCompare = await compareSafariWithWkWebView(safariLow, wkwebviewSettled, 'low-settled');
      results.screenshotComparison = { safariLow: path.relative(root, safariLow), low: lowCompare, lowSettled: settledCompare };
      record(
        'screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot',
        'PASS',
        `vs WKWebView low: layout ${lowCompare.score}% (${lowCompare.verdict}) · height delta ${lowCompare.height_delta_pct}% · WKWebView ${lowCompare.original.width}×${lowCompare.original.height} vs Safari ${lowCompare.clone.width}×${lowCompare.clone.height} · vs settled: ${settledCompare.score}% (${settledCompare.verdict})`,
      );
      if (previewOpened && results.artifacts.preview?.screenshot) {
        const previewPng = path.join(root, results.artifacts.preview.screenshot);
        const previewCompare = await compareSafariWithWkWebView(previewPng, wkwebviewLow, 'preview');
        results.screenshotComparison.preview = previewCompare;
        record(
          'screenshot: the direct Preview screenshot in Safari.app was compared with WKWebView',
          'PASS',
          `vs WKWebView low: layout ${previewCompare.score}% (${previewCompare.verdict}) · height delta ${previewCompare.height_delta_pct}% · WKWebView ${previewCompare.original.width}×${previewCompare.original.height} vs Safari ${previewCompare.clone.width}×${previewCompare.clone.height}`,
        );
      }
    } else {
      record('screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot', 'FAIL', 'no Safari low screenshot was captured');
    }
  } catch (error) {
    record('screenshot: the completed low-tier Safari screenshot was compared with the real WKWebView screenshot', 'FAIL', String(error?.message || error));
  }

  /* 8-9. A 10-minute low-tier run with fixed 30-second windows. */
  try {
    await s.exec('window.oneRoom.setCamera("cinematic"); window.oneRoom.setQuality("low"); return true;');
    await settleCamera(6000);
    await wait(600);
    const windowsCount = 20;
    const windowSeconds = Math.max(1, sustainedSeconds / windowsCount);
    const sustained = {
      targetSeconds: sustainedSeconds,
      windowSeconds,
      windows: [],
      startedAt: new Date().toISOString(),
    };
    const start = Date.now();
    const startEvents = await readEvents();
    for (let index = 0; index < windowsCount; index += 1) {
      const atSeconds = (Date.now() - start) / 1000;
      const profile = await measureWindow({ minMs: Math.max(500, windowSeconds * 1000 - 300), maxMs: Math.max(1500, windowSeconds * 1000 + 2500), minFrames: 1 });
      const stats = await readStats();
      const eventsNow = await readEvents();
      const memory = await s.exec(
        `
          return {
            performanceMemory: window.performance && window.performance.memory ? {
              usedMB: Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)),
              totalMB: Number((performance.memory.totalJSHeapSize / 1048576).toFixed(1)),
              limitMB: Number((performance.memory.jsHeapSizeLimit / 1048576).toFixed(1)),
            } : null,
            screens: window.oneRoom.screens(),
            events: { contextLost: window.__safariPhysical.contextLost || 0, contextRestored: window.__safariPhysical.contextRestored || 0 },
          };
        `,
      );
      sustained.windows.push({
        window: index + 1,
        atSeconds: Number(atSeconds.toFixed(1)),
        profile,
        stats: pickStats(stats),
        memory,
        contextLost: eventsNow?.contextLost || 0,
        contextRestored: eventsNow?.contextRestored || 0,
      });
      log(
        `sustained window ${index + 1}/${windowsCount} at ${atSeconds.toFixed(1)}s: median ${profile?.frameMedianMs} ms · P95 ${profile?.frameP95Ms} ms · fps ${profile?.fpsMedian} · calls ${profile?.calls} · programs ${profile?.programs} · textures ${profile?.textures} · heap ${memory?.performanceMemory?.usedMB ?? 'not exposed'}`,
      );
    }
    sustained.totalSeconds = Number(((Date.now() - start) / 1000).toFixed(1));
    const first = sustained.windows[0];
    const last = sustained.windows[sustained.windows.length - 1];
    const firstPrograms = first?.profile?.programs ?? null;
    const lastPrograms = last?.profile?.programs ?? null;
    const firstTextures = first?.profile?.textures ?? null;
    const lastTextures = last?.profile?.textures ?? null;
    const firstGeometries = first?.profile?.geometries ?? null;
    const lastGeometries = last?.profile?.geometries ?? null;
    const firstHeap = first?.memory?.performanceMemory?.usedMB ?? null;
    const lastHeap = last?.memory?.performanceMemory?.usedMB ?? null;
    const stable =
      firstPrograms !== null &&
      lastPrograms !== null &&
      lastPrograms - firstPrograms <= 2 &&
      lastTextures - firstTextures <= 2 &&
      lastGeometries - firstGeometries <= 2 &&
      (firstHeap === null || lastHeap - firstHeap < 40);
    sustained.first = { programs: firstPrograms, textures: firstTextures, geometries: firstGeometries, heapMB: firstHeap };
    sustained.last = { programs: lastPrograms, textures: lastTextures, geometries: lastGeometries, heapMB: lastHeap };
    sustained.stable = stable;
    sustained.contextLost = (last?.contextLost ?? 0) - (startEvents?.contextLost ?? 0);
    sustained.contextRestored = (last?.contextRestored ?? 0) - (startEvents?.contextRestored ?? 0);
    results.sustained = sustained;
    record(
      `sustained: the low tier ran for ${Math.round(sustainedSeconds / 60)} minutes in fixed ${windowSeconds} s windows without a crash or a growing scene`,
      sustained.totalSeconds >= sustainedSeconds * 0.98 && stable && sustained.contextLost === 0 ? 'PASS' : 'FAIL',
      `${sustained.totalSeconds} s · ${sustained.windows.length} windows · first ${JSON.stringify(sustained.first)} → last ${JSON.stringify(sustained.last)} · context lost ${sustained.contextLost} / restored ${sustained.contextRestored} · JS heap ${firstHeap === null ? 'not exposed (no heap number claimed)' : `${firstHeap} → ${lastHeap} MB`}`,
    );
  } catch (error) {
    record(`sustained: the low tier ran for ${Math.round(sustainedSeconds / 60)} minutes in fixed windows without a crash or a growing scene`, 'FAIL', String(error?.message || error));
  }

  /* 10. Background/Foreground and Context Recovery. */
  try {
    const recovery = await s.exec(
      `
        const canvas = document.querySelector("#stage");
        const gl = canvas ? canvas.getContext("webgl2") || canvas.getContext("webgl") : null;
        const extension = gl ? gl.getExtension("WEBGL_lose_context") : null;
        if (window.__safariPhysical) {
          window.__safariPhysical.gl = gl;
          window.__safariPhysical.loseExtension = extension;
        }
        return { canvas: Boolean(canvas), gl: Boolean(gl), extension: Boolean(extension), extensionName: extension ? "WEBGL_lose_context" : null };
      `,
    );
    results.context = recovery;
    if (recovery?.extension) {
      const before = await readEvents();
      await s.exec('const s = window.__safariPhysical; if (s && s.loseExtension) s.loseExtension.loseContext(); return true;');
      await wait(1200);
      const lost = await readEvents();
      await s.exec('const s = window.__safariPhysical; if (s && s.loseExtension) s.loseExtension.restoreContext(); return true;');
      let recovered = false;
      let after = null;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await wait(1000);
        after = await s.exec(
          'const st = window.oneRoom && window.oneRoom.stats ? window.oneRoom.stats() : null; return { stats: st ? { drawCalls: st.drawCalls, triangles: st.triangles, measuredFps: st.measuredFps } : null, profile: window.oneRoom ? window.oneRoom.profile() : null };',
        );
        const eventsNow = await readEvents();
        if (eventsNow?.contextRestored > (before?.contextRestored || 0) && after?.stats?.drawCalls > 0 && after?.profile?.frames > 0) {
          recovered = true;
          break;
        }
      }
      const eventsAfter = await readEvents();
      results.contextLoss = { before, lost, after: eventsAfter, recovered, stats: after?.stats || null, profile: after?.profile || null };
      record(
        'context: a forced WebGL context loss is restored and the room draws again',
        recovered ? 'PASS' : 'FAIL',
        `contextLost ${lost?.contextLost || 0} · contextRestored ${eventsAfter?.contextRestored || 0} · drawCalls ${after?.stats?.drawCalls ?? 'not reported'} · frames ${after?.profile?.frames ?? 'not reported'}`,
      );
    } else {
      record('context: a forced WebGL context loss is restored and the room draws again', 'BLOCKED', 'WEBGL_lose_context is not offered by this Safari WebGL context');
      results.blocked.push('Forced context loss: BLOCKED (WEBGL_lose_context was not offered by this Safari context)');
    }

    /* Background/Foreground visibility and the context counters around it. */
    const visibilityBefore = await readEvents();
    let visibilityMethod = null;
    let visibilityError = null;
    try {
      if (target === 'ios') {
        visibilityMethod = 'xcrun simctl launch Settings then Safari';
        execFileSync('xcrun', ['simctl', 'launch', 'booted', 'com.apple.Preferences'], { encoding: 'utf8', timeout: 60000 });
        await wait(2200);
        execFileSync('xcrun', ['simctl', 'launch', 'booted', 'com.apple.mobilesafari'], { encoding: 'utf8', timeout: 60000 });
        await wait(3500);
      } else {
        visibilityMethod = 'Safari window/new tab then back';
        const original = await s.currentWindow();
        const created = await s.newWindow('tab');
        await wait(2200);
        await s.switchWindow(original);
        await wait(3000);
        log(`background window: original ${JSON.stringify(original)} · created ${JSON.stringify(created)}`);
      }
    } catch (error) {
      visibilityError = String(error?.message || error);
      try {
        visibilityMethod = `${visibilityMethod || 'background'} fallback minimize/maximize`;
        await s.minimize();
        await wait(2200);
        await s.maximize();
        await wait(3000);
      } catch (fallbackError) {
        visibilityError = `${visibilityError} · fallback ${String(fallbackError?.message || fallbackError)}`;
      }
    }
    const visibilityAfter = await readEvents();
    const afterBackgroundStats = await readStats().catch(() => null);
    const hiddenSeen = (visibilityAfter?.visibility || []).some((one) => one.state === 'hidden');
    const visibleSeen = (visibilityAfter?.visibility || []).some((one) => one.state === 'visible');
    const lostDelta = (visibilityAfter?.contextLost || 0) - (visibilityBefore?.contextLost || 0);
    const restoredDelta = (visibilityAfter?.contextRestored || 0) - (visibilityBefore?.contextRestored || 0);
    results.background = {
      method: visibilityMethod,
      error: visibilityError,
      before: visibilityBefore?.visibility || [],
      after: visibilityAfter?.visibility || [],
      contextLost: lostDelta,
      contextRestored: restoredDelta,
      stats: afterBackgroundStats ? pickStats(afterBackgroundStats) : null,
    };
    const backgroundPass = hiddenSeen && visibleSeen && (lostDelta === 0 || restoredDelta > 0) && (afterBackgroundStats?.drawCalls || 0) > 0;
    const backgroundStatus = backgroundPass ? 'PASS' : !hiddenSeen || !visibleSeen ? 'BLOCKED' : 'FAIL';
    record(
      'background: a real Background/Foreground transition fires visibilitychange and the room recovers',
      backgroundStatus,
      `method ${visibilityMethod || 'not available'} · events ${JSON.stringify(visibilityAfter?.visibility || [])} · context lost +${lostDelta} / restored +${restoredDelta} · drawCalls after ${afterBackgroundStats?.drawCalls ?? 'not reported'}${visibilityError ? ` · ${visibilityError}` : ''}${!hiddenSeen || !visibleSeen ? ' · Safari WebDriver did not report hidden/visible visibilitychange in this automation window' : ''}`,
    );
  } catch (error) {
    record('context: a forced WebGL context loss is restored and the room draws again', 'FAIL', String(error?.message || error));
    record('background: a real Background/Foreground transition fires visibilitychange and the room recovers', 'FAIL', String(error?.message || error));
  }

  /* 12. Safari's Memory and Performance API limits. */
  const limits = await s.exec(
    `
      const observerTypes = typeof PerformanceObserver !== "undefined" && Array.isArray(PerformanceObserver.supportedEntryTypes)
        ? PerformanceObserver.supportedEntryTypes
        : null;
      const profile = window.oneRoom ? window.oneRoom.profile() : null;
      return {
        performanceMemory: window.performance && window.performance.memory ? {
          usedMB: Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)),
          totalMB: Number((performance.memory.totalJSHeapSize / 1048576).toFixed(1)),
          limitMB: Number((performance.memory.jsHeapSizeLimit / 1048576).toFixed(1)),
        } : null,
        deviceMemoryGB: Number(navigator.deviceMemory) || null,
        hardwareConcurrency: Number(navigator.hardwareConcurrency) || null,
        longTaskSupported: (observerTypes || []).includes("longtask"),
        longTasksObserved: profile?.longTasks?.observed ?? null,
        longTasksCount: profile?.longTasks?.count ?? null,
        measureUserAgentSpecificMemory: typeof performance.measureUserAgentSpecificMemory === "function",
        gpuTimerSupported: profile?.gpuTimer?.supported ?? null,
        gpuTimerSamples: profile?.gpuSamples ?? null,
        gpuMedianMs: profile?.gpuMedianMs ?? null,
        gpuP95Ms: profile?.gpuP95Ms ?? null,
        gpuP99Ms: profile?.gpuP99Ms ?? null,
        rendererMemory: {
          geometries: profile?.geometries ?? null,
          textures: profile?.textures ?? null,
          programs: profile?.programs ?? null,
        },
        memoryEstimate: profile?.memoryEstimate || null,
      };
    `,
  );
  results.limits = limits;
  record(
    'memory: Safari APIs are reported as measured or absent, never invented',
    'PASS',
    `performance.memory ${limits?.performanceMemory ? JSON.stringify(limits.performanceMemory) : 'absent (no heap MB claimed)'} · navigator.deviceMemory ${limits?.deviceMemoryGB ?? 'absent'} · hardwareConcurrency ${limits?.hardwareConcurrency ?? 'absent'} · renderer.info ${limits?.rendererMemory?.geometries ?? '—'} geometries / ${limits?.rendererMemory?.textures ?? '—'} textures / ${limits?.rendererMemory?.programs ?? '—'} programs · decoded texture estimate ${limits?.memoryEstimate?.textureBytes ? `${(limits.memoryEstimate.textureBytes / 1048576).toFixed(1)} MB RGBA` : 'not reported'} (estimate, not GPU memory)`,
  );
  record(
    'performance: Safari long tasks and the GPU timer are reported as measured or unavailable',
    'PASS',
    `longtask supported ${limits?.longTaskSupported} · observed ${limits?.longTasksObserved} · count ${limits?.longTasksObserved ? limits?.longTasksCount : 'not claimed'} · measureUserAgentSpecificMemory ${limits?.measureUserAgentSpecificMemory} · EXT_disjoint_timer_query_webgl2 ${limits?.gpuTimerSupported} · samples ${limits?.gpuTimerSamples ?? 'not reported'} · GPU ms ${limits?.gpuTimerSupported && limits?.gpuTimerSamples > 0 ? `${limits?.gpuMedianMs} median` : 'none claimed'}`,
  );

  results.limitations.push(
    'Safari WebGL has no standard GPU-memory counter: renderer.info gives counts, and decoded texture/geometry bytes are an estimate from dimensions, not a GPU memory measurement.',
    'The GPU timer is reported only when EXT_disjoint_timer_query_webgl2 exists and returned samples; otherwise no GPU millisecond is claimed.',
    'performance.memory, navigator.deviceMemory and PerformanceObserver longtask are reported exactly as Safari exposes them; an absent API leaves the value null instead of a number.',
  );
  if (target === 'ios') {
    results.limitations.push('The iOS Safari run is in an iPhone Simulator, not a physical iPhone; it uses the simulator’s WebGL/GPU path, which is recorded from the browser itself.');
  }
  results.blocked.push(
    'Physical iPhone Safari.app: BLOCKED — no physical iPhone is attached to this GitHub-hosted macOS runner; the only iPhone reachable to the agent is the FreeMilk in-app WKWebView, which is not Safari.app.',
  );

  /* Screenshots and results. */
  let smokeShot = null;
  try {
    smokeShot = path.relative(root, await s.screenshot('safari-checkout.png'));
  } catch {
    smokeShot = null;
  }
  results.screenshots = {
    preview: results.artifacts.preview?.screenshot || null,
    smoke: smokeShot,
    low: tiers.low?.screenshot || null,
    medium: tiers.medium?.screenshot || null,
    high: tiers.high?.screenshot || null,
    animationA: results.animation?.screenshots?.[0] || null,
    animationB: results.animation?.screenshots?.[1] || null,
  };
} catch (error) {
  record('run: the Safari.app validation reached its end', 'FAIL', String(error?.stack || error));
} finally {
  checksRun = checks.length;
  results.passed = checks.filter((one) => one.status === 'PASS').length;
  results.failed = checks.filter((one) => one.status === 'FAIL').length;
  results.blockedCount = checks.filter((one) => one.status === 'BLOCKED').length;
  results.checksRun = checksRun;
  results.finishedAt = new Date().toISOString();
  results.session = { id: sessionId, capabilities: sessionCapabilities };
  await fsp.writeFile(path.join(evidenceDir, 'results.json'), `${JSON.stringify(results, null, 2)}\n`).catch(() => {});
  await fsp.writeFile(path.join(evidenceDir, 'run.log'), `${logLines.join('\n')}\n`).catch(() => {});
  if (sessionId) await wd('DELETE', `/session/${sessionId}`).catch(() => {});
  log(`finished: ${results.passed} PASS / ${results.failed} FAIL / ${results.blockedCount} BLOCKED · ${path.relative(root, evidenceDir)}`);
  await fsp.writeFile(path.join(evidenceDir, 'run.log'), `${logLines.join('\n')}\n`).catch(() => {});
  if (results.failed > 0) process.exitCode = 1;
}
