/* ONE ROOM — the spatial client.
 *
 * The world on this screen is a projection of the mission the factory already
 * persists: no room, employee or file is drawn here unless the mission has the
 * work behind it. Every movement follows the world state the server sends, and
 * every command goes back through the same API the chat uses.
 *
 * The three.js engine is the ES module build (r187) that carries the AAA
 * characters; the world itself (the building, the furniture, the lighting and
 * the people) is in ./world.js.
 */

import * as THREE from 'three';
import { buildAaaWorld } from './world.js';
import { activityOf, founderActivityOf, roomActivity, activityWord, clipFor, ringFor, waitingActors } from './activity.js';
import { Crowd, NavMeshQuery, init as initNavigation } from '@recast-navigation/core';
import { NavMeshHelper, threeToSoloNavMesh } from '@recast-navigation/three';
import {
  anchorOf,
  angleBetween,
  arriveFactor,
  atStand,
  behaviorOf,
  debugEnabled,
  headingFactor,
  isNavSource,
  navParams,
  navigationMode,
  standPoint,
  turnStep,
} from './navigation.js';
import {
  estimateGeometryBytes,
  estimateTextureBytes,
  gpuSampleMs,
  gpuTimerSupported,
  nextQualityScale,
  nextRenderScale,
  overdrawSummary,
  pixelRatioFor,
  renderPixels,
  scaleFloorFor,
  shadowUpdateDue,
  summarizeFrames,
  summarizeLongTasks,
  sustainedTrend,
  heapTrend,
  quantile,
  tierRenderProfile,
} from './performance.js';

const $ = (selector) => document.querySelector(selector);

const el = {
  stage: $('#stage'),
  plan: $('#plan'),
  labels: $('#labels'),
  brandName: $('#brand-name'),
  brandStage: $('#brand-stage'),
  liveDot: $('#live-dot'),
  cost: $('#cost'),
  pending: $('#pending'),
  labelsToggle: $('#labels-toggle'),
  cameraToggle: $('#camera-toggle'),
  planToggle: $('#plan-toggle'),
  qualityBtn: $('#quality'),
  feedToggle: $('#feed-toggle'),
  feedTitle: $('#feed-title'),
  chatLink: $('#chat-link'),
  rail: $('#rail'),
  threshold: $('#threshold'),
  thresholdTitle: $('#threshold h1'),
  thresholdHint: $('#threshold p'),
  approvals: $('#approvals'),
  composer: $('#composer'),
  input: $('#input'),
  send: $('#send'),
  inspector: $('#inspector'),
  inspectorTitle: $('#inspector-title'),
  inspectorBody: $('#inspector-body'),
  inspectorClose: $('#inspector-close'),
  feed: $('#feed'),
  feedBody: $('#feed-body'),
  feedClose: $('#feed-close'),
  toast: $('#toast'),
  stopped: $('#stopped'),
};

/* ---------- words: the interface speaks the founder's language ---------- */

const STRINGS = {
  fa: {
    question: 'چه کسب‌وکاری می‌خواهی بسازی؟',
    hint: 'یک جمله بنویس؛ جهان شرکت را می‌سازیم، نه فقط کد را.',
    placeholder: 'چه کاری برایت انجام دهم؟',
    send: 'ارسال',
    labelsButton: 'نام‌ها',
    planButton: 'پلان',
    qualityButton: 'کیفیت',
    cameraButton: 'دوربین',
    cameraCinematic: 'نمای سینمایی',
    cameraWide: 'نمای کامل',
    cameraFollow: 'دوربین سوم‌شخص',
    feedButton: 'دفترچه',
    feedTitle: 'دفترچهٔ شرکت',
    chat: 'چت',
    idea: 'ایده',
    departments: 'دپارتمان‌ها',
    waiting: 'منتظر تو',
    approve: 'تأیید',
    deny: 'رد',
    later: 'بعداً',
    resume: 'ادامه',
    stop: 'توقف',
    preview: 'پیش‌نمایش',
    openRoom: 'رفتن به اتاق',
    openActor: 'برگهٔ کار',
    openFile: 'باز کردن',
    level1: 'سطح ۱ · خودکار',
    level2: 'سطح ۲ · تأیید تو',
    level3: 'سطح ۳ · اجازهٔ صریح',
    employees: 'کارمندان',
    outputs: 'خروجی‌ها',
    cost: 'مصرف',
    tokens: 'توکن',
    models: 'مدل‌ها',
    tasks: 'وظیفه‌ها',
    noOutputs: 'هنوز خروجی واقعی ندارد',
    none: 'چیزی ثبت نشده',
    room: 'اتاق',
    actor: 'کارمند',
    file: 'فایل',
    disconnected: 'ارتباط قطع شد؛ دوباره وصل می‌شوم…',
    live: 'زنده',
    stopped: 'متوقف',
    stopHint: 'کارِ در حال اجرا تمام می‌شود و بعد مأموریت بسته می‌شود.',
    emptyFeed: 'هنوز پیامی نیست',
    companies: 'کسب‌وکارها',
    newVenture: 'کسب‌وکار تازه',
    note: 'یادداشت ثبت شد؛ مأموریت در حال اجراست.',
    working: 'در حال انجام',
    fileTooLarge: 'این فایل برای نمایش در جهان بزرگ است.',
    close: 'بستن',
    states: { active: 'در حال کار', idle: 'آماده', locked: 'قفل', waiting: 'منتظر تأیید', blocked: 'متوقف' },
    kinds: {
      file: 'فایل',
      doc: 'سند',
      code: 'کد',
      json: 'داده',
      image: 'تصویر',
      video: 'ویدئو',
      text: 'متن',
      venture: 'تحلیل ایده',
      pathways: 'مسیرها و رأی داور',
      spec: 'مشخصات محصول',
      audit: 'کارت امتیاز',
      probes: 'اثبات فنی',
      research: 'یافته‌های تحقیق',
      verification: 'بررسی‌های تأیید',
      report: 'گزارش',
    },
    jobStates: { working: 'در حال کار', waiting: 'منتظر تو', blocked: 'متوقف', idle: 'آماده' },
    stages: {
      IDEA: 'ایده',
      RESEARCH: 'تحقیق',
      INTERVIEW: 'مصاحبه',
      PLAN: 'طرح',
      BUILD: 'ساخت',
      VERIFY: 'بازبینی',
      REVIEW: 'بازبینی نهایی',
      LAUNCH: 'راه‌اندازی',
      PAUSED: 'متوقف',
    },
  },
  en: {
    question: 'What business do you want to build?',
    hint: 'One sentence is enough. We build the company around it, not only the code.',
    placeholder: 'What should I do for you?',
    send: 'Send',
    labelsButton: 'Labels',
    planButton: 'Plan',
    qualityButton: 'Quality',
    cameraButton: 'Camera',
    cameraCinematic: 'Cinematic view',
    cameraWide: 'Wide view',
    cameraFollow: 'Third-person view',
    feedButton: 'Feed',
    feedTitle: 'Company feed',
    chat: 'Chat',
    idea: 'idea',
    departments: 'Departments',
    waiting: 'Waiting for you',
    approve: 'Approve',
    deny: 'Decline',
    later: 'Later',
    resume: 'Continue',
    stop: 'Stop',
    preview: 'Preview',
    openRoom: 'Go to the room',
    openActor: 'Work card',
    openFile: 'Open',
    level1: 'Level 1 · autonomous',
    level2: 'Level 2 · your approval',
    level3: 'Level 3 · explicit permission',
    employees: 'Employees',
    outputs: 'Outputs',
    cost: 'Spent',
    tokens: 'tokens',
    models: 'Models',
    tasks: 'Tasks',
    noOutputs: 'No real output yet',
    none: 'Nothing recorded',
    room: 'Room',
    actor: 'Employee',
    file: 'File',
    disconnected: 'Connection lost. Reconnecting…',
    live: 'live',
    stopped: 'stopped',
    stopHint: 'Work in flight finishes, then the mission closes.',
    emptyFeed: 'No messages yet',
    companies: 'Businesses',
    newVenture: 'New business',
    note: 'Recorded as a note; the mission is already running.',
    working: 'In progress',
    fileTooLarge: 'This file is too large to show in the world.',
    close: 'Close',
    states: { active: 'Working', idle: 'Ready', locked: 'Locked', waiting: 'Waiting for approval', blocked: 'Stopped' },
    jobStates: { working: 'Working', waiting: 'Waiting for you', blocked: 'Stopped', idle: 'Ready' },
    kinds: {
      file: 'file',
      doc: 'document',
      code: 'code',
      json: 'data',
      image: 'image',
      video: 'video',
      text: 'text',
      venture: 'idea analysis',
      pathways: 'pathways and judge',
      spec: 'product specification',
      audit: 'auditor scorecards',
      probes: 'technical proof',
      research: 'research findings',
      verification: 'verification checks',
      report: 'report',
    },
    stages: {
      IDEA: 'Idea',
      RESEARCH: 'Research',
      INTERVIEW: 'Interview',
      PLAN: 'Plan',
      BUILD: 'Build',
      VERIFY: 'Verify',
      REVIEW: 'Review',
      LAUNCH: 'Launch',
      PAUSED: 'Stopped',
    },
  },
};

/** The room's own icon: a line drawing per department, never a word in a box. */
const ICONS = {
  compass: '<circle cx="12" cy="12" r="8"/><path d="M15.2 8.8l-1.8 4.6-4.6 1.8 1.8-4.6z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M15.6 15.6L20 20"/>',
  blueprint: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16"/>',
  code: '<path d="M9.5 8.5L6 12l3.5 3.5M14.5 8.5L18 12l-3.5 3.5"/>',
  pen: '<path d="M4 20l1-4 10-10 3 3L8 19z"/><path d="M14 6l3 3"/>',
  megaphone: '<path d="M4 11l4-1 8-4v10l-8-4-4-1z"/><path d="M8 12.5V17"/><path d="M19 9.5v5"/>',
  tag: '<path d="M4 12l7-7h8v8l-7 7z"/><circle cx="15" cy="9" r="1.4"/>',
  coin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.6 10.4h4.8M9.6 13.6h4.8"/>',
  shield: '<path d="M12 4l7 3v5c0 4.2-3 7.2-7 8.2C8 19.2 5 16.2 5 12V7z"/>',
  chat: '<path d="M5 6h14v9H9.5L5 18z"/>',
  list: '<path d="M5 8h14M5 12h14M5 16h9"/>',
  spark: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/>',
  bars: '<path d="M6.5 18v-4M12 18V8M17.5 18v-8"/>',
};

function iconOf(glyph) {
  const body = ICONS[glyph] || ICONS.spark;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

/* ---------- state ---------- */

const state = {
  world: null,
  missionId: null,
  missions: [],
  selected: null,
  file: null,
  source: null,
  lang: '',
  quality: 'high',
  labels: false,
  flat: false,
  connected: false,
  dismissed: new Set(),
  signatures: {},
};

function t(key) {
  const words = STRINGS[state.lang] || STRINGS.fa;
  return words[key] ?? STRINGS.en[key] ?? key;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function usd(value) {
  if (!Number.isFinite(value)) return '';
  if (value > 0 && value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

function timeOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function toast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.toast.hidden = true;
  }, 3600);
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      method: options.method || 'GET',
      headers: { 'content-type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    state.connected = true;
  } catch (error) {
    // Fetch itself failed: the server is unreachable, so nobody is shown working
    // on a state that may already be stale.
    if (state.connected) {
      state.connected = false;
      view.dirty = true;
      refreshScreens(true);
    }
    throw new Error(error?.message || 'The server is unreachable.');
  }
  const text = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error((payload && (payload.error || payload.reason)) || `Request failed (${response.status})`);
  }
  return payload || {};
}

/* ---------- the world, in three dimensions ---------- */

const view = {
  renderer: null,
  scene: null,
  camera: null,
  raycaster: null,
  pointer: null,
  rooms: new Map(),
  actors: new Map(),
  parcels: new Map(),
  labels: new Map(),
  monitors: null,
  monitorSlots: [],
  roomList: [],
  roomsKnown: false,
  founder: { x: 0, z: 0 },
  review: { x: 16.5, z: 0 },
  bounds: { x0: -22.4, x1: 22.4, z0: -8.6, z1: 8.6 },
  cameras: {
    now: { radius: 46, theta: 0.2, phi: 0.92 },
    goal: { radius: 46, theta: 0.2, phi: 0.92 },
    targetNow: null,
    targetGoal: null,
    overview: { radius: 46, theta: 0.2, phi: 0.92 },
    focus: false,
  },
  pointerState: { down: false, id: null, x: 0, y: 0, moved: 0, at: 0, pinch: 0 },
  reduced: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  lastFrame: 0,
  aspect: 1,
  world: null,
  worldReady: false,
  cameraMode: 'cinematic',
  followTarget: null,
  followCamera: null,
  followLook: null,
  founderActivity: 'unknown',
  screenEntries: [],
  screenSummary: null,
  screenSignature: '',
  screenPaints: 0,
  lastScreenPaint: 0,
  loadStartedAt: 0,
  loadMs: null,
  // Mission 03: every tier or resolution adjustment and its reason, the scale
  // in use and how long it has held (the hysteresis of the restore).
  qualityLog: [],
  scaleReason: null,
  missScaleWindows: 0,
  goodScaleWindows: 0,
  lastScaleChangeAt: 0,
  // Mission 03 shadows: when the static sun shadow map was last redrawn and
  // how many times it was redrawn for a moving caster since the page loaded.
  shadowUpdatedAt: 0,
  shadowUpdates: 0,
  // Mission 04: the navigation mesh (recast-navigation), the crowd of the
  // NPCs, its development-only debug view, and the reason for each failure.
  nav: null,
  navDebug: null,
};

function hasWebGL() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl') || probe.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

/**
 * A software renderer has no GPU: the scene would crawl at full resolution, so
 * it gets the light tier and half the pixels, and no MSAA. A real GPU keeps
 * the full pixel ratio and antialiasing.
 */
function softwareRenderer() {
  try {
    const probe = document.createElement('canvas');
    const context = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!context) return false;
    const extension = context.getExtension('WEBGL_debug_renderer_info');
    const name = String(
      (extension ? context.getParameter(extension.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER)) || '',
    );
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

/** The renderer's own pixel ratio for one tier, with the dynamic render scale. */
function pixelRatio(level) {
  return pixelRatioFor(level, window.devicePixelRatio || 1, view.renderScale || 1, Boolean(view.software));
}

/**
 * Every quality adjustment — a tier change, a step down, a restore — is
 * recorded with the reason it happened and the real pixel ratio and drawing
 * buffer it left behind, so the founder, a check or the report can read when
 * the picture changed and why (Mission 03). Nothing is recorded that was not
 * applied: the log is written after the renderer really took the new scale.
 */
function recordQualityChange(entry) {
  view.qualityLog = view.qualityLog || [];
  const ratio = view.renderer?.getPixelRatio?.();
  let buffer = null;
  try {
    buffer = view.renderer ? view.renderer.getDrawingBufferSize(new THREE.Vector2()).toArray() : null;
  } catch {
    buffer = null;
  }
  view.qualityLog.push({
    at: Math.round(entry.at),
    tier: entry.tier,
    tierFrom: entry.tierFrom ?? null,
    reason: entry.reason,
    from: entry.from ?? null,
    to: entry.to ?? null,
    renderScale: view.renderScale ?? 1,
    scaleFloor: entry.floor ?? null,
    pixelRatio: Number.isFinite(ratio) ? Math.round(ratio * 1000) / 1000 : null,
    buffer,
  });
  if (view.qualityLog.length > 60) view.qualityLog.splice(0, view.qualityLog.length - 60);
}

/**
 * Takes one adaptive render scale: the renderer's pixel ratio and size follow
 * it, the hold window restarts, the hysteresis counters are cleared and the
 * adjustment is written into the quality log with its reason. A step never
 * crosses the tier's quality floor (`scaleFloorFor`), so high cannot silently
 * degrade below 1 device pixel per CSS pixel on a real device.
 */
function applyRenderScale(scale, now, reason) {
  const from = view.renderScale || 1;
  const profile = tierRenderProfile(state.quality);
  const floor = scaleFloorFor(state.quality, window.devicePixelRatio || 1, Boolean(view.software));
  const next = Math.min(1, Math.max(floor, Number.isFinite(scale) ? scale : from));
  if (next === from) return false;
  view.renderScale = next;
  view.scaleReason = reason;
  view.lastScaleChangeAt = now;
  view.scaleHoldUntil = now + profile.scaleHoldMs;
  view.missScaleWindows = 0;
  view.goodScaleWindows = 0;
  if (view.renderer) {
    view.renderer.setPixelRatio(pixelRatio(state.quality));
    view.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
  recordQualityChange({ at: now, tier: state.quality, reason, from, to: next, floor });
  return true;
}

const LINEAR_COLOURS = new Map();

/** One palette colour in the space the renderer draws in. */
function linear(value) {
  const key = typeof value === 'number' ? value : Number.parseInt(String(value || '#8fb8f5').replace('#', ''), 16) || 0x8fb8f5;
  if (!LINEAR_COLOURS.has(key)) LINEAR_COLOURS.set(key, new THREE.Color(key));
  return LINEAR_COLOURS.get(key).clone();
}

/** The colour manager converts every colour once; nothing is converted twice. */
function linearize(object) {
  return object;
}

function initStage() {
  view.loadStartedAt = performance.now();
  // The flat plan is also reachable on purpose: `#flat` (or `?flat=1`) shows the
  // same HQ as a plan, so a slow device can choose it and anyone can check it.
  const params = new URLSearchParams(window.location.search);
  const forcedFlat = params.get('flat') === '1' || params.get('mode') === 'flat' || window.location.hash.replace('#', '') === 'flat';
  if (!THREE || forcedFlat || !hasWebGL()) {
    state.flat = true;
    el.stage.hidden = true;
    el.plan.hidden = false;
    hideLoading();
    return;
  }
  view.software = softwareRenderer();
  if (view.software) state.quality = 'low';
  try {
    view.renderer = new THREE.WebGLRenderer({ canvas: el.stage, antialias: !view.software, powerPreference: 'high-performance' });
  } catch {
    state.flat = true;
    el.stage.hidden = true;
    el.plan.hidden = false;
    hideLoading();
    return;
  }
  // The renderer draws in sRGB with a filmic curve: the PBR maps, the HDRI
  // reflections and the practical lights land as a photographed space.
  view.renderer.outputColorSpace = THREE.SRGBColorSpace;
  view.renderer.toneMapping = THREE.ACESFilmicToneMapping;
  view.renderer.toneMappingExposure = 1.05;
  view.renderer.shadowMap.enabled = state.quality !== 'low';
  view.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Phase 3 timing: EXT_disjoint_timer_query_webgl2 when the GL context has it.
  view.gpuTimer = setupGpuTimer();
  observeLongTasks();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070b);
  scene.fog = new THREE.FogExp2(0x060a11, 0.006);
  view.scene = scene;

  view.camera = new THREE.PerspectiveCamera(48, 1, 0.08, 180);
  view.raycaster = new THREE.Raycaster();
  view.pointer = new THREE.Vector2();

  view.cameras.overview = overviewFraming(window.innerWidth / Math.max(window.innerHeight, 1));
  view.cameras.now = { ...view.cameras.overview };
  view.cameras.goal = { ...view.cameras.overview };
  view.cameras.targetNow = new THREE.Vector3(0, 1.2, view.cameras.overview.targetZ || 0);
  view.cameras.targetGoal = new THREE.Vector3(0, 1.2, view.cameras.overview.targetZ || 0);
  view.cameras.focus = false;

  view.world = buildAaaWorld({
    scene,
    renderer: view.renderer,
    quality: state.quality,
    onNote: (message) => {
      if (window.console) console.info(`[room] ${message}`);
    },
  });
  view.world.ready
    .then(() => {
      view.worldReady = Boolean(view.world && view.world.built);
      view.loadMs = Math.round(performance.now() - view.loadStartedAt);
      hideLoading();
      if (!view.worldReady) {
        toast(String(view.world?.failed || 'The HQ did not build.'));
        return;
      }
      view.world.requestFounder();
      if (state.world) {
        syncRooms(state.world.rooms);
        syncActors(state.world.actors || []);
        syncDeliveries(state.world.deliveries || []);
      }
      refreshScreens(true);
      view.dirty = true;
      // A static shadow map is drawn once after the world and its shadow
      // casters really exist; later it is redrawn only when a caster moves.
      view.shadowDirty = false;
      // Mission 04: the real navigation mesh is built from the scene once the
      // world exists; the people are then walked by the Detour crowd.
      buildNavigation();
      if (view.renderer?.shadowMap?.autoUpdate === false) view.renderer.shadowMap.needsUpdate = true;
    })
    .catch(() => {
      hideLoading();
    });
  bindPointer();
  requestAnimationFrame(frame);
  return undefined;
}

function hideLoading() {
  const loading = $('#world-loading');
  if (loading) loading.hidden = true;
}


/** The founder's desk at the centre of the hall, where approvals are answered. */
function buildFounderDesk() {
  const scene = view.scene;
  const wood = new THREE.MeshLambertMaterial({ color: 0x3b2f26 });
  const glassTop = new THREE.MeshBasicMaterial({ color: 0x9fc8ff, transparent: true, opacity: 0.34 });
  const group = new THREE.Group();
  group.position.set(0, 0, 0);

  const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 1.5), wood);
  base.position.y = 0.78;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const top = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.06, 1.6), glassTop);
  top.position.y = 0.86;
  group.add(top);

  for (const x of [-1.2, 1.2]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.5), wood);
    leg.position.set(x, 0.39, 0);
    leg.castShadow = true;
    group.add(leg);
  }

  // The lamp above the desk: amber when something waits for the founder.
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xf5a524, emissive: 0xf5a524, emissiveIntensity: 0.15, roughness: 0.5 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), lampMat);
  lamp.position.set(0, 2.5, 0);
  group.add(lamp);
  view.lamp = lampMat;

  scene.add(linearize(group));
  return group;
}

function roomColor(room) {
  return linear(room.color || '#8fb8f5');
}

/** Join boxes into one geometry: one draw call where there were many. */
function mergeBoxes(boxes) {
  const positions = [];
  const normals = [];
  let offset = 0;
  for (const box of boxes) {
    const geometry = new THREE.BoxGeometry(box.w, box.h, box.d);
    geometry.translate(box.x, box.y, box.z);
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    for (let index = 0; index < position.count; index += 1) {
      positions.push(position.getX(index), position.getY(index), position.getZ(index));
      normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
    }
    offset += position.count;
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

/** The thirteen rooms of the HQ: the world lights them by the state they are in. */
function syncRooms(rooms) {
  view.roomList = rooms || [];
  if (!view.scene) return;
  view.shadowDirty = true;
  const busySlots = new Set(
    (state.world?.actors || [])
      .filter((actor) => actor.state === 'working')
      .map((actor) => `${actor.dept}|${actor.at[0]}:${actor.at[2]}`),
  );
  if (view.world) view.world.setRooms(view.roomList, busySlots);
  view.roomsKnown = true;
  view.dirty = true;
}

/* The r128 slice's own room builder is kept for the flat plan only; the world
 * itself is built by ./world.js with PBR materials and real characters. */
function buildMonitors() {
  const slots = view.monitorSlots || [];
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const monitors = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.4, 0.05), material, Math.max(slots.length, 1));
  monitors.frustumCulled = false;
  view.monitors = monitors;
}

function buildRoom(room) {
  view.rooms.set(room.id, { group: new THREE.Group() });
}

/** The people: a chief per open room and one employee per task in flight. */
function syncActors(actors) {
  if (!view.scene) return;
  const list = actors || [];
  const waiting = list
    .filter((actor) => actor.state === 'waiting' || actor.approvalId)
    .slice()
    .sort((one, other) => String(one.approvalId || one.id).localeCompare(String(other.approvalId || other.id)));
  const seen = new Set();
  let changed = false;
  for (const data of list) {
    seen.add(data.id);
    let built = view.actors.get(data.id);
    const at = waiting.findIndex((actor) => actor.id === data.id);
    const meta = { waitingIndex: at < 0 ? 0 : at, waitingTotal: waiting.length };
    const place = view.world
      ? view.world.placeFor(data, view.roomList, meta)
      : { x: data.at[0], z: data.at[2], yaw: 0, seated: false };
    if (!built) {
      built = buildActor(data, place);
      changed = true;
    }
    built.data = data;
    built.state = data.state;
    built.place = place;
    built.role = data.role || built.role || '';
    built.taskId = data.taskId || null;
    built.taskStatus = data.taskStatus || '';
    built.approvalId = data.approvalId || null;
    built.cost = data.cost || 0;
    built.waitingIndex = meta.waitingIndex;
    built.waitingTotal = meta.waitingTotal;
    // In a meeting of several heads at the founder's desk, the head at the
    // centre is the one who leads it (and points while the others listen).
    built.lead = waiting.length >= 2 && meta.waitingIndex === 0;
    const destination = new THREE.Vector3(place.x, 0, place.z);
    const moved = !built.goal || built.goal.distanceTo(destination) > 0.35 || built.path.length === 0;
    if (moved) {
      // The hall waypoints stay as the fallback path; the crowd's real move
      // target over the navigation mesh is requested below.
      built.path = routeTo(built.group.position.x, built.group.position.z, destination.x, destination.z);
    }
    built.goal = destination;
    built.target = destination;
    built.anchor = anchorOf(data, place);
    if (moved) {
      if (built.agent && built.seated && view.nav?.ready) {
        // Standing up from a seat: the agent starts on the floor in front of
        // the chair, never inside the chair.
        const stand = standPoint(built.place);
        built.agent.teleport({ x: stand.x, y: 0, z: stand.z });
        built.seated = false;
      }
      requestAnchorMove(built);
    }
  }
  for (const [id, built] of [...view.actors]) {
    if (seen.has(id)) continue;
    detachAgent(built);
    view.scene.remove(built.group);
    if (built.character) built.character.holder.removeFromParent();
    built.ring?.geometry.dispose();
    built.ring?.material.dispose();
    view.actors.delete(id);
    changed = true;
  }
  if (changed) view.shadowDirty = true;
}

function buildActor(data, place) {
  const group = new THREE.Group();
  group.position.set(place.x, 0, place.z);
  group.rotation.y = place.yaw || 0;
  view.scene.add(group);

  // Waiting on the founder: a thin amber ring on the floor, the only mark
  // the world draws for a state the mission itself reports.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.31, 0.36, 48),
    new THREE.MeshBasicMaterial({ color: 0xf5a524, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.026;
  group.add(ring);

  // The same soft contact shadow under a person as under the furniture: the
  // feet never float over the floor, even when the shadow pass is off.
  const contact = view.world?.contactPlane?.(0.66, 0.66);
  if (contact) group.add(contact);

  const built = {
    group,
    ring,
    path: [],
    state: data.state,
    data,
    phase: Math.random() * 6,
    target: new THREE.Vector3(place.x, 0, place.z),
    goal: new THREE.Vector3(place.x, 0, place.z),
    place,
    character: null,
    clip: '',
    yaw: place.yaw || 0,
    activity: 'unknown',
    role: data.role || '',
    taskId: data.taskId || null,
    taskStatus: data.taskStatus || '',
    approvalId: data.approvalId || null,
    cost: data.cost || 0,
    waitingIndex: 0,
    waitingTotal: 0,
    lead: false,
    moving: false,
    seated: Boolean(place.seated),
    anchor: anchorOf(data, place),
    // Mission 04: the crowd agent (recast-navigation) and its move state.
    agent: null,
    navSpeed: null,
    navTarget: null,
    navFailure: null,
    navResting: false,
  };
  view.actors.set(data.id, built);

  // The AAA person arrives once the pack has loaded: a real business person
  // at real human height, never a placeholder capsule.
  if (view.world && view.world.makeActorCharacter) {
    view.world
      .makeActorCharacter(data)
      .then((person) => {
        if (!person) return;
        if (view.actors.get(data.id) !== built) {
          person.holder.removeFromParent();
          return;
        }
        built.character = person;
        group.add(person.holder);
        person.holder.traverse((child) => {
          if (child.isMesh) child.userData = { kind: 'actor', id: data.id };
        });
        built.path = routeTo(group.position.x, group.position.z, built.goal.x, built.goal.z);
        built.anchor = anchorOf(data, built.place);
        view.dirty = true;
        view.shadowDirty = true;
        // A navigation mesh that is already built walks the new person too.
        if (view.nav?.ready) attachAgents();
      })
      .catch(() => {});
  }
  return built;
}

/** The shortest turn from one facing to another, eased into the frame. */
function turnToward(current, target, delta) {
  let difference = target - current;
  while (difference > Math.PI) difference -= Math.PI * 2;
  while (difference < -Math.PI) difference += Math.PI * 2;
  return current + difference * Math.min(1, delta * 9);
}

function roomColorById(id) {
  const room = view.roomList.find((item) => item.id === id);
  return room?.color || '#8fb8f5';
}

/** A real handover: a dependency that is done and a task that still waits. */
function syncDeliveries(deliveries) {
  if (!view.scene) return;
  const seen = new Set();
  for (const delivery of deliveries) {
    seen.add(delivery.id);
    const existing = view.parcels.get(delivery.id);
    if (existing) {
      existing.data = delivery;
      continue;
    }
    const from = view.roomList.find((room) => room.id === delivery.from);
    const to = view.roomList.find((room) => room.id === delivery.to);
    if (!from || !to) continue;
    const path = routeTo(from.door[0], from.door[2], to.door[0], to.door[2]);
    const points = path.map(([x, z]) => new THREE.Vector3(x, 1.1, z));
    const material = new THREE.MeshLambertMaterial({
      color: 0xf5a524,
      emissive: 0xf5a524,
      emissiveIntensity: 0.7,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), material);
    mesh.position.copy(points[0]);
    mesh.userData = { kind: 'delivery', id: delivery.id };
    view.scene.add(linearize(mesh));
    view.parcels.set(delivery.id, { mesh, points, progress: 0, total: pathLength(points), data: delivery });
  }
  for (const [id, built] of [...view.parcels]) {
    if (seen.has(id)) continue;
    view.scene.remove(built.mesh);
    built.mesh.geometry.dispose();
    built.mesh.material.dispose();
    view.parcels.delete(id);
  }
}

function pathLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) total += points[index - 1].distanceTo(points[index]);
  return total;
}

/** From anywhere to anywhere through the hall: never through a wall. */
function roomAt(x, z) {
  for (const room of view.roomList) {
    if (Math.abs(x - room.x) <= room.w / 2 + 0.5 && Math.abs(z - room.z) <= room.d / 2 + 0.5) return room;
  }
  return null;
}

function routeTo(fromX, fromZ, toX, toZ) {
  const roomA = roomAt(fromX, fromZ);
  const roomB = roomAt(toX, toZ);
  if (roomA && roomB && roomA.id === roomB.id) return [[fromX, fromZ], [toX, toZ]];
  const points = [[fromX, fromZ]];
  if (roomA) {
    points.push([roomA.door[0], roomA.door[2]]);
    points.push([roomA.door[0], 0]);
  } else {
    points.push([fromX, 0]);
  }
  if (roomB) {
    points.push([roomB.door[0], 0]);
    points.push([roomB.door[0], roomB.door[2]]);
  } else {
    points.push([toX, 0]);
  }
  points.push([toX, toZ]);
  return points;
}

/* ---------- the navigation mesh and the crowd (Mission 04) ---------- */

/**
 * Builds the navigation mesh from the real scene geometry with
 * recast-navigation-js (MIT, 0.44.0): the floor, the room and corridor walls,
 * the glass fronts with their real door openings, the columns and the
 * furniture. The Detour crowd then walks the NPCs over that mesh, so a wall, a
 * desk or another person is a real obstacle in the mesh, never a waypoint list.
 * If the WebAssembly module cannot build it, the hall waypoints above stay as
 * the fallback and the reason is reported in oneRoom.navigation().status.
 */
async function buildNavigation() {
  if (view.nav?.ready || view.nav?.building) return view.nav || null;
  const params = navParams(state.quality);
  view.nav = { ready: false, building: true, status: 'building', params, sources: 0, agents: new Map(), failures: [] };
  try {
    await initNavigation();
    const sources = [];
    if (view.world?.root) {
      view.world.root.traverse((object) => {
        if (isNavSource(object)) sources.push(object);
      });
    }
    if (!sources.length) throw new Error('no floor or wall geometry in the scene');
    const built = threeToSoloNavMesh(sources, {
      // Recast's own config keys: the tier's real sizes, converted to the
      // voxel cells Recast counts in (18 cells of 0.1 m = the 1.8 m person).
      cs: params.cellSize,
      ch: params.cellHeight,
      walkableSlopeAngle: params.agentMaxSlope,
      walkableHeight: Math.ceil(params.agentHeight / params.cellHeight),
      walkableClimb: Math.max(1, Math.floor(params.agentMaxClimb / params.cellHeight)),
      walkableRadius: Math.ceil(params.agentRadius / params.cellSize),
      maxEdgeLen: 12,
      maxSimplificationError: 1.3,
      minRegionArea: 4,
      mergeRegionArea: 8,
      maxVertsPerPoly: 6,
      detailSampleDist: 6,
      detailSampleMaxError: 1,
      tileSize: 0,
      buildBvTree: true,
    });
    if (!built.success || !built.navMesh) throw new Error(built.error || 'the navigation mesh did not build');
    const crowd = new Crowd(built.navMesh, { maxAgents: params.maxAgents, maxAgentRadius: params.maxAgentRadius });
    const query = new NavMeshQuery(built.navMesh);
    view.nav = {
      ready: true,
      building: false,
      status: 'ready',
      params,
      navMesh: built.navMesh,
      crowd,
      query,
      sources: sources.length,
      agents: new Map(),
      failures: [],
      builtAt: Math.round(performance.now()),
    };
    attachAgents();
    if (debugEnabled(window.location.search)) setNavigationDebug(true);
    return view.nav;
  } catch (error) {
    const message = String(error?.message || error || 'the navigation mesh failed');
    view.nav = { ...(view.nav || {}), ready: false, building: false, status: 'fallback', error: message, failures: [...(view.nav?.failures || []), message] };
    return view.nav;
  }
}

/** Every person in the scene gets one crowd agent at its own anchor. */
function attachAgents() {
  const nav = view.nav;
  if (!nav?.ready || !nav.crowd) return;
  for (const built of view.actors.values()) {
    if (built.agent) continue;
    const place = built.place || { x: built.group.position.x, z: built.group.position.z, yaw: 0, seated: false };
    const start = place.seated ? standPoint(place) : { x: place.x, z: place.z };
    const agent = nav.crowd.addAgent({ x: start.x, y: 0, z: start.z }, {
      radius: nav.params.agentRadius,
      height: nav.params.agentHeight,
      maxAcceleration: 8,
      maxSpeed: nav.params.walkSpeed,
      collisionQueryRange: nav.params.collisionQueryRange,
      pathOptimizationRange: nav.params.pathOptimizationRange,
      separationWeight: nav.params.separation,
    });
    built.agent = agent;
    built.navSpeed = nav.params.walkSpeed;
    built.navFailure = null;
    built.navResting = false;
    nav.agents.set(built.anchor?.id || built.data?.id || String(nav.agents.size), agent);
    requestAnchorMove(built);
  }
  if (view.navDebug) updateNavigationDebug();
}

/** Removes the crowd agent of a person who left the scene. */
function detachAgent(built) {
  const nav = view.nav;
  const agent = built?.agent;
  if (!agent || !nav?.crowd) return;
  try {
    nav.crowd.removeAgent(agent);
  } catch {
    // an agent the crowd has already dropped is not an error
  }
  for (const [id, value] of nav.agents || []) if (value === agent) nav.agents.delete(id);
  built.agent = null;
}

/**
 * Sends a person to its anchor over the navigation mesh: a move target at the
 * anchor's stand point (on the floor in front of the chair when the anchor is
 * a seat), so the crowd walks it through the real doorways and around the
 * real desks, and stops it at the anchor without overshooting.
 */
function requestAnchorMove(built) {
  const nav = view.nav;
  const agent = built?.agent;
  const place = built?.place;
  if (!nav?.ready || !agent || !place) return null;
  const destination = place.seated ? standPoint(place) : { x: place.x, z: place.z };
  try {
    const request = agent.requestMoveTarget({ x: destination.x, y: 0, z: destination.z });
    built.navTarget = destination;
    built.navFailure = null;
    built.navResting = false;
    return Boolean(request);
  } catch (error) {
    built.navFailure = String(error?.message || error || 'the move request failed');
    if (nav.failures) nav.failures.push(built.navFailure);
    return false;
  }
}

/** A small text tag for the debug view (the behavior of one agent). */
function navigationTag(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(6,12,22,0.86)';
  context.fillRect(0, 0, 256, 64);
  context.fillStyle = '#8ff0c0';
  context.font = '600 26px ui-monospace, monospace';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(text || ''), 128, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false }));
  sprite.scale.set(1.4, 0.35, 1);
  sprite.userData.canvas = canvas;
  sprite.userData.context = context;
  sprite.userData.texture = texture;
  return sprite;
}

/**
 * Development-only debug view: the navigation mesh's polygons
 * (NavMeshHelper), every agent's anchor, collision radius, path and current
 * destination, and its behavior state and any navigation failure. It draws
 * only while it is switched on (the `?debug=nav` query or
 * oneRoom.navigation.debug(true)); nothing is drawn in production by default.
 */
function updateNavigationDebug() {
  const debug = view.navDebug;
  const nav = view.nav;
  if (!debug || !nav?.ready) return;
  const seen = new Set();
  for (const built of view.actors.values()) {
    const agent = built.agent;
    if (!agent) continue;
    const id = built.data?.id || built.anchor?.id || String(seen.size);
    seen.add(id);
    let row = debug.rows.get(id);
    if (!row) {
      const anchorMark = new THREE.Mesh(
        new THREE.RingGeometry(0.3, 0.36, 28),
        new THREE.MeshBasicMaterial({ color: 0xf5c84a, side: THREE.DoubleSide, depthWrite: false, transparent: true, opacity: 0.85 }),
      );
      anchorMark.rotation.x = -Math.PI / 2;
      const radiusMark = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color: 0x5bc8f5, transparent: true, opacity: 0.9 }),
      );
      const pathLine = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color: 0x63e58c, transparent: true, opacity: 0.95 }),
      );
      const destination = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xff8a3d }),
      );
      const tag = navigationTag('walking');
      debug.group.add(anchorMark, radiusMark, pathLine, destination, tag);
      row = { anchorMark, radiusMark, pathLine, destination, tag, text: '' };
      debug.rows.set(id, row);
    }
    const position = agent.position();
    const anchor = built.place || { x: position.x, z: position.z };
    row.anchorMark.position.set(anchor.x, 0.03, anchor.z);
    const corners = agent.corners();
    const points = [new THREE.Vector3(position.x, 0.06, position.z), ...corners.map((one) => new THREE.Vector3(one.x, 0.06, one.z))];
    row.pathLine.geometry.dispose();
    row.pathLine.geometry = new THREE.BufferGeometry().setFromPoints(points.length > 1 ? points : points.concat(points));
    const ring = [];
    for (let step = 0; step <= 24; step += 1) {
      const turn = (step / 24) * Math.PI * 2;
      ring.push(new THREE.Vector3(position.x + Math.cos(turn) * agent.radius, 0.05, position.z + Math.sin(turn) * agent.radius));
    }
    row.radiusMark.geometry.dispose();
    row.radiusMark.geometry = new THREE.BufferGeometry().setFromPoints(ring);
    const target = agent.target();
    row.destination.position.set(target.x, 0.1, target.z);
    const behavior = built.navFailure
      ? 'failed'
      : behaviorOf({ online: state.connected !== false, moving: built.moving, seated: built.seated, anchorSeated: Boolean(built.place?.seated), waiting: built.waitingTotal > 0 });
    if (row.text !== behavior) {
      row.text = behavior;
      const context = row.tag.userData.context;
      context.fillStyle = 'rgba(6,12,22,0.86)';
      context.fillRect(0, 0, 256, 64);
      context.fillStyle = behavior === 'failed' ? '#ff8787' : '#8ff0c0';
      context.fillText(behavior, 128, 32);
      row.tag.userData.texture.needsUpdate = true;
    }
    row.tag.position.set(position.x, 2.02, position.z);
  }
  for (const [id, row] of [...debug.rows]) {
    if (seen.has(id)) continue;
    debug.group.remove(row.anchorMark, row.radiusMark, row.pathLine, row.destination, row.tag);
    row.anchorMark.geometry.dispose();
    row.anchorMark.material.dispose();
    row.radiusMark.geometry.dispose();
    row.radiusMark.material.dispose();
    row.pathLine.geometry.dispose();
    row.pathLine.material.dispose();
    row.destination.geometry.dispose();
    row.destination.material.dispose();
    row.tag.userData.texture.dispose();
    row.tag.material.dispose();
    debug.rows.delete(id);
  }
}

/** Switches the development-only navigation debug view on or off. */
function setNavigationDebug(on = true) {
  const enabled = Boolean(on);
  if (enabled && view.navDebug) return true;
  if (!enabled) {
    if (view.navDebug) {
      view.navDebug.group.removeFromParent();
      view.navDebug.rows.clear();
      view.navDebug = null;
    }
    return false;
  }
  if (!view.nav?.ready || !view.scene) return false;
  const group = new THREE.Group();
  group.name = 'debug:nav';
  group.add(new NavMeshHelper(view.nav.navMesh));
  view.scene.add(group);
  view.navDebug = { group, rows: new Map() };
  updateNavigationDebug();
  return true;
}

/* ---------- the camera and the pointer ---------- */

/** Where the camera stands on a new visit: inside the hall, looking down it. */
function overviewFraming(aspect) {
  // A portrait screen has a narrow horizontal field of view: the camera looks
  // at the founder's desk, not only at the hall's centre, so the founder is
  // in frame and not at its edge.
  if (aspect < 0.8) return { radius: 6.4, theta: 1.57, phi: 1.4, targetZ: -0.95 };
  if (aspect < 1.2) return { radius: 7, theta: 1.5, phi: 1.4, targetZ: -0.5 };
  return { radius: 8.4, theta: 1.53, phi: 1.41 };
}

/** The whole HQ from further away: every room at once for the labels and plan. */
function wideFraming(aspect) {
  if (aspect < 0.8) return { radius: 40, theta: 1.16, phi: 0.88 };
  if (aspect < 1.2) return { radius: 44, theta: 0.5, phi: 0.9 };
  return { radius: 34, theta: 0.2, phi: 0.92 };
}

/** The camera modes: the cinematic hall, the wide HQ and the third person. */
function setCameraMode(mode, quiet = false, snap = false) {
  if (!view.camera) return;
  const next = ['cinematic', 'wide', 'follow'].includes(mode) ? mode : 'cinematic';
  view.cameraMode = next;
  view.cameraFocus = next === 'follow' ? view.cameraFocus : { kind: 'overview', id: 'overview' };
  view.followCamera = null;
  view.followLook = null;
  view.cameras.focus = false;
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  const framing =
    next === 'wide'
      ? wideFraming(aspect)
      : next === 'cinematic'
        ? overviewFraming(aspect)
        : view.cameras.overview;
  if (next !== 'follow') {
    view.cameras.overview = framing;
    view.cameras.goal.radius = framing.radius;
    view.cameras.goal.theta = framing.theta;
    view.cameras.goal.phi = framing.phi;
    view.cameras.goal.radius = framing.radius;
    view.cameras.targetGoal.set(0, next === 'wide' ? 0.6 : 1.2, next === 'wide' ? 0 : framing.targetZ || 0);
    if (snap) {
      // A chosen view lands at once, without waiting for the easing frames:
      // the same position the render loop would have reached.
      const goal = view.cameras.goal;
      const target = view.cameras.targetGoal;
      view.cameras.now = { ...goal };
      view.cameras.targetNow.copy(target);
      view.camera.position.set(
        target.x + goal.radius * Math.sin(goal.phi) * Math.sin(goal.theta),
        target.y + goal.radius * Math.cos(goal.phi),
        target.z + goal.radius * Math.sin(goal.phi) * Math.cos(goal.theta),
      );
      clampCinematicCamera();
      view.camera.lookAt(target);
      view.camera.updateMatrixWorld();
      view.camera.matrixWorldInverse.copy(view.camera.matrixWorld).invert();
    }
  }
  if (el.cameraToggle) {
    el.cameraToggle.textContent = t('cameraButton');
    el.cameraToggle.classList.toggle('on', next !== 'cinematic');
    el.cameraToggle.title = next === 'wide' ? t('cameraWide') : next === 'follow' ? t('cameraFollow') : t('cameraCinematic');
    el.cameraToggle.setAttribute('aria-label', el.cameraToggle.title);
  }
  if (!quiet) toast(el.cameraToggle ? el.cameraToggle.title : next);
  view.dirty = true;
}

function cycleCamera() {
  const order = ['cinematic', 'wide', 'follow'];
  const at = order.indexOf(view.cameraMode);
  setCameraMode(order[(at + 1) % order.length]);
}

function focusOn(kind, id) {
  if (!view.camera) return;
  const cameras = view.cameras;
  view.dirty = true;
  view.cameraFocus = { kind, id };
  if (kind === 'room') {
    const room = view.roomList.find((item) => item.id === id);
    if (!room) return;
    cameras.focus = true;
    cameras.targetGoal.set(room.x, 1.25, room.z);
    cameras.goal.radius = 5.2;
    cameras.goal.phi = 1.25;
    cameras.goal.theta = room.side === 'north' ? 0 : Math.PI;
  } else if (kind === 'actor') {
    const built = view.actors.get(id);
    if (!built) return;
    const room = view.roomList.find((item) => item.id === (built.data?.dept || id));
    cameras.focus = true;
    cameras.targetGoal.set(built.group.position.x, 1.28, built.group.position.z);
    // A three-quarter look from the room's corridor side: the camera stands
    // beside the desk row, not behind the monitors that face the person.
    cameras.goal.radius = 3.4;
    cameras.goal.phi = 1.3;
    cameras.goal.theta = room && room.side === 'north' ? 0.35 : Math.PI - 0.35;
  } else if (kind === 'founder') {
    cameras.focus = true;
    cameras.targetGoal.set(view.founder.x, 1.32, view.founder.z - 0.95);
    cameras.goal.radius = 2.4;
    cameras.goal.phi = 1.28;
    cameras.goal.theta = 1.25;
  } else if (kind === 'overview') {
    cameras.focus = false;
    setCameraMode(view.cameraMode === 'follow' ? 'cinematic' : view.cameraMode, true);
    cameras.targetGoal.set(
      0,
      view.cameraMode === 'wide' ? 0.6 : 1.2,
      view.cameraMode === 'wide' ? 0 : cameras.overview.targetZ || 0,
    );
    cameras.goal.radius = cameras.overview.radius;
    cameras.goal.phi = cameras.overview.phi;
    cameras.goal.theta = cameras.overview.theta;
  }
}

function bindPointer() {
  const canvas = el.stage;
  const pointers = new Map();

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pointer = view.pointerState;
    pointer.down = true;
    pointer.id = event.pointerId;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.moved = 0;
    pointer.at = Date.now();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pointer.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const previous = pointers.get(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pointer = view.pointerState;
    if (!pointer.down) return;

    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pointer.pinch > 0) {
        const factor = pointer.pinch / Math.max(distance, 1);
        view.cameras.goal.radius = clamp(view.cameras.goal.radius * factor, 2.4, 64);
        view.cameras.now.radius = view.cameras.goal.radius;
        view.dirty = true;
      }
      pointer.pinch = distance;
      return;
    }

    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    view.cameras.goal.theta -= dx * 0.006;
    view.cameras.goal.phi = clamp(view.cameras.goal.phi - dy * 0.005, 0.22, 1.45);
    view.cameras.now.theta = view.cameras.goal.theta;
    view.cameras.now.phi = view.cameras.goal.phi;
    view.dirty = true;
  });

  const release = (event) => {
    pointers.delete(event.pointerId);
    const pointer = view.pointerState;
    if (!pointer.down || pointer.id !== event.pointerId) return;
    pointer.down = false;
    const quick = Date.now() - pointer.at < 600;
    if (quick && pointer.moved < 8) pick(event);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      view.cameras.goal.radius = clamp(view.cameras.goal.radius * (1 + event.deltaY * 0.0012), 2.4, 64);
      view.dirty = true;
    },
    { passive: false },
  );
}

/** A tap in the world selects what is really there: a room or an employee. */
function pick(event) {
  if (!view.camera || !view.raycaster) return;
  const rect = el.stage.getBoundingClientRect();
  view.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  view.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  view.raycaster.setFromCamera(view.pointer, view.camera);
  const hits = view.raycaster.intersectObjects(view.scene.children, true);
  for (const hit of hits) {
    const data = hit.object.userData;
    if (data?.kind === 'actor') {
      select({ kind: 'actor', id: data.id });
      return;
    }
    if (data?.kind === 'room') {
      // The thirteen room floors are one merged mesh: face i/2 is room ids[i].
      const roomId = Array.isArray(data.ids) ? data.ids[Math.floor((hit.faceIndex || 0) / 2)] : data.id;
      if (roomId) select({ kind: 'room', id: roomId });
      return;
    }
    if (data?.kind === 'founder') {
      select({ kind: 'founder', id: 'founder' });
      return;
    }
  }
}

function bindResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (view.renderer) {
    view.renderer.setPixelRatio(pixelRatio(state.quality));
    view.renderer.setSize(width, height, false);
  }
  if (view.camera) {
    view.aspect = width / Math.max(height, 1);
    view.camera.aspect = view.aspect;
    view.camera.updateProjectionMatrix();
    // A portrait screen looks along the hall, so nothing is cut off at its sides.
    view.cameras.overview = view.cameraMode === 'wide' ? wideFraming(view.aspect) : overviewFraming(view.aspect);
    if (!view.cameras.focus && view.cameraMode !== 'follow') {
      view.cameras.goal.radius = view.cameras.overview.radius;
      view.cameras.goal.theta = view.cameras.overview.theta;
      view.cameras.goal.phi = view.cameras.overview.phi;
      view.cameras.targetGoal.set(
        0,
        view.cameraMode === 'wide' ? 0.6 : 1.2,
        view.cameraMode === 'wide' ? 0 : view.cameras.overview.targetZ || 0,
      );
    }
    if (view.scene?.fog && view.scene.fog.density !== undefined) {
      view.scene.fog.density = state.quality === 'low' ? 0.0035 : 0.006;
    }
  }
  const plan = el.plan;
  if (plan && !plan.hidden) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    plan.width = Math.floor(width * ratio);
    plan.height = Math.floor(height * ratio);
    plan.style.width = `${width}px`;
    plan.style.height = `${height}px`;
    plan.dataset.ratio = String(ratio);
    drawFlat();
  }
  resizeInput();
  view.dirty = true;
}

/**
 * One quality tier: the pixel ratio, the shadow pass and the fog are set from
 * one place, so the button and the adaptive step change the same things.
 */
function setQuality(level) {
  if (!['high', 'medium', 'low'].includes(level)) return;
  const previous = state.quality;
  state.quality = level;
  const tier = tierRenderProfile(level);
  // A tier chosen here starts at its own render scale, and the frames from
  // before the choice are not counted into the adaptive step.
  view.renderScale = 1;
  view.frameTimes = [];
  view.lastAdapt = 0;
  view.scaleHoldUntil = 0;
  view.shadowDirty = false;
  view.shadowUpdatedAt = 0;
  view.missScaleWindows = 0;
  view.goodScaleWindows = 0;
  view.lastScaleChangeAt = performance.now();
  el.qualityBtn.textContent = `${t('qualityButton')} · ${level === 'high' ? '1' : level === 'medium' ? '2' : '3'}`;
  el.qualityBtn.classList.toggle('on', level !== 'high');
  if (!view.renderer) return;
  // The transmission target is a second full opaque render for the lamp's
  // glass shade; the shade is tiny and already mipmap-blurred, so medium and
  // high draw it at a much smaller fraction while Low keeps its reference 0.5.
  view.renderer.transmissionResolutionScale = tier.transmissionScale;
  view.renderer.shadowMap.enabled = level !== 'low';
  if (view.sun) view.sun.castShadow = level !== 'low';
  // Nobody who casts a shadow moves every frame: the room and its furniture
  // are static, and a person who is not walking does not change the shadow
  // silhouette. The sun's shadow map is drawn when the tier changes and when a
  // caster really moves (see frame()), never on every idle frame. Low has no
  // shadow map.
  view.renderer.shadowMap.autoUpdate = false;
  view.renderer.shadowMap.needsUpdate = level !== 'low';
  view.renderer.setPixelRatio(pixelRatio(level));
  view.renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (view.scene?.fog && view.scene.fog.density !== undefined) {
    view.scene.fog.density = level === 'low' ? 0.0035 : 0.006;
  }
  if (view.world) view.world.setQuality(level);
  // A tier the founder or a check chose by hand is held for a while: the
  // adaptive step never undoes the choice a moment after it was made.
  view.holdQualityUntil = performance.now() + 15000;
  // The tier choice is an adjustment like any other: it is written into the
  // quality log with its reason and the real buffer it draws at.
  view.scaleReason = 'tier-change';
  recordQualityChange({
    at: performance.now(),
    tier: level,
    tierFrom: previous === level ? null : previous,
    reason: previous === level ? 'tier-reapply' : 'tier-change',
    from: view.renderScale,
    to: view.renderScale,
    floor: scaleFloorFor(level, window.devicePixelRatio || 1, Boolean(view.software)),
  });
  view.dirty = true;
}

/** The third-person view: behind the founder, or behind the selected employee. */
function followPerson() {
  if (state.selected?.kind === 'actor' && view.actors.has(state.selected.id)) {
    const built = view.actors.get(state.selected.id);
    return { x: built.group.position.x, z: built.group.position.z, yaw: built.group.rotation.y };
  }
  return { x: view.founder.x, z: view.founder.z - 1.0, yaw: 0 };
}

function updateFollowCamera(dt) {
  const person = followPerson();
  const yaw = person.yaw || 0;
  // Which room the person is in: the founder desk and the heads who wait on
  // an approval are in the corridor; a seated employee or a department head
  // at the head of their room is inside that room's four walls.
  let room = null;
  if (state.selected?.kind === 'actor') {
    const built = view.actors.get(state.selected.id);
    if (built && Math.abs(built.group.position.z) > 2.5) {
      room = view.roomList.find((item) => item.id === built.data?.dept) || null;
    }
  }
  const back = room ? 1.45 : 1.15;
  const side = 0.62;
  let bx = person.x - Math.sin(yaw) * back + Math.cos(yaw) * side;
  let bz = person.z - Math.cos(yaw) * back - Math.sin(yaw) * side;
  if (room) {
    // The camera stays inside the room, never behind its back wall or in a
    // partition: an over-the-shoulder view free of crossed walls.
    bx = Math.min(room.x + room.w / 2 - 0.35, Math.max(room.x - room.w / 2 + 0.35, bx));
    bz = Math.min(room.z + room.d / 2 - 0.35, Math.max(room.z - room.d / 2 + 0.35, bz));
  } else {
    // At the founder's desk the camera stays in the corridor, never through
    // the glass front of the rooms on either side.
    bx = Math.min(21.8, Math.max(-21.8, bx));
    bz = Math.min(2.1, Math.max(-2.1, bz));
  }
  const by = 1.86;
  if (!view.followCamera) view.followCamera = new THREE.Vector3(bx, by, bz);
  if (!view.followLook) view.followLook = new THREE.Vector3(person.x, 1.24, person.z);
  const ease = Math.min(1, Math.max(dt, 0.008) * 4);
  view.followCamera.x += (bx - view.followCamera.x) * ease;
  view.followCamera.y += (by - view.followCamera.y) * ease;
  view.followCamera.z += (bz - view.followCamera.z) * ease;
  view.followLook.x += (person.x - view.followLook.x) * Math.min(1, ease * 1.4);
  view.followLook.y += (1.24 - view.followLook.y) * Math.min(1, ease * 1.4);
  view.followLook.z += (person.z - view.followLook.z) * Math.min(1, ease * 1.4);
  view.camera.position.copy(view.followCamera);
  view.camera.lookAt(view.followLook);
}

/**
 * The cinematic camera never stands in a wall: at the founder it stays inside
 * the corridor, a room view stays in the hall before the glass, and an actor
 * view stays inside that person's own room. The wide view is an aerial cutaway
 * above the building, so it is not clamped.
 */
function clampCinematicCamera() {
  const camera = view.camera;
  if (!camera || view.cameraMode === 'wide' || view.cameraMode === 'follow') return;
  const focus = view.cameraFocus || { kind: 'overview' };
  if (focus.kind === 'actor') {
    const built = view.actors.get(focus.id);
    const room = built && view.roomList.find((item) => item.id === built.data?.dept);
    if (built && room && Math.abs(built.group.position.z) > 2.5) {
      camera.position.x = Math.min(room.x + room.w / 2 - 0.28, Math.max(room.x - room.w / 2 + 0.28, camera.position.x));
      camera.position.z = Math.min(room.z + room.d / 2 - 0.28, Math.max(room.z - room.d / 2 + 0.28, camera.position.z));
      camera.position.y = Math.min(3.25, Math.max(0.55, camera.position.y));
      return;
    }
  }
  camera.position.x = Math.min(22.0, Math.max(-22.0, camera.position.x));
  camera.position.z = Math.min(2.2, Math.max(-2.2, camera.position.z));
  camera.position.y = Math.min(3.3, Math.max(0.5, camera.position.y));
}

/* ---------- Phase 3 measurements: GPU timer, long tasks ---------- */

/** EXT_disjoint_timer_query_webgl2 on the WebGL2 context, when it exists. */
function setupGpuTimer() {
  try {
    const context = view.renderer?.getContext?.() || null;
    if (!gpuTimerSupported(context)) return null;
    const extension = context.getExtension('EXT_disjoint_timer_query_webgl2');
    return { context, extension, pending: [], samples: [], dropped: 0 };
  } catch {
    return null;
  }
}

function beginGpuQuery() {
  const timer = view.gpuTimer;
  if (!timer) return null;
  try {
    const query = timer.context.createQuery();
    timer.context.beginQuery(timer.extension.TIME_ELAPSED_EXT, query);
    return query;
  } catch {
    return null;
  }
}

function endGpuQuery(query) {
  const timer = view.gpuTimer;
  if (!timer || !query) return;
  try {
    timer.context.endQuery(timer.extension.TIME_ELAPSED_EXT);
    timer.pending.push(query);
    while (timer.pending.length > 4) {
      const oldest = timer.pending.shift();
      timer.context.deleteQuery(oldest);
      timer.dropped += 1;
    }
  } catch {
    timer.dropped += 1;
  }
}

/** Read finished timer queries; a disjoint GPU timer drops the sample. */
function pollGpuTimer() {
  const timer = view.gpuTimer;
  if (!timer) return;
  try {
    const gl = timer.context;
    const disjoint = Boolean(gl.getParameter(timer.extension.GPU_DISJOINT_EXT));
    for (let index = timer.pending.length - 1; index >= 0; index -= 1) {
      const query = timer.pending[index];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) continue;
      const nanoseconds = gl.getQueryParameter(query, gl.QUERY_RESULT);
      gl.deleteQuery(query);
      timer.pending.splice(index, 1);
      const ms = gpuSampleMs(true, disjoint, nanoseconds);
      if (ms === null) {
        timer.dropped += 1;
        continue;
      }
      timer.samples.push(ms);
      if (timer.samples.length > 120) timer.samples.splice(0, timer.samples.length - 120);
    }
  } catch {
    /* a failed timer read never stops the frame */
  }
}

/** Main-thread long tasks, as the browser reports them. */
function observeLongTasks() {
  view.longTasks = view.longTasks || [];
  try {
    if (typeof PerformanceObserver !== 'function') return;
    const types = PerformanceObserver.supportedEntryTypes || [];
    if (!types.includes('longtask')) return;
    if (view.longTaskObserver) return;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        view.longTasks.push({ start: entry.startTime, duration: entry.duration, name: entry.name });
        if (view.longTasks.length > 120) view.longTasks.splice(0, view.longTasks.length - 120);
      }
    });
    observer.observe({ entryTypes: ['longtask'] });
    view.longTaskObserver = observer;
  } catch {
    /* long tasks are not observable in this browser */
  }
}

function frame(now) {
  const frameDelta = Math.min((now - (view.lastFrame || now)) / 1000, 0.05);
  view.lastFrame = now;
  if (!view.renderer) return;
  requestAnimationFrame(frame);
  // On the flat plan the three-dimensional stage draws nothing, so the device
  // keeps its battery for the plan and the tools over it.
  if (document.hidden || state.flat) return;
  const profile = view.frameProfile || (view.frameProfile = { frames: [], prevRendered: false, lastRenderAt: 0 });
  const workStart = performance.now();
  const cameras = view.cameras;
  const speed = view.reduced ? 1 : 0.14;
  // A person the camera is focused on may still be walking (for example the
  // chief returning to the room as the mission completes): the focus follows
  // the person instead of staying on the spot where the tap happened.
  if (cameras.focus && view.cameraFocus?.kind === 'actor') {
    const followed = view.actors.get(view.cameraFocus.id);
    if (followed) cameras.targetGoal.set(followed.group.position.x, 1.28, followed.group.position.z);
  }
  const settling =
    Math.abs(cameras.goal.radius - cameras.now.radius) > 0.01 ||
    Math.abs(cameras.goal.theta - cameras.now.theta) > 0.0005 ||
    Math.abs(cameras.goal.phi - cameras.now.phi) > 0.0005 ||
    cameras.targetNow.distanceToSquared(cameras.targetGoal) > 0.0004;
  cameras.now.radius += (cameras.goal.radius - cameras.now.radius) * speed;
  cameras.now.theta += (cameras.goal.theta - cameras.now.theta) * speed;
  cameras.now.phi += (cameras.goal.phi - cameras.now.phi) * speed;
  cameras.targetNow.lerp(cameras.targetGoal, speed);

  // An idle room draws nothing new: no draw call, no label write, no worker
  // busy — a room nobody is working in costs no frames until something moves.
  const waiting = (state.world?.approvals || []).some((item) => item.blocking);
  const moving =
    settling ||
    view.dirty ||
    view.actors.size > 0 ||
    view.parcels.size > 0 ||
    waiting ||
    view.cameraMode === 'follow' ||
    Boolean(view.screenAnimating);
  if (!moving) {
    view.idleFrames = (view.idleFrames || 0) + 1;
    profile.prevRendered = false;
    return;
  }
  view.idleFrames = 0;
  view.dirty = false;

  if (view.cameraMode === 'follow') {
    updateFollowCamera(frameDelta);
  } else {
    const { radius, theta, phi } = cameras.now;
    const target = cameras.targetNow;
    view.camera.position.set(
      target.x + radius * Math.sin(phi) * Math.sin(theta),
      target.y + radius * Math.cos(phi),
      target.z + radius * Math.sin(phi) * Math.cos(theta),
    );
    clampCinematicCamera();
    view.camera.lookAt(target);
  }

  animateActors(now);
  animateParcels(now);
  animateLamp(now);
  if (view.world) view.world.update(frameDelta, now);

  // The shadow map is static on medium and high: it is redrawn on the frames
  // where a shadow caster really changed silhouette, and at most once per the
  // tier's shadow interval (Mission 03: 120 ms on high, 170 ms on medium), so
  // a walking person never pays a full shadow pass on every frame. Low has no
  // shadow map at all.
  if (state.quality !== 'low' && view.renderer.shadowMap) {
    const tier = tierRenderProfile(state.quality);
    if (shadowUpdateDue(view.shadowDirty, now, view.shadowUpdatedAt, tier)) {
      view.renderer.shadowMap.needsUpdate = true;
      view.shadowDirty = false;
      view.shadowUpdatedAt = now;
      view.shadowUpdates = (view.shadowUpdates || 0) + 1;
    }
  }

  const beforeRender = performance.now();
  const gpuQuery = beginGpuQuery();
  view.renderer.render(view.scene, view.camera);
  endGpuQuery(gpuQuery);
  pollGpuTimer();
  const afterRender = performance.now();
  // One real sample per rendered frame: the start-to-start interval keeps the
  // delivered frame pacing; the work time is the page's own clock around the
  // frame (JS + the time render() takes, which in software is CPU rasterising).
  if (profile.prevRendered && profile.lastRenderAt > 0) {
    const interval = now - profile.lastRenderAt;
    if (interval > 0 && interval < 5000) {
      profile.frames.push({ interval, jsMs: beforeRender - workStart, drawMs: afterRender - beforeRender, at: now });
      if (profile.frames.length > 240) profile.frames.splice(0, profile.frames.length - 240);
    }
  }
  profile.prevRendered = true;
  profile.lastRenderAt = now;
  placeLabels();
  adaptQuality(now);
}

/**
 * The tier steps down on its own when the device cannot keep the frames up: it
 * only ever steps down while the founder stays on the page, and the button is
 * always there to put it back.
 */
function adaptQuality(now) {
  const last = view.lastRender || now;
  view.lastRender = now;
  const delta = now - last;
  if (delta > 0 && delta <= 400) {
    view.frameTimes = view.frameTimes || [];
    view.frameTimes.push(delta);
  }
  if (!view.frameTimes || view.frameTimes.length < 24 || now - (view.lastAdapt || 0) < (tierRenderProfile(state.quality).adaptMs || 2500)) return;
  const average = view.frameTimes.reduce((total, value) => total + value, 0) / view.frameTimes.length;
  const fps = 1000 / average;
  const p95 = state.quality === 'low' ? null : quantile(view.frameTimes, 0.95);
  view.frameTimes = [];
  view.lastAdapt = now;
  view.measuredFps = Math.round(fps);
  view.measuredFrameMs = Math.round(average * 10) / 10;
  // Dynamic render scale: a device that cannot hold its tier's target lowers
  // the internal resolution in small held steps, and raises it back when it
  // can. Mission 03 keeps this from destroying the picture: the floor is the
  // tier's quality floor in device pixels per CSS pixel (`scaleFloorFor`), a
  // step down needs the tier's consecutive misses, and a restore needs its
  // whole restore window of windows inside the budget (`nextQualityScale`).
  // Low keeps the exact Phase 3 rule (no P95, 15 % down, 8 % up, 6 s hold).
  const profile = tierRenderProfile(state.quality);
  const target = profile.targetFps;
  const current = view.renderScale || 1;
  const floor = scaleFloorFor(state.quality, window.devicePixelRatio || 1, Boolean(view.software));
  if (state.quality === 'low') {
    const next = nextRenderScale(fps, target, current, {
      floor,
      down: profile.scaleDown,
      up: profile.scaleUp,
    }, p95);
    if (next !== current && now >= (view.scaleHoldUntil || 0)) {
      applyRenderScale(next, now, next > current ? 'restore' : 'low-step');
    }
  } else {
    const step = nextQualityScale(
      { fps, p95Ms: p95 },
      {
        scale: current,
        missWindows: view.missScaleWindows || 0,
        goodWindows: view.goodScaleWindows || 0,
        sinceChangeMs: now - (view.lastScaleChangeAt || 0),
      },
      { ...profile, scaleFloor: floor },
    );
    view.missScaleWindows = step.missWindows;
    view.goodScaleWindows = step.goodWindows;
    view.scaleReason = step.reason;
    if (step.changed) applyRenderScale(step.scale, now, step.reason);
  }
  if (now < (view.holdQualityUntil || 0)) return;
  if (fps < 42 && state.quality !== 'low') {
    setQuality(state.quality === 'high' ? 'medium' : 'low');
  } else if (fps > 55 && state.quality === 'low' && window.matchMedia('(pointer: fine)').matches) {
    setQuality('medium');
  }
}

function animateActors(now) {
  const delta = Math.min((now - (animateActors.last || now)) / 1000, 0.1);
  animateActors.last = now;
  const dt = Math.min(delta, 0.05);
  const world = state.world;
  const online = state.connected !== false;
  const waitingList = world ? waitingActors(world) : [];
  // Mission 04: the Detour crowd (recast-navigation) is stepped with the
  // real frame time in fixed 1/60 s steps (interpolated), so every person
  // moves at the same speed whatever the display's frame rate.
  if (view.nav?.ready && view.nav.crowd) {
    view.nav.crowd.update(1 / 60, Math.min(100, Math.max(0, delta * 1000)), 5);
  }

  for (const built of view.actors.values()) {
    const data = built.data || {};
    // The activity is read from the server's real state every frame: offline
    // when the connection is down, never a pretend activity of its own.
    const activity = activityOf(data, world, { connected: online });
    built.activity = activity;
    built.role = data.role || built.role || '';
    built.taskId = data.taskId || null;
    built.taskStatus = data.taskStatus || '';
    built.approvalId = data.approvalId || null;
    built.cost = data.cost || 0;
    const group = built.group;

    // Mission 04: the crowd (recast-navigation's Detour) walks the person
    // over the real navigation mesh — the walls, doorways, desks and the other
    // people are obstacles in the mesh itself — turns it at the tier's turn
    // rate before it walks on (never sliding sideways) and stops it at its
    // anchor. The hall waypoints below stay as the fallback path when the
    // navigation mesh could not be built; offline, the person stands still.
    let walking = false;
    let repositioned = false;
    const nav = view.nav;
    const agent = built.agent;
    if (activity !== 'offline' && activity !== 'unknown') {
      if (nav?.ready && agent && nav.crowd) {
        const place = built.place || {};
        const next = agent.target();
        const position = agent.interpolatedPosition || agent.position();
        const velocity = agent.velocity();
        const speed = Math.hypot(velocity.x, velocity.z);
        const dx = next.x - position.x;
        const dz = next.z - position.z;
        const distance = Math.hypot(dx, dz);
        const anchorDistance = place.x !== undefined ? Math.hypot(place.x - position.x, place.z - position.z) : Infinity;
        const moving = agent.state() === 1;
        // A resting agent stays seated at its chair until the state moves it.
        built.seated = built.navResting ? Boolean(place.seated) : false;
        // Turn toward the next corner, and only walk once the body faces it:
        // the speed factor is 0 while it has to turn more than 70°.
        if (moving && distance > 0.12 && !built.navResting) {
          const desiredYaw = Math.atan2(dx, dz);
          built.yaw = turnStep(built.yaw, desiredYaw, delta, nav.params.turnRate);
          const facing = headingFactor(angleBetween(built.yaw, desiredYaw));
          const arriving = arriveFactor(distance, nav.params);
          const desiredSpeed = nav.params.walkSpeed * Math.min(facing, Math.max(0.2, arriving));
          if (Math.abs(desiredSpeed - (built.navSpeed ?? -1)) > 0.05) {
            built.navSpeed = desiredSpeed;
            agent.updateParameters({ maxSpeed: desiredSpeed });
          }
        }
        group.position.x = position.x;
        group.position.y = 0;
        group.position.z = position.z;
        group.rotation.y = built.yaw;
        walking = moving && (speed > 0.12 || distance > 0.12);
        built.moving = walking;
        built.target = new THREE.Vector3(next.x, 0, next.z);
        // Arrival is read from the real position (atStand), not from Detour's
        // state flag: an agent already at its target can still report WALKING.
        // The 0.75 m reach covers the chair's eroded border, where the
        // nearest walkable polygon to the stand point can sit.
        if (!built.navResting && place.x !== undefined && atStand(place, position, 0.75)) {
          // Arrived at the anchor: the seat is taken exactly (its position
          // and facing), and the crowd rests there until the state moves the
          // person again.
          group.position.x = place.x;
          group.position.y = 0;
          group.position.z = place.z;
          if (place.yaw !== undefined) {
            built.yaw = turnStep(built.yaw, place.yaw, delta, nav.params.turnRate * 2);
            group.rotation.y = built.yaw;
          }
          built.seated = Boolean(place.seated);
          built.navResting = true;
          agent.resetMoveTarget();
          if (place.seated) {
            // The agent rests on the walkable floor in front of the chair,
            // so the next step stands up from there, not from inside it.
            const stand = standPoint(place);
            agent.teleport({ x: stand.x, y: 0, z: stand.z });
          }
        }
      } else {
        while (built.path.length > 1) {
          const next = built.path[0];
          const distance = Math.hypot(next[0] - group.position.x, next[1] - group.position.z);
          if (distance > 0.22) break;
          built.path.shift();
        }
        const goal = built.path[0];
        if (goal) {
          const dx = goal[0] - group.position.x;
          const dz = goal[1] - group.position.z;
          const length = Math.hypot(dx, dz);
          if (length > 0.14) {
            walking = true;
            const step = Math.min(length, 1.65 * delta);
            group.position.x += (dx / length) * step;
            group.position.z += (dz / length) * step;
            built.yaw = Math.atan2(dx, dz);
            group.rotation.y = turnToward(group.rotation.y, built.yaw, delta);
          }
        }
        if (!walking) {
          const place = built.place || {};
          if (place.x !== undefined) {
            const dx = place.x - group.position.x;
            const dz = place.z - group.position.z;
            const length = Math.hypot(dx, dz);
            if (length > 0.02 && length < 1.4) {
              group.position.x += dx * Math.min(1, delta * 5);
              group.position.z += dz * Math.min(1, delta * 5);
            }
          }
          if (place.yaw !== undefined) {
            // Face the desk when seated, the founder when waiting in a session
            // or at a meeting, the corridor when standing at a room's head.
            group.rotation.y = turnToward(group.rotation.y, place.yaw, delta * 1.4);
          }
        }
      }
    }
    built.moving = walking;
    if (!(nav?.ready && agent && activity !== 'offline' && activity !== 'unknown')) {
      built.seated = !walking && Boolean(built.place?.seated);
    }
    // Only a moving shadow caster makes the static shadow map stale; a
    // seated person's breathing or typing does not change the silhouette.
    if (state.quality !== 'low' && (walking || repositioned)) view.shadowDirty = true;

    if (built.character) {
      const clip = clipFor(activity, { moving: walking, seated: built.seated });
      if (built.clip !== clip) {
        built.clip = clip;
        built.character.play(clip, 0.3);
      }
      // The walk clip is played at the pace the body really moves: the
      // animation's own clock is fed the fraction of the tier's walk speed
      // the Detour agent is really at, so the feet never slide.
      let pace = 1;
      if (walking && built.agent && view.nav?.ready) {
        const velocity = built.agent.velocity();
        pace = Math.min(1.15, Math.max(0.35, Math.hypot(velocity.x, velocity.z) / Math.max(0.1, view.nav.params.walkSpeed)));
      }
      built.character.update(dt * pace, activity, Boolean(built.lead));
    }

    // A state the founder has to see carries a thin ring: amber for waiting,
    // meeting or a discussion, red for an error, green for completed work.
    const ringColour = ringFor(activity);
    built.ring.visible = Boolean(ringColour);
    if (ringColour) {
      built.ring.material.color.setHex(ringColour);
      built.ring.material.opacity = 0.34 + Math.abs(Math.sin(now * 0.0028 + built.phase)) * 0.24;
    }
  }

  // The founder at the executive desk: typing only while the work is real,
  // looking at the head who waits on an approval, and relaxed when offline.
  if (view.world) {
    const founderActivity = founderActivityOf(world, { connected: online });
    view.founderActivity = founderActivity;
    let look = null;
    if (online && waitingList.length) {
      const built = view.actors.get(waitingList[0].id);
      if (built) {
        if (!view.lookTarget) view.lookTarget = new THREE.Vector3();
        view.lookTarget.set(built.group.position.x, 1.48, built.group.position.z);
        look = view.lookTarget;
      }
    }
    view.world.setFounderActivity(founderActivity, look);
  }
  refreshScreens();
}

/** Which activity a room's monitor shows: its own team's real work. */
function screenTeam(world, room, online) {
  if (!world) return { activity: online ? 'waiting' : 'offline', lead: null };
  if (!online) return { activity: 'offline', lead: null };
  const team = (world.actors || []).filter((actor) => actor.dept === room.id);
  const chief = team.find((actor) => actor.role === 'chief') || null;
  const employee = team.find((actor) => actor.role !== 'chief') || null;
  const lead = room.state === 'waiting' && chief ? chief : employee || chief;
  if (lead) return { activity: activityOf(lead, world, { connected: true }), lead };
  return { activity: roomActivity(world, room, { connected: true }), lead: null };
}

/**
 * Paint the live monitors from the world the server sent: each department's
 * screen shows its own real activity, and the founder's three screens show the
 * company, the departments and the pending approvals. Static screens are only
 * painted when the state changed; real work animates at the tier's rate.
 */
function refreshScreens(force = false) {
  if (!view.world || !view.world.built) return;
  const now = performance.now();
  const world = state.world;
  const online = state.connected !== false;
  const rooms = world?.rooms?.length ? world.rooms : view.roomList;
  const interval = state.quality === 'low' ? 900 : 320;
  const entries = rooms.map((room, cell) => {
    const { activity, lead } = screenTeam(world, room, online);
    const approval = (world?.approvals || []).find((item) => item.id === room.approvalId) || null;
    const counts = room.counts || {};
    const tasks = Number(counts.tasks) || 0;
    const completed = Number(counts.completed) || 0;
    const running = Number(counts.running) || 0;
    return {
      cell,
      id: room.id,
      name: room.name || room.id,
      nameEn: room.nameEn || room.id,
      color: room.color || '#8fb8f5',
      state: world ? room.state : online ? 'locked' : 'offline',
      activity: world ? activity : online ? 'waiting' : 'offline',
      taskTitle: lead?.duty || '',
      taskStatus: lead?.taskStatus || '',
      error: world?.mission?.error || '',
      question: approval?.question || '',
      approvalId: room.approvalId || null,
      outputs: Number(room.artifacts) || 0,
      counts: { tasks, running, completed, outputs: Number(room.artifacts) || 0 },
      waiting: (world?.actors || []).filter((actor) => actor.dept === room.id && (actor.state === 'waiting' || actor.approvalId)).length,
      progress: tasks > 0 ? Math.min(1, (completed + running * 0.5) / tasks) : completed > 0 ? 1 : 0,
      online,
      lang: state.lang,
    };
  });
  const approvals = (world?.approvals || []).map((approval) => ({
    id: approval.id,
    dept: approval.dept,
    question: approval.question || '',
    blocking: Boolean(approval.blocking),
  }));
  const founderActivity = founderActivityOf(world, { connected: online });
  view.founderActivity = founderActivity;
  const runningTasks = (world?.actors || []).filter((actor) => actor.role !== 'chief' && actor.state === 'working').length;
  const activeRooms = rooms.filter((room) => ['active', 'waiting', 'blocked'].includes(room.state)).length;
  const summary = {
    lang: state.lang,
    online,
    activity: founderActivity,
    title: world?.mission?.title || 'ONE ROOM',
    status: world ? world.mission?.status || 'IDLE' : 'IDLE',
    stage: world?.stage || world?.mission?.stage || '',
    running: Boolean(world?.mission?.running),
    progress: progressOf(world),
    runningTasks,
    activeRooms,
    people: (world?.actors || []).length,
    cost: world?.cost || {},
    approvals,
    rooms: entries.map((entry) => ({ id: entry.id, name: entry.name, nameEn: entry.nameEn, state: entry.state, activity: entry.activity })),
  };
  const signature = JSON.stringify([
    state.lang,
    online,
    entries.map((entry) => [entry.id, entry.state, entry.activity, entry.taskTitle, entry.taskStatus, entry.error, entry.question, entry.outputs, entry.waiting, entry.counts]),
    summary.title,
    summary.status,
    summary.stage,
    summary.running,
    summary.progress,
    summary.runningTasks,
    summary.activeRooms,
    summary.people,
    summary.cost,
    approvals,
  ]);
  const live = ['coding', 'analysis', 'testing', 'research', 'presentation', 'meeting', 'discussion'];
  const animating = online && (live.includes(founderActivity) || entries.some((entry) => live.includes(entry.activity)));
  view.screenAnimating = animating;
  if (!force && signature === view.screenSignature && (!animating || now - view.lastScreenPaint < interval)) return;
  view.world.setScreens(entries, summary, now);
  view.screenEntries = entries;
  view.screenSummary = summary;
  view.screenSignature = signature;
  view.lastScreenPaint = now;
  view.screenPaints = (view.screenPaints || 0) + 1;
}

function animateParcels(now) {
  const delta = Math.min((now - (animateParcels.last || now)) / 1000, 0.1);
  animateParcels.last = now;
  for (const built of view.parcels.values()) {
    const { mesh, points } = built;
    if (built.progress < built.total) {
      built.progress = Math.min(built.total, built.progress + 3.4 * delta);
      let walked = 0;
      for (let index = 1; index < points.length; index += 1) {
        const length = points[index - 1].distanceTo(points[index]);
        if (built.progress <= walked + length) {
          const ratio = length ? (built.progress - walked) / length : 0;
          mesh.position.lerpVectors(points[index - 1], points[index], ratio);
          break;
        }
        walked += length;
      }
    } else {
      // Delivered and still waiting at the door of the room that needs it.
      mesh.position.copy(points[points.length - 1]);
    }
    mesh.rotation.y += delta * 1.2;
    mesh.material.emissiveIntensity = 0.5 + Math.abs(Math.sin(now * 0.005)) * 0.5;
  }
}

function animateLamp(now) {
  if (!view.world) return;
  const waiting = (state.world?.approvals || []).some((item) => item.blocking);
  view.world.setWaiting(waiting);
  void now;
}

/* ---------- the room names over the world ---------- */

function ensureLabel(room) {
  let label = view.labels.get(room.id);
  if (!label) {
    label = document.createElement('div');
    label.className = 'label';
    el.labels.appendChild(label);
    view.labels.set(room.id, label);
  }
  return label;
}

function labelName(room) {
  return state.lang === 'fa' ? room.name : room.nameEn;
}

function labelText(room) {
  const words = STRINGS[state.lang] || STRINGS.fa;
  return `${labelName(room)} · ${words.states[room.state] || room.state}`;
}

function placeLabels() {
  if (!view.camera || !state.labels) {
    el.labels.hidden = true;
    return;
  }
  el.labels.hidden = false;
  const width = window.innerWidth;
  const height = window.innerHeight;
  // On a phone the world carries only the rooms that are open; the rail names
  // the rest, so thirteen names never pile up over a small screen.
  const narrow = width < 720;
  // Far away, the world says which room it is; close up, it says how it stands.
  // Thirteen long names over a small screen only pile up on each other.
  const compact = view.cameras.now.radius > 28;
  for (const room of view.roomList) {
    const label = ensureLabel(room);
    if (narrow && room.state === 'locked') {
      label.classList.remove('show');
      continue;
    }
    const position = new THREE.Vector3(room.x, 2.35, room.z);
    position.project(view.camera);
    const visible = position.z < 1;
    if (!visible) {
      label.classList.remove('show');
      continue;
    }
    const x = (position.x * 0.5 + 0.5) * width;
    const y = (-position.y * 0.5 + 0.5) * height;
    label.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
    label.textContent = compact ? labelName(room) : labelText(room);
    label.className = `label show${compact ? ' compact' : ''} ${room.state === 'locked' ? 'locked' : room.state === 'waiting' ? 'waiting' : ''}`;
  }
}

/* ---------- the flat plan, when there is no WebGL ---------- */

function roundedRect(context, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function drawFlat() {
  if (!state.flat) return;
  const canvas = el.plan;
  const context = canvas.getContext('2d');
  if (!context) return;
  // The plan is drawn in CSS pixels: a name stays the size a phone can read.
  const ratio = Number(canvas.dataset.ratio) || 1;
  const width = canvas.width / ratio;
  const height = canvas.height / ratio;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#080b10';
  context.fillRect(0, 0, width, height);

  const world = state.world;
  if (!world) return;
  const bounds = { x0: -22.4, x1: 22.4, z0: -8.6, z1: 8.6 };
  const scale = Math.min(width / (bounds.x1 - bounds.x0), height / (bounds.z1 - bounds.z0)) * 0.92;
  const toX = (x) => width / 2 + (x - (bounds.x0 + bounds.x1) / 2) * scale;
  const toY = (z) => height / 2 + (z - (bounds.z0 + bounds.z1) / 2) * scale;
  const words = STRINGS[state.lang] || STRINGS.fa;

  // The hall the rooms open onto.
  context.fillStyle = '#141a23';
  context.fillRect(toX(-21.8), toY(-2.4), 43.6 * scale, 4.8 * scale);

  for (const room of world.rooms) {
    const x = toX(room.x - room.w / 2);
    const y = toY(room.z - room.d / 2);
    const w = room.w * scale;
    const d = room.d * scale;
    const locked = room.state === 'locked';

    context.globalAlpha = 1;
    context.fillStyle = locked ? '#0f141b' : '#1a212c';
    context.fillRect(x, y, w, d);
    if (!locked) {
      context.globalAlpha = room.state === 'active' ? 0.32 : 0.2;
      context.fillStyle = room.state === 'waiting' ? '#f5a524' : room.state === 'blocked' ? '#e5484d' : room.color;
      context.fillRect(x, y, w, d);
    }
    context.globalAlpha = 1;
    context.lineWidth = Math.max(1, scale * 0.06);
    context.strokeStyle = locked ? 'rgba(255, 255, 255, 0.12)' : room.state === 'waiting' ? '#f5a524' : room.color;
    context.strokeRect(x, y, w, d);

    // The name on a pill: the plan says what each room is and how it stands.
    const name = state.lang === 'fa' ? room.name : room.nameEn;
    const label = `${name} · ${words.states[room.state] || room.state}`;
    context.font = `${Math.max(11, Math.min(15, scale * 0.32))}px -apple-system, system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const pillWidth = Math.min(context.measureText(label).width + 16, w - 6);
    const pillHeight = 22;
    const px = x + w / 2;
    const py = y + d - pillHeight / 2 - 8;
    context.globalAlpha = locked ? 0.55 : 1;
    context.fillStyle = 'rgba(6, 9, 14, 0.78)';
    roundedRect(context, px - pillWidth / 2, py - pillHeight / 2, pillWidth, pillHeight, 10);
    context.fill();
    context.fillStyle = locked ? '#7d8a99' : room.state === 'waiting' ? '#ffd899' : '#e9eef6';
    context.fillText(label, px, py, Math.max(pillWidth - 8, 10));
    context.globalAlpha = 1;
  }

  // A handover in flight: a line from the room it left to the room that needs it.
  for (const delivery of world.deliveries || []) {
    const from = world.rooms.find((room) => room.id === delivery.from);
    const to = world.rooms.find((room) => room.id === delivery.to);
    if (!from || !to) continue;
    context.strokeStyle = 'rgba(245, 165, 36, 0.65)';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(toX(from.door[0]), toY(from.door[2]));
    context.lineTo(toX(to.door[0]), toY(to.door[2]));
    context.stroke();
    context.fillStyle = '#f5a524';
    context.beginPath();
    context.arc((toX(from.door[0]) + toX(to.door[0])) / 2, (toY(from.door[2]) + toY(to.door[2])) / 2, 4, 0, Math.PI * 2);
    context.fill();
  }

  // The people, where the mission really put them.
  for (const actor of world.actors) {
    const colour = roomColorById(actor.dept);
    context.fillStyle = actor.state === 'blocked' ? '#e5484d' : colour;
    context.globalAlpha = actor.state === 'idle' ? 0.55 : 1;
    context.beginPath();
    context.arc(toX(actor.at[0]), toY(actor.at[2]), Math.max(4, scale * 0.16), 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 1;
    if (actor.state === 'waiting') {
      context.strokeStyle = '#f5a524';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(toX(actor.at[0]), toY(actor.at[2]), Math.max(7, scale * 0.26), 0, Math.PI * 2);
      context.stroke();
    }
  }

  // The founder's desk at the centre of the hall.
  context.fillStyle = '#9fc8ff';
  roundedRect(context, toX(0) - 9, toY(0) - 5, 18, 10, 3);
  context.fill();
}

/* ---------- the interface over the world ---------- */

function setLanguage(lang) {
  if (!STRINGS[lang]) return;
  if (state.lang === lang) return;
  state.lang = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  el.thresholdTitle.textContent = t('question');
  el.thresholdHint.textContent = t('hint');
  el.input.placeholder = t('placeholder');
  el.send.setAttribute('aria-label', t('send'));
  el.labelsToggle.textContent = t('labelsButton');
  el.planToggle.textContent = t('planButton');
  el.qualityBtn.textContent = t('qualityButton');
  if (el.cameraToggle) {
    el.cameraToggle.textContent = t('cameraButton');
    const title = view.cameraMode === 'wide' ? t('cameraWide') : view.cameraMode === 'follow' ? t('cameraFollow') : t('cameraCinematic');
    el.cameraToggle.title = title;
    el.cameraToggle.setAttribute('aria-label', title);
  }
  el.feedToggle.textContent = t('feedButton');
  el.feedTitle.textContent = t('feedTitle');
  el.chatLink.textContent = t('chat');
  el.rail.setAttribute('aria-label', t('departments'));
  el.inspectorClose.setAttribute('aria-label', t('close') || '×');
  state.signatures = {};
  renderAll();
}

function renderBar() {
  const world = state.world;
  const signature = JSON.stringify([world?.mission?.title, world?.mission?.stage, world?.mission?.running, world?.cost?.usd, world?.cost?.tokens, world?.approvals?.length, state.connected]);
  if (state.signatures.bar === signature) return;
  state.signatures.bar = signature;

  if (!world) {
    el.brandStage.textContent = t('idea');
    el.liveDot.className = 'dot';
    el.cost.hidden = true;
    el.pending.hidden = true;
    return;
  }
  el.brandName.textContent = world.mission.title || 'ONE ROOM';
  const stage = (STRINGS[state.lang]?.stages || STRINGS.en.stages)[world.stage] || world.stage;
  el.brandStage.textContent = stage;

  const waiting = world.approvals.filter((item) => item.blocking).length;
  el.liveDot.className = `dot ${waiting ? 'waiting' : world.mission.running ? 'live' : world.mission.status === 'COMPLETED' ? 'live' : 'stopped'}`;
  el.pending.hidden = !waiting;
  if (waiting) el.pending.textContent = `${waiting} ${t('waiting')}`;

  const parts = [];
  if (Number.isFinite(world.cost.usd)) parts.push(usd(world.cost.usd));
  if (world.cost.tokens) parts.push(`${Math.round(world.cost.tokens / 1000).toLocaleString()}k ${t('tokens')}`);
  el.cost.hidden = parts.length === 0;
  if (parts.length) el.cost.textContent = parts.join(' · ');
}

function renderRail() {
  const world = state.world;
  const rooms = world?.rooms || [];
  const signature = JSON.stringify([rooms.map((room) => [room.id, room.state, room.counts?.outputs]), state.selected?.kind === 'room' ? state.selected.id : null, state.lang]);
  if (state.signatures.rail === signature) return;
  state.signatures.rail = signature;

  el.rail.innerHTML = rooms
    .map(
      (room) => `
      <button type="button" data-action="room" data-room="${escapeHtml(room.id)}" class="${escapeHtml(room.state)}${state.selected?.kind === 'room' && state.selected.id === room.id ? ' selected' : ''}" style="--room:${escapeHtml(room.color)}" title="${escapeHtml((state.lang === 'fa' ? room.name : room.nameEn) + ' — ' + ((STRINGS[state.lang]?.states || STRINGS.en.states)[room.state] || room.state))}" aria-label="${escapeHtml(state.lang === 'fa' ? room.name : room.nameEn)}">
        ${iconOf(room.glyph)}
      </button>`,
    )
    .join('');
}

function renderApprovals() {
  const world = state.world;
  const all = world?.approvals || [];
  // An approval that was answered is gone from the world: it is not kept here.
  for (const id of [...state.dismissed]) {
    if (!all.some((item) => item.id === id)) state.dismissed.delete(id);
  }
  const approvals = all.filter((item) => !state.dismissed.has(item.id));
  const previewReady = world?.preview?.state === 'ready';
  const signature = JSON.stringify([approvals, [...state.dismissed], previewReady, state.lang]);
  if (state.signatures.approvals === signature) return;
  state.signatures.approvals = signature;

  const cards = approvals
    .map((approval) => {
      const label = t(`level${approval.level}`) || '';
      const options = (approval.options || []).length
        ? approval.options
            .map(
              (option, index) =>
                `<button class="option${index === 0 ? ' primary' : ''}" type="button" data-action="answer" data-question="${escapeHtml(approval.question)}" data-option="${escapeHtml(option)}">${escapeHtml(option)}</button>`,
            )
            .join('')
        : approval.kind === 'resume'
          ? `<button class="option primary" type="button" data-action="resume">${escapeHtml(t('resume'))}</button>`
          : approval.kind === 'preview'
            ? `<button class="option primary" type="button" data-action="preview">${escapeHtml(t('preview'))}</button>`
            : '';
      const later = approval.blocking ? `<button class="option" type="button" data-action="later">${escapeHtml(t('later'))}</button>` : '';
      const stop = approval.kind === 'resume' ? `<button class="option" type="button" data-action="stop">${escapeHtml(t('stop'))}</button>` : '';
      return `
        <article class="card${approval.blocking ? '' : ' soft'}" data-approval="${escapeHtml(approval.id)}">
          <header class="card-head">
            <span class="level">${escapeHtml(label)}</span>
            <span>${escapeHtml(state.lang === 'fa' ? roomName(approval.dept) : roomNameEn(approval.dept))}</span>
          </header>
          <p>${escapeHtml(approval.question)}</p>
          ${approval.detail ? `<p class="detail">${escapeHtml(approval.detail)}</p>` : ''}
          <div class="options">${options}${later}${stop}</div>
        </article>`;
    })
    .join('');

  const previewCard = previewReady
    ? `
      <article class="card soft">
        <header class="card-head"><span>${escapeHtml(t('preview'))}</span></header>
        <p>${escapeHtml(state.lang === 'fa' ? 'پروژهٔ ساخته‌شده آمادهٔ دیدن است.' : 'The built project is ready to open.')}</p>
        <div class="options"><button class="option primary" type="button" data-action="open-preview">${escapeHtml(t('preview'))}</button></div>
      </article>`
    : '';

  el.approvals.innerHTML = cards + previewCard;
}

function roomName(id) {
  return (state.world?.rooms || []).find((room) => room.id === id)?.name || id;
}

function roomNameEn(id) {
  return (state.world?.rooms || []).find((room) => room.id === id)?.nameEn || id;
}

function renderFeed() {
  const world = state.world;
  const signature = JSON.stringify([world?.feed?.map((message) => message.id), state.lang, state.missions.length]);
  if (state.signatures.feed === signature) return;
  state.signatures.feed = signature;

  const messages = world?.feed || [];
  const list = messages.length
    ? messages
        .map(
          (message) => `
        <div class="message${message.role === 'user' ? ' user' : ''}">${escapeHtml(message.text)}<time>${escapeHtml(timeOf(message.at))} · ${escapeHtml(message.role === 'user' ? (state.lang === 'fa' ? 'تو' : 'you') : 'ONE ROOM')}</time></div>`,
        )
        .join('')
    : `<p class="muted">${escapeHtml(t('emptyFeed'))}</p>`;

  const companies = state.missions.length
    ? `<h3>${escapeHtml(t('companies'))}</h3>${state.missions
        .slice(0, 8)
        .map(
          (mission) => `
        <button class="item" type="button" data-action="mission" data-mission="${escapeHtml(mission.id)}">
          <strong>${escapeHtml(mission.title || mission.id)}</strong>
          <span>${escapeHtml(mission.status)} · ${escapeHtml(timeOf(mission.updatedAt))}</span>
        </button>`,
        )
        .join('')}`
    : '';

  el.feedBody.innerHTML = `${companies}<h3>${escapeHtml(t('feedButton'))}</h3>${list}`;
}

function renderInspector() {
  const world = state.world;
  const selected = state.selected;
  if (!world || !selected) {
    el.inspector.hidden = true;
    return;
  }
  el.inspector.hidden = false;
  const signature = JSON.stringify([
    selected,
    state.file?.path,
    state.file?.contents?.length || 0,
    world.mission?.status,
    world.mission?.stage,
    world.stage,
    world.mission?.running,
    world.mission?.error,
    world.progress,
    world.cost,
    world.approvals,
    world.rooms.map((room) => [room.id, room.state, room.artifacts, room.counts, room.approvalId]),
    world.actors.map((actor) => [actor.id, actor.state, actor.role, actor.duty, actor.taskStatus, actor.cost, actor.approvalId]),
    view.founderActivity,
    view.cameraMode,
    state.connected,
    world.preview?.state || null,
    world.preview?.url || null,
    state.lang,
  ]);
  if (state.signatures.inspector === signature) return;
  state.signatures.inspector = signature;

  if (selected.kind === 'room') renderRoomSheet(world, selected.id);
  else if (selected.kind === 'actor') renderActorSheet(world, selected.id);
  else if (selected.kind === 'founder') renderFounderSheet(world);
  else if (selected.kind === 'preview') renderPreviewSheet(world);
  else if (selected.kind === 'artifact') renderFileSheet();
}

/** The built project, opened inside the room: the world never leaves the page. */
function renderPreviewSheet(world) {
  const preview = world.preview || {};
  el.inspectorTitle.textContent = t('preview');
  const url = preview.url || `/preview/${world.mission.id}/`;
  const ready = preview.state === 'ready';
  el.inspectorBody.innerHTML = ready
    ? `<iframe class="frame" src="${escapeHtml(url)}" title="${escapeHtml(t('preview'))}" loading="lazy"></iframe>
       <a class="item" href="${escapeHtml(url)}" target="_blank" rel="noopener"><strong>${escapeHtml(url)}</strong><span>${escapeHtml(state.lang === 'fa' ? 'در زبانهٔ دیگر باز شود' : 'Open in another tab')}</span></a>`
    : `<p class="muted">${escapeHtml(preview.error || preview.note || (state.lang === 'fa' ? 'پروژه هنوز بالا نیامده.' : 'The project is not up yet.'))}</p>`;
}

function stateTag(value) {
  return `<span class="tag state ${escapeHtml(value)}">${escapeHtml(value)}</span>`;
}

function activityTag(activity) {
  const tone =
    activity === 'error'
      ? 'blocked'
      : activity === 'completed'
        ? 'active'
        : ['waiting', 'meeting', 'discussion'].includes(activity)
          ? 'waiting'
          : '';
  return `<span class="tag ${tone}">${escapeHtml(activityWord(activity, state.lang))}</span>`;
}

/** What an output is, in words: a department record, or a file with its path. */
function artifactNote(artifact) {
  const words = STRINGS[state.lang] || STRINGS.fa;
  const kind = (words.kinds || {})[artifact.kind] || artifact.kind;
  if (artifact.virtual) return `${kind} · ${state.lang === 'fa' ? 'سند دپارتمان' : 'department record'}`;
  return `${artifact.path} · ${kind}`;
}

function renderRoomSheet(world, id) {
  const room = world.rooms.find((item) => item.id === id);
  if (!room) {
    el.inspector.hidden = true;
    return;
  }
  const words = STRINGS[state.lang] || STRINGS.en;
  el.inspectorTitle.textContent = state.lang === 'fa' ? room.name : room.nameEn;

  const actors = world.actors.filter((actor) => actor.dept === id);
  const artifacts = world.artifacts.filter((artifact) => artifact.dept === id);
  const approval = world.approvals.find((item) => item.dept === id);
  const counts = room.counts || {};
  const online = state.connected !== false;
  const activity = roomActivity(world, room, { connected: online });

  el.inspectorBody.innerHTML = `
    <div class="row">${stateTag(room.state)}${activityTag(activity)}<span class="tag">${escapeHtml(counts.tasks || 0)} ${escapeHtml(t('tasks'))}</span><span class="tag">${escapeHtml(counts.outputs || 0)} ${escapeHtml(t('outputs'))}</span></div>
    <p>${escapeHtml(state.lang === 'fa' ? room.duty : room.dutyEn)}</p>
    ${approval ? `<p class="muted">${escapeHtml(approval.question)}</p>` : ''}
    <h3>${escapeHtml(t('employees'))}</h3>
    ${
      actors.length
        ? actors
            .map((actor) => {
              const actorActivity = activityOf(actor, world, { connected: online });
              return `
          <button class="item" type="button" data-action="actor" data-actor="${escapeHtml(actor.id)}">
            <strong>${escapeHtml(actor.name)}</strong>
            <span>${escapeHtml(activityWord(actorActivity, state.lang))} · ${escapeHtml(actor.duty)}${actor.taskStatus ? ` · ${escapeHtml(actor.taskStatus)}` : ''}</span>
          </button>`;
            })
            .join('')
        : `<p class="muted">${escapeHtml(t('none'))}</p>`
    }
    <h3>${escapeHtml(t('outputs'))}</h3>
    ${
      artifacts.length
        ? artifacts
            .map(
              (artifact) => `
          <button class="item" type="button" data-action="artifact" data-artifact="${escapeHtml(artifact.id)}">
            <strong>${escapeHtml(artifact.label)}</strong>
            <span>${escapeHtml(artifactNote(artifact))}</span>
          </button>`,
            )
            .join('')
        : `<p class="muted">${escapeHtml(t('noOutputs'))}</p>`
    }`;
}

function renderActorSheet(world, id) {
  const actor = world.actors.find((item) => item.id === id);
  if (!actor) {
    el.inspector.hidden = true;
    return;
  }
  const fa = state.lang === 'fa';
  const words = STRINGS[state.lang] || STRINGS.fa;
  const online = state.connected !== false;
  const activity = activityOf(actor, world, { connected: online });
  const approval = world.approvals.find((item) => item.id === actor.approvalId);
  el.inspectorTitle.textContent = actor.name;
  const artifacts = world.artifacts.filter((artifact) => artifact.taskId && artifact.taskId === actor.taskId);

  el.inspectorBody.innerHTML = `
    <div class="row">${stateTag(actor.state)}${activityTag(activity)}<span class="tag">${escapeHtml(fa ? roomName(actor.dept) : roomNameEn(actor.dept))}</span>${actor.taskStatus ? `<span class="tag">${escapeHtml(actor.taskStatus)}</span>` : ''}</div>
    <p>${escapeHtml(actor.duty)}</p>
    ${approval ? `<p class="muted">${escapeHtml(approval.question)}</p>` : ''}
    <div class="options">
      <button class="option primary" type="button" data-action="follow" data-actor="${escapeHtml(actor.id)}">${escapeHtml(fa ? 'دنبال کردن با دوربین' : 'Follow with camera')}</button>
      <button class="option" type="button" data-action="room" data-room="${escapeHtml(actor.dept)}">${escapeHtml(t('openRoom'))}</button>
    </div>
    ${actor.taskId ? `<p class="muted">${escapeHtml(fa ? 'کار' : 'Task')}: ${escapeHtml(actor.taskId)}</p>` : ''}
    ${actor.cost ? `<p class="muted">${escapeHtml(t('cost'))}: ${escapeHtml(usd(actor.cost))}</p>` : ''}
    ${
      artifacts.length
        ? `<h3>${escapeHtml(fa ? 'خروجی' : 'Work')}</h3>${artifacts
            .map(
              (artifact) => `
          <button class="item" type="button" data-action="artifact" data-artifact="${escapeHtml(artifact.id)}">
            <strong>${escapeHtml(artifact.label)}</strong>
            <span>${escapeHtml(artifactNote(artifact))}</span>
          </button>`,
            )
            .join('')}`
        : ''
    }
    ${actor.approvalId ? `<p class="muted">${escapeHtml(t('waiting'))}: ${escapeHtml(approval?.question || '')}</p>` : ''}
    <p class="muted">${escapeHtml(fa ? 'وضعیت' : 'State')}: ${escapeHtml(words.jobStates[actor.state] || actor.state)}</p>`;
}

/** The mission's real progress, 0..1, from the task counts the server sent. */
function progressOf(world) {
  const progress = world?.progress;
  if (!progress) return 0;
  if (typeof progress === 'number') return Math.max(0, Math.min(1, progress));
  const total = Number(progress.total) || 0;
  if (total > 0) return Math.max(0, Math.min(1, (Number(progress.completed) || 0) / total));
  if (Number(progress.completed) > 0) return 1;
  return 0;
}

/** The founder and the company: what the mission is doing, and who waits. */
function renderFounderSheet(world) {
  const fa = state.lang === 'fa';
  const online = state.connected !== false;
  const activity = founderActivityOf(world, { connected: online });
  const mission = world?.mission || {};
  const approvals = world?.approvals || [];
  const waiting = approvals.filter((item) => item.blocking);
  const running = (world?.actors || []).filter((actor) => actor.role !== 'chief' && actor.state === 'working');
  el.inspectorTitle.textContent = fa ? 'بنیان‌گذار' : 'Founder';
  el.inspectorBody.innerHTML = `
    <div class="row">${activityTag(activity)}<span class="tag">${escapeHtml(mission.status || 'IDLE')}</span><span class="tag">${escapeHtml(world?.stage || mission.stage || '')}</span></div>
    <p><strong>${escapeHtml(mission.title || 'ONE ROOM')}</strong></p>
    ${mission.prompt ? `<p class="muted">${escapeHtml(mission.prompt)}</p>` : ''}
    <p>${escapeHtml(fa ? 'پیشرفت' : 'Progress')}: ${Math.round(progressOf(world) * 100)}% · ${running.length} ${escapeHtml(fa ? 'مأموریت در حال اجرا' : 'tasks running')}</p>
    ${mission.error ? `<p class="muted">${escapeHtml(mission.error)}</p>` : ''}
    <div class="options">
      <button class="option primary" type="button" data-action="follow" data-founder="founder">${escapeHtml(fa ? 'دنبال کردن با دوربین' : 'Follow with camera')}</button>
    </div>
    <h3>${escapeHtml(fa ? 'جلسه‌ها و گفت‌وگوهای فعال' : 'Active meetings and discussions')}</h3>
    ${
      waiting.length
        ? waiting
            .slice(0, 4)
            .map(
              (approval) =>
                `<p class="muted">${escapeHtml((fa ? roomName(approval.dept) : roomNameEn(approval.dept)) + ' — ' + approval.question)}</p>`,
            )
            .join('')
        : `<p class="muted">${escapeHtml(fa ? 'درخواستی منتظر نیست.' : 'No request is waiting.')}</p>`
    }
    ${waiting.length >= 2 ? `<p class="muted">${escapeHtml(fa ? `${waiting.length} مدیر دپارتمان در جلسه با بنیان‌گذار هستند.` : `${waiting.length} department heads are in a meeting with the founder.`)}</p>` : ''}
    <h3>${escapeHtml(fa ? 'مأموریت‌های در حال اجرا' : 'Missions in flight')}</h3>
    ${
      running.length
        ? running
            .slice(0, 6)
            .map(
              (actor) => `
          <button class="item" type="button" data-action="actor" data-actor="${escapeHtml(actor.id)}">
            <strong>${escapeHtml(actor.duty || actor.name)}</strong>
            <span>${escapeHtml((fa ? roomName(actor.dept) : roomNameEn(actor.dept)) + ' · ' + (actor.taskStatus || actor.state))}</span>
          </button>`,
            )
            .join('')
        : `<p class="muted">${escapeHtml(fa ? 'کاری در حال اجرا نیست.' : 'No task is running.')}</p>`
    }
    <h3>${escapeHtml(fa ? 'در انتظار تأیید' : 'Waiting for approval')}</h3>
    ${
      approvals.length
        ? approvals
            .slice(0, 4)
            .map(
              (approval) => `<p class="muted">• ${escapeHtml(approval.question)}</p>`,
            )
            .join('')
        : `<p class="muted">${escapeHtml(fa ? 'چیزی منتظر تأیید نیست.' : 'Nothing is waiting.')}</p>`
    }
    <p class="muted">${escapeHtml(fa ? 'مصرف' : 'Cost')}: ${Number.isFinite(world?.cost?.usd) ? escapeHtml(usd(world.cost.usd)) : '—'} · ${Math.round((world?.cost?.tokens || 0) / 1000).toLocaleString()}k tokens</p>`;
}

function renderFileSheet() {
  const file = state.file;
  el.inspectorTitle.textContent = file?.path || t('file');
  if (!file) {
    el.inspectorBody.innerHTML = '';
    return;
  }
  const contents = String(file.contents ?? '');
  const looksSvg = /^\s*<svg[\s>]/i.test(contents);
  el.inspectorBody.innerHTML = looksSvg
    ? `<div class="preview">${contents}</div>`
    : `<div class="preview">${escapeHtml(contents || t('none'))}</div>`;
}

function renderThreshold() {
  const world = state.world;
  el.threshold.hidden = Boolean(world);
}

function renderAll() {
  renderBar();
  renderRail();
  renderApprovals();
  renderFeed();
  renderInspector();
  renderThreshold();
}

/* ---------- the founder's actions ---------- */

function select(selection) {
  if ((selection?.kind === 'room' || selection?.kind === 'founder') && view.cameraMode === 'follow') {
    setCameraMode('cinematic', true);
  }
  state.selected = selection;
  state.file = null;
  state.signatures.inspector = '';
  el.feed.hidden = true;
  el.feedToggle.classList.remove('on');
  if (selection?.kind === 'room') focusOn('room', selection.id);
  if (selection?.kind === 'actor') focusOn('actor', selection.id);
  if (selection?.kind === 'founder') focusOn('founder', 'founder');
  renderRail();
  renderInspector();
}

async function sendCommand(body) {
  const world = await api('/api/room/command', { method: 'POST', body: { mission: state.missionId, ...body } });
  if (world.world) applyWorld(world.world);
  return world;
}

async function answer(question, option) {
  try {
    await sendCommand({ type: 'answer', question, option });
  } catch (error) {
    toast(error.message);
  }
}

async function reply(text) {
  const world = state.world;
  if (!world) return;
  try {
    // A running mission records the message as a note; a mission that waits on
    // an answer takes it as the answer. Both go through the chat's own path.
    await sendCommand({ type: 'reply', text });
    if (world.mission.running) toast(t('note'));
  } catch (error) {
    toast(error.message);
  }
}

async function startVenture(text) {
  try {
    const payload = await api('/api/missions', { method: 'POST', body: { prompt: text } });
    if (payload.mission?.id) await openMission(payload.mission.id, true);
  } catch (error) {
    toast(error.message);
  }
}

async function openArtifact(artifact) {
  state.selected = { kind: 'artifact', id: artifact.id };
  state.file = { path: artifact.label || artifact.path, contents: '…' };
  state.signatures.inspector = '';
  renderInspector();
  try {
    if (artifact.virtual) {
      // A department's own record — the venture analysis, the pathway choice,
      // the specification, the technical proof, the auditor's scorecards — opens
      // from the mission it wrote, never from a file the mission does not have.
      const payload = await api(`/api/missions/${state.missionId}`);
      state.file = {
        path: artifact.label || artifact.path,
        contents: describeVirtual(artifact.kind, payload, state.lang === 'fa'),
      };
    } else {
      const payload = await api(`/api/missions/${state.missionId}/file?path=${encodeURIComponent(artifact.path)}`);
      state.file = { path: payload.path || artifact.path, contents: payload.contents || '' };
    }
  } catch (error) {
    state.file = { path: artifact.label || artifact.path, contents: error.message };
  }
  state.signatures.inspector = '';
  renderInspector();
}

function textLines(list) {
  return list
    .filter((line) => line !== null && line !== undefined && line !== '')
    .join('\n')
    .slice(0, 20000);
}

/** What a department wrote, written out the way the founder reads it. */
function describeVirtual(kind, payload, fa) {
  const mission = payload?.mission || {};
  const report = payload?.report || null;
  if (kind === 'report') return report?.markdown || (fa ? 'گزارش هنوز نوشته نشده.' : 'The report is not written yet.');

  if (kind === 'venture') {
    const venture = mission.venture || {};
    const scores = venture.scores || {};
    const weaknesses = Array.isArray(venture.pushback?.reasons) ? venture.pushback.reasons : [];
    return textLines([
      `${fa ? 'هدف' : 'Goal'}: ${venture.goal || ''}`,
      `${fa ? 'داوری' : 'Verdict'}: ${venture.verdict || ''}`,
      `${fa ? 'نمرهٔ کل' : 'Overall'}: ${Number.isFinite(venture.overall) ? venture.overall : '—'}`,
      ...Object.entries(scores)
        .filter(([key, value]) => key !== 'overall' && Number.isFinite(value))
        .map(([key, value]) => `${key}: ${value}`),
      '',
      fa ? 'راه‌های متمایز شدن:' : 'Ways to stand apart:',
      ...(venture.differentiation || []).map((item, index) => `${index + 1}. ${item}`),
      ...(weaknesses.length ? ['', fa ? 'اشکال‌ها:' : 'Where it is weak:', ...weaknesses.map((item) => `• ${item}`)] : []),
      venture.site?.label ? `\n${fa ? 'کسب‌وکار خوانده‌شده' : 'Business read'}: ${venture.site.label}` : '',
    ]);
  }

  if (kind === 'pathways') {
    const outcome = mission.pathways || {};
    if (!outcome.ran) return outcome.reason || (fa ? 'مسیرها ساخته نشدند.' : 'No pathway was built.');
    const lines = [];
    for (const pathway of outcome.pathways || []) {
      lines.push(`${pathway.name || pathway.id || ''}: ${pathway.concept || ''}`);
      lines.push(`  ${fa ? 'مشتری' : 'Customer'}: ${pathway.customer || ''}`);
      lines.push(`  ${fa ? 'ارزش' : 'Value'}: ${pathway.value || ''}`);
      lines.push(`  ${fa ? 'مزیت' : 'Advantage'}: ${pathway.advantage || ''}`);
      lines.push(`  ${fa ? 'ریسک' : 'Risks'}: ${pathway.risks || ''}`);
      lines.push('');
    }
    const judge = outcome.judge || {};
    lines.push(`${fa ? 'داور مستقل انتخاب کرد' : 'The independent judge chose'}: ${judge.winner || '—'}`);
    for (const reason of judge.reasons || []) lines.push(`• ${reason}`);
    const others = judge.weaknesses;
    if (Array.isArray(others)) for (const item of others) lines.push(`- ${item}`);
    else if (others && typeof others === 'object') for (const [name, text] of Object.entries(others)) lines.push(`- ${name}: ${text}`);
    return textLines(lines);
  }

  if (kind === 'spec') {
    const spec = mission.spec || {};
    return textLines([
      `${fa ? 'چشم‌انداز' : 'Vision'}: ${spec.vision || ''}`,
      `${fa ? 'کاربر' : 'Persona'}: ${spec.persona?.name || ''}${spec.persona?.goal ? ` — ${spec.persona.goal}` : ''}`,
      `${fa ? 'نیاز' : 'Pain'}: ${spec.persona?.pain || ''}`,
      '',
      fa ? 'قابلیت‌ها:' : 'Features:',
      ...(spec.features || []).map((feature) => `• ${feature}`),
      '',
      `${fa ? 'معیارهای پذیرش' : 'Acceptance criteria'}: ${spec.acceptanceCount ?? 0}`,
      ...(spec.requirements || []).map((item) => `- ${item}`),
    ]);
  }

  if (kind === 'audit') {
    const audit = mission.audit || {};
    return textLines([
      `${fa ? 'رأی' : 'Verdict'}: ${audit.verdict || ''}`,
      `${fa ? 'کیفیت مهندسی' : 'Engineering quality'}: ${audit.scores?.engineering ?? '—'}/100`,
      `${fa ? 'کیفیت محصول' : 'Product quality'}: ${audit.scores?.product ?? '—'}/100`,
      audit.returnTo ? `${fa ? 'برگشت به فاز' : 'Returned to'}: ${audit.returnTo}` : '',
      '',
      ...(audit.reasons || []).map((reason) => `• ${reason}`),
      audit.source ? `\n${fa ? 'منبع' : 'Source'}: ${audit.source}` : '',
    ]);
  }

  if (kind === 'probes') {
    const probe = mission.probes || {};
    return textLines([
      `${fa ? 'پرسش' : 'Query'}: ${probe.query || '—'}`,
      ...(probe.candidates || []).map(
        (candidate) => `• ${candidate.name}: ${candidate.decision}${candidate.reason ? ` — ${candidate.reason}` : ''}`,
      ),
    ]);
  }

  if (kind === 'research') {
    const research = mission.research || {};
    const lines = [];
    for (const finding of (research.findings || []).slice(0, 40)) {
      const title = finding.title || finding.name || finding.url || JSON.stringify(finding);
      lines.push(`• ${title}`);
      if (finding.url) lines.push(`  ${finding.url}`);
      const licence = finding.licence || finding.license;
      if (licence) lines.push(`  ${fa ? 'مجوز' : 'Licence'}: ${licence}`);
      if (finding.summary) lines.push(`  ${String(finding.summary).slice(0, 200)}`);
    }
    return lines.length ? textLines(lines) : fa ? 'یافته‌ای ثبت نشده.' : 'No finding was recorded.';
  }

  if (kind === 'verification') {
    const verification = mission.verification || {};
    const tests = verification.tests || {};
    const lines = [];
    if (tests.total !== undefined) {
      lines.push(
        `${fa ? 'تست‌های پروژه' : 'Project tests'}: ${tests.passed ?? 0}/${tests.total ?? 0}${tests.failed ? ` · ${fa ? 'خطا' : 'failed'} ${tests.failed}` : ''}`,
      );
    }
    for (const check of verification.checks || []) lines.push(`• ${check.name}: exit ${check.exitCode ?? '—'}`);
    return textLines(lines.length ? lines : [JSON.stringify(verification, null, 2)]);
  }

  return JSON.stringify(mission, null, 2);
}

async function runAction(action, target) {
  const world = state.world;
  if (action === 'room') {
    if (world?.rooms.some((room) => room.id === target.dataset.room)) select({ kind: 'room', id: target.dataset.room });
    return;
  }
  if (action === 'actor') {
    if (world?.actors.some((actor) => actor.id === target.dataset.actor)) select({ kind: 'actor', id: target.dataset.actor });
    return;
  }
  if (action === 'follow') {
    const id = target.dataset.actor || '';
    if (id && world?.actors.some((actor) => actor.id === id)) {
      select({ kind: 'actor', id });
      setCameraMode('follow');
      return;
    }
    if (state.selected?.kind === 'founder' || target.dataset.founder) {
      select({ kind: 'founder', id: 'founder' });
      setCameraMode('follow');
    }
    return;
  }
  if (action === 'founder') {
    select({ kind: 'founder', id: 'founder' });
    return;
  }
  if (action === 'artifact') {
    const artifact = world?.artifacts.find((item) => item.id === target.dataset.artifact);
    if (artifact) await openArtifact(artifact);
    return;
  }
  if (action === 'answer') {
    await answer(target.dataset.question || '', target.dataset.option || '');
    return;
  }
  if (action === 'later') {
    // “Not now”: the card goes quiet, the mission still waits for the answer.
    const card = target.closest('.card');
    const id = card?.dataset.approval;
    if (id) state.dismissed.add(id);
    state.signatures.approvals = '';
    renderApprovals();
    return;
  }
  if (action === 'resume' || action === 'stop' || action === 'preview') {
    try {
      await sendCommand({ type: action });
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (action === 'open-preview') {
    select({ kind: 'preview', id: 'preview' });
    return;
  }
  if (action === 'mission') {
    await openMission(target.dataset.mission, true);
  }
}

/* ---------- the world's life: from the mission stream ---------- */

function applyWorld(world) {
  state.world = world;
  if (world) state.connected = true;
  if (!world) {
    state.missionId = null;
    if (view.world) {
      const activity = state.connected === false ? 'offline' : 'unknown';
      view.founderActivity = activity;
      view.world.setFounderActivity(activity, null);
      view.world.update(0, performance.now());
    }
    refreshScreens(true);
    renderAll();
    drawFlat();
    return;
  }
  if (state.missionId !== world.mission.id) state.missionId = world.mission.id;
  if (state.lang !== world.lang) setLanguage(world.lang);

  if (
    state.selected &&
    state.selected.kind !== 'founder' &&
    state.selected.kind !== 'preview' &&
    state.selected.kind !== 'artifact' &&
    !(world.actors || []).some((actor) => actor.id === state.selected.id) &&
    !(world.rooms || []).some((room) => room.id === state.selected.id)
  ) {
    state.selected = null;
    state.signatures.inspector = '';
  }

  view.founder = world.layout.founder;
  view.review = world.layout.review;
  view.bounds = world.layout.bounds;
  view.roomList = world.rooms;

  syncRooms(world.rooms);
  syncActors(world.actors);
  syncDeliveries(world.deliveries);
  const founderActivity = founderActivityOf(world, { connected: state.connected !== false });
  view.founderActivity = founderActivity;
  if (view.world) {
    view.world.setFounderActivity(founderActivity, null);
    view.world.update(0, performance.now());
  }
  refreshScreens(true);
  view.dirty = true;
  renderAll();
  if (!view.roomList.length) view.roomList = world.rooms;
  drawFlat();
}

function connectJournal(missionId) {
  if (state.source) {
    state.source.close();
    state.source = null;
  }
  const source = new EventSource(`/api/room/journal?mission=${encodeURIComponent(missionId)}`);
  state.source = source;
  source.onopen = () => {
    state.connected = true;
    el.stopped.hidden = true;
    state.signatures = {};
    view.dirty = true;
    refreshScreens(true);
    renderAll();
  };
  source.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.world) applyWorld(payload.world);
    } catch {
      /* a broken frame must never stop the room */
    }
  };
  source.onerror = () => {
    // The journal is down: the last world may be stale, so every screen and
    // every person says offline until a real state comes back.
    state.connected = false;
    el.stopped.hidden = false;
    el.stopped.textContent = t('disconnected');
    view.founderActivity = 'offline';
    if (view.world) {
      view.world.setFounderActivity('offline', null);
      view.world.update(0, performance.now());
    }
    refreshScreens(true);
    state.signatures = {};
    view.dirty = true;
    renderAll();
  };
}

async function refetch() {
  if (!state.missionId) return;
  try {
    const payload = await api(`/api/room/world?mission=${encodeURIComponent(state.missionId)}`);
    if (payload.world) applyWorld(payload.world);
  } catch {
    /* the stream keeps trying; a failed refetch changes nothing */
  }
}

async function openMission(id, refocus) {
  const payload = await api(`/api/room/world?mission=${encodeURIComponent(id)}`);
  if (!payload.world) {
    applyWorld(null);
    return;
  }
  applyWorld(payload.world);
  if (refocus) focusOn('overview');
  if (state.source) state.source.close();
  connectJournal(id);
  try {
    const list = await api('/api/missions');
    state.missions = list.missions || [];
  } catch {
    state.missions = [];
  }
  state.signatures.feed = '';
  renderFeed();
}

/** A read-only look at what the room is drawing, for support and measurement. */
function installDiagnostics() {
  const cameraState = () => {
    if (!view.camera) return null;
    return {
      mode: view.cameraMode,
      position: view.camera.position.toArray().map((value) => Number(value.toFixed(3))),
      target: view.cameras.targetNow ? view.cameras.targetNow.toArray().map((value) => Number(value.toFixed(3))) : null,
      focus: Boolean(view.cameras.focus),
      aspect: Number(view.aspect.toFixed(3)),
    };
  };
  const screenPoint = new THREE.Vector3();
  const headOf = (root) => {
    let head = null;
    root?.traverse?.((child) => {
      if (head) return;
      if (child.isBone && String(child.name).toLowerCase().endsWith('head')) head = child;
    });
    return head;
  };
  const screenOf = (kind, id) => {
    const camera = view.camera;
    if (!camera) return null;
    // The ray is for the frame on screen: the camera's matrices are brought
    // up to date even before the next frame of a slow (software) renderer.
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    let x = 0;
    let y = 1;
    let z = 0;
    if (kind === 'actor') {
      const built = view.actors.get(id);
      if (!built) return null;
      const head = headOf(built.character?.root);
      if (head) {
        head.getWorldPosition(screenPoint);
        x = screenPoint.x;
        y = screenPoint.y;
        z = screenPoint.z;
      } else {
        x = built.group.position.x;
        y = 1.4;
        z = built.group.position.z;
      }
    } else if (kind === 'room') {
      const room = view.roomList.find((item) => item.id === id);
      if (!room) return null;
      x = room.x;
      y = 0.05;
      z = room.z + (room.side === 'north' ? 1.1 : -1.1);
    } else if (kind === 'founder') {
      const head = headOf(view.world?.founder?.root);
      if (head) {
        head.getWorldPosition(screenPoint);
        x = screenPoint.x;
        y = screenPoint.y;
        z = screenPoint.z;
      } else {
        x = 0;
        y = 1.5;
        z = -1.02;
      }
    } else {
      return null;
    }
    const ndc = screenPoint.set(x, y, z).project(view.camera);
    return {
      x: Math.round((ndc.x * 0.5 + 0.5) * window.innerWidth),
      y: Math.round((-ndc.y * 0.5 + 0.5) * window.innerHeight),
      ndc: [Number(ndc.x.toFixed(3)), Number(ndc.y.toFixed(3)), Number(ndc.z.toFixed(3))],
      inside: Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && ndc.z <= 1,
    };
  };
  window.oneRoom = {
    // Mission 04: the navigation states the acceptance tests read — the mesh,
    // each person's anchor, target, behavior and real position.
    navigation: {
      state() {
        const nav = view.nav || {};
        const round = (value) => Math.round((Number(value) || 0) * 1000) / 1000;
        return {
          ready: Boolean(nav.ready),
          status: nav.status || 'idle',
          mode: navigationMode({ available: Boolean(nav.ready), sources: nav.sources || 0, error: nav.error || null }),
          error: nav.error || null,
          sources: nav.sources || 0,
          builtAt: nav.builtAt || null,
          debug: Boolean(view.navDebug),
          failures: (nav.failures || []).slice(-8),
          params: nav.params || null,
          rooms: (view.roomList || []).map((room) => ({
            id: room.id, x: round(room.x), z: round(room.z), w: round(room.w), d: round(room.d), side: room.side,
          })),
          agents: [...view.actors.values()]
            .filter((built) => built.agent)
            .map((built) => {
              const agent = built.agent;
              const position = agent.position();
              const velocity = agent.velocity();
              const target = agent.target();
              const place = built.place || {};
              const behavior = built.navFailure
                ? 'failed'
                : behaviorOf({
                    online: state.connected !== false,
                    moving: built.moving,
                    seated: built.seated,
                    anchorSeated: Boolean(place.seated),
                    waiting: built.waitingTotal > 0,
                  });
              return {
                id: built.data?.id || null,
                dept: built.data?.dept || null,
                state: agent.state(),
                x: round(position.x),
                y: round(position.y),
                z: round(position.z),
                groupX: round(built.group.position.x),
                groupY: round(built.group.position.y),
                groupZ: round(built.group.position.z),
                yaw: round(built.yaw),
                speed: round(Math.hypot(velocity.x, velocity.z)),
                radius: round(agent.radius),
                anchor: built.anchor
                  ? { x: round(built.anchor.x), z: round(built.anchor.z), seated: Boolean(built.anchor.seated), yaw: round(built.anchor.yaw) }
                  : null,
                target: { x: round(target.x), z: round(target.z) },
                goal: built.goal ? { x: round(built.goal.x), z: round(built.goal.z) } : null,
                seated: Boolean(built.seated),
                moving: Boolean(built.moving),
                resting: Boolean(built.navResting),
                corners: agent.corners().length,
                behavior,
                failure: built.navFailure || null,
                clip: built.clip || '',
              };
            }),
        };
      },
      debug(on = true) {
        return setNavigationDebug(on);
      },
      async build() {
        return Boolean((await buildNavigation())?.ready);
      },
    },
    stats() {
      const info = view.renderer?.info || null;
      const render = info?.render || null;
      const memory = info?.memory || null;
      const heap = window.performance?.memory
        ? {
            usedMB: Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)),
            totalMB: Number((performance.memory.totalJSHeapSize / 1048576).toFixed(1)),
            limitMB: Number((performance.memory.jsHeapSizeLimit / 1048576).toFixed(1)),
          }
        : null;
      let lights = 0;
      let meshes = 0;
      if (view.scene) {
        view.scene.traverse((object) => {
          if (object.isLight) lights += 1;
          if (object.isMesh) meshes += 1;
        });
      }
      let gpu = null;
      try {
        const context = view.renderer?.getContext?.();
        const extension = context?.getExtension('WEBGL_debug_renderer_info');
        gpu = context ? (extension ? context.getParameter(extension.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER)) : null;
      } catch {
        gpu = null;
      }
      return {
        quality: state.quality,
        flat: state.flat,
        renderer: gpu,
        connected: state.connected,
        measuredFps: view.measuredFps ?? null,
        frameMs: view.measuredFrameMs ?? null,
        drawCalls: render ? render.calls : null,
        triangles: render ? render.triangles : null,
        points: render ? render.points : null,
        lines: render ? render.lines : null,
        geometries: memory ? memory.geometries : null,
        textures: memory ? memory.textures : null,
        programs: info?.programs ? info.programs.length : null,
        heapMB: heap ? heap.usedMB : null,
        heap,
        loadMs: view.loadMs ?? null,
        lights,
        meshes,
        actors: view.actors.size,
        parcels: view.parcels.size,
        rooms: view.roomList.length,
        camera: view.cameraMode,
        cameraState: cameraState(),
        founderActivity: view.founderActivity,
        screenPaints: view.screenPaints || 0,
        screenAnimating: Boolean(view.screenAnimating),
        selected: state.selected,
        inspector: {
          hidden: el.inspector.hidden,
          title: el.inspectorTitle.textContent,
          text: el.inspectorBody.textContent.slice(0, 600),
        },
        world: view.world ? view.world.stats() : null,
        idle: !view.dirty && (view.idleFrames || 0) > 30,
      };
    },
    perf() {
      return {
        fps: view.measuredFps ?? null,
        frameMs: view.measuredFrameMs ?? null,
        heapMB: window.performance?.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2)) : null,
        loadMs: view.loadMs ?? null,
        drawCalls: view.renderer?.info?.render?.calls ?? null,
        triangles: view.renderer?.info?.render?.triangles ?? null,
        geometries: view.renderer?.info?.memory?.geometries ?? null,
        textures: view.renderer?.info?.memory?.textures ?? null,
        programs: view.renderer?.info?.programs?.length ?? null,
        screenPaints: view.screenPaints || 0,
      };
    },
    /** Starts a clean measurement window: frames, GPU samples and long tasks. */
    profileReset() {
      view.frameProfile = { frames: [], prevRendered: false, lastRenderAt: 0 };
      view.longTasks = [];
      if (view.gpuTimer) {
        view.gpuTimer.samples = [];
        view.gpuTimer.dropped = 0;
      }
      return true;
    },
    /**
     * Real measurements of the last rendered frames and the loaded scene:
     * frame pacing (median/P95/P99, low fps, share inside the tier budget),
     * the page's own work time split in JS and render(), renderer.info, the
     * decoded size estimate of its textures and geometries, long tasks, the GPU
     * timer samples when the WebGL2 context really offers the timer, what is in
     * the scene and the heaviest meshes. render() here is the CPU side (in
     * SwiftShader the CPU rasteriser); a GPU millisecond is only reported when
     * a real timer query returned one.
     */
    profile() {
      const samples = (view.frameProfile?.frames || []).slice();
      const targetFps = tierRenderProfile(state.quality).targetFps;
      const targetMs = 1000 / targetFps;
      // The same summary the tests check: median/P95/P99, the share of frames
      // inside the tier's budget and the work time split in JS and render().
      const summary = summarizeFrames(samples, { targetMs });
      const info = view.renderer?.info || null;
      const render = info?.render || null;
      const memory = info?.memory || null;
      const list = [];
      const geometriesSeen = [];
      const materialsSeen = [];
      let meshes = 0;
      let skinned = 0;
      let sprites = 0;
      let lightsVisible = 0;
      let shadowCasters = 0;
      if (view.scene) {
        view.scene.traverse((object) => {
          if (object.isLight) {
            if (object.visible) lightsVisible += 1;
            return;
          }
          if (object.isSprite) {
            sprites += 1;
            return;
          }
          if (!object.isMesh) return;
          meshes += 1;
          if (object.isSkinnedMesh) skinned += 1;
          if (object.castShadow) shadowCasters += 1;
          if (!object.visible) return;
          const geometry = object.geometry;
          if (!geometry) return;
          geometriesSeen.push(geometry);
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            if (material) materialsSeen.push(material);
          }
          const count = geometry.index ? geometry.index.count : geometry.getAttribute?.('position')?.count || 0;
          const instances = object.isInstancedMesh ? object.count : 1;
          list.push({ name: object.name || object.type, kind: object.type, triangles: Math.round((count / 3) * instances) });
        });
      }
      list.sort((a, b) => b.triangles - a.triangles);
      // Estimated decoded bytes of the textures and geometries the scene holds
      // (RGBA 8-bit and the real attribute byteLengths, not GPU memory).
      const texturesSeen = [];
      for (const material of materialsSeen) {
        for (const value of Object.values(material)) {
          if (value && value.isTexture) texturesSeen.push(value);
        }
        if (material.uniforms) {
          for (const uniform of Object.values(material.uniforms)) {
            const value = uniform?.value;
            if (value && value.isTexture) texturesSeen.push(value);
          }
        }
      }
      if (view.scene?.environment?.isTexture) texturesSeen.push(view.scene.environment);
      if (view.scene?.background?.isTexture) texturesSeen.push(view.scene.background);
      const textureEstimate = estimateTextureBytes(texturesSeen);
      const geometryEstimate = estimateGeometryBytes(geometriesSeen);
      const timer = view.gpuTimer || null;
      const gpuValues = timer ? timer.samples.slice() : [];
      const gpuQuantile = (q) => {
        const value = quantile(gpuValues, q);
        return value === null ? null : Math.round(value * 1000) / 1000;
      };
      let buffer = null;
      try {
        buffer = view.renderer ? view.renderer.getDrawingBufferSize(new THREE.Vector2()).toArray() : null;
      } catch {
        buffer = null;
      }
      const pixelRatio = view.renderer?.getPixelRatio?.() ?? null;
      // Mission 03: the tier's quality floor (device pixels per CSS pixel it
      // never goes under) and the lowest adaptive scale that reaches it.
      const qualityFloor = scaleFloorFor(state.quality, window.devicePixelRatio || 1, Boolean(view.software));
      const tierProfile = tierRenderProfile(state.quality);
      return {
        ...summary,
        // The Phase 2 name of the frame P95, kept for the checks that read it.
        p95Ms: summary.frameP95Ms,
        targetFps,
        targetMs: Math.round(targetMs * 10) / 10,
        gpuSamples: gpuValues.length,
        gpuMedianMs: gpuQuantile(0.5),
        gpuP95Ms: gpuQuantile(0.95),
        gpuP99Ms: gpuQuantile(0.99),
        gpuTimer: {
          supported: Boolean(timer),
          extension: timer ? 'EXT_disjoint_timer_query_webgl2' : null,
          pending: timer ? timer.pending.length : 0,
          dropped: timer ? timer.dropped : 0,
          samples: gpuValues.length,
        },
        longTasks: {
          ...summarizeLongTasks(view.longTasks || []),
          observed: Boolean(view.longTaskObserver),
        },
        memoryEstimate: {
          textures: textureEstimate.textures,
          textureBytes: textureEstimate.bytes,
          geometries: geometryEstimate.geometries,
          geometryBytes: geometryEstimate.bytes,
        },
        renderPixels: renderPixels(window.innerWidth, window.innerHeight, pixelRatio ?? 1),
        quality: state.quality,
        renderScale: view.renderScale ?? 1,
        pixelRatio,
        drawingBuffer: buffer,
        calls: render ? render.calls : null,
        triangles: render ? render.triangles : null,
        geometries: memory ? memory.geometries : null,
        textures: memory ? memory.textures : null,
        programs: info?.programs ? info.programs.length : null,
        meshes,
        skinned,
        sprites,
        lightsVisible,
        shadowCasters,
        shadowMap: Boolean(view.renderer?.shadowMap?.enabled),
        // Mission 03 shadows: how often the static sun shadow map was really
        // redrawn for a moving caster, and the tier's fastest redraw rate.
        shadowUpdates: view.shadowUpdates || 0,
        shadowIntervalMs: tierProfile.shadowIntervalMs || 0,
        // Mission 03 adaptive quality: the floor the tier may never go under,
        // the scale and reason in use, and the log of every adjustment.
        qualityFloor,
        pixelRatioFloor: tierProfile.pixelRatioFloor,
        qualityLog: (view.qualityLog || []).slice(),
        scaleReason: view.scaleReason || null,
        atQualityFloor: (view.renderScale ?? 1) <= qualityFloor + 1e-9,
        heapMB: window.performance?.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)) : null,
        topMeshes: list.slice(0, 12).map((one) => ({ name: one.name, kind: one.kind, triangles: one.triangles })),
      };
    },
    /**
     * Overdraw of the fixed low-tier view: the scene is drawn once more into a
     * 160×90 additive target (every fragment adds 2/255 to red, no depth test,
     * sprites hidden, shadows and the rest of the renderer state restored), and
     * the real RGBA readback gives how many layers each pixel was drawn with.
     * It measures every rasterised layer, not the GPU's hidden-fragment culling.
     */
    overdraw() {
      if (!view.renderer || !view.scene || !view.camera) return null;
      const width = 160;
      const height = 90;
      try {
        let probe = view.overdrawProbe;
        if (!probe) {
          probe = {
            target: new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, stencilBuffer: false }),
            material: new THREE.MeshBasicMaterial({
              color: new THREE.Color(2 / 255, 0, 0),
              blending: THREE.AdditiveBlending,
              depthTest: false,
              depthWrite: false,
              toneMapped: false,
              fog: false,
              side: THREE.FrontSide,
            }),
            pixels: new Uint8Array(width * height * 4),
          };
          view.overdrawProbe = probe;
        }
        const renderer = view.renderer;
        const scene = view.scene;
        const previousOverride = scene.overrideMaterial || null;
        // render() clears a render target with scene.background when it is a
        // colour: the probe clears to black itself, so it hides the background.
        const previousBackground = scene.background;
        const hiddenSprites = [];
        scene.traverse((object) => {
          if (object.isSprite && object.visible) {
            object.visible = false;
            hiddenSprites.push(object);
          }
        });
        const autoClear = renderer.autoClear;
        const shadowAuto = renderer.shadowMap ? renderer.shadowMap.autoUpdate : null;
        const shadowNeeds = renderer.shadowMap ? renderer.shadowMap.needsUpdate : null;
        const previousTarget = renderer.getRenderTarget();
        const previousClear = new THREE.Color();
        renderer.getClearColor(previousClear);
        const previousAlpha = renderer.getClearAlpha();
        const started = performance.now();
        let error = null;
        try {
          scene.overrideMaterial = probe.material;
          scene.background = null;
          renderer.autoClear = true;
          if (renderer.shadowMap) {
            renderer.shadowMap.autoUpdate = false;
            renderer.shadowMap.needsUpdate = false;
          }
          renderer.setRenderTarget(probe.target);
          renderer.setClearColor(0x000000, 1);
          renderer.clear(true, false, false);
          renderer.render(scene, view.camera);
          renderer.readRenderTargetPixels(probe.target, 0, 0, width, height, probe.pixels);
        } catch (caught) {
          error = String(caught && caught.message ? caught.message : caught);
        } finally {
          scene.overrideMaterial = previousOverride;
          scene.background = previousBackground;
          for (const sprite of hiddenSprites) sprite.visible = true;
          renderer.autoClear = autoClear;
          if (renderer.shadowMap) {
            renderer.shadowMap.autoUpdate = shadowAuto;
            renderer.shadowMap.needsUpdate = shadowNeeds;
          }
          renderer.setClearColor(previousClear, previousAlpha);
          renderer.setRenderTarget(previousTarget);
        }
        const probeMs = Math.round((performance.now() - started) * 10) / 10;
        if (error) return { error, probeMs, width, height, ...overdrawSummary(null, width, height) };
        return { probeMs, ...overdrawSummary(probe.pixels, width, height) };
      } catch (caught) {
        return { error: String(caught && caught.message ? caught.message : caught) };
      }
    },
    /** The device, browser, WebGL context and tier this run is really on. */
    benchmark() {
      let gl = null;
      let rendererName = null;
      let vendor = null;
      let version = null;
      let shadingLanguage = null;
      let maxTextureSize = null;
      let textureUnits = null;
      let vertexTextureUnits = null;
      let maxSamples = null;
      try {
        gl = view.renderer?.getContext?.() || null;
        if (gl) {
          const extension = gl.getExtension('WEBGL_debug_renderer_info');
          rendererName = extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          vendor = extension ? gl.getParameter(extension.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
          version = gl.getParameter(gl.VERSION);
          shadingLanguage = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
          maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
          textureUnits = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS);
          vertexTextureUnits = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS);
          maxSamples = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? gl.getParameter(gl.MAX_SAMPLES) : null;
        }
      } catch {
        /* the context reports what it can, never a made-up value */
      }
      const name = String(rendererName || '');
      const software = /swiftshader|llvmpipe|software|basic render/i.test(name) || /swiftshader|llvmpipe/i.test(String(vendor || ''));
      let buffer = null;
      try {
        buffer = view.renderer ? view.renderer.getDrawingBufferSize(new THREE.Vector2()).toArray() : null;
      } catch {
        buffer = null;
      }
      return {
        renderer: rendererName,
        vendor,
        version,
        shadingLanguage,
        software,
        webgl2: Boolean(view.renderer?.capabilities?.isWebGL2),
        gpuTimer: Boolean(view.gpuTimer),
        maxTextureSize,
        textureUnits,
        vertexTextureUnits,
        maxSamples,
        quality: state.quality,
        renderScale: view.renderScale ?? 1,
        pixelRatio: view.renderer?.getPixelRatio?.() ?? null,
        drawingBuffer: buffer,
        cores: Number(navigator.hardwareConcurrency) || null,
        deviceMemoryGB: Number(navigator.deviceMemory) || null,
        touch: Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches),
        devicePixelRatio: window.devicePixelRatio || 1,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        userAgent: navigator.userAgent,
        platform: navigator.platform || null,
        language: navigator.language || null,
      };
    },
    focus(kind, id) {
      focusOn(kind, id);
      return view.cameraMode;
    },
    setCamera(mode) {
      setCameraMode(mode, true, true);
      return view.cameraMode;
    },
    setQuality(level) {
      setQuality(level);
      return state.quality;
    },
    select(kind, id) {
      select({ kind, id });
      return state.selected;
    },
    follow(kind = 'founder', id = 'founder') {
      select({ kind, id });
      setCameraMode('follow', true);
      return state.selected;
    },
    screens() {
      return { entries: view.screenEntries, summary: view.screenSummary, paints: view.screenPaints || 0 };
    },
    screenOf,
    cameraState,
    overview() {
      return { camera: view.camera, scene: view.scene, actors: view.actors.size };
    },
  };
}

function bindNetwork() {
  window.addEventListener('offline', () => {
    state.connected = false;
    view.dirty = true;
    view.founderActivity = 'offline';
    if (view.world) {
      view.world.setFounderActivity('offline', null);
      view.world.update(0, performance.now());
    }
    refreshScreens(true);
    state.signatures = {};
    renderAll();
  });
  window.addEventListener('online', () => {
    if (state.missionId) refetch();
  });
}

async function boot() {
  // A touch device starts one step down (no shadow pass); this machine's own
  // cores decide whether it starts on the lowest tier as well.
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const fewCores = Number(navigator.hardwareConcurrency) > 0 && Number(navigator.hardwareConcurrency) <= 4;
  state.quality = coarse && fewCores ? 'low' : coarse ? 'medium' : 'high';
  initStage();
  // The stage is sized here, so a device without WebGL still gets its flat plan.
  bindResize();
  window.addEventListener('resize', bindResize);
  setQuality(state.quality);
  setCameraMode('cinematic', true);
  installDiagnostics();
  setLanguage('fa');
  bindInterface();
  bindNetwork();

  try {
    const list = await api('/api/missions');
    state.missions = list.missions || [];
  } catch {
    state.missions = [];
  }
  const open = state.missions.find((mission) => !['COMPLETED', 'CANCELLED', 'FAILED', 'ANSWERED'].includes(mission.status));
  const chosen = open || state.missions[0];
  if (!chosen) {
    applyWorld(null);
    return;
  }
  await openMission(chosen.id);
}

/* ---------- the interface's own events ---------- */

function bindInterface() {
  el.rail.addEventListener('click', (event) => {
    const target = event.target.closest('button[data-action="room"]');
    if (target) runAction('room', target);
  });
  el.approvals.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (target) runAction(target.dataset.action, target);
  });
  el.inspectorBody.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (target) runAction(target.dataset.action, target);
  });
  el.feedBody.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (target) runAction(target.dataset.action, target);
  });

  el.inspectorClose.addEventListener('click', () => {
    state.selected = null;
    state.file = null;
    state.signatures.inspector = '';
    renderRail();
    renderInspector();
  });
  el.feedToggle.addEventListener('click', () => {
    const open = el.feed.hidden;
    el.feed.hidden = !open;
    el.inspector.hidden = true;
    el.feedToggle.classList.toggle('on', open);
    if (open) renderFeed();
  });
  el.feedClose.addEventListener('click', () => {
    el.feed.hidden = true;
    el.feedToggle.classList.remove('on');
    if (state.selected) renderInspector();
  });
  el.labelsToggle.addEventListener('click', () => {
    state.labels = !state.labels;
    el.labelsToggle.classList.toggle('on', state.labels);
    if (!state.labels) el.labels.hidden = true;
  });
  el.planToggle.addEventListener('click', () => {
    // A device without WebGL already shows the plan: there is nothing to switch.
    if (!view.renderer) return;
    state.flat = !state.flat;
    el.planToggle.classList.toggle('on', state.flat);
    el.stage.hidden = state.flat;
    el.plan.hidden = !state.flat;
    if (state.flat) el.labels.hidden = true;
    else if (state.labels) el.labels.hidden = false;
    bindResize();
    if (state.flat) drawFlat();
  });
  if (el.cameraToggle) {
    el.cameraToggle.addEventListener('click', () => cycleCamera());
  }
  el.qualityBtn.addEventListener('click', () => {
    const next = state.quality === 'high' ? 'medium' : state.quality === 'medium' ? 'low' : 'high';
    setQuality(next);
    view.lastAdapt = performance.now();
    view.frameTimes = [];
  });

  el.composer.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = el.input.value.trim();
    if (!text) return;
    el.input.value = '';
    resizeInput();
    const world = state.world;
    const closed = !world || ['COMPLETED', 'FAILED', 'CANCELLED', 'ANSWERED'].includes(world.mission.status);
    if (closed) await startVenture(text);
    else await reply(text);
  });

  el.input.addEventListener('input', resizeInput);
  el.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      el.composer.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  // A world that is not streaming still reloads: the room never shows a stale truth.
  // With no company yet the room watches for one, so a mission started in the
  // chat appears here instead of being missed until a reload.
  setInterval(async () => {
    if (!state.missionId) {
      try {
        const list = await api('/api/missions');
        state.missions = list.missions || [];
        const open =
          state.missions.find((mission) => !['COMPLETED', 'CANCELLED', 'FAILED', 'ANSWERED'].includes(mission.status)) ||
          state.missions[0];
        if (open) await openMission(open.id);
      } catch {
        /* the next tick tries again */
      }
      return;
    }
    if (!state.source || state.source.readyState !== 1) refetch();
    // The room follows the newest company when the one it shows is finished, so
    // a mission started in the chat is the one the founder is standing in.
    try {
      const current = state.world?.mission || null;
      const finished = current && ['COMPLETED', 'FAILED', 'CANCELLED', 'ANSWERED'].includes(current.status);
      if (!finished) return;
      const list = await api('/api/missions');
      state.missions = list.missions || [];
      const newest = state.missions[0];
      if (newest && newest.id !== state.missionId) await openMission(newest.id, true);
    } catch {
      /* the next tick tries again */
    }
  }, 8000);
}

function resizeInput() {
  const input = el.input;
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

boot().catch((error) => {
  el.stopped.hidden = false;
  el.stopped.textContent = String(error?.message || error);
});
